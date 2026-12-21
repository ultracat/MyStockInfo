import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// setup.ts를 import하지 않는다 — 그쪽은 데스크톱 Platform을 미리 설치한다. 이 파일은 "아직 설치 안 됨"부터 본다.
const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mystock-platform-test-'));
const DATA_DIR = path.join(TEST_ROOT, 'data');
fs.mkdirSync(DATA_DIR);
process.env.MYSTOCK_DATA_DIR = DATA_DIR;
process.on('exit', () => fs.rmSync(TEST_ROOT, { recursive: true, force: true }));
// Electron 밖 평문 저장 경고(secureStorage.ts)는 이 파일에서 할 말이 없다 — 조용히.
const realWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].startsWith('[secureStorage]')) return;
  realWarn(...args);
};

import { appStore, isPlatformConfigured, platform, setPlatform, PlatformNotConfiguredError, type KvStore, type Platform } from '../src/core/platform';
import { ensureDesktopPlatform } from '../src/desktopPlatform';
import { createHash } from 'node:crypto';
import { createApp } from '../src/server';
import { request } from './helpers/appRequest';
import { eximbankKeyFingerprint } from '../src/fx/eximbankClient';
import type { ApiBrokerId } from '@ultracat/korea-broker-api';

function memoryPlatform(): Platform {
  const data = new Map<string, unknown>();
  const creds = new Map<ApiBrokerId, Record<string, string>>();
  const secrets = new Map<string, string>();
  return {
    store<T>(fileName: string, initial: T): KvStore<T> {
      const read = () => (data.has(fileName) ? (data.get(fileName) as T) : initial);
      const write = (v: T) => void data.set(fileName, v);
      return { read, write, update: (fn) => { const next = fn(read()); write(next); return next; } };
    },
    stockNames: { get: () => null, put: () => {} },
    credentials: {
      has: (b) => creds.has(b),
      list: () => [...creds.keys()],
      get: async (b) => (creds.has(b) ? { ...creds.get(b)! } : null),
      set: async (b, fields) => {
        const prev = creds.get(b);
        creds.set(b, { ...fields });
        return { changed: prev !== undefined && JSON.stringify(prev) !== JSON.stringify(fields) };
      },
      clear: async (b) => void creds.delete(b),
    },
    secrets: {
      get: async (name) => secrets.get(name) ?? null,
      set: async (name, value) => void (value === null ? secrets.delete(name) : secrets.set(name, value)),
    },
    notify: () => {},
  };
}

test('설치 전에는 platform()이 PlatformNotConfiguredError를 던진다', () => {
  assert.equal(isPlatformConfigured(), false);
  assert.throws(() => platform(), PlatformNotConfiguredError);
  assert.throws(() => appStore('x.json', { a: 1 }), PlatformNotConfiguredError);
});

test('createApp()만 불러도 데스크톱 Platform이 설치되고, ensureDesktopPlatform()을 다시 불러도 같은 인스턴스다', () => {
  createApp({ apiToken: 'test-token' });
  assert.equal(isPlatformConfigured(), true);
  const first = platform();
  ensureDesktopPlatform();
  ensureDesktopPlatform();
  assert.equal(platform(), first);
});

test('데스크톱 store는 데이터 폴더의 JSON 파일을 쓴다(지금 JsonStore 그대로)', () => {
  appStore('platform-probe.json', { a: 1 }).write({ a: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'platform-probe.json'), 'utf-8')), { a: 2 });
  assert.deepEqual(appStore('platform-probe.json', { a: 1 }).read(), { a: 2 });
});

test('데스크톱 store: 월말 종가 캐시를 처음 열 때 옛 파일(monthly-close-cache.json)을 지운다', () => {
  const legacy = path.join(DATA_DIR, 'monthly-close-cache.json');
  fs.writeFileSync(legacy, '{}');
  appStore('monthly-close-cache-v2.json', {}, { onCorrupt: 'reset' }).read();
  assert.equal(fs.existsSync(legacy), false);
});

test('데스크톱 credentials: set은 바뀌었는지 돌려주고(처음 false·같은 값 false·다른 값 true), has·list·get·clear가 credentials.json을 그대로 쓴다', async () => {
  const c = platform().credentials;
  assert.deepEqual(await c.set('kis', { appKey: 'fake-a', appSecret: 'fake-s' }), { changed: false });
  assert.deepEqual(await c.set('kis', { appKey: 'fake-a', appSecret: 'fake-s' }), { changed: false });
  assert.deepEqual(await c.set('kis', { appKey: 'fake-b', appSecret: 'fake-s' }), { changed: true });
  assert.equal(c.has('kis'), true);
  assert.deepEqual(c.list(), ['kis']);
  assert.deepEqual(await c.get('kis'), { appKey: 'fake-b', appSecret: 'fake-s' });
  assert.ok('kis' in JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'credentials.json'), 'utf-8')));
  await c.clear('kis');
  assert.equal(c.has('kis'), false);
  assert.equal(await c.get('kis'), null);
});

test('수출입은행 키 지문: Web Crypto로 계산해도 예전 node:crypto 값(SHA-256 hex 앞 12자)과 같다', async () => {
  for (const key of ['FAKEKEY1234567890', '']) {
    assert.equal(await eximbankKeyFingerprint(key), createHash('sha256').update(key).digest('hex').slice(0, 12));
  }
});

test('setPlatform(메모리) 뒤 createApp()은 Platform을 덮어쓰지 않고, 설정 라우트·증권사 모듈의 자격증명이 그 구현을 거친다', async () => {
  const mem = memoryPlatform();
  setPlatform(mem);
  assert.deepEqual(await request('POST', '/api/settings/credentials/toss', { fields: { clientId: ' fake-id ', clientSecret: 'fake-secret' } }), { status: 204, body: null });
  assert.equal(platform(), mem, 'createApp()이 데스크톱 Platform으로 바꾸지 않는다');
  assert.equal(mem.credentials.has('toss'), true);
  assert.deepEqual(mem.credentials.list(), ['toss']);
  assert.deepEqual(await mem.credentials.get('toss'), { clientId: 'fake-id', clientSecret: 'fake-secret' });
  assert.equal(((await request('GET', '/api/settings/credentials')).body as Record<string, boolean>).toss, true);
  // 증권사 모듈(configureBrokers의 credentials)도 Platform을 본다 — 토스 어댑터가 "설정됨"
  const accounts = (await request('GET', '/api/accounts')).body as Array<{ id: string; configured: boolean }>;
  assert.equal(accounts.find((a) => a.id === 'toss')?.configured, true);
  assert.deepEqual(await request('DELETE', '/api/settings/credentials/toss'), { status: 204, body: null });
  assert.equal(mem.credentials.has('toss'), false);
  assert.equal(fs.existsSync(path.join(DATA_DIR, 'credentials.json')) && 'toss' in JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'credentials.json'), 'utf-8')), false, '데스크톱 키 파일에 쓰지 않는다');
});

test('setPlatform(메모리) 뒤 수출입은행 키는 Platform 비밀값에서 읽는다', async () => {
  const { isEximbankConfigured } = await import('../src/fx/eximbankClient');
  assert.equal(await isEximbankConfigured(), false);
  await platform().secrets.set('eximbank-key', 'FAKEKEY1234567890');
  assert.equal(await isEximbankConfigured(), true);
  await platform().secrets.set('eximbank-key', null);
  assert.equal(await isEximbankConfigured(), false);
});

test('setPlatform(메모리) 뒤 appStore는 그 구현의 값을 돌려준다', () => {
  setPlatform(memoryPlatform());
  assert.deepEqual(appStore('x.json', { a: 1 }).read(), { a: 1 });
  appStore('x.json', { a: 1 }).update((v) => ({ a: v.a + 1 }));
  assert.deepEqual(appStore('x.json', { a: 1 }).read(), { a: 2 });
  assert.equal(fs.existsSync(path.join(DATA_DIR, 'x.json')), false, '디스크에 쓰지 않는다');
});
