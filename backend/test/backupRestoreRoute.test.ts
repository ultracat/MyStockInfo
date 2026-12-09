import { DATA_DIR, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import AdmZip from 'adm-zip';
import { createApp } from '../src/server';
import { createBackupZip, restoreBackupZip, BackupRequestError } from '../src/backup';
import { getBackupDir, listAutoBackups } from '../src/autoBackup';
import { openSecrets, sealSecrets } from '../src/backupCrypto';
import { setCredentialFields } from '../src/credentials';

// 복원 라우트 — 복원 직전 자동 백업은 zip·비밀번호 검사를 통과한 뒤에만 만든다(실패한 시도가 보관 한도를 채워
// 정상 하루 백업을 밀어내지 않게).

const TOKEN = 'test-token';

async function post(pathname: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

beforeEach(() => {
  resetDataDir();
  fs.rmSync(getBackupDir(), { recursive: true, force: true });
});

const beforeRestoreCount = () => listAutoBackups().filter((e) => e.beforeRestore).length;

test('복원 라우트: 비밀번호가 틀리면 복원 직전 자동 백업을 만들지 않는다', async () => {
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '12345678-01' });
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[]');
  const { buffer } = await createBackupZip('correct-password');
  const r = await post('/api/backup/restore', { zipBase64: buffer.toString('base64'), password: 'wrong-password' });
  assert.equal(r.status, 400);
  assert.equal(beforeRestoreCount(), 0);
});

test('복원 라우트: zip이 아니거나 복원할 파일이 없으면 복원 직전 자동 백업을 만들지 않는다', async () => {
  const empty = new AdmZip();
  empty.addFile('manifest.json', Buffer.from('{}'));
  const r1 = await post('/api/backup/restore', { zipBase64: empty.toBuffer().toString('base64') });
  assert.equal(r1.status, 400);
  const r2 = await post('/api/backup/restore', { zipBase64: Buffer.from('not a zip').toString('base64') });
  assert.equal(r2.status, 400);
  assert.equal(beforeRestoreCount(), 0);
});

test('복원 라우트: 검사를 통과하면 쓰기 직전에 복원 직전 자동 백업을 한 벌 만든다', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[]');
  const { buffer } = await createBackupZip();
  const r = await post('/api/backup/restore', { zipBase64: buffer.toString('base64') });
  assert.equal(r.status, 200);
  assert.equal(beforeRestoreCount(), 1);
});

test('backupCrypto: 파일에 적힌 scrypt 파라미터가 범위를 넘으면 키를 만들기 전에 거절한다(메모리 고갈 방지)', async () => {
  const sealed = await sealSecrets('{}', 'password-123');
  assert.equal(await openSecrets(sealed, 'password-123'), '{}', '앱이 쓰는 기본값(N=2^16, r=8, p=1)은 연다');
  for (const bad of [
    { N: 2 ** 30 },
    { N: 2 ** 18 },
    { N: 3000 },
    { N: -1 },
    { r: 1024 },
    { r: 0 },
    { p: 64 },
    { p: 1.5 },
  ]) {
    await assert.rejects(openSecrets({ ...sealed, ...bad }, 'password-123'), /백업 암호화 형식|파라미터/, JSON.stringify(bad));
  }
});

test('복원: 조작된 scrypt 파라미터 백업은 400(BackupRequestError)으로 거절하고 아무것도 쓰지 않는다', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[]');
  const { buffer } = await createBackupZip('correct-password');
  const zip = new AdmZip(buffer);
  const sealed = JSON.parse(zip.getEntry('secrets.enc.json')!.getData().toString('utf-8'));
  zip.updateFile('secrets.enc.json', Buffer.from(JSON.stringify({ ...sealed, N: 2 ** 30 })));
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[{"changed":true}]');
  await assert.rejects(restoreBackupZip(zip.toBuffer(), 'correct-password'), BackupRequestError);
  assert.equal(fs.readFileSync(path.join(DATA_DIR, 'holdings.json'), 'utf-8'), '[{"changed":true}]');
});

test('복원: 파일은 임시 파일 + rename(원자적 쓰기)으로 쓴다', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[]');
  const { buffer } = await createBackupZip();
  const renames: string[] = [];
  const realRename = fs.renameSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    renames.push(`${path.basename(String(from))}->${path.basename(String(to))}`);
    return realRename(from, to);
  }) as typeof fs.renameSync;
  try {
    await restoreBackupZip(buffer);
  } finally {
    fs.renameSync = realRename;
  }
  assert.ok(renames.includes('holdings.json.tmp->holdings.json'), renames.join(','));
  assert.equal(fs.statSync(path.join(DATA_DIR, 'holdings.json')).mode & 0o777, 0o600);
  assert.ok(!fs.readdirSync(DATA_DIR).some((n) => n.endsWith('.tmp')));
});

test('복원: 키체인을 못 쓰는 PC에서 비밀 정보만 든 백업이면 쓸 것이 없으니 beforeWrite를 부르지 않는다', async () => {
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '12345678-01' });
  const { buffer } = await createBackupZip('correct-password');
  const zip = new AdmZip(buffer);
  // 비밀 정보(secrets.enc.json)와 manifest만 남긴다 — 쓸 데이터 파일이 하나도 없는 백업
  for (const e of zip.getEntries()) {
    if (e.entryName !== 'manifest.json' && e.entryName !== 'secrets.enc.json') zip.deleteFile(e.entryName);
  }

  // Electron 안인데 키체인을 못 쓰는 상태(리눅스 키링 없음 등)를 흉내 낸다 — secureStorage.ts가 require('electron')을 본다.
  const Module = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
  const realLoad = Module._load;
  Module._load = (request: string, ...rest: unknown[]) =>
    request === 'electron'
      ? { safeStorage: { getSelectedStorageBackend: () => 'basic_text', isAsyncEncryptionAvailable: async () => false } }
      : realLoad(request, ...rest);
  let calls = 0;
  try {
    const result = await restoreBackupZip(zip.toBuffer(), 'correct-password', {
      beforeWrite: async () => {
        calls++;
      },
    });
    assert.equal(result.secrets, 'keyring-unavailable');
    assert.deepEqual(result.restored, []);
  } finally {
    Module._load = realLoad;
  }
  assert.equal(calls, 0);
});
