import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEncryptedFileStore, createPlainFileStore } from '../src/stores';

// 바로 쓸 수 있는 토큰 저장소 — 쓰는 쪽이 configureBrokers의 secretStore·cacheStore 자리에 그대로 넣는다.
const POSIX = process.platform !== 'win32';

function tempDir(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kba-store-')), 'tokens');
}

type Token = { token: string; expiresAt?: number };

test('암호화 저장소: 쓰고 읽으면 같은 값, 파일엔 평문이 없다', async () => {
  const dir = tempDir();
  const store = createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('toss-token.json');
  await store.write({ token: 'fake-token', expiresAt: 1 });
  assert.deepEqual(await store.read(), { token: 'fake-token', expiresAt: 1 });
  const raw = fs.readFileSync(path.join(dir, 'toss-token.json'), 'utf8');
  assert.doesNotMatch(raw, /fake-token/);
  const file = JSON.parse(raw);
  assert.equal(file.v, 1);
  assert.equal(file.alg, 'aes-256-gcm');
  assert.equal(Buffer.from(file.iv, 'base64').length, 12);
});

test('암호화 저장소: base64 문자열 키도 받는다', async () => {
  const dir = tempDir();
  const key = randomBytes(32).toString('base64');
  await createEncryptedFileStore({ dir, key })<Token>('a.json').write({ token: 'fake-token' });
  assert.deepEqual(await createEncryptedFileStore({ dir, key })<Token>('a.json').read(), { token: 'fake-token' });
});

test('암호화 저장소: 다른 키로 읽으면 던지지 않고 null, 경고는 한 번이고 값이 없다', async (t) => {
  const dir = tempDir();
  await createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('kis-token.json').write({ token: 'fake-token' });
  const warn = t.mock.method(console, 'warn', () => {});
  const other = createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('kis-token.json');
  assert.equal(await other.read(), null);
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /fake-token/);
});

test('암호화 저장소: 파일 data를 한 글자 바꾸면 인증 실패로 null', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const dir = tempDir();
  const key = randomBytes(32);
  const store = createEncryptedFileStore({ dir, key })<Token>('nh-token.json');
  await store.write({ token: 'fake-token' });
  const f = path.join(dir, 'nh-token.json');
  const file = JSON.parse(fs.readFileSync(f, 'utf8'));
  const data = Buffer.from(file.data, 'base64');
  data[0] ^= 0x01;
  file.data = data.toString('base64');
  fs.writeFileSync(f, JSON.stringify(file));
  assert.equal(await store.read(), null);
});

test('암호화 저장소: 인증 태그를 잘라 넣으면(16바이트 미만) 받아들이지 않고 null', async (t) => {
  // authTagLength를 정하지 않으면 GCM이 잘린 태그의 앞부분만 확인해 통과시킨다(위조 확률이 커진다).
  t.mock.method(console, 'warn', () => {});
  const dir = tempDir();
  const store = createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('kis-token.json');
  await store.write({ token: 'fake-token' });
  const f = path.join(dir, 'kis-token.json');
  const file = JSON.parse(fs.readFileSync(f, 'utf8'));
  file.tag = Buffer.from(file.tag, 'base64').subarray(0, 4).toString('base64');
  fs.writeFileSync(f, JSON.stringify(file));
  assert.equal(await store.read(), null);
});

test('암호화 저장소: 깨진 JSON·모르는 형식 버전도 null', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const dir = tempDir();
  const key = randomBytes(32);
  const store = createEncryptedFileStore({ dir, key })<Token>('x.json');
  await store.write({ token: 'fake-token' });
  const f = path.join(dir, 'x.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), v: 2 }));
  assert.equal(await store.read(), null);
  fs.writeFileSync(f, '{not json');
  assert.equal(await store.read(), null);
});

test('암호화 저장소: 키가 없거나 32바이트가 아니면 만들 때 TypeError', () => {
  const dir = tempDir();
  for (const key of [undefined, '', randomBytes(31), randomBytes(31).toString('base64'), 'not-a-key'] as unknown[]) {
    assert.throws(() => createEncryptedFileStore({ dir, key: key as Buffer }), (e: unknown) => e instanceof TypeError && /32바이트/.test(e.message));
  }
});

test('저장소: 파일 이름에 경로가 섞이면 TypeError(폴더 밖에 쓰지 않는다)', () => {
  const dir = tempDir();
  const enc = createEncryptedFileStore({ dir, key: randomBytes(32) });
  const plain = createPlainFileStore({ dir });
  for (const name of ['../evil.json', 'sub/x.json', '..', '', 'a\\b.json']) {
    assert.throws(() => enc(name), TypeError);
    assert.throws(() => plain.secretStore(name), TypeError);
    assert.throws(() => plain.cacheStore(name, {}), TypeError);
  }
});

test('암호화 저장소: 파일 0600·폴더 0700(POSIX)', { skip: !POSIX }, async () => {
  const dir = tempDir();
  await createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('t.json').write({ token: 'fake-token' });
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, 't.json')).mode & 0o777, 0o600);
});

test('암호화 저장소: remove 뒤엔 null, 없는 파일 remove는 던지지 않는다', async () => {
  const dir = tempDir();
  const store = createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('t.json');
  store.remove();
  assert.equal(await store.read(), null);
  await store.write({ token: 'fake-token' });
  store.remove();
  assert.equal(await store.read(), null);
  assert.equal(fs.existsSync(path.join(dir, 't.json')), false);
});

test('암호화 저장소: 쓰고 나면 임시 파일이 남지 않는다', async () => {
  const dir = tempDir();
  const store = createEncryptedFileStore({ dir, key: randomBytes(32) })<Token>('t.json');
  await Promise.all([store.write({ token: 'a' }), store.write({ token: 'b' })]);
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    []
  );
});

test('평문 저장소: 왕복, 파일은 평문 JSON(테스트·개발용)', async () => {
  const dir = tempDir();
  const { secretStore } = createPlainFileStore({ dir });
  const store = secretStore<Token>('t.json');
  assert.equal(await store.read(), null);
  await store.write({ token: 'fake-token' });
  assert.deepEqual(await store.read(), { token: 'fake-token' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 't.json'), 'utf8')), { token: 'fake-token' });
  store.remove();
  assert.equal(await store.read(), null);
});

test('평문 캐시 저장소: 왕복, 없거나 손상된 파일은 initial', () => {
  const dir = tempDir();
  const { cacheStore } = createPlainFileStore({ dir });
  const cache = cacheStore<{ days: string[] }>('holidays.json', { days: [] });
  assert.deepEqual(cache.read(), { days: [] });
  cache.write({ days: ['2026-12-25'] });
  assert.deepEqual(cacheStore('holidays.json', { days: [] }).read(), { days: ['2026-12-25'] });
  fs.writeFileSync(path.join(dir, 'holidays.json'), '{broken');
  assert.deepEqual(cacheStore<{ days: string[] }>('holidays.json', { days: [] }).read(), { days: [] });
});
