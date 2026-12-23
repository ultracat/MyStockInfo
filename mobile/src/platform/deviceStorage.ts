import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';
import { secureStorageFromKeychain, type KeychainPlugin } from './iosKeychain';
import { secureStorageFromPlugin, type SecureStorage } from './secureCredentials';

/** 플랫폼별 보안 저장소 — iOS는 앱 안 키체인 플러그인, 그 밖(Android)은 capacitor-secure-storage-plugin. */
export function deviceSecureStorage(
  platform: string,
  plugins: { secureStorage: () => SecureStoragePluginPlugin; keychain: () => KeychainPlugin },
): SecureStorage {
  return platform === 'ios' ? secureStorageFromKeychain(plugins.keychain()) : secureStorageFromPlugin(plugins.secureStorage());
}
