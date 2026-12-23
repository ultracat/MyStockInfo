import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';
import { deviceSecureStorage } from '../src/platform/deviceStorage';
import { createSecureCredentials, type SecureStorage } from '../src/platform/secureCredentials';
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

test('저장 실패 문구 — 잠금(-25308)일 때만 잠금을 풀라고 하고, 다른 키체인 오류는 상태 코드를 보인다', async () => {
  async function messageFor(code?: string): Promise<string> {
    const storage: SecureStorage = {
      async get() {
        return null;
      },
      async set() {
        throw Object.assign(new Error('fake-value'), code === undefined ? {} : { code });
      },
      async remove() {},
      async keys() {
        return [];
      },
    };
    const credentials = await createSecureCredentials(storage);
    const original = console.error;
    console.error = () => {};
    try {
      await credentials.set('toss', { clientId: 'fake-value' });
    } catch (err) {
      return (err as Error).message;
    } finally {
      console.error = original;
    }
    assert.fail('던지지 않았다');
  }
  assert.match(await messageFor('-25308'), /잠금을 푼/);
  assert.match(await messageFor(), /잠금을 푼/);
  const other = await messageFor('-34018');
  assert.doesNotMatch(other, /잠금/);
  assert.match(other, /키체인 오류 -34018/);
  assert.doesNotMatch(other, /fake-value/);
});
