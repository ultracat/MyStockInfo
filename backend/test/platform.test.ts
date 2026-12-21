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

import { appStore, isPlatformConfigured, platform, setPlatform, PlatformNotConfiguredError, type KvStore, type Platform } from '../src/core/platform';
import { ensureDesktopPlatform } from '../src/desktopPlatform';
import { createApp } from '../src/server';

function memoryPlatform(): Platform {
  const data = new Map<string, unknown>();
  return {
    store<T>(fileName: string, initial: T): KvStore<T> {
      const read = () => (data.has(fileName) ? (data.get(fileName) as T) : initial);
      const write = (v: T) => void data.set(fileName, v);
      return { read, write, update: (fn) => { const next = fn(read()); write(next); return next; } };
    },
    stockNames: { get: () => null, put: () => {} },
    credentials: { has: () => false, list: () => [], get: async () => null, set: async () => undefined, clear: async () => {} },
    secrets: { get: async () => null, set: async () => {} },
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

test('setPlatform(메모리) 뒤 appStore는 그 구현의 값을 돌려준다', () => {
  setPlatform(memoryPlatform());
  assert.deepEqual(appStore('x.json', { a: 1 }).read(), { a: 1 });
  appStore('x.json', { a: 1 }).update((v) => ({ a: v.a + 1 }));
  assert.deepEqual(appStore('x.json', { a: 1 }).read(), { a: 2 });
  assert.equal(fs.existsSync(path.join(DATA_DIR, 'x.json')), false, '디스크에 쓰지 않는다');
});
