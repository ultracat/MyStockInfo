import './setup';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { matchRoute, parseQuery, type CoreReply } from '../src/core/http';
import { platform, SecureStorageUnavailableError, setPlatform, type Platform } from '../src/core/platform';
import { createMemoryPlatform } from '../src/core/memoryPlatform';
import { marketSettingsRoutes, parseCloseMonths } from '../src/core/routes/marketSettings';

// 모바일 5단계 Task 7 — 시장 정보·설정 라우트를 Express 없이(matchRoute + 핸들러) 메모리 Platform + 가짜 토스 fetch로 부른다.
// 응답 모양은 phase1Routes.test.ts(데스크톱 특성 테스트)와 같아야 한다. 계좌·금액은 가짜 값.

const ACCOUNT = '123-45-678901';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fxCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname === '/api/v1/exchange-rate') {
    fxCalls++;
    return json({ result: { baseCurrency: 'USD', quoteCurrency: 'KRW', rate: '1380.5', midRate: '1379.5', validFrom: '2026-01-02T00:00:00+09:00' } });
  }
  return json({ error: `no handler ${u.pathname}` }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

const realConsoleError = console.error;
console.error = () => {};

/** 자격증명 저장이 `err`로 실패하는 메모리 Platform. */
function failingSavePlatform(err: Error): Platform {
  const p = createMemoryPlatform();
  return { ...p, credentials: { ...p.credentials, set: async () => { throw err; } } };
}

const desktop = platform();
beforeEach(async () => {
  setPlatform(createMemoryPlatform());
  await invalidateBrokerTokens('toss');
});
after(() => {
  setPlatform(desktop);
  console.error = realConsoleError;
});

/** '/api' 아래 경로(쿼리 포함)를 표에서 찾아 부른다 — 모바일 라우터가 할 일과 같다. 쿼리는 문자열만(반복 키는 undefined). */
async function call(method: string, url: string, body: unknown = {}): Promise<CoreReply> {
  const m = matchRoute(marketSettingsRoutes, method, url);
  assert.ok(m, `${method} ${url} 일치하는 코어 라우트가 있어야 한다`);
  return m.route.handler({ params: m.params, query: parseQuery(url.includes('?') ? url.slice(url.indexOf('?')) : ''), body });
}

test('parseCloseMonths: all → 600, 1~600으로 자르기, 없음·숫자 아님·0 → 12', () => {
  assert.equal(parseCloseMonths('all'), 600);
  assert.equal(parseCloseMonths('3'), 3);
  assert.equal(parseCloseMonths('601'), 600);
  assert.equal(parseCloseMonths('-5'), 1);
  assert.equal(parseCloseMonths('0'), 12);
  assert.equal(parseCloseMonths('abc'), 12);
  assert.equal(parseCloseMonths(''), 12);
  assert.equal(parseCloseMonths(undefined), 12);
  assert.equal(parseCloseMonths('ALL'), 12);
});

test('GET /market-info/exchange-rate/usd-krw: 토스 키 없으면 {rate:null}, 있으면 가짜 토스 환율 — refresh=true만 새로 받는다', async () => {
  assert.deepEqual(await call('GET', '/market-info/exchange-rate/usd-krw'), { status: 200, json: { rate: null } });

  setPlatform(createMemoryPlatform({ credentials: { toss: { clientId: 'fake-id', clientSecret: 'fake-secret' } } }));
  const before = fxCalls;
  assert.deepEqual(await call('GET', '/market-info/exchange-rate/usd-krw?refresh=true'), {
    status: 200,
    json: { baseCurrency: 'USD', quoteCurrency: 'KRW', rate: 1380.5, midRate: 1379.5, asOf: '2026-01-02T00:00:00+09:00', source: 'toss' },
  });
  assert.equal(fxCalls, before + 1);
  // '1'은 새로 받으라는 뜻이 아니다(예전 Express와 같이 'true'만) — 30초 캐시에서.
  assert.equal((await call('GET', '/market-info/exchange-rate/usd-krw?refresh=1')).status, 200);
  assert.equal(fxCalls, before + 1);
  await call('GET', '/market-info/exchange-rate/usd-krw?refresh=true');
  assert.equal(fxCalls, before + 2);
});

test('시장 정보: 키 없으면 빈 값, 목록 쿼리는 공백 제거·중복 제거(반복 키는 빈 목록)', async () => {
  assert.deepEqual(await call('GET', '/market-info/exchange-rate/monthly-avg?months=2025-01,2025-02,2025-01'), {
    status: 200,
    json: { '2025-01': null, '2025-02': null },
  });
  assert.deepEqual(await call('GET', '/market-info/exchange-rate/monthly-avg'), { status: 200, json: {} });
  assert.deepEqual(await call('GET', '/market-info/monthly-close-prices?symbols=AAA,%20BBB,AAA&months=all'), { status: 200, json: { AAA: [], BBB: [] } });
  assert.deepEqual(await call('GET', '/market-info/monthly-close-prices?symbols=AAA&symbols=BBB'), { status: 200, json: {} });
  assert.deepEqual(await call('GET', '/market-info/market-status'), { status: 200, json: { kr: null, us: null } });
});

test('POST /settings/credentials/toss: Express 없이 저장(값 공백 제거) → 상태 true, 삭제 → false', async () => {
  assert.deepEqual(await call('POST', '/settings/credentials/toss', { fields: { clientId: ' fake-id ', clientSecret: 'fake-secret' } }), { status: 204 });
  assert.deepEqual(await platform().credentials.get('toss'), { clientId: 'fake-id', clientSecret: 'fake-secret' });
  assert.deepEqual(await call('GET', '/settings/credentials'), {
    status: 200,
    json: { toss: true, kis: false, nh: false, kiwoom: false, ls: false, db: false, kb: false, samsung: false, mirae: false },
  });

  assert.deepEqual(await call('POST', '/settings/credentials/kb', { fields: { appKey: 'k', appSecret: 's', accountId: ACCOUNT } }), { status: 204 });
  assert.deepEqual(await call('GET', '/settings/credential-info'), { status: 200, json: { kb: { accountId: ACCOUNT } } });

  assert.deepEqual(await call('DELETE', '/settings/credentials/toss'), { status: 204 });
  assert.equal(((await call('GET', '/settings/credentials')).json as Record<string, boolean>).toss, false);
  assert.deepEqual(await call('DELETE', '/settings/credentials/samsung'), { status: 204 });
});

test('자격증명 저장 오류: 400 문구 그대로, 본문 없음·null, 안전한 암호화 없음 409, 그 밖 오류는 던진다', async () => {
  assert.deepEqual(await call('POST', '/settings/credentials/nope', { fields: {} }), { status: 400, json: { error: '지원하지 않는 증권사입니다: nope' } });
  assert.deepEqual(await call('POST', '/settings/credentials/samsung', { fields: {} }), { status: 400, json: { error: 'samsung는 아직 지원되지 않습니다.' } });
  assert.deepEqual(await call('POST', '/settings/credentials/toss', { fields: { clientId: 'x' } }), { status: 400, json: { error: '다음 항목이 필요합니다: Client Secret' } });
  for (const body of [{}, null, undefined, { fields: null }, { fields: 'x' }]) {
    assert.deepEqual(await call('POST', '/settings/credentials/toss', body), { status: 400, json: { error: '다음 항목이 필요합니다: Client ID, Client Secret' } });
  }
  assert.deepEqual(await call('DELETE', '/settings/credentials/nope'), { status: 400, json: { error: '지원하지 않는 증권사입니다: nope' } });

  const fields = { fields: { clientId: 'a', clientSecret: 'b' } };
  setPlatform(failingSavePlatform(new SecureStorageUnavailableError('키체인 없음(가짜)')));
  assert.deepEqual(await call('POST', '/settings/credentials/toss', fields), { status: 409, json: { error: '키체인 없음(가짜)' } });
  setPlatform(failingSavePlatform(new Error('디스크 오류(가짜)')));
  await assert.rejects(call('POST', '/settings/credentials/toss', fields), /디스크 오류\(가짜\)/);
});

test('설정 환율: GET 기본 null, POST 양수·null만, 필드 목록은 CSV 전용 증권사도 빈 목록으로', async () => {
  assert.deepEqual(await call('GET', '/settings/fx-rate'), { status: 200, json: { usdKrwRate: null } });
  assert.deepEqual(await call('POST', '/settings/fx-rate', { usdKrwRate: 1400 }), { status: 200, json: { usdKrwRate: 1400 } });
  assert.deepEqual(await call('GET', '/settings/fx-rate'), { status: 200, json: { usdKrwRate: 1400 } });
  assert.deepEqual(await call('POST', '/settings/fx-rate', { usdKrwRate: null }), { status: 200, json: { usdKrwRate: null } });
  for (const body of [{ usdKrwRate: -1 }, { usdKrwRate: '1400' }, {}, null]) {
    assert.deepEqual(await call('POST', '/settings/fx-rate', body), { status: 400, json: { error: 'usdKrwRate는 양수 또는 null이어야 합니다.' } });
  }
  const fields = (await call('GET', '/settings/credential-fields')).json as Record<string, unknown[]>;
  assert.deepEqual(fields.samsung, []);
  assert.deepEqual(fields.mirae, []);
  assert.ok(fields.toss.length > 0);
});
