import { resetDataDir } from './setup';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as googleStore from '../src/google/store';

// Electron 안처럼 키체인 암호화가 한 박자씩 걸리게 흉내 낸다 — secureStorage.ts가 require('electron')을 본다.
// 저장은 "읽기 → 암호화(await) → 쓰기"라, 동시에 둘이 저장하면 줄 세우지 않는 한 한쪽 변경이 사라진다.
const Module = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
const realLoad = Module._load;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const fakeSafeStorage = {
  getSelectedStorageBackend: () => 'gnome_libsecret',
  isAsyncEncryptionAvailable: async () => {
    await tick();
    return true;
  },
  encryptStringAsync: async (s: string) => {
    await tick();
    return Buffer.from(`fake:${s}`, 'utf-8');
  },
  decryptStringAsync: async (b: Buffer) => {
    await tick();
    return { result: b.toString('utf-8').replace(/^fake:/, ''), shouldReEncrypt: false };
  },
};

beforeEach(() => {
  resetDataDir();
  Module._load = (request: string, ...rest: unknown[]) =>
    request === 'electron' ? { safeStorage: fakeSafeStorage } : realLoad(request, ...rest);
});

afterEach(() => {
  Module._load = realLoad;
});

test('동시에 저장해도 어느 쪽 변경도 사라지지 않는다', async () => {
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: 1 });
  await Promise.all([
    googleStore.setSpreadsheetInfo('fake-main', 'https://docs.google.com/spreadsheets/d/fake-main/edit'),
    googleStore.setMobileSpreadsheetInfo('fake-phone', 'https://docs.google.com/spreadsheets/d/fake-phone/edit'),
    googleStore.setEmail('fake@example.com'),
  ]);
  const state = await googleStore.getState();
  assert.equal(state.spreadsheetId, 'fake-main');
  assert.equal(state.mobileSpreadsheetId, 'fake-phone');
  assert.equal(state.email, 'fake@example.com');
  assert.equal(state.refreshToken, 'fake-refresh');
});

test('한 저장이 실패해도 다음 저장은 진행된다', async () => {
  fakeSafeStorage.encryptStringAsync = (async () => {
    throw new Error('fake keychain failure');
  }) as typeof fakeSafeStorage.encryptStringAsync;
  const failing = googleStore.setEmail('fake@example.com');
  await assert.rejects(failing, /fake keychain failure/);
  fakeSafeStorage.encryptStringAsync = async (s: string) => {
    await tick();
    return Buffer.from(`fake:${s}`, 'utf-8');
  };
  await googleStore.setEmail('fake2@example.com');
  assert.equal((await googleStore.getState()).email, 'fake2@example.com');
});
