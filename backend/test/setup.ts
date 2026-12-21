import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { SecretJsonStore } from '../src/secretJsonStore';
import { ensureBrokersConfigured } from '../src/brokerSetup';
import { ensureDesktopPlatform } from '../src/desktopPlatform';

// 각 테스트 파일은 node --test가 별도 프로세스로 돌린다 — 파일마다 임시 데이터 폴더를
// 하나 잡는다. 다른 모듈보다 **먼저** import해야 한다(paths.ts의 getDataDir()가
// 처음 불릴 때 이 값을 읽고 고정한다).
// 전용 임시 폴더 아래 data/로 한 단계 내린다 — 데이터 폴더의 **옆**에 만드는 것(자동 백업 backups/)이 시스템 임시 폴더에
// 직접 생기지 않게(예전엔 os.tmpdir()/backups를 만들고 지울 뻔했다).
const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mystock-test-'));
export const DATA_DIR = path.join(TEST_ROOT, 'data');
fs.mkdirSync(DATA_DIR);
process.env.MYSTOCK_DATA_DIR = DATA_DIR;
ensureDesktopPlatform();
ensureBrokersConfigured();

process.on('exit', () => fs.rmSync(TEST_ROOT, { recursive: true, force: true }));

// 테스트가 진짜 서버(증권사·Google·환율 등)를 부르지 못하게 막는다 — 이 PC 안(가짜 서버·테스트용 앱 서버)만 통과시킨다.
// 바깥 응답을 흉내 내는 테스트는 globalThis.fetch를 직접 바꿔 끼운다(그 위에 덮이므로 이 가드와 부딪치지 않는다).
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const guardedFetch = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return Promise.reject(new Error(`테스트에서 바깥 서버 요청 차단: ${url.origin} — 가짜 응답(globalThis.fetch 바꿔 끼우기)이나 127.0.0.1 가짜 서버를 쓰세요`));
  }
  return guardedFetch(input, init);
}) as typeof fetch;

/** 테스트 사이에 데이터 폴더를 비운다. JsonStore 캐시는 ENOENT를 보면 스스로 지운다. */
export function resetDataDir(): void {
  for (const name of fs.readdirSync(DATA_DIR)) {
    if (name.endsWith('.sqlite')) continue; // 열린 SQLite 핸들 — 지우지 않는다
    fs.rmSync(path.join(DATA_DIR, name), { force: true });
  }
}

export function readJson<T>(name: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf-8')) as T;
}

/** 접속 토큰처럼 SecretJsonStore(봉투)로 저장된 파일을 풀어서 읽는다. */
export async function readSecretJson<T extends object>(name: string): Promise<T> {
  const raw = readJson<{ data?: unknown; encrypted?: unknown }>(name);
  assert.ok(typeof raw.data === 'string' && typeof raw.encrypted === 'boolean', `${name}은 봉투 형식이어야 한다(평문 저장 금지)`);
  const value = await new SecretJsonStore<T>(name, DATA_DIR).read();
  assert.ok(value, `${name}을 풀 수 있어야 한다`);
  return value;
}
