import { DATA_DIR, resetDataDir } from './setup';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { setCredentialFields } from '../src/credentials';
import { platform } from '../src/core/platform';
import { request } from './helpers/appRequest';

// 모바일 5단계(백엔드 코어 분리) 전에 1단계 화면이 부르는 라우트의 **지금 응답**(상태 코드·JSON 본문 전체)을 고정한다 —
// 라우트를 프레임워크 없는 코어로 옮긴 뒤에도 데스크톱 응답이 한 글자도 달라지지 않았는지 보는 그물이다.
// 계좌·종목·금액은 모두 가짜 값. 값이 매번 달라지는 곳(시각 등)은 안정적인 부분만 단언하고 그 자리에 적는다.

const ACCOUNT = '123-45-678901';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const price = (krw: string) => ({ krw, usd: null });

// 앱 서버(127.0.0.1)는 진짜 fetch로, 토스(그 밖)는 가짜 응답으로 — 바깥으로는 나가지 않는다.
let tossHoldings: () => Response = () => json({ error: 'no handler' }, 404);
let tossExtra: Record<string, () => Response> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  const extra = tossExtra[u.pathname];
  if (extra) return extra();
  if (u.pathname === '/api/v1/accounts') return json({ result: [{ accountSeq: 1, accountNo: ACCOUNT, accountType: 'GENERAL' }] });
  if (u.pathname === '/api/v1/holdings') return tossHoldings();
  if (u.pathname === '/api/v1/buying-power') return json({ result: { cashBuyingPower: '1000', currency: u.searchParams.get('currency') } });
  return json({ error: `no handler ${u.pathname}` }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

// 실패 경로를 일부러 타므로 서버 쪽 오류 로그는 조용히 한다.
const realConsoleError = console.error;
console.error = () => {};
after(() => {
  console.error = realConsoleError;
});

const seed = (name: string, value: unknown) => fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(value));

const HOLDING = {
  broker: 'kb', accountId: ACCOUNT, symbol: '000001', name: '가짜전자', market: 'KR', currency: 'KRW', quantity: 3, lastPrice: 120,
  averagePurchasePrice: 100, purchaseAmount: 300, marketValue: 360, profitLossAmount: 60, profitLossRate: 20,
  commission: null, tax: null, memo: null, updatedAt: '2026-01-02T00:00:00.000Z',
};
const HOLDING_OTHER = { ...HOLDING, broker: 'samsung', accountId: '987-65-432109', symbol: 'FAKE', name: '가짜US', market: 'US', currency: 'USD' };
const TRADE = {
  broker: 'kb', accountId: ACCOUNT, id: 't1', symbol: '000001', name: '가짜전자', side: 'BUY', quantity: 3, price: 100, amount: 300,
  currency: 'KRW', commission: null, tax: null, executedAt: '2026-01-02',
};
const TRADE_OTHER = { ...TRADE, broker: 'samsung', accountId: '987-65-432109', id: 't2', symbol: 'FAKE' };
const DIVIDEND = {
  id: 'd1', broker: 'kb', accountId: ACCOUNT, symbol: '000001', name: '가짜전자', currency: 'KRW', amount: 500, paidDate: '2026-03-31', memo: null, tax: 77,
};
const LABEL = { broker: 'kb', accountId: ACCOUNT, label: '가짜 계좌', accountNumber: ACCOUNT };
const LABEL_OTHER = { broker: 'samsung', accountId: '987-65-432109', label: '다른 계좌' };
const LINK = { symbol: 'FAKE', url: 'https://example.invalid/fake', updatedAt: '2026-01-02T00:00:00.000Z' };
const SNAPSHOTS = [
  { date: '2026-01-03', totalMarketValueKrw: 2000, totalPurchaseAmountKrw: 1500, totalProfitLossKrw: 500 },
  { date: '2026-01-02', totalMarketValueKrw: 1000, totalPurchaseAmountKrw: 900, totalProfitLossKrw: 100 },
];

beforeEach(() => {
  resetDataDir();
  tossHoldings = () => json({ error: 'no handler' }, 404);
  tossExtra = {};
});

// ---- 로컬 저장소를 읽는 GET들

test('저장소 GET: 비어 있으면 빈 목록·기본값', async () => {
  const get = async (p: string) => request('GET', p);
  assert.deepEqual(await get('/api/holdings-store'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/trades-store'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/dividends'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/account-labels'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/stock-links'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/portfolio-snapshots'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/cash-balances'), { status: 200, body: [] });
  assert.deepEqual(await get('/api/dividends/upcoming'), { status: 200, body: { items: [], available: false, builtAt: null, refreshing: false } });
  assert.deepEqual(await get('/api/planner'), {
    status: 200,
    body: {
      dividendGoalMonthlyKrw: null,
      taxLimits: { isaGeneral: 2000000, isaSeomin: 4000000, isaAnnualContribution: 20000000, isaTotalContribution: 100000000, productiveAnnualContribution: 20000000, productiveTotalContribution: 200000000, pensionSavings: 6000000, pensionTotal: 9000000 },
      taxAccounts: [],
      highDividendMarks: [],
      otherTaxBaseKrw: {},
      targets: [],
      alerts: { targetPrice: true, dividendReceived: true, warnings: true, weeklySummary: true, dividendRecordDate: true, dividendChange: true, disclosures: true, hideDetails: false },
      watchTargets: [],
      simulation: null,
      savingsPlans: [],
      manualAssets: [],
      checkLimits: { top1: 20, top3: 50, top5: 70, sector: 40, currency: 80, broker: 80, cash: 5, lookThrough: 25, warning: 0, unclassified: 20 },
    },
  });
});

test('저장소 GET: 심은 값이 그대로 나오고 broker·accountId 쿼리로 걸러진다', async () => {
  seed('holdings.json', [HOLDING, HOLDING_OTHER]);
  seed('trades.json', [TRADE, TRADE_OTHER]);
  seed('dividends.json', [DIVIDEND]);
  seed('accountLabels.json', [LABEL, LABEL_OTHER]);
  seed('stock-links.json', [LINK]);
  seed('portfolio-snapshots.json', SNAPSHOTS);
  seed('planner.json', { dividendGoalMonthlyKrw: 100000, targets: [{ symbol: 'FAKE', weight: 10 }] });

  assert.deepEqual((await request('GET', '/api/holdings-store')).body, [HOLDING, HOLDING_OTHER]);
  assert.deepEqual((await request('GET', '/api/holdings-store?broker=kb')).body, [HOLDING]);
  assert.deepEqual((await request('GET', `/api/holdings-store?accountId=${ACCOUNT}`)).body, [HOLDING]);
  assert.deepEqual((await request('GET', `/api/holdings-store?broker=samsung&accountId=${ACCOUNT}`)).body, []);
  // 배열로 오는 쿼리(?broker=a&broker=b)는 문자열이 아니라서 걸러지지 않는다 — 지금 동작 그대로
  assert.deepEqual((await request('GET', '/api/holdings-store?broker=kb&broker=samsung')).body, [HOLDING, HOLDING_OTHER]);

  assert.deepEqual((await request('GET', '/api/trades-store')).body, [TRADE, TRADE_OTHER]);
  assert.deepEqual((await request('GET', '/api/trades-store?broker=samsung')).body, [TRADE_OTHER]);
  assert.deepEqual((await request('GET', `/api/trades-store?accountId=${ACCOUNT}`)).body, [TRADE]);

  assert.deepEqual(await request('GET', '/api/dividends'), { status: 200, body: [DIVIDEND] });
  assert.deepEqual((await request('GET', '/api/account-labels')).body, [LABEL, LABEL_OTHER]);
  assert.deepEqual((await request('GET', '/api/account-labels?broker=samsung')).body, [LABEL_OTHER]);
  assert.deepEqual(await request('GET', '/api/stock-links'), { status: 200, body: [LINK] });
  assert.deepEqual(await request('GET', '/api/portfolio-snapshots'), { status: 200, body: [SNAPSHOTS[1], SNAPSHOTS[0]] }, '날짜 오름차순');

  const planner = (await request('GET', '/api/planner')).body as Record<string, unknown>;
  assert.equal(planner.dividendGoalMonthlyKrw, 100000);
  assert.deepEqual(planner.targets, [{ symbol: 'FAKE', weight: 10 }]);
  assert.deepEqual(planner.simulation, null);
});

// ---- 계좌·보유 (토스 가짜 서버)

test('GET /api/accounts: 브로커 목록 — 키 없는 API 브로커는 configured:false, CSV 전용은 true', async () => {
  const r = await request('GET', '/api/accounts');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, [
    { id: 'toss', displayName: '토스증권', configured: false },
    { id: 'kis', displayName: '한국투자증권', configured: false },
    { id: 'nh', displayName: 'NH투자증권', configured: false },
    { id: 'kiwoom', displayName: '키움증권', configured: false },
    { id: 'ls', displayName: 'LS증권', configured: false },
    { id: 'db', displayName: 'DB증권', configured: false },
    { id: 'kb', displayName: 'KB증권', configured: true },
    { id: 'samsung', displayName: '삼성증권', configured: true },
    { id: 'mirae', displayName: '미래에셋증권', configured: true },
  ]);
});

test('GET /api/accounts/:broker·/api/holdings/:broker/:accountId: 키 없으면 409, 모르는 증권사는 500', async () => {
  assert.deepEqual(await request('GET', '/api/accounts/toss'), { status: 409, body: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('GET', '/api/holdings/kis/1'), { status: 409, body: { error: '한국투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('GET', '/api/holdings/nope/1'), { status: 500, body: { error: '지원하지 않는 증권사입니다: nope' } });
  // 500 문구에도 긴 숫자열 가리기가 걸린다
  assert.deepEqual(await request('GET', '/api/accounts/1234567890123'), { status: 500, body: { error: '지원하지 않는 증권사입니다: #############' } });
});

test('토스 키가 있으면: 계좌 목록·보유 조회 성공', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossHoldings = () =>
    json({
      result: {
        totalPurchaseAmount: price('300'),
        marketValue: { amount: price('360'), amountAfterCost: price('359') },
        profitLoss: { amount: price('60'), amountAfterCost: price('59'), rate: '0.2', rateAfterCost: '0.19' },
        dailyProfitLoss: { amount: price('5'), rate: '0.01' },
        items: [],
      },
    });

  assert.deepEqual(await request('GET', '/api/accounts/toss?refresh=true'), {
    status: 200,
    body: [{ id: '1', accountNumber: ACCOUNT, accountType: 'GENERAL' }],
  });
  // refresh는 정확히 'true'일 때만 — '1'은 캐시를 쓰는 일반 조회와 같다(응답은 같다)
  assert.deepEqual(await request('GET', '/api/accounts/toss?refresh=1'), {
    status: 200,
    body: [{ id: '1', accountNumber: ACCOUNT, accountType: 'GENERAL' }],
  });
  const holdings = await request('GET', '/api/holdings/toss/1?refresh=true');
  assert.equal(holdings.status, 200);
  assert.deepEqual(holdings.body, {
    broker: 'toss',
    accountId: '1',
    totalPurchaseAmountKrw: 300,
    totalPurchaseAmountUsd: null,
    totalMarketValueKrw: 359,
    totalMarketValueUsd: null,
    totalProfitLossKrw: 59,
    totalProfitLossUsd: null,
    profitLossRate: 0.19,
    cashBalanceKrw: 1000,
    cashBalanceUsd: 1000,
    positions: [],
  });
});

test('증권사 500 응답 → 502, 본문의 긴 숫자열은 가려진다', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossHoldings = () => json({ error: 'boom 12345678901' }, 500);
  assert.deepEqual(await request('GET', '/api/holdings/toss/1?refresh=true'), {
    status: 502,
    body: { error: '토스증권 API 호출 실패: /api/v1/holdings', detail: '{"error":"boom ###########"}' },
  });
});

test('다시 연결: 204, API 연동이 없는 증권사는 400', async () => {
  await invalidateBrokerTokens('toss');
  assert.deepEqual(await request('POST', '/api/accounts/toss/reconnect'), { status: 204, body: null });
  assert.deepEqual(await request('POST', '/api/accounts/samsung/reconnect'), { status: 400, body: { error: 'API 연동이 없는 증권사입니다: samsung' } });
});

// ---- 시장 정보

test('시장 정보: 키가 없거나 가짜 서버가 실패하면 빈 값으로 응답한다', async () => {
  assert.deepEqual(await request('GET', '/api/market-info/exchange-rate/usd-krw'), { status: 200, body: { rate: null } });
  assert.deepEqual(await request('GET', '/api/market-info/exchange-rate/monthly-avg?months=2025-01,2025-02,2025-01'), {
    status: 200,
    body: { '2025-01': null, '2025-02': null },
  });
  assert.deepEqual(await request('GET', '/api/market-info/exchange-rate/monthly-avg'), { status: 200, body: {} });
  assert.deepEqual(await request('GET', '/api/market-info/monthly-close-prices?symbols=AAA'), { status: 200, body: { AAA: [] } });
  assert.deepEqual(await request('GET', '/api/market-info/monthly-close-prices'), { status: 200, body: {} });
  assert.deepEqual(await request('GET', '/api/market-info/market-status'), { status: 200, body: { kr: null, us: null } });
});

test('시장 정보(토스 키 있음): 환율·장 상태는 가짜 서버 응답에서, 종가 조회 실패는 종목별 빈 배열', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossExtra['/api/v1/exchange-rate'] = () => json({ result: { baseCurrency: 'USD', quoteCurrency: 'KRW', rate: '1380.5', midRate: '1379.5', validFrom: '2026-01-02T00:00:00+09:00' } });
  tossExtra['/api/v1/market-calendar/KR'] = () => json({ result: { nextBusinessDay: { date: '2026-01-05' } } });
  tossExtra['/api/v1/market-calendar/US'] = () => json({ error: 'down' }, 500);

  const fx = await request('GET', '/api/market-info/exchange-rate/usd-krw?refresh=true');
  assert.equal(fx.status, 200);
  assert.deepEqual(fx.body, { baseCurrency: 'USD', quoteCurrency: 'KRW', rate: 1380.5, midRate: 1379.5, asOf: '2026-01-02T00:00:00+09:00', source: 'toss' });

  // 오늘 세션이 비어 있으면 휴장 + 닫힘 — 시각에 따라 달라지는 값이 없다. 미국은 달력 조회 실패 → null.
  assert.deepEqual(await request('GET', '/api/market-info/market-status'), {
    status: 200,
    body: { kr: { session: 'closed', holidayToday: true, nextBusinessDay: '2026-01-05' }, us: null },
  });
  assert.deepEqual(await request('GET', '/api/market-info/monthly-close-prices?symbols=AAA,%20BBB,AAA&months=3'), { status: 200, body: { AAA: [], BBB: [] } });
});

// ---- 설정

test('설정: 환율·자격증명 상태·정보·필드', async () => {
  assert.deepEqual(await request('GET', '/api/settings/fx-rate'), { status: 200, body: { usdKrwRate: null } });
  assert.deepEqual(await request('POST', '/api/settings/fx-rate', { usdKrwRate: 1400 }), { status: 200, body: { usdKrwRate: 1400 } });
  assert.deepEqual(await request('GET', '/api/settings/fx-rate'), { status: 200, body: { usdKrwRate: 1400 } });
  assert.deepEqual(await request('POST', '/api/settings/fx-rate', { usdKrwRate: -1 }), { status: 400, body: { error: 'usdKrwRate는 양수 또는 null이어야 합니다.' } });

  const status = await request('GET', '/api/settings/credentials');
  assert.deepEqual(status.body, { toss: false, kis: false, nh: false, kiwoom: false, ls: false, db: false, kb: false, samsung: false, mirae: false });
  assert.deepEqual(await request('GET', '/api/settings/credential-info'), { status: 200, body: {} });

  const fields = (await request('GET', '/api/settings/credential-fields')).body as Record<string, Array<{ key: string; label: string; secret: boolean; kind?: string }>>;
  assert.deepEqual(fields.toss, [
    { key: 'clientId', label: 'Client ID', secret: false },
    { key: 'clientSecret', label: 'Client Secret', secret: true },
  ]);
  assert.deepEqual(fields.samsung, []);
  assert.deepEqual(fields.mirae, []);
  assert.deepEqual(fields.kb.map((f) => f.key), ['appKey', 'appSecret', 'accountId']);
});

test('설정: 자격증명 저장(204)·상태·계좌 정보·삭제(204)와 오류 응답', async () => {
  assert.deepEqual(await request('POST', '/api/settings/credentials/toss', { fields: { clientId: ' fake-id ', clientSecret: 'fake-secret' } }), { status: 204, body: null });
  assert.equal(((await request('GET', '/api/settings/credentials')).body as Record<string, boolean>).toss, true);

  // 계좌 정보(kind: 'account')만 돌려준다 — 비밀·키는 나오지 않는다
  assert.equal((await request('POST', '/api/settings/credentials/kb', { fields: { appKey: 'k', appSecret: 's', accountId: ACCOUNT } })).status, 204);
  assert.deepEqual(await request('GET', '/api/settings/credential-info'), { status: 200, body: { kb: { accountId: ACCOUNT } } });

  assert.deepEqual(await request('DELETE', '/api/settings/credentials/toss'), { status: 204, body: null });
  assert.equal(((await request('GET', '/api/settings/credentials')).body as Record<string, boolean>).toss, false);

  assert.deepEqual(await request('POST', '/api/settings/credentials/nope', { fields: {} }), { status: 400, body: { error: '지원하지 않는 증권사입니다: nope' } });
  assert.deepEqual(await request('POST', '/api/settings/credentials/samsung', { fields: {} }), { status: 400, body: { error: 'samsung는 아직 지원되지 않습니다.' } });
  assert.deepEqual(await request('POST', '/api/settings/credentials/toss', { fields: { clientId: 'x' } }), { status: 400, body: { error: '다음 항목이 필요합니다: Client Secret' } });
  assert.deepEqual(await request('POST', '/api/settings/credentials/toss'), { status: 400, body: { error: '다음 항목이 필요합니다: Client ID, Client Secret' } });
  assert.deepEqual(await request('DELETE', '/api/settings/credentials/nope'), { status: 400, body: { error: '지원하지 않는 증권사입니다: nope' } });
});

// ---- 리포트·동기화 (키 없음)

test('키가 없을 때: 토스 입출금·KIS ETF 구성·KB 동기화는 409', async () => {
  assert.deepEqual(await request('GET', '/api/toss/cash-flows'), { status: 409, body: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('GET', '/api/nh/cash-flows'), { status: 409, body: { error: 'NH투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('GET', '/api/kiwoom/cash-flows'), { status: 409, body: { error: '키움증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('GET', '/api/kis/etf-lookthrough?symbols=000001'), { status: 409, body: { error: '한국투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await request('POST', '/api/kb/sync-holdings', {}), { status: 409, body: { error: 'KB증권 API 키가 설정되지 않았습니다.' } });
});

test('토스 키가 있어도 서버가 실패하면 입출금은 502', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossExtra['/api/v1/transactions'] = () => json({ error: 'down' }, 500);
  const r = await request('GET', '/api/toss/cash-flows?refresh=true');
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, {
    error: '토스증권 API 호출 실패: /api/v1/transactions?transactionTypes=DEPOSIT%2CWITHDRAWAL%2CSECURITIES_TRANSFER_IN%2CSECURITIES_TRANSFER_OUT&limit=100',
    detail: '{"error":"down"}',
  });
});

test('인증 토큰이 없으면 401', async () => {
  const server = (await import('../src/server')).createApp({ apiToken: 'right' }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as import('node:net').AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/planner`, { headers: { Authorization: 'Bearer wrong' } });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: '인증 토큰이 없거나 올바르지 않습니다. 앱을 다시 실행해주세요.' });
  } finally {
    server.close();
  }
});

test('KB 동기화: 키는 있고 계좌번호가 없으면 400(바깥 호출 전에 끝난다)', async () => {
  await setCredentialFields('kb', { appKey: 'fake-key', appSecret: 'fake-secret' });
  assert.deepEqual(await request('POST', '/api/kb/sync-holdings', {}), {
    status: 400,
    body: { error: 'accountId가 필요합니다 — 설정 화면의 KB증권 자격증명에 계좌번호를 입력하거나 요청에 accountId를 실어 보내주세요.' },
  });
});

test('라우트가 던진 오류는 전역 처리기가 500 JSON으로 — 손상된 저장 파일', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '{ not json');
  const r = await request('GET', '/api/holdings-store');
  // 격리 파일 이름의 시각은 긴 숫자열이라 응답에서는 #으로 가려진다 — 그래서 본문 전체를 그대로 고정할 수 있다.
  assert.deepEqual(r, {
    status: 500,
    body: {
      error:
        '데이터 파일 holdings.json이(가) 손상되어 읽을 수 없습니다. 손상된 파일은 데이터 폴더에 holdings.json.corrupt-########T#########Z(으)로 옮겨 두었습니다. 설정 → 데이터 백업/복원에서 백업(자동 백업 포함)으로 복원해 주세요 — 복원 전까지는 빈 데이터로 덮어쓰지 않도록 이 데이터의 읽기·쓰기를 멈춥니다. 백업 없이 비어 있는 상태로 다시 시작하려면 데이터 폴더의 holdings.json.corrupt-########T#########Z 파일을 다른 곳으로 옮기세요.',
    },
  });
});

// ---- 보유 조회의 로컬 저장소 write-through (core/routes/brokers.ts) / KB 동기화 성공

const tossItem = (symbol: string, name: string, quantity: string) => ({
  symbol,
  name,
  marketCountry: 'KR',
  currency: 'KRW',
  quantity,
  lastPrice: '120',
  averagePurchasePrice: '100',
  marketValue: { purchaseAmount: '300', amount: '360', amountAfterCost: '359' },
  profitLoss: { amount: '60', amountAfterCost: '59', rate: '0.2', rateAfterCost: '0.19' },
  dailyProfitLoss: { amount: '5', rate: '0.01' },
  cost: { commission: '1', tax: null },
});
const tossOverview = (items: unknown[]) =>
  json({
    result: {
      totalPurchaseAmount: price('300'),
      marketValue: { amount: price('360'), amountAfterCost: price('359') },
      profitLoss: { amount: price('60'), amountAfterCost: price('59'), rate: '0.2', rateAfterCost: '0.19' },
      dailyProfitLoss: { amount: price('5'), rate: '0.01' },
      items,
    },
  });
const storedRow = (symbol: string, name: string, quantity: number) => ({
  broker: 'toss', accountId: '1', symbol, name, market: 'KR', currency: 'KRW', quantity, lastPrice: 120, averagePurchasePrice: 100,
  purchaseAmount: 300, marketValue: 359, profitLossAmount: 59, profitLossRate: 0.19, commission: 1, tax: null, memo: null,
});
/** 저장 행의 updatedAt은 호출 시각이라 값은 보지 않고 ISO 문자열인지만 확인한 뒤 뺀다. */
async function storedHoldings(query: string): Promise<unknown[]> {
  const rows = (await request('GET', `/api/holdings-store${query}`)).body as Array<Record<string, unknown>>;
  return rows.map(({ updatedAt, ...rest }) => {
    assert.match(String(updatedAt), /^\d{4}-\d{2}-\d{2}T/);
    return rest;
  });
}

test('토스 보유 조회 성공 → 같은 계좌 행이 로컬 저장소에 쓰이고, 다시 조회하면 통째로 교체된다', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossHoldings = () => tossOverview([tossItem('000001', '가짜전자', '3'), tossItem('000002', '가짜하이', '1')]);
  const first = await request('GET', '/api/holdings/toss/1?refresh=true');
  assert.equal(first.status, 200);
  assert.deepEqual((first.body as { positions: unknown[] }).positions, [
    { symbol: '000001', name: '가짜전자', market: 'KR', currency: 'KRW', quantity: 3, lastPrice: 120, averagePurchasePrice: 100, purchaseAmount: 300, marketValue: 359, profitLossAmount: 59, profitLossRate: 0.19, commission: 1, tax: null, dailyProfitLossAmount: 5 },
    { symbol: '000002', name: '가짜하이', market: 'KR', currency: 'KRW', quantity: 1, lastPrice: 120, averagePurchasePrice: 100, purchaseAmount: 300, marketValue: 359, profitLossAmount: 59, profitLossRate: 0.19, commission: 1, tax: null, dailyProfitLossAmount: 5 },
  ]);
  // 일간 손익(dailyProfitLossAmount)은 응답에만 있고 저장하지 않는다 — 저장하면 다음 날 틀린 값이 된다
  assert.deepEqual(await storedHoldings('?broker=toss'), [storedRow('000001', '가짜전자', 3), storedRow('000002', '가짜하이', 1)]);

  // 다른 계좌 행은 건드리지 않고, 같은 계좌는 새 결과로 바뀐다(쌓이지 않는다)
  seed('holdings.json', [...((await request('GET', '/api/holdings-store')).body as unknown[]), HOLDING]);
  tossHoldings = () => tossOverview([tossItem('000003', '가짜셋', '7')]);
  assert.equal((await request('GET', '/api/holdings/toss/1?refresh=true')).status, 200);
  assert.deepEqual(await storedHoldings('?broker=toss'), [storedRow('000003', '가짜셋', 7)]);
  assert.deepEqual((await request('GET', '/api/holdings-store?broker=kb')).body, [HOLDING]);
});

test('로컬 저장이 실패해도(손상된 holdings.json) 실시간 조회 응답은 200', async () => {
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  tossHoldings = () => tossOverview([tossItem('000001', '가짜전자', '3')]);
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '{ not json');
  const r = await request('GET', '/api/holdings/toss/1?refresh=true');
  assert.equal(r.status, 200);
  assert.equal((r.body as { positions: unknown[] }).positions.length, 1);
});

test('KB 동기화 성공: { synced, accountId } 응답과 보유 저장소 교체', async () => {
  await setCredentialFields('kb', { appKey: 'fake-key', appSecret: 'fake-secret', accountId: ACCOUNT });
  const record = (code: string, name: string, qty: string) => ({
    is_cd: code, is_nm: name, crncy_cd: 'KRW', hld_q: qty, now_prc: '120', byng_avr_prc: '100', byng_amt: '300', val_amt: '360', val_pl: '60', val_yld: '20',
  });
  tossExtra['/api/v1/ssqm2952'] = () => json({ dataHeader: {}, dataBody: { Record1: [record('000001', '가짜전자', '3'), record('000002', '가짜하이', '1')] } });
  const expectedRow = (symbol: string, name: string, quantity: number, accountId: string) => ({
    broker: 'kb', accountId, symbol, name, market: 'KR', currency: 'KRW', quantity, lastPrice: 120, averagePurchasePrice: 100,
    purchaseAmount: 300, marketValue: 360, profitLossAmount: 60, profitLossRate: 0.2, commission: null, tax: null, memo: null,
  });

  assert.deepEqual(await request('POST', '/api/kb/sync-holdings', {}), { status: 200, body: { synced: 2, accountId: ACCOUNT } });
  assert.deepEqual(await storedHoldings('?broker=kb'), [expectedRow('000001', '가짜전자', 3, ACCOUNT), expectedRow('000002', '가짜하이', 1, ACCOUNT)]);

  // 본문의 accountId가 자격증명에 저장된 값보다 우선한다
  tossExtra['/api/v1/ssqm2952'] = () => json({ dataHeader: {}, dataBody: { Record1: [record('000009', '가짜나인', '5')] } });
  assert.deepEqual(await request('POST', '/api/kb/sync-holdings', { accountId: ' 555-55-555555 ' }), { status: 200, body: { synced: 1, accountId: '555-55-555555' } });
  assert.deepEqual(await storedHoldings('?broker=kb'), [
    expectedRow('000001', '가짜전자', 3, ACCOUNT),
    expectedRow('000002', '가짜하이', 1, ACCOUNT),
    expectedRow('000009', '가짜나인', 5, '555-55-555555'),
  ]);
});

// ---- KB 동기화의 빈 종목명 (KB 키만 있어 이름 조회는 캐시 → KB 종목기본정보)

const kbRecord = (code: string, name: string) => ({
  is_cd: code, is_nm: name, crncy_cd: 'KRW', hld_q: '1', now_prc: '120', byng_avr_prc: '100', byng_amt: '100', val_amt: '120', val_pl: '20', val_yld: '20',
});
async function syncKb(...records: unknown[]): Promise<string[][]> {
  await setCredentialFields('kb', { appKey: 'fake-key', appSecret: 'fake-secret', accountId: ACCOUNT });
  tossExtra['/api/v1/ssqm2952'] = () => json({ dataHeader: {}, dataBody: { Record1: records } });
  assert.deepEqual(await request('POST', '/api/kb/sync-holdings', {}), { status: 200, body: { synced: records.length, accountId: ACCOUNT } });
  const rows = (await request('GET', '/api/holdings-store?broker=kb')).body as Array<{ symbol: string; name: string }>;
  return rows.map((r) => [r.symbol, r.name]);
}

test('KB 동기화: 빈 종목명은 종목명 조회로 채운다', async () => {
  tossExtra['/api/v1/siqm4900'] = () => json({ dataHeader: {}, dataBody: { hngl_is_nm: '가짜전자' } });
  assert.deepEqual(await syncKb(kbRecord('000011', '  '), kbRecord('000002', '가짜하이')), [['000011', '가짜전자'], ['000002', '가짜하이']]);
});

test('KB 동기화: 조회로 못 찾으면 저장돼 있던 이름을 남기고, 그것도 없으면 빈 이름', async () => {
  seed('holdings.json', [{ ...HOLDING, symbol: '000012', name: '이전이름' }, { ...HOLDING, accountId: '555-55-555555', symbol: '000013', name: '다른계좌이름' }]);
  const rows = await syncKb(kbRecord('000012', ''), kbRecord('000013', ''));
  // 첫 줄은 건드리지 않은 다른 계좌 행 — 그 계좌의 이름은 가져다 쓰지 않는다
  assert.deepEqual(rows, [['000013', '다른계좌이름'], ['000012', '이전이름'], ['000013', '']]);
});

test('KB 동기화: 저장돼 있던 이름은 심볼 대소문자를 가리지 않고 찾는다', async () => {
  seed('holdings.json', [{ ...HOLDING, symbol: 'fake01', name: '이전이름' }]);
  assert.deepEqual(await syncKb(kbRecord('FAKE01', '')), [['FAKE01', '이전이름']]);
});

test('KB 동기화: 종목명 조회가 던져도 동기화는 성공한다', async () => {
  seed('holdings.json', [{ ...HOLDING, symbol: '000014', name: '이전이름' }]);
  const cache = platform().stockNames;
  const get = cache.get;
  cache.get = () => {
    throw new Error('cache down');
  };
  try {
    assert.deepEqual(await syncKb(kbRecord('000014', ''), kbRecord('000015', '')), [['000014', '이전이름'], ['000015', '']]);
  } finally {
    cache.get = get;
  }
});

test('GET /api/watchlist: ?prices=0은 저장된 그대로, 키가 없으면 현재가·등락률은 null(0이 아니다)', async () => {
  const entry = { symbol: 'FAKE', name: 'Fake Corp', market: 'US', currency: 'USD', addedAt: '2026-01-02T00:00:00.000Z' };
  seed('watchlist.json', [entry]);
  assert.deepEqual((await request('GET', '/api/watchlist?prices=0')).body, [entry]);
  const r = await request('GET', '/api/watchlist');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, [{ ...entry, lastPrice: null, changeRate: null }]);
});
