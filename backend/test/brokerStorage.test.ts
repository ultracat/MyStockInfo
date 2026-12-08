import { DATA_DIR, readSecretJson, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fetchKbPortfolio, getAdapter, resetBrokersConfigForTest, type ApiBrokerId } from '@ultracat/korea-broker-api';
import { setCredentialFields } from '../src/credentials';
import { SecretJsonStore } from '../src/secretJsonStore';

const keyHash = (key: string) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 16); // 토큰 파일의 앱키 해시 형식(앱키 원문은 저장하지 않는다)
/** 그 증권사 어댑터로 요청 하나를 보낸다 — 토큰을 받고 저장하는 데까지가 목적이라 뒤의 응답 해석 실패는 무시한다. */
const touch = async (b: ApiBrokerId) => {
  if (b === 'kb') return void (await fetchKbPortfolio().catch(() => undefined)); // KB는 어댑터가 없다(CSV 전용 + 자동 동기화)
  const adapter = getAdapter(b);
  await adapter.listAccounts({ forceRefresh: true }).catch(() => undefined);
  await adapter.getPortfolio('123-45-678901', { forceRefresh: true }).catch(() => undefined);
};

// 증권사 모듈에 주입한 저장소(brokerSetup.ts)가 예전과 같은 파일 이름·봉투 형식으로 토큰을 읽고 쓰는지 고정한다.

interface Call {
  path: string;
  headers: Record<string, string>;
}
let calls: Call[] = [];
let seq = 0;

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  calls.push({ path: u.pathname, headers });
  if (u.pathname === '/oauth2/token' || u.pathname === '/oauth2/tokenP') {
    const t = `tok-${++seq}`;
    // 증권사마다 다른 토큰 응답 모양을 한 번에 담는다(필요한 필드만 각 클라이언트가 읽는다).
    return json({ access_token: t, token: t, expires_in: 86400, expires_dt: '20991231235959', return_code: 0, dataBody: { access_token: t, expires_in: 86400 } });
  }
  return json({ rt_cd: '0', msg_cd: 'KIOK0000' });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(() => {
  resetDataDir();
  calls = [];
});

const issued = (p: string) => calls.filter((c) => c.path === p).length;

test('옛 버전이 남긴 kis-token.json(keyHash 없음)을 재발급 없이 쓴다', async () => {
  await new SecretJsonStore('kis-token.json', DATA_DIR).write({ accessToken: 'old-tok', expiresAt: Date.now() + 3_600_000 });
  await setCredentialFields('kis', { appKey: 'kis-app-1', appSecret: 'kis-secret', accountNumber: '12345678', accountProductCode: '01' });
  await getAdapter('kis').getPortfolio('12345678-01', { forceRefresh: true }).catch(() => undefined);
  assert.equal(issued('/oauth2/tokenP'), 0, '토큰 재발급 없음');
  const api = calls.find((c) => c.path.includes('inquire-balance'));
  assert.equal(api?.headers.authorization, 'Bearer old-tok');
  const stored = await readSecretJson<{ accessToken: string; keyHash?: string }>('kis-token.json');
  assert.equal(stored.accessToken, 'old-tok');
  assert.equal(stored.keyHash, keyHash('kis-app-1'), '지금 키 해시가 붙는다');
});

test('영속 토큰 파일 이름은 <broker>-token.json', async () => {
  const cred = { appKey: 'k-app', appSecret: 'k-secret', accountId: '123-45-678901', accountNumber: '123-45-678901' };
  for (const b of ['kis', 'kb', 'nh', 'kiwoom', 'ls', 'db'] as const) await setCredentialFields(b, cred);
  for (const b of ['kis', 'kb', 'nh', 'kiwoom', 'ls', 'db'] as const) {
    await touch(b); // 토큰 뒤 응답 해석은 이 테스트의 관심사가 아니다
    const file = path.join(DATA_DIR, `${b}-token.json`);
    assert.ok(fs.existsSync(file), `${b}-token.json이 있어야 한다`);
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as { data?: unknown; encrypted?: unknown };
    assert.ok(typeof raw.data === 'string' && typeof raw.encrypted === 'boolean', `${b} 토큰은 봉투 형식`);
  }
});

test('설정 전에 자격증명을 바꿔도 토큰 파일을 지운다', async () => {
  await setCredentialFields('kis', { appKey: 'a-1', appSecret: 's', accountNumber: '12345678', accountProductCode: '01' });
  await new SecretJsonStore('kis-token.json', DATA_DIR).write({ accessToken: 't', expiresAt: Date.now() + 3_600_000 });
  assert.ok(fs.existsSync(path.join(DATA_DIR, 'kis-token.json')));
  resetBrokersConfigForTest();
  await setCredentialFields('kis', { appKey: 'a-2', appSecret: 's', accountNumber: '12345678', accountProductCode: '01' });
  assert.ok(!fs.existsSync(path.join(DATA_DIR, 'kis-token.json')));
});
