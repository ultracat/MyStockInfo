import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// 모든 계좌 보유(allHoldings.ts)의 선택 주입 "대체 보유"(setHoldingsFallback)와 대체 환율(fxLoader.ts setFallbackUsdKrwRate) — 휴대폰이 시트에서
// 받은 PC 행을 "PC 기준"으로 넣는 규칙. 키 없음·증권사 전체 실패만 대체하고, 계좌 하나만 실패하면 대체하지 않는다(같은 증권사의 실시간 행과
// 섞이면 두 번 합계에 들어간다). 공급자가 없으면(데스크톱) 결과가 예전과 같다. 가짜 window·fetch, 값은 지어낸 것.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

type Reply = { status: number; body: unknown };
let routes: Record<string, Reply> = {};
const ok = (body: unknown): Reply => ({ status: 200, body });
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

const posted: string[] = [];
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const path = new URL(String(input)).pathname.replace(/^\/api/, '');
  if (init?.method === 'POST') posted.push(path);
  const r = routes[path] ?? ok({});
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

const EXPORTED_AT = '2026-12-20T06:05:00.000Z';
const position = (symbol: string, marketValue: number) => ({
  symbol,
  name: '가짜',
  currency: 'KRW',
  quantity: 1,
  lastPrice: marketValue,
  purchaseAmount: 100,
  marketValue,
  profitLossAmount: marketValue - 100,
});
const sheetRow = (accountId: string, symbol: string, marketValue: number) => ({
  broker: 'toss' as const,
  accountId,
  market: null,
  averagePurchasePrice: 100,
  profitLossRate: 0,
  commission: null,
  tax: null,
  memo: null,
  updatedAt: EXPORTED_AT,
  ...position(symbol, marketValue),
});
const FALLBACK = { exportedAt: EXPORTED_AT, rows: [sheetRow('123-45-678901', '000010', 500), sheetRow('123-45-678902', '000020', 700)] };

type Mod = typeof import('../src/allHoldings');
type Fx = typeof import('../src/fxLoader');
let m: Mod;
let fx: Fx;
before(async () => {
  m = await import('../src/allHoldings');
  fx = await import('../src/fxLoader');
});

const calls: Array<[string, string]> = [];
beforeEach(() => {
  m.setHoldingsFallback(null);
  fx.setFallbackUsdKrwRate(null);
  m.resetAllHoldingsCache();
  calls.length = 0;
  routes = {
    '/accounts': ok([{ id: 'toss', configured: true }]),
    '/accounts/toss': ok([{ id: '1' }, { id: '2' }]),
    '/holdings/toss/1': ok({ accountId: '1', positions: [position('000010', 300)] }),
    '/holdings/toss/2': ok({ accountId: '2', positions: [position('000020', 400)] }),
    '/settings/fx-rate': ok({ usdKrwRate: null }),
    '/market-info/exchange-rate/usd-krw': ok({ rate: 1400 }),
  };
});

function provide() {
  m.setHoldingsFallback((broker, reason) => {
    calls.push([broker, reason]);
    return broker === 'toss' ? FALLBACK : null;
  });
}

test('공급자가 없으면(데스크톱) 결과가 예전과 같다 — 대체 칸은 비어 있다', async () => {
  routes['/accounts/toss'] = fail(502, '네트워크 오류');
  const all = await m.loadAllHoldings();
  assert.deepEqual(all.lines, []);
  assert.deepEqual(all.failedBrokers, ['toss']);
  assert.deepEqual(all.fallbackBrokers, {});
  assert.equal(all.fxFallback, null);
  assert.equal(m.holdingsFallbackMessage(all), null);
  assert.match(m.holdingsFailureMessage(all) ?? '', /토스증권을 불러오지 못해 합계에서 빠졌습니다/);
});

test('공급자가 없으면(데스크톱) 계좌가 모두 실패해도 예전처럼 계좌 실패, 키 없는 증권사는 건너뜀', async () => {
  routes['/accounts'] = ok([
    { id: 'toss', configured: true },
    { id: 'kis', configured: false },
  ]);
  routes['/holdings/toss/1'] = fail(502, '네트워크 오류');
  routes['/holdings/toss/2'] = fail(502, '네트워크 오류');
  const all = await m.loadAllHoldings();
  assert.deepEqual(all.lines, []);
  assert.deepEqual(all.failedBrokers, []);
  assert.deepEqual(
    all.failedAccounts.map((f) => f.accountId).sort(),
    ['1', '2'],
  );
  assert.deepEqual(all.fallbackBrokers, {});
});

test('키 없는 API 증권사 → no-key로 대체 행을 합계에 넣고 fallbackBrokers에 내보낸 시각', async () => {
  routes['/accounts'] = ok([{ id: 'toss', configured: false }]);
  provide();
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, [['toss', 'no-key']]);
  assert.deepEqual(
    all.lines.map((l) => [l.broker, l.accountId, l.marketValue]),
    [
      ['toss', '123-45-678901', 500],
      ['toss', '123-45-678902', 700],
    ],
  );
  assert.deepEqual(all.fallbackBrokers, { toss: EXPORTED_AT });
  assert.deepEqual(all.failedBrokers, []);
  assert.equal(m.holdingsFailureMessage(all), null);
});

test('허용 IP 막힘으로 증권사 전체가 실패 → failed로 대체, 실패 문구 대신 PC 기준 문구 + IP 안내', async () => {
  routes['/accounts/toss'] = fail(403, 'ip-not-allowed');
  provide();
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, [['toss', 'failed']]);
  assert.equal(all.lines.length, 2);
  assert.deepEqual(all.failedBrokers, []);
  assert.deepEqual(all.fallbackBrokers, { toss: EXPORTED_AT });
  assert.equal(m.holdingsFailureMessage(all), null, '합계에서 빠지지 않았으니 "빠졌습니다"는 아니다');
  const msg = m.holdingsFallbackMessage(all) ?? '';
  assert.match(msg, /^토스증권 — PC 기준 · .+ 내보냄/);
  assert.match(msg, /허용 IP/, 'IP 안내는 남는다');
  assert.deepEqual(m.holdingsFallbackLines(all), [msg], '증권사 하나면 줄도 하나, 글자는 같다');
});

test('마지막 조회 값(source: last-live)으로 대체 → lastLiveBrokers에만 들어가고 문구는 "마지막 조회", PC 기준과 겹치지 않는다', async () => {
  routes['/accounts/toss'] = fail(403, 'ip-not-allowed');
  const fetchedAt = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
  m.setHoldingsFallback((broker) => (broker === 'toss' ? { exportedAt: fetchedAt, rows: FALLBACK.rows, source: 'last-live' } : null));
  const all = await m.loadAllHoldings();
  assert.equal(all.lines.length, 2, '그 증권사 행은 한 벌만');
  assert.deepEqual(all.lastLiveBrokers, { toss: fetchedAt });
  assert.deepEqual(all.fallbackBrokers, {});
  assert.deepEqual(all.failedBrokers, []);
  assert.equal(m.holdingsFailureMessage(all), null);
  const lines = m.holdingsFallbackLines(all);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^토스증권 — 마지막 조회 .*\(3시간 전\)/);
  assert.doesNotMatch(lines[0], /PC 기준/);
  assert.match(lines[0], /허용 IP/, 'IP 안내는 남는다');
});

test('실시간이 되면 공급자를 부르지 않는다 — 마지막 조회 값이 있어도 실시간이 먼저', async () => {
  m.setHoldingsFallback((broker, reason) => {
    calls.push([broker, reason]);
    return { exportedAt: EXPORTED_AT, rows: FALLBACK.rows, source: 'last-live' };
  });
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, []);
  assert.deepEqual(all.lastLiveBrokers, {});
  assert.deepEqual(all.lines.map((l) => l.marketValue).sort(), [300, 400]);
});

test('PC가 증권사에서 받은 시각이면 pcFetchedBrokers에 적고 문구는 "조회"', async () => {
  routes['/accounts/toss'] = fail(502, '네트워크 오류');
  m.setHoldingsFallback((broker) => (broker === 'toss' ? { ...FALLBACK, source: 'pc-fetched' } : null));
  const all = await m.loadAllHoldings({ skipCache: true });
  assert.deepEqual([all.fallbackBrokers, all.pcFetchedBrokers, all.lastLiveBrokers], [{ toss: FALLBACK.exportedAt }, ['toss'], {}]);
  assert.match(m.holdingsFallbackLines(all)[0], /PC 기준 · .+ 조회/);
});

test('holdingsFallbackLines: 증권사마다 한 줄, 한 줄로 이으면 holdingsFallbackMessage', () => {
  const all = { fallbackBrokers: { toss: EXPORTED_AT, kis: EXPORTED_AT } };
  const lines = m.holdingsFallbackLines(all);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^토스증권 — PC 기준/);
  assert.match(lines[1], /^한국투자증권 — PC 기준/);
  assert.equal(m.holdingsFallbackMessage(all), lines.join(' '));
  assert.deepEqual(m.holdingsFallbackLines({ fallbackBrokers: {} }), []);
});

test('밀려남(409)·계좌마다 모두 실패도 증권사 전체 실패 → 대체', async () => {
  routes['/accounts/toss'] = fail(409, '다른 기기에서 사용 중');
  provide();
  assert.deepEqual((await m.loadAllHoldings()).fallbackBrokers, { toss: EXPORTED_AT });

  m.resetAllHoldingsCache();
  calls.length = 0;
  routes['/accounts/toss'] = ok([{ id: '1' }, { id: '2' }]);
  routes['/holdings/toss/1'] = fail(502, '네트워크 오류');
  routes['/holdings/toss/2'] = fail(502, '네트워크 오류');
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, [['toss', 'failed']]);
  assert.deepEqual(all.failedAccounts, [], '대체한 증권사의 계좌 실패는 지운다');
  assert.equal(all.lines.length, 2);
});

test('계좌 하나만 실패하면 대체하지 않는다 — 실시간 행과 PC 행이 섞이지 않게', async () => {
  routes['/holdings/toss/2'] = fail(502, '네트워크 오류');
  provide();
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, []);
  assert.deepEqual(
    all.lines.map((l) => l.marketValue),
    [300],
  );
  assert.deepEqual(all.fallbackBrokers, {});
  assert.deepEqual(all.failedAccounts, [{ broker: 'toss', accountId: '2' }]);
});

test('조회가 되면 공급자를 부르지 않는다(키 있고 성공)', async () => {
  provide();
  const all = await m.loadAllHoldings();
  assert.deepEqual(calls, []);
  assert.deepEqual(
    all.lines.map((l) => l.marketValue),
    [300, 400],
  );
});

test('공급자가 null이면 예전처럼 실패로 남는다', async () => {
  routes['/accounts/toss'] = fail(502, '네트워크 오류');
  m.setHoldingsFallback(() => null);
  const all = await m.loadAllHoldings();
  assert.deepEqual(all.failedBrokers, ['toss']);
  assert.deepEqual(all.fallbackBrokers, {});
});

test('환율: 실시간이 없으면 대체 환율(PC 기준), 수동 환율이 있으면 그 표시를 하지 않는다', async () => {
  routes['/market-info/exchange-rate/usd-krw'] = fail(502, '네트워크 오류');
  assert.deepEqual(await fx.loadUsdKrwRates(), { manual: null, live: null, liveFallback: null }, '공급자 없음 = 예전과 같음');

  fx.setFallbackUsdKrwRate(() => ({ rate: 1350, exportedAt: EXPORTED_AT }));
  assert.deepEqual(await fx.loadUsdKrwRates(), { manual: null, live: 1350, liveFallback: { at: EXPORTED_AT, source: undefined } });
  m.resetAllHoldingsCache();
  const all = await m.loadAllHoldings();
  assert.equal(all.fxRate, 1350);
  assert.deepEqual(all.fxFallback, { at: EXPORTED_AT, source: undefined });

  routes['/settings/fx-rate'] = ok({ usdKrwRate: 1300 });
  m.resetAllHoldingsCache();
  const manual = await m.loadAllHoldings();
  assert.equal(manual.fxRate, 1300);
  assert.equal(manual.fxFallback, null);
});

test('환율: 실시간이 있으면 대체 환율을 쓰지 않는다', async () => {
  fx.setFallbackUsdKrwRate(() => ({ rate: 1350, exportedAt: EXPORTED_AT }));
  assert.deepEqual(await fx.loadUsdKrwRates(), { manual: null, live: 1400, liveFallback: null });
});

test('대시보드 저장소: PC 기준 행이 합계에 들어가고 안내가 생기며, 그날 순자산은 기록하지 않는다', async () => {
  const store = await import('../src/pages/overview/overviewStore');
  store.resetOverviewStore();
  routes['/accounts'] = ok([{ id: 'toss', configured: false }]);
  routes['/dividends'] = ok([]);
  routes['/trades-store'] = ok([]);
  routes['/account-labels'] = ok([]);
  routes['/portfolio-snapshots'] = ok([]);
  provide();
  posted.length = 0;
  await store.reloadOverview();
  const s = store.getOverviewState();
  assert.equal(s.totalMarketKrw, 1200);
  assert.deepEqual(s.fallbackBrokers, { toss: EXPORTED_AT });
  assert.match(s.fallbackNotice ?? '', /^토스증권 — PC 기준/);
  assert.equal(s.error, null);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(posted, [], '순자산 기록 POST 없음');

  // 공급자 없음(데스크톱) — 대체 칸은 비고 예전처럼 기록한다
  m.setHoldingsFallback(null);
  routes['/accounts'] = ok([{ id: 'toss', configured: true }]);
  await store.reloadOverview();
  const d = store.getOverviewState();
  assert.deepEqual(d.fallbackBrokers, {});
  assert.equal(d.fallbackNotice, null);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(posted, ['/portfolio-snapshots']);
});

test('isWholeBrokerFailure — 계좌 목록 실패, 또는 계좌가 있는데 하나도 못 받음(대시보드·보유 화면이 같이 쓴다)', () => {
  assert.equal(m.isWholeBrokerFailure({ listFailed: true, accounts: 0, succeeded: 0 }), true);
  assert.equal(m.isWholeBrokerFailure({ listFailed: false, accounts: 2, succeeded: 0 }), true);
  assert.equal(m.isWholeBrokerFailure({ listFailed: false, accounts: 2, succeeded: 1 }), false, '계좌 하나만 실패');
  assert.equal(m.isWholeBrokerFailure({ listFailed: false, accounts: 0, succeeded: 0 }), false, '계좌가 없는 것은 실패가 아니다');
});

test('failedFallbackAfterProbe — 보유 화면: 공급자가 없으면(데스크톱) 조회도 안 하고 null', async () => {
  let probed = 0;
  const r = await m.failedFallbackAfterProbe('toss', ['1', '2'], async () => {
    probed++;
  });
  assert.equal(r, null);
  assert.equal(probed, 0);
});

test('failedFallbackAfterProbe — 계좌를 모두 못 받으면 PC 행, 하나라도 받으면 null', async () => {
  provide();
  const allFail = await m.failedFallbackAfterProbe('toss', ['1', '2'], async () => {
    throw new Error('ip-not-allowed');
  });
  assert.equal(allFail?.exportedAt, EXPORTED_AT);
  const oneOk = await m.failedFallbackAfterProbe('toss', ['1', '2'], async (id) => {
    if (id === '2') throw new Error('네트워크 오류');
  });
  assert.equal(oneOk, null);
  assert.equal(await m.failedFallbackAfterProbe('toss', [], async () => {}), null);
});

test('probeLiveRecovery — PC 행을 보이는 중 실시간 복귀 판단: 쿨다운·키 없음·목록 실패·계좌 전부 실패는 PC 행 유지, 하나라도 받으면 live', async () => {
  const COOLDOWN = m.LIVE_PROBE_COOLDOWN_MS;
  assert.ok(COOLDOWN >= 60_000);
  let calls = 0;
  const base = {
    configured: true,
    lastProbeAt: null as number | null,
    now: 1_000_000,
    listAccounts: async () => (calls++, [{ id: '1' }, { id: '2' }, { id: 'p', paper: true }]),
    getPortfolio: async (_id: string) => {
      calls++;
    },
  };
  // 쿨다운 안: 아무것도 부르지 않는다
  assert.equal(await m.probeLiveRecovery({ ...base, lastProbeAt: base.now - COOLDOWN + 1 }), 'cooldown');
  assert.equal(calls, 0);
  // 키 없음: 부르지 않고 PC 행 유지(쿨다운 안이어도 'fallback' — 키를 넣고 돌아오면 바로 확인)
  assert.equal(await m.probeLiveRecovery({ ...base, configured: false, lastProbeAt: base.now - 1 }), 'fallback');
  assert.equal(calls, 0);
  // 계좌 목록이 받아져도(KIS·DB는 자격증명만 읽는다) 계좌 조회가 모두 실패하면 PC 행 유지
  const probed: string[] = [];
  assert.equal(
    await m.probeLiveRecovery({
      ...base,
      lastProbeAt: base.now - COOLDOWN,
      getPortfolio: async (id) => {
        probed.push(id);
        throw new Error('네트워크 오류');
      },
    }),
    'fallback',
  );
  assert.deepEqual(probed, ['1', '2'], '모의투자 계좌는 조회하지 않는다');
  // 목록 실패
  assert.equal(
    await m.probeLiveRecovery({
      ...base,
      listAccounts: async () => {
        throw new Error('ip-not-allowed');
      },
    }),
    'fallback',
  );
  // 하나라도 받으면 실시간으로
  assert.equal(
    await m.probeLiveRecovery({
      ...base,
      getPortfolio: async (id) => {
        if (id === '2') throw new Error('네트워크 오류');
      },
    }),
    'live',
  );
});

test('환율: 마지막 조회 환율(source: last-live)이면 출처가 결과까지 그대로 온다 — PC 기준·실시간으로 보이지 않게, 그날 순자산도 기록하지 않는다', async () => {
  const store = await import('../src/pages/overview/overviewStore');
  store.resetOverviewStore();
  routes['/accounts'] = ok([{ id: 'samsung', configured: true }]);
  routes['/holdings-store'] = ok([{ ...sheetRow('123-45-678901', '000010', 10), broker: 'samsung', currency: 'USD' }]);
  for (const p of ['/dividends', '/trades-store', '/account-labels', '/portfolio-snapshots']) routes[p] = ok([]);
  routes['/market-info/exchange-rate/usd-krw'] = ok({ rate: null });
  fx.setFallbackUsdKrwRate(() => ({ rate: 1350, exportedAt: EXPORTED_AT, source: 'last-live' }));
  posted.length = 0;
  await store.reloadOverview();
  const s = store.getOverviewState();
  assert.equal(s.totalMarketKrw, 13500);
  assert.deepEqual(s.fxFallback, { at: EXPORTED_AT, source: 'last-live' });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(posted, []);
});
