import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';
import { deviceSecureStorage } from '../src/platform/deviceStorage';
import type { KeychainPlugin } from '../src/platform/iosKeychain';

// 플랫폼별 보안 저장소 선택과 iOS 키체인 어댑터 — 플러그인은 가짜, 값은 가짜.

function fakes(opts: { dropWrites?: boolean } = {}) {
  const items = new Map<string, string>();
  const calls: string[] = [];
  const keychain: KeychainPlugin = {
    async get({ key }) {
      const value = items.get(key);
      return value === undefined ? {} : { value };
    },
    async set({ key, value }) {
      if (!opts.dropWrites) items.set(key, value);
    },
    async remove({ key }) {
      items.delete(key);
    },
    async keys() {
      return { value: [...items.keys()] };
    },
  };
  const plugin = {
    async keys() {
      calls.push('plugin.keys');
      return { value: ['cred:toss'] };
    },
  } as unknown as SecureStoragePluginPlugin;
  return {
    calls,
    plugins: {
      secureStorage: () => (calls.push('secureStorage'), plugin),
      keychain: () => (calls.push('keychain'), keychain),
    },
  };
}

test('iOS는 키체인 플러그인만 쓴다', async () => {
  const { calls, plugins } = fakes();
  const storage = deviceSecureStorage('ios', plugins);
  assert.equal(await storage.get('cred:kis'), null);
  await storage.set('cred:kis', 'fake-value');
  assert.equal(await storage.get('cred:kis'), 'fake-value');
  assert.deepEqual(await storage.keys(), ['cred:kis']);
  await storage.remove('cred:kis');
  await storage.remove('cred:kis'); // 없는 키
  assert.deepEqual(await storage.keys(), []);
  assert.deepEqual(calls, ['keychain']);
});

test('Android는 기존 보안 저장 플러그인을 쓴다', async () => {
  const { calls, plugins } = fakes();
  assert.deepEqual(await deviceSecureStorage('android', plugins).keys(), ['cred:toss']);
  assert.deepEqual(calls, ['secureStorage', 'plugin.keys']);
});

test('iOS: 쓴 값이 다시 읽히지 않으면 던진다(값은 오류에 없다)', async () => {
  const storage = deviceSecureStorage('ios', fakes({ dropWrites: true }).plugins);
  await assert.rejects(storage.set('cred:kis', 'fake-value'), (err: Error) => !err.message.includes('fake-value'));
});
