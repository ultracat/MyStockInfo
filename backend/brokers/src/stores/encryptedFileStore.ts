// 토큰 암호화 파일 저장소 — configureBrokers의 secretStore 자리에 그대로 넣는다.
// AES-256-GCM(node:crypto): 파일마다 무작위 IV, 인증 태그로 변조를 거른다. 키가 없거나 틀리면 만들 때 던진다(평문으로 조용히 떨어지지 않는다).
// 복호화 실패(키가 바뀌었거나 파일 손상)는 "토큰 없음"으로 돌려 다시 발급받게 하고, 경고 로그엔 값을 찍지 않는다.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AsyncKeyValueStore } from '../config';
import { assertPlainFileName, readFileOrNull, removeFile, writeFileAtomic } from './fsUtil';

/**
 * Options for `createEncryptedFileStore`: the folder for token files and the 32-byte AES-256-GCM key.
 *
 * `createEncryptedFileStore` 옵션 — 토큰 파일 폴더와 32바이트 AES-256-GCM 키.
 */
export interface EncryptedFileStoreOptions {
  /** Folder for the token files (created with mode 0700 if missing). / 토큰 파일을 둘 폴더(없으면 0700으로 만든다). */
  dir: string;
  /** 32-byte key as a Buffer or base64 string. Keep it away from the token files (env var, secret manager).
   *  32바이트 키 — Buffer 또는 base64 문자열. 토큰 파일 옆에 두지 말 것(환경변수·비밀 관리 서비스). */
  key: Buffer | string;
}

interface EncryptedFile {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

const KEY_BYTES = 32;

function toKey(key: unknown): Buffer {
  let buf: Buffer | null = null;
  if (Buffer.isBuffer(key)) buf = key;
  else if (typeof key === 'string' && key && /^[A-Za-z0-9+/]+={0,2}$/.test(key)) buf = Buffer.from(key, 'base64');
  if (!buf || buf.length !== KEY_BYTES) {
    throw new TypeError(`암호화 저장소 키는 32바이트(Buffer 또는 base64 문자열)여야 합니다.`);
  }
  return Buffer.from(buf);
}

function encrypt(key: Buffer, value: unknown): EncryptedFile {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decrypt(key: Buffer, text: string): unknown {
  const file = JSON.parse(text) as Partial<EncryptedFile>;
  if (file.v !== 1 || file.alg !== 'aes-256-gcm' || typeof file.iv !== 'string' || typeof file.tag !== 'string' || typeof file.data !== 'string') {
    throw new Error('알 수 없는 파일 형식');
  }
  // 태그 길이를 16바이트로 고정 — 정하지 않으면 잘린 태그(앞부분만 확인)를 받아들인다.
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

/**
 * Creates an encrypted file store (AES-256-GCM, random IV per file, auth tag rejects tampering) and returns a function
 * to pass as `BrokerDeps.secretStore`. Files are written atomically with mode 0600. A file that cannot be decrypted
 * (key changed or file corrupt) reads as `null`, so the token is simply re-issued.
 *
 * 암호화 파일 저장소를 만든다 — 돌려준 함수를 `BrokerDeps.secretStore`로 넣는다.
 *
 * @throws {TypeError} when `key` is not 32 bytes (Buffer or base64), or later when a file name contains a path.
 */
export function createEncryptedFileStore(opts: EncryptedFileStoreOptions): <T extends object>(fileName: string) => AsyncKeyValueStore<T> {
  const key = toKey(opts?.key);
  const dir = opts.dir;
  return <T extends object>(fileName: string): AsyncKeyValueStore<T> => {
    assertPlainFileName(fileName);
    return {
      async read() {
        const text = readFileOrNull(dir, fileName);
        if (text === null) return null;
        try {
          return decrypt(key, text) as T;
        } catch {
          console.warn(`[korea-broker-api] 토큰 파일을 풀 수 없습니다(키가 바뀌었거나 파일이 손상됨) — 없는 것으로 보고 다시 발급받습니다: ${fileName}`);
          return null;
        }
      },
      async write(value: T) {
        writeFileAtomic(dir, fileName, JSON.stringify(encrypt(key, value)));
      },
      remove() {
        removeFile(dir, fileName);
      },
    };
  };
}
