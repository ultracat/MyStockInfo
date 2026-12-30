import { clearTestCredentials, hasStoredSecret, readStoredSecret, resetStores, setTestCredentials, useMemoryBrokers, writeStoredSecret } from './helpers';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BrokerCredentialsMissingError, BrokerTokenRevokedError, invalidateBrokerTokens, isBrokerApiError } from '../src';
import { createTokenManager, credentialKeyHash } from '../src/tokenManager';
import { tossFetch } from '../src/toss/tossClient';
import { hasUsableTossToken } from '../src/toss';
import { kisGet } from '../src/kis/kisClient';

useMemoryBrokers();

// 공용 토큰 관리자(brokers/tokenManager.ts) — 2026-11-26 리뷰에서 나온 세 가지를 고정한다:
// ① 동시에 401을 받은 요청들은 재발급을 한 번만 한다(토스는 재발급하면 이전 토큰이 죽고, KIS는 발급 빈도 제한이 있다)
// ② 자격증명을 바꾸거나 지우면 이전 토큰을 쓰지 않고 토큰 파일도 지운다 ③ 해시 없는 예전 파일은 한 번 받아들인다.
// 앞쪽은 관리자 자체(가짜 발급 함수), 뒤쪽은 실제 토스·KIS 클라이언트를 가짜 서버(fetch 대체)로.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── 가짜 서버 ───────────────────────────────────────────────────────────────────
interface Call {
  host: string;
  path: string;
  headers: Record<string, string>;
  form: URLSearchParams | null;
  json: Record<string, unknown> | null;
}
let calls: Call[] = [];
let tossSeq = 0;
let kisSeq = 0;
/** 지금 유효한 토스 토큰 — 이것과 다른 Bearer는 401(재발급하면 이전 토큰이 죽는 토스 동작 흉내). */
let tossValid = '';
/** 지금 유효한 KIS 토큰 — 이것과 다른 Bearer는 401. */
let kisValid = '';
/** 토스 발급 응답의 expires_in(초) — 발급 쪽이 60초를 빼므로 60보다 조금 크면 곧 만료되는 토큰이 된다. */
let tossExpiresIn = 3600;
/** 토스 401 응답을 주기 전의 지연(ms) — 만료 시각을 지나서 401이 오는 상황을 만들 때만 늘린다. */
let tossUnauthorizedDelayMs = 300;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const form = init?.body instanceof URLSearchParams ? init.body : null;
  const parsed = typeof init?.body === 'string' && init.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  calls.push({ host: u.host, path: u.pathname, headers, form, json: parsed });

  if (u.host === 'openapi.tossinvest.com') {
    if (u.pathname === '/oauth2/token') {
      tossValid = `toss-tok-${++tossSeq}`;
      return json({ access_token: tossValid, token_type: 'Bearer', expires_in: tossExpiresIn });
    }
    if (headers.authorization !== `Bearer ${tossValid}`) {
      await sleep(tossUnauthorizedDelayMs); // 두 요청이 모두 401을 받은 뒤에 재발급이 끝나도록 — 겹치는 상황을 만든다
      return json({ error: { code: 'invalid-token' } }, 401);
    }
    return json({ result: [] });
  }
  if (u.host === 'openapi.koreainvestment.com:9443') {
    if (u.pathname === '/oauth2/tokenP') {
      kisValid = `kis-tok-${++kisSeq}`;
      return json({ access_token: kisValid, token_type: 'Bearer', expires_in: 86400 });
    }
    if (headers.authorization !== `Bearer ${kisValid}`) return json({ error_code: 'invalid-token' }, 401);
    return json({ rt_cd: '0', msg_cd: 'KIOK0000', msg1: '정상처리 되었습니다.', output: {} });
  }
  return json({ error: 'no handler' }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

const at = (p: string) => calls.filter((c) => c.path === p);

beforeEach(() => {
  resetStores();
  calls = [];
});

// ── 관리자 자체 ─────────────────────────────────────────────────────────────────
function fakeManager(opts: { persist?: boolean; key?: () => string; delayMs?: number } = {}) {
  let issued = 0;
  const m = createTokenManager({
    broker: 'kb', // 아무 브로커 id — 이 파일에선 KB 클라이언트를 쓰지 않는다
    persist: opts.persist ?? false,
    loadCreds: async () => ({ appKey: opts.key?.() ?? 'app-1' }),
    keyOf: (c) => c.appKey,
    async issue() {
      const n = ++issued;
      await sleep(opts.delayMs ?? 20);
      return { accessToken: `t${n}`, expiresAt: Date.now() + 3600_000 };
    },
  });
  return { m, issuedCount: () => issued };
}

test('credentialKeyHash는 sha256 hex 앞 16자 — 예전(node:crypto) 값과 같고 Promise를 돌려준다', async () => {
  const pending = credentialKeyHash('abc');
  assert.ok(pending instanceof Promise, 'Web Crypto(subtle.digest)는 비동기라 Promise여야 한다');
  assert.equal(await pending, 'ba7816bf8f01cfea');
});

test('관리자: 캐시가 없을 때 동시에 온 요청은 발급 한 번을 공유한다', async () => {
  const { m, issuedCount } = fakeManager();
  const got = await Promise.all([m.getToken(), m.getToken(), m.getToken()]);
  assert.deepEqual(got, ['t1', 't1', 't1']);
  assert.equal(issuedCount(), 1);
});

test('관리자: 같은 토큰으로 동시에 401을 받은 요청들은 재발급을 한 번만 한다(staleToken 비교)', async () => {
  const { m, issuedCount } = fakeManager();
  const t1 = await m.getToken();
  // 셋이 동시에 "t1이 죽었다" — 하나만 발급하고 나머지는 그 결과를 같이 받는다.
  const renewed = await Promise.all([m.getToken(t1), m.getToken(t1), m.getToken(t1)]);
  assert.deepEqual(renewed, ['t2', 't2', 't2']);
  // 재발급이 끝난 뒤 늦게 온 401도(여전히 t1이 죽었다고 보고) 또 발급하지 않는다.
  assert.equal(await m.getToken(t1), 't2');
  assert.equal(issuedCount(), 2);
  // 새 토큰마저 죽었다고 하면 그때는 다시 받는다.
  assert.equal(await m.getToken('t2'), 't3');
});

test('관리자: 앱키가 바뀌면 이전 키의 토큰(메모리·파일)을 쓰지 않는다', async () => {
  let key = 'app-A';
  const { m, issuedCount } = fakeManager({ persist: true, key: () => key });
  assert.equal(await m.getToken(), 't1');
  const stored = readStoredSecret<{ accessToken: string; keyHash: string }>('kb-token.json')!;
  assert.equal(stored.keyHash, await credentialKeyHash('app-A'));
  assert.ok(!JSON.stringify(stored).includes('app-A'), '앱키 원문은 저장하지 않는다');
  key = 'app-B';
  assert.equal(await m.getToken(), 't2');
  assert.equal(issuedCount(), 2);
});

test('관리자: 해시 없는 예전 토큰 파일은 한 번 받아들이고 지금 키 해시를 붙여 다시 쓴다', async () => {
  const { m, issuedCount } = fakeManager({ persist: true });
  writeStoredSecret('kb-token.json', { accessToken: 'legacy', expiresAt: Date.now() + 3600_000 });
  // 메모리는 비어 있고 파일만 있다 — 업그레이드 직후 재시작 상황
  assert.equal(await m.getToken(), 'legacy');
  assert.equal(issuedCount(), 0);
  const stored = readStoredSecret<{ accessToken: string; keyHash: string }>('kb-token.json')!;
  assert.equal(stored.keyHash, await credentialKeyHash('app-1'));
});

test('관리자: 다른 키 해시가 붙은 파일은 쓰지 않는다', async () => {
  const { m, issuedCount } = fakeManager({ persist: true });
  writeStoredSecret('kb-token.json', { accessToken: 'other-key', expiresAt: Date.now() + 3600_000, keyHash: await credentialKeyHash('someone-else') });
  assert.equal(await m.getToken(), 't1');
  assert.equal(issuedCount(), 1);
});

test('관리자: 발급 도중 무효화되면 그 결과를 캐시·파일에 남기지 않는다', async () => {
  const { m, issuedCount } = fakeManager({ persist: true, delayMs: 100 });
  const pending = m.getToken();
  await sleep(20);
  await invalidateBrokerTokens('kb'); // 자격증명 저장/삭제 — 진행 중인 발급은 이전 키로 시작한 것
  assert.equal(await pending, 't1', '기다리던 호출은 결과를 받는다');
  assert.equal(hasStoredSecret('kb-token.json'), false, '파일에 쓰지 않는다');
  assert.equal(await m.getToken(), 't2', '다음 호출은 새로 받는다');
  assert.equal(issuedCount(), 2);
});

// ── 토스: 동시에 401 → 재발급 한 번 ────────────────────────────────────────────
test('토스: 동시에 401을 받은 두 요청은 토큰을 한 번만 다시 받는다(서로의 새 토큰을 죽이지 않는다)', async () => {
  setTestCredentials('toss', { clientId: 'toss-client', clientSecret: 'toss-secret' });
  await tossFetch('/api/v1/accounts', 'ACCOUNT'); // 토큰 하나 받아 둔다
  const firstIssue = at('/oauth2/token').length;
  // 이 프로세스 밖에서 같은 키로 토큰을 받은 상황 — 서버 쪽에서 지금 토큰이 죽었다.
  tossValid = 'issued-elsewhere';
  await Promise.all([tossFetch('/api/v1/holdings', 'ASSET', { accountSeq: 1 }), tossFetch('/api/v1/holdings', 'ASSET', { accountSeq: 1 })]);
  assert.equal(at('/oauth2/token').length - firstIssue, 1, '재발급은 한 번');
  const holdings = at('/api/v1/holdings');
  assert.equal(holdings.length, 4, '두 요청 모두 401 한 번 + 재시도 한 번');
  assert.ok(holdings.slice(2).every((c) => c.headers.authorization === `Bearer ${tossValid}`), '재시도는 둘 다 새 토큰으로');
});

test('토스: Client ID/Secret을 바꾸면 메모리의 이전 토큰을 쓰지 않는다', async () => {
  setTestCredentials('toss', { clientId: 'toss-client', clientSecret: 'toss-secret' });
  await tossFetch('/api/v1/accounts', 'ACCOUNT');
  const before = at('/oauth2/token').length;
  setTestCredentials('toss', { clientId: 'toss-client', clientSecret: 'toss-secret' }); // 같은 값 다시 저장 — 그대로
  await tossFetch('/api/v1/accounts', 'ACCOUNT');
  assert.equal(at('/oauth2/token').length, before, '같은 값이면 재발급하지 않는다');
  setTestCredentials('toss', { clientId: 'toss-client-2', clientSecret: 'toss-secret-2' });
  await tossFetch('/api/v1/accounts', 'ACCOUNT');
  const tokenCalls = at('/oauth2/token');
  assert.equal(tokenCalls.length, before + 1);
  assert.equal(tokenCalls.at(-1)!.form?.get('client_id'), 'toss-client-2');
  assert.equal(at('/api/v1/accounts').at(-1)!.headers.authorization, `Bearer ${tossValid}`);
});

// ── KIS: 자격증명 변경·삭제 → 토큰 파일 정리 ───────────────────────────────────
const KIS_CREDS = { appKey: 'kis-app', appSecret: 'kis-secret-1', accountNumber: '12345678', accountProductCode: '01' };
const kisCall = () => kisGet('/uapi/domestic-stock/v1/quotations/inquire-price', 'FHKST01010100', { FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: '005930' });

test('KIS: 앱시크릿만 바꿔도 이전 토큰(메모리·kis-token.json)을 버리고 새로 받는다, 지우면 파일도 지운다', async () => {
  setTestCredentials('kis', KIS_CREDS);
  await kisCall();
  const first = readStoredSecret<{ accessToken: string }>('kis-token.json')!;
  const issuedBefore = at('/oauth2/tokenP').length;

  setTestCredentials('kis', { ...KIS_CREDS, appSecret: 'kis-secret-2' });
  assert.equal(hasStoredSecret('kis-token.json'), false, '바꾸는 즉시 토큰 파일을 지운다');
  await kisCall();
  assert.equal(at('/oauth2/tokenP').length, issuedBefore + 1, '새로 한 번 받는다');
  assert.equal(at('/oauth2/tokenP').at(-1)!.json?.appsecret, 'kis-secret-2');
  const second = readStoredSecret<{ accessToken: string }>('kis-token.json')!;
  assert.notEqual(second.accessToken, first.accessToken);
  assert.equal(calls.at(-1)!.headers.authorization, `Bearer ${second.accessToken}`);

  clearTestCredentials('kis');
  assert.equal(hasStoredSecret('kis-token.json'), false, '키를 지우면 디스크에 토큰이 남지 않는다');
  await assert.rejects(kisCall, BrokerCredentialsMissingError);
});

test('관리자: 발급은 됐는데 토큰 파일 저장이 실패해도 그 토큰을 돌려준다(경고만) — 실패로 알리면 다시 시도해 발급이 겹친다', async () => {
  const { configureBrokers } = await import('../src/config');
  configureBrokers({
    credentials: { get: async () => null, has: () => false },
    secretStore: () => ({
      read: async () => null,
      write: async () => {
        throw new Error('디스크 가득 참');
      },
      remove: () => {},
    }),
    cacheStore: <T,>(_f: string, initial: T) => ({ read: () => initial, write: () => {} }),
  });
  try {
    const { m, issuedCount } = fakeManager({ persist: true });
    assert.equal(await m.getToken(), 't1');
    assert.equal(await m.getToken(), 't1', '메모리에 둔 토큰을 다시 쓴다');
    assert.equal(issuedCount(), 1);
  } finally {
    useMemoryBrokers();
  }
});

// ── 토큰 무효화 정책(tokenRevocation) ─────────────────────────────────────────────
// 다른 기기·프로세스가 같은 키로 새로 발급한 상황을 tossValid = 'other-device'로 흉내 낸다(서버에서 지금 토큰이 죽는다).
const TOSS_CREDS = { clientId: 'toss-client', clientSecret: 'toss-secret' };
const tossHoldings = () => tossFetch('/api/v1/holdings', 'ASSET', { accountSeq: 1 });
const isRevoked = (e: unknown) => e instanceof BrokerTokenRevokedError && e.broker === 'toss' && e.name === 'BrokerTokenRevokedError';

/** 정책을 넣고 fn을 돌린 뒤 기본 정책으로 되돌리고 토스 상태(밀려남·토큰)를 푼다 — 모듈 상태는 테스트 사이에 남기 때문. */
async function withPolicy(policy: Parameters<typeof useMemoryBrokers>[0], fn: () => Promise<void>): Promise<void> {
  useMemoryBrokers(policy);
  try {
    await fn();
  } finally {
    useMemoryBrokers();
    await invalidateBrokerTokens('toss');
    await invalidateBrokerTokens('kis');
  }
}

test('정책: 기본 정책은 지금처럼 재발급', async () => {
  await withPolicy({}, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    const issued = at('/oauth2/token').length;
    tossValid = 'other-device';
    await tossHoldings();
    assert.equal(at('/oauth2/token').length, issued + 1, '401 뒤 한 번 재발급');
  });
});

test('정책: throw — 만료 전 401은 BrokerTokenRevokedError, 발급하지 않는다', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    assert.equal(at('/oauth2/token').length, 1);
    tossValid = 'other-device';
    await assert.rejects(tossHoldings, (e) => {
      assert.ok(isRevoked(e));
      assert.equal(isBrokerApiError(e), false, 'status·body가 없다');
      assert.equal(
        (e as Error).message,
        '토큰이 다른 곳에서 새로 발급되어 무효화됐습니다(toss). 다시 연결하려면 invalidateBrokerTokens를 부르세요.',
      );
      return true;
    });
    assert.equal(at('/oauth2/token').length, 1, '재발급하지 않는다(다른 기기의 토큰을 죽이지 않게)');
  });
});

test('정책: 밀려난 뒤 호출은 네트워크 없이 같은 오류', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    tossValid = 'other-device';
    await assert.rejects(tossHoldings, isRevoked);
    const before = calls.length;
    await assert.rejects(tossHoldings, isRevoked);
    await assert.rejects(() => tossFetch('/api/v1/accounts', 'ACCOUNT'), isRevoked);
    assert.equal(calls.length, before, '네트워크를 쓰지 않는다');
  });
});

test('정책: 밀려난 동안은 자격증명을 읽지 않는다', async () => {
  let reads = 0;
  const { m } = (() => {
    let issued = 0;
    const m = createTokenManager({
      broker: 'toss', // 정책 조회용 id — 이 관리자는 가짜 발급 함수를 쓴다
      persist: false,
      loadCreds: async () => (reads++, { appKey: 'app-1' }),
      keyOf: (c) => c.appKey,
      issue: async () => ({ accessToken: `r${++issued}`, expiresAt: Date.now() + 3600_000 }),
    });
    return { m };
  })();
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    const t = await m.getToken();
    await assert.rejects(() => m.getToken(t), isRevoked);
    const before = reads;
    await assert.rejects(() => m.getToken(), isRevoked);
    await assert.rejects(() => m.getToken('anything'), isRevoked);
    assert.equal(reads, before, '자격증명을 읽지 않는다');
  });
});

test('정책: 동시 401 — 둘 다 같은 오류, 발급 0회 추가', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    const issued = at('/oauth2/token').length;
    tossValid = 'other-device';
    const results = await Promise.allSettled([tossHoldings(), tossFetch('/api/v1/accounts', 'ACCOUNT')]);
    assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
    for (const r of results) assert.ok(isRevoked((r as PromiseRejectedResult).reason));
    assert.equal(at('/oauth2/token').length, issued, '발급하지 않는다');
  });
});

test('정책: throw여도 만료 뒤 401은 재발급', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    // 만료가 1.5초 뒤인 토큰 — 요청을 보낼 땐 유효하고, 401(가짜 서버가 2초 뒤에 준다)이 올 땐 우리 만료 시각이 지났다(진짜 만료).
    // 여유를 크게 잡아(보내기까지 1.5초, 만료 뒤 0.5초) 느린 CI 러너에서도 순서가 뒤집히지 않게 한다.
    tossExpiresIn = 61.5;
    tossUnauthorizedDelayMs = 2000;
    try {
      await tossFetch('/api/v1/accounts', 'ACCOUNT');
      const issued = at('/oauth2/token').length;
      tossValid = 'other-device';
      await tossHoldings();
      assert.equal(at('/oauth2/token').length, issued + 1, '재발급해 성공');
      assert.equal(at('/api/v1/holdings').length, 2, '401 한 번 + 재시도 한 번');
    } finally {
      tossExpiresIn = 3600;
      tossUnauthorizedDelayMs = 300;
    }
  });
});

test('정책: invalidateBrokerTokens가 밀려남을 푼다(다시 연결)', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('toss', TOSS_CREDS);
    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    tossValid = 'other-device';
    await assert.rejects(tossHoldings, isRevoked);
    const issued = at('/oauth2/token').length;
    await invalidateBrokerTokens('toss');
    await tossHoldings();
    assert.equal(at('/oauth2/token').length, issued + 1, '새로 한 번 받는다');
    assert.equal(at('/api/v1/holdings').at(-1)!.headers.authorization, `Bearer ${tossValid}`);
  });
});

test('정책: 증권사별 — toss만 throw면 KIS 401은 지금처럼 재발급', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    setTestCredentials('kis', KIS_CREDS);
    await kisCall();
    const issued = at('/oauth2/tokenP').length;
    kisValid = 'other-device';
    await kisCall();
    assert.equal(at('/oauth2/tokenP').length, issued + 1, 'KIS는 재발급');
    assert.equal(calls.at(-1)!.headers.authorization, `Bearer ${kisValid}`);
  });
});

test('관리자: 자격증명을 읽은 뒤·발급 전에 무효화되면 이전 키로 발급하지 않고 새 키로 다시 읽는다', async () => {
  let key = 'app-old';
  let release: () => void = () => {};
  let gate: Promise<void> | null = new Promise<void>((r) => (release = r));
  const issuedWith: string[] = [];
  const m = createTokenManager({
    broker: 'kb',
    persist: true,
    loadCreds: async () => {
      const k = key; // 읽는 시점의 키
      if (gate) {
        const g = gate;
        gate = null;
        await g; // 읽은 뒤 발급 전에 멈춘다
      }
      return { appKey: k };
    },
    keyOf: (c) => c.appKey,
    issue: async (c) => (issuedWith.push(c.appKey), { accessToken: `tok-${c.appKey}`, expiresAt: Date.now() + 3600_000 }),
  });
  const pending = m.getToken();
  await sleep(10);
  key = 'app-new';
  await invalidateBrokerTokens('kb'); // 자격증명 저장 — 기다리던 호출은 이전 키를 읽어 둔 상태
  release();
  assert.equal(await pending, 'tok-app-new', '새 키로 다시 읽어 받는다');
  assert.deepEqual(issuedWith, ['app-new'], '이전 키로는 발급하지 않는다');
  assert.equal(await m.getToken(), 'tok-app-new');
  assert.equal(readStoredSecret<{ accessToken: string }>('kb-token.json')?.accessToken, 'tok-app-new');
});

// ── hasUsableTossToken — 발급하지 않고 확인만 ─────────────────────────────────────────────
test('hasUsableTossToken: 토큰이 있고 만료 전일 때만 true — 발급도 네트워크도 하지 않는다', async () => {
  await withPolicy({ tokenRevocation: { toss: 'throw' } }, async () => {
    assert.equal(await hasUsableTossToken(), false, '자격증명이 없다');
    setTestCredentials('toss', TOSS_CREDS);
    assert.equal(await hasUsableTossToken(), false, '아직 받은 토큰이 없다');
    assert.equal(calls.length, 0);

    await tossFetch('/api/v1/accounts', 'ACCOUNT');
    const before = calls.length;
    assert.equal(await hasUsableTossToken(), true);
    assert.equal(await hasUsableTossToken({ minRemainingMs: 2 * 3600_000 }), false, '남은 시간이 모자라다');
    assert.equal(calls.length, before);

    tossValid = 'other-device';
    await assert.rejects(tossHoldings, isRevoked);
    assert.equal(await hasUsableTossToken(), false, '밀려났다');
    await invalidateBrokerTokens('toss');
    assert.equal(await hasUsableTossToken(), false, '무효화했다');
    assert.equal(at('/oauth2/token').length, 1);
  });
});

test('관리자: hasCachedToken은 무효화 없이 키만 바뀌어도 이전 키의 토큰을 쓸 만하다고 하지 않는다', async () => {
  let key = 'app-1';
  const { m, issuedCount } = fakeManager({ key: () => key });
  await m.getToken();
  assert.equal(await m.hasCachedToken(), true);
  key = 'app-2';
  assert.equal(await m.hasCachedToken(), false);
  assert.equal(issuedCount(), 1);
});
