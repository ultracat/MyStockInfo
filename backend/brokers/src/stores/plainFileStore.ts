// 평문 파일 저장소 — 테스트·개발용. 토큰이 **암호화되지 않은 채** 파일에 남는다(운영에는 createEncryptedFileStore).
// cacheStore는 다시 받으면 되는 값(휴장일 등)이라 평문이어도 되고, 없거나 손상된 파일은 initial로 읽는다.
import type { AsyncKeyValueStore, KeyValueStore } from '../config';
import { assertPlainFileName, readFileOrNull, removeFile, writeFileAtomic } from './fsUtil';

/**
 * Plain JSON file stores matching `BrokerDeps.secretStore` and `BrokerDeps.cacheStore`. Tokens are stored UNENCRYPTED —
 * use it for tests/development, or for `cacheStore` only.
 *
 * 평문 JSON 파일 저장소 — 토큰이 암호화되지 않는다(테스트·개발용, 또는 cacheStore로만).
 */
export interface PlainFileStore {
  /** Unencrypted token store; a missing or unparsable file reads as `null`. / 평문 토큰 저장소 — 없거나 손상된 파일은 `null`. */
  secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>;
  /** Cache store; a missing or unparsable file reads as `initial`. / 캐시 저장소 — 없거나 손상된 파일은 `initial`. */
  cacheStore<T>(fileName: string, initial: T): KeyValueStore<T>;
}

function parseOr<T>(text: string | null, fallback: T): T {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/**
 * Creates plain JSON file stores under `opts.dir` (folder 0700, files 0600, atomic writes). Spread or pass its
 * `secretStore`/`cacheStore` into `configureBrokers`. Tokens are not encrypted — prefer `createEncryptedFileStore` for them.
 *
 * 평문 파일 저장소를 만든다 — 테스트·개발용. 토큰이 암호화되지 않으니 운영에는 `createEncryptedFileStore`를 쓴다.
 *
 * @throws {TypeError} (from the returned stores) when a file name contains a path.
 */
export function createPlainFileStore(opts: { dir: string }): PlainFileStore {
  const dir = opts.dir;
  return {
    secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T> {
      assertPlainFileName(fileName);
      return {
        read: async () => parseOr<T | null>(readFileOrNull(dir, fileName), null),
        write: async (value: T) => writeFileAtomic(dir, fileName, JSON.stringify(value)),
        remove: () => removeFile(dir, fileName),
      };
    },
    cacheStore<T>(fileName: string, initial: T): KeyValueStore<T> {
      assertPlainFileName(fileName);
      return {
        read: () => parseOr<T>(readFileOrNull(dir, fileName), initial),
        write: (value: T) => writeFileAtomic(dir, fileName, JSON.stringify(value)),
      };
    },
  };
}
