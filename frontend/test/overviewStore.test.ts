import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// 대시보드·분석 공용 저장소(pages/overview/overviewStore.ts) — 두 화면이 같이 불러도 한 번만 받고, 방금 받았으면 건너뛰며,
// 새로고침은 진행 중인 받기 뒤에 캐시를 건너뛰고 한 번 더 받는지. api.ts가 불러올 때 window.location.hash를 읽으므로 가짜 window와
// 가짜 fetch(경로별 응답·호출 수)를 먼저 둔다. 값은 지어낸 것.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

const calls: string[] = [];
let delayMs = 0;
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const path = url.pathname.replace(/^\/api/, '');
  calls.push(`${init?.method ?? 'GET'} ${path}${url.searchParams.get('refresh') ? '?refresh' : ''}`);
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  const body: unknown =
    path === '/accounts' ? [{ id: 'samsung', configured: true }]
    : path === '/holdings-store' ? [{ broker: 'samsung', accountId: 'a', symbol: '111110', name: '가짜', currency: 'KRW', quantity: 2, lastPrice: 100, purchaseAmount: 150, marketValue: 200, profitLossAmount: 50 }]
    : path === '/dividends' || path === '/trades-store' || path === '/account-labels' || path === '/portfolio-snapshots' ? []
    : path === '/settings/fx-rate' ? { usdKrwRate: 1000 }
    : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

type Store = typeof import('../src/pages/overview/overviewStore');
let reloadOverview: Store['reloadOverview'];
let getOverviewState: Store['getOverviewState'];
let resetOverviewStore: Store['resetOverviewStore'];
before(async () => {
  ({ reloadOverview, getOverviewState, resetOverviewStore } = await import('../src/pages/overview/overviewStore'));
});
const count = (p: string) => calls.filter((c) => c === p).length;

beforeEach(async () => {
  // 느린 응답을 쓴 앞 테스트의 순자산 기록(한 줄로 선 뒤에서 하는 일)이 다음 테스트의 호출 수에 섞이지 않게 끝나기를 기다린다
  if (delayMs) await new Promise((r) => setTimeout(r, 300));
  resetOverviewStore();
  calls.length = 0;
  delayMs = 0;
});

test('한 번 받으면 보유·합계가 채워지고 loading이 풀린다', async () => {
  assert.equal(getOverviewState().loading, true);
  await reloadOverview();
  const s = getOverviewState();
  assert.equal(s.loading, false);
  assert.equal(s.holdings.length, 1);
  assert.deepEqual([s.totalPurchaseKrw, s.totalMarketKrw], [150, 200]);
  assert.equal(s.manualFxRate, 1000);
});

test('두 화면이 동시에 불러도 한 번만, 방금 받았으면 건너뛴다', async () => {
  delayMs = 20;
  await Promise.all([reloadOverview({ maxAgeMs: 5000 }), reloadOverview({ maxAgeMs: 5000 })]);
  assert.equal(count('GET /holdings-store'), 1);
  await reloadOverview({ maxAgeMs: 5000 }); // 방금 받음
  assert.equal(count('GET /holdings-store'), 1);
  await reloadOverview(); // 나이 제한 없음 → 다시
  assert.equal(count('GET /holdings-store'), 2);
});

test('새로고침은 진행 중인 받기가 끝난 뒤 캐시를 건너뛰고 한 번 더 받는다', async () => {
  delayMs = 20;
  const first = reloadOverview();
  const forced = reloadOverview({ forceRefresh: true });
  await Promise.all([first, forced]);
  assert.equal(count('GET /holdings-store'), 2);
  assert.ok(calls.some((c) => c === 'GET /market-info/exchange-rate/usd-krw?refresh'), '새로고침은 실시간 환율도 캐시를 건너뛴다');
});

test('실패해도 이전 값을 지우지 않고 error만 채운다', async () => {
  await reloadOverview();
  const before = getOverviewState().holdings;
  const ok = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{"error":"boom"}', { status: 500 })) as typeof fetch;
  try {
    await reloadOverview();
  } finally {
    globalThis.fetch = ok;
  }
  const s = getOverviewState();
  assert.equal(s.holdings, before);
  assert.ok(s.error);
  assert.equal(s.refreshing, false);
});

test('증권사 하나가 실패해도 나머지 보유는 보이고 error로 알리며, 그날 순자산은 기록하지 않는다', async () => {
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === '/accounts') return Response.json([{ id: 'samsung', configured: true }, { id: 'mirae', configured: true }]);
    if (path === '/holdings-store' && url.searchParams.get('broker') === 'mirae') return Response.json({ error: 'boom' }, { status: 500 });
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
  } finally {
    globalThis.fetch = ok;
  }
  const s = getOverviewState();
  assert.equal(s.holdings.length, 1);
  assert.match(s.error ?? '', /불러오지 못해/);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(count('POST /portfolio-snapshots'), 0);
});

test('API 증권사의 계좌 하나만 실패해도 error로 알리고 그날 순자산은 기록하지 않는다', async () => {
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === '/accounts') return Response.json([{ id: 'toss', configured: true }]);
    if (path === '/accounts/toss') return Response.json([{ id: 'acc-1' }, { id: 'acc-2' }]);
    if (path === '/holdings/toss/acc-1') {
      return Response.json({
        broker: 'toss', accountId: 'acc-1', totalPurchaseAmount: [], totalMarketValue: [], totalProfitLoss: [],
        positions: [{ symbol: '111110', name: '가짜', currency: 'KRW', quantity: 1, lastPrice: 100, purchaseAmount: 90, marketValue: 100, profitLossAmount: 10 }],
      });
    }
    if (path === '/holdings/toss/acc-2') return Response.json({ error: 'boom' }, { status: 500 });
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
  } finally {
    globalThis.fetch = ok;
  }
  const s = getOverviewState();
  assert.equal(s.holdings.length, 1);
  assert.match(s.error ?? '', /계좌 1개/);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(count('POST /portfolio-snapshots'), 0);
});

test('해외 잔고만 못 받은 계좌(failedMarkets)가 있으면 error로 알리고 그날 순자산은 기록하지 않는다', async () => {
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === '/accounts') return Response.json([{ id: 'kis', configured: true }]);
    if (path === '/accounts/kis') return Response.json([{ id: 'acc-1' }]);
    if (path === '/holdings/kis/acc-1') {
      return Response.json({
        broker: 'kis', accountId: 'acc-1', totalPurchaseAmount: [], totalMarketValue: [], totalProfitLoss: [], failedMarkets: ['US'],
        positions: [{ symbol: '111110', name: '가짜', currency: 'KRW', quantity: 1, lastPrice: 100, purchaseAmount: 90, marketValue: 100, profitLossAmount: 10 }],
      });
    }
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
  } finally {
    globalThis.fetch = ok;
  }
  const s = getOverviewState();
  assert.equal(s.holdings.length, 1);
  assert.match(s.error ?? '', /계좌 1개의 미국 잔고/);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(count('POST /portfolio-snapshots'), 0);
});

test('환율이 없어 달러 보유가 합계에서 빠지면 그날 순자산은 기록하지 않는다', async () => {
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === '/settings/fx-rate') return Response.json({ usdKrwRate: null });
    if (path.startsWith('/market-info/exchange-rate')) return Response.json({ rate: null });
    if (path === '/holdings-store') {
      return Response.json([{ broker: 'samsung', accountId: 'a', symbol: 'FAKE', name: '가짜', currency: 'USD', quantity: 1, lastPrice: 10, purchaseAmount: 9, marketValue: 10, profitLossAmount: 1 }]);
    }
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
  } finally {
    globalThis.fetch = ok;
  }
  const s = getOverviewState();
  assert.equal(s.unconvertedUsdHoldings, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(count('POST /portfolio-snapshots'), 0);
});

test('다 받았으면 순자산을 기록한다', async () => {
  await reloadOverview();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(count('POST /portfolio-snapshots'), 1);
});

test('afterInflight: 진행 중인 받기에 합류하지 않고 끝난 뒤 한 번 더 — 여러 번 불러도 한 번으로 묶고, 증권사 캐시는 건너뛰지 않는다', async () => {
  delayMs = 20;
  const first = reloadOverview({ maxAgeMs: 5000 });
  await Promise.all([first, reloadOverview({ afterInflight: true }), reloadOverview({ afterInflight: true }), reloadOverview({ afterInflight: true })]);
  assert.equal(count('GET /holdings-store'), 2);
  assert.ok(!calls.some((c) => c.endsWith('?refresh')));
  assert.equal(getOverviewState().refreshing, false);
  // 진행 중인 것이 없으면 바로 한 번
  await reloadOverview({ afterInflight: true });
  assert.equal(count('GET /holdings-store'), 3);
});

test('afterInflight: 두 번째 받기가 도는 중에 또 오면 그 뒤에 한 번 더(그 사이 데이터가 또 바뀌었다)', async () => {
  delayMs = 20;
  const first = reloadOverview();
  const second = reloadOverview({ afterInflight: true });
  await first;
  const third = reloadOverview({ afterInflight: true });
  await Promise.all([second, third]);
  assert.equal(count('GET /holdings-store'), 3);
});

test('afterInflight와 새로고침이 함께 기다려도 동시에 두 벌이 돌지 않는다', async () => {
  delayMs = 20;
  let running = 0;
  let most = 0;
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const tracked = String(input).includes('/api/dividends');
    if (tracked) most = Math.max(most, ++running);
    try {
      return await inner(input, init);
    } finally {
      if (tracked) running--;
    }
  }) as typeof fetch;
  try {
    await Promise.all([reloadOverview(), reloadOverview({ afterInflight: true }), reloadOverview({ forceRefresh: true }), reloadOverview({ forceRefresh: true })]);
  } finally {
    globalThis.fetch = inner;
  }
  assert.equal(most, 1);
  assert.ok(calls.some((c) => c === 'GET /market-info/exchange-rate/usd-krw?refresh'), '새로고침은 여전히 캐시를 건너뛴다');
});

// ---- 총자산 기록 ----
/** 토스 계좌 하나 — `cash`는 보유 조회가 주는 예수금, `known`은 저장된 마지막 값. 순자산 기록 요청 본문을 모아 돌려준다. */
async function captured(opts: { cash: number | null; known?: number; manualAssets?: unknown }, after?: () => Promise<void>) {
  const bodies: Record<string, unknown>[] = [];
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path === '/accounts') return Response.json([{ id: 'toss', configured: true }]);
    if (path === '/accounts/toss') return Response.json([{ id: '1' }]);
    if (path === '/holdings/toss/1') return Response.json({ broker: 'toss', accountId: '1', cashBalanceKrw: opts.cash, cashBalanceUsd: 0, positions: [] });
    if (path === '/cash-balances') {
      return Response.json(opts.known === undefined ? [] : [{ broker: 'toss', accountId: '1', krw: { amount: opts.known, fetchedAt: new Date().toISOString() }, usd: null }]);
    }
    if (path === '/planner') return Response.json({ manualAssets: opts.manualAssets });
    if (path === '/portfolio-snapshots' && init?.method === 'POST') bodies.push(JSON.parse(String(init.body)));
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
    await new Promise((r) => setTimeout(r, 20));
    await after?.();
  } finally {
    globalThis.fetch = ok;
  }
  return bodies;
}
const loan = [{ id: 'l', name: '가짜대출', kind: 'LOAN', amountKrw: 300, updatedOn: '2026-12-01' }];

test('총자산: 예수금과 직접 입력 자산을 다 받으면 주식 기록과 함께 남긴다', async () => {
  const [body] = await captured({ cash: 1000, manualAssets: loan });
  assert.deepEqual([body.totalMarketValueKrw, body.totalAssetsKrw], [0, 700]);
});

test('총자산: 예수금을 못 받아 마지막 값을 쓰면 화면에는 보이되 기록에는 주식만 남긴다', async () => {
  const [body] = await captured({ cash: null, known: 900, manualAssets: [] });
  assert.equal(getOverviewState().cash.krw, 900);
  assert.ok(getOverviewState().cash.staleKrw.toss);
  assert.equal(body.totalMarketValueKrw, 0);
  assert.equal('totalAssetsKrw' in body, false);
});

test('총자산: 계획 값을 못 받으면 총자산은 기록하지 않는다', async () => {
  const [body] = await captured({ cash: 1000 });
  assert.equal('totalAssetsKrw' in body, false);
});

test('직접 입력 자산을 저장하면 증권사를 다시 부르지 않고 오늘 총자산만 고친다', async () => {
  const { recaptureTotalAssets } = await import('../src/pages/overview/overviewStore');
  const bodies = await captured({ cash: 1000, manualAssets: [] }, () => recaptureTotalAssets(loan as never));
  assert.deepEqual(bodies.map((b) => b.totalAssetsKrw), [1000, 700]);
});

// ---- 모두 실패 ----
/** 토스 하나뿐 — `fail`이면 계좌 목록부터 실패. */
async function withToss(fail: () => boolean, run: () => Promise<void>, positions: unknown[] = [{ symbol: '111110', name: '가짜', currency: 'KRW', quantity: 1, lastPrice: 100, purchaseAmount: 90, marketValue: 100, profitLossAmount: 10 }]) {
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path === '/accounts') return Response.json([{ id: 'toss', configured: true }, { id: 'samsung', configured: true }]);
    if (path === '/holdings-store') return Response.json([]);
    if (path === '/accounts/toss') return fail() ? Response.json({ error: 'boom' }, { status: 500 }) : Response.json([{ id: '1' }]);
    if (path === '/holdings/toss/1') return Response.json({ broker: 'toss', accountId: '1', cashBalanceKrw: 5, cashBalanceUsd: 0, positions });
    if (path === '/cash-balances') return Response.json([{ broker: 'toss', accountId: '1', krw: { amount: 900, fetchedAt: new Date().toISOString() }, usd: null }]);
    return ok(input, init);
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = ok;
  }
}

test('증권사가 모두 실패하면 0원으로 받은 것이 아니라 모르는 것이다(lastLoadedAt 없음, 기록 없음)', async () => {
  await withToss(() => true, async () => {
    await reloadOverview();
    await new Promise((r) => setTimeout(r, 10));
  });
  const s = getOverviewState();
  assert.equal(s.lastLoadedAt, null);
  assert.equal(s.loading, false);
  assert.match(s.error ?? '', /토스증권을 불러오지 못했습니다/);
});

test('받은 뒤 새로고침이 모두 실패하면 앞서 받은 보유와 그 시각을 두고 알린다', async () => {
  let fail = false;
  await withToss(() => fail, async () => {
    await reloadOverview();
    const at = getOverviewState().lastLoadedAt;
    fail = true;
    await reloadOverview();
    const s = getOverviewState();
    assert.equal(s.totalMarketKrw, 100);
    assert.equal(s.lastLoadedAt, at);
    assert.match(s.error ?? '', /앞서 받은 보유를 보여 줍니다 — 마지막 조회/);
    assert.ok(s.cash.staleKrw.toss, '예수금도 마지막 값이라고 표시한다');
  });
});

test('보유가 정말 없는 계좌는 오류가 아니라 0원이다', async () => {
  await withToss(() => false, () => reloadOverview(), []);
  const s = getOverviewState();
  assert.ok(s.lastLoadedAt);
  assert.deepEqual([s.error, s.totalMarketKrw, s.holdings.length], [null, 0, 0]);
});

test('자산을 저장한 뒤의 기록은 저장 전 계획을 읽던 받기보다 항상 나중에 남는다', async () => {
  const { recaptureTotalAssets } = await import('../src/pages/overview/overviewStore');
  const posted: unknown[] = [];
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path === '/planner') {
      await new Promise((r) => setTimeout(r, 30)); // 저장 전 목록을 늦게 돌려준다
      return Response.json({ manualAssets: [] });
    }
    if (path === '/portfolio-snapshots' && init?.method === 'POST') posted.push(JSON.parse(String(init.body)).totalAssetsKrw);
    return ok(input, init);
  }) as typeof fetch;
  try {
    await reloadOverview();
    await recaptureTotalAssets([{ id: 'c', name: '가짜예금', kind: 'DEPOSIT', amountKrw: 50, updatedOn: '2026-12-01' }]);
  } finally {
    globalThis.fetch = ok;
  }
  assert.deepEqual(posted, [null, 250]);
});

// ---- 일부 실패 → 모두 실패, 키 변경 ----
/** 토스·한투 계좌 하나씩(각 100원·200원) — `down`에 든 증권사는 계좌 목록부터 실패, `off`는 키 없음. */
async function withTwoBrokers(run: (ctl: { down: Set<string>; off: Set<string>; delay: number }) => Promise<void>) {
  const ctl = { down: new Set<string>(), off: new Set<string>(), delay: 0 };
  const row = (marketValue: number) => ({ symbol: '111110', name: '가짜', currency: 'KRW', quantity: 1, lastPrice: marketValue, purchaseAmount: 50, marketValue, profitLossAmount: 0 });
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path.startsWith('/settings/credentials/')) return Response.json({});
    if (path === '/accounts') return Response.json(['toss', 'kis'].map((id) => ({ id, configured: !ctl.off.has(id) })));
    const m = /^\/(accounts|holdings)\/(toss|kis)/.exec(path);
    if (!m) return ok(input, init);
    if (m[1] === 'accounts') return ctl.down.has(m[2]) ? Response.json({ error: 'boom' }, { status: 500 }) : Response.json([{ id: '1' }]);
    if (ctl.delay) await new Promise((r) => setTimeout(r, ctl.delay));
    return Response.json({ broker: m[2], accountId: '1', cashBalanceKrw: 10, cashBalanceUsd: 0, positions: [row(m[2] === 'toss' ? 100 : 200)] });
  }) as typeof fetch;
  try {
    await run(ctl);
    await new Promise((r) => setTimeout(r, 10));
  } finally {
    globalThis.fetch = ok;
  }
}

test('토스만 실패한 뒤 모두 실패하면 — 남긴 보유는 한투 것이고, 토스는 여전히 합계에서 빠졌다고 알린다', async () => {
  await withTwoBrokers(async ({ down }) => {
    down.add('toss');
    await reloadOverview();
    assert.equal(getOverviewState().totalMarketKrw, 200);
    down.add('kis');
    for (let i = 0; i < 2; i++) {
      await reloadOverview(); // 두 번째로 또 모두 실패해도 같다
      const s = getOverviewState();
      assert.equal(s.totalMarketKrw, 200);
      const [kept, left] = (s.error ?? '').split('\n');
      assert.match(kept, /^한국투자증권을 불러오지 못해 앞서 받은 보유를 보여 줍니다/);
      assert.doesNotMatch(kept, /토스/);
      assert.equal(left, '토스증권을 불러오지 못해 합계에서 빠졌습니다.');
    }
    down.clear();
    await reloadOverview();
    assert.deepEqual([getOverviewState().totalMarketKrw, getOverviewState().error], [300, null]);
  });
});

test('일부만 받은 뒤 새로고침이 통째로 실패해도 빠진 증권사 안내가 남는다', async () => {
  await withTwoBrokers(async ({ down }) => {
    down.add('toss');
    await reloadOverview();
    const inner = globalThis.fetch;
    globalThis.fetch = (async () => Response.json({ error: 'boom' }, { status: 500 })) as typeof fetch;
    await reloadOverview();
    globalThis.fetch = inner;
    assert.match(getOverviewState().error ?? '', /\n토스증권을 불러오지 못해 합계에서 빠졌습니다\.$/);
  });
});

test('키를 저장하면 앞서 받은 그 증권사의 보유를 버린다 — 이어서 모두 실패해도 옛 계좌가 되살아나지 않는다', async () => {
  const { api } = await import('../src/api');
  await withTwoBrokers(async ({ down }) => {
    await reloadOverview();
    assert.equal(getOverviewState().totalMarketKrw, 300);
    await api.setCredential('toss', {});
    let s = getOverviewState();
    assert.deepEqual([s.totalMarketKrw, s.holdings.map((h) => h.broker)], [200, ['kis']]);
    assert.deepEqual([s.cash.krw, s.cash.krwUnknown], [10, ['toss']]);
    assert.match(s.error ?? '', /토스증권을 불러오지 못해 합계에서/);
    down.add('toss').add('kis');
    await reloadOverview({ maxAgeMs: 30_000 }); // 방금 받았어도 다시 받는다
    s = getOverviewState();
    assert.equal(s.totalMarketKrw, 200);
    assert.match(s.error ?? '', /^한국투자증권을 .*\n토스증권을 불러오지 못해 합계에서 빠졌습니다\.$/);
  });
});

test('하나뿐이던 증권사의 키를 바꾼 뒤 실패하면 0원이 아니라 모르는 것이다', async () => {
  const { api } = await import('../src/api');
  await withTwoBrokers(async ({ down, off }) => {
    off.add('kis');
    await reloadOverview();
    await api.setCredential('toss', {});
    down.add('toss');
    await reloadOverview();
    assert.equal(getOverviewState().lastLoadedAt, null);
    assert.match(getOverviewState().error ?? '', /토스증권을 불러오지 못했습니다/);
  });
});

test('키를 삭제하면 그 보유를 버리고 빠졌다고 알리지 않는다', async () => {
  const { api } = await import('../src/api');
  await withTwoBrokers(async () => {
    await reloadOverview();
    await api.clearCredential('toss');
    const s = getOverviewState();
    assert.deepEqual([s.totalMarketKrw, s.cash.krwUnknown, s.error], [200, [], null]);
    assert.deepEqual(s.holdingGaps.failedBrokers, ['toss']); // 버린 보유는 0주가 아니라 모름 — 시간가중 수익률이 다 판 것으로 세지 않게
  });
});

test('받는 도중에 키가 바뀌면 늦게 온 옛 계좌의 보유를 남기지 않고 순자산도 기록하지 않는다', async () => {
  const { api } = await import('../src/api');
  await withTwoBrokers(async (ctl) => {
    ctl.delay = 20;
    const loading = reloadOverview();
    await new Promise((r) => setTimeout(r, 5));
    await api.setCredential('toss', {});
    await loading;
    assert.deepEqual(getOverviewState().holdings.map((h) => h.broker), ['kis']);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(count('POST /portfolio-snapshots'), 0);
  });
});

// ---- 저장된 보유 먼저 보이기(데스크톱 대시보드) ----
const FETCHED_AT = '2026-12-30T05:05:00.000Z';
const storedRow = { broker: 'toss', accountId: '1', symbol: '111110', name: '가짜', market: 'KR', currency: 'KRW', quantity: 1, lastPrice: 80, purchaseAmount: 90, marketValue: 80, profitLossAmount: -10 };
/** 저장된 보유 라우트를 더한다. `hold`가 풀릴 때까지 토스 계좌 목록(실시간)을 붙잡는다. */
async function withStored(opts: { fail?: boolean; rows?: unknown[] }, run: (release: () => void, posts: string[]) => Promise<void>) {
  const { showStoredFirst } = await import('../src/pages/overview/overviewStore');
  let release = () => {};
  const hold = new Promise<void>((r) => (release = r));
  const posts: string[] = [];
  await withToss(() => !!opts.fail, async () => {
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname.replace(/^\/api/, '');
      if (path === '/stored-holdings') return Response.json({ rows: opts.rows ?? [storedRow], fetchedAt: FETCHED_AT });
      if (path === '/accounts/toss') await hold;
      if (path === '/portfolio-snapshots' && init?.method === 'POST') posts.push(String(init.body));
      return inner(input, init);
    }) as typeof fetch;
    const live = reloadOverview({ maxAgeMs: 30_000 });
    await showStoredFirst();
    await run(() => release(), posts);
    release();
    await live;
    await new Promise((r) => setTimeout(r, 20));
  });
}

test('저장된 보유를 먼저 보이고 새로 받으면 바꾼다 — 저장된 값으로는 순자산을 기록하지 않는다', async () => {
  await withStored({}, async (release, posts) => {
    const s = getOverviewState();
    assert.equal(s.storedView?.at?.toISOString(), FETCHED_AT);
    assert.deepEqual([s.loading, s.lastLoadedAt, s.totalMarketKrw], [true, null, 80]);
    assert.deepEqual([s.cash.krw, !!s.cash.staleKrw.toss], [900, true], '예수금도 마지막 값으로 표시');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(posts, []);
    release();
    await reloadOverview({ maxAgeMs: 30_000 });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getOverviewState().storedView, null);
    assert.equal(getOverviewState().totalMarketKrw, 100);
    assert.equal(posts.length, 1);
    assert.equal(JSON.parse(posts[0]).totalMarketValueKrw, 100);
  });
});

test('새로 받기가 모두 실패하면 저장된 보유를 남기고 알린다 — 기록하지 않고, 받은 시각도 두지 않는다', async () => {
  await withStored({ fail: true }, async (release, posts) => {
    release();
    await reloadOverview({ maxAgeMs: 30_000 });
    await new Promise((r) => setTimeout(r, 20));
    const s = getOverviewState();
    assert.ok(s.storedView);
    assert.deepEqual([s.loading, s.lastLoadedAt, s.totalMarketKrw, s.loadingClosePrices], [false, null, 80, false]);
    assert.match(s.error ?? '', /토스증권.*앞서 받은 보유를 보여 줍니다/);
    assert.deepEqual(posts, []);
  });
});

test('저장된 보유를 보이는 중 키가 바뀌면 버린다', async () => {
  const { credentialsChanged } = await import('../src/brokerSession');
  await withStored({}, async () => {
    credentialsChanged({ broker: 'toss', configured: true });
    assert.equal(getOverviewState().storedView, null);
    assert.deepEqual(getOverviewState().holdings, []);
    assert.equal(getOverviewState().loading, true);
  });
});

test('저장된 보유가 없거나 이미 새로 받았으면 저장된 보유를 보이지 않는다', async () => {
  await withStored({ rows: [] }, async () => assert.equal(getOverviewState().storedView, null));
  const { showStoredFirst } = await import('../src/pages/overview/overviewStore');
  calls.length = 0;
  await showStoredFirst(); // 앞에서 다 받았다
  assert.deepEqual(calls, []);
});

test('CSV 증권사 보유가 있어도 API 증권사가 모두 실패하면 저장된 보유 전체를 남긴다(줄어든 합계로 바꾸지 않는다)', async () => {
  const { showStoredFirst, errorWithoutStored } = await import('../src/pages/overview/overviewStore');
  const csvRow = { ...storedRow, broker: 'samsung', accountId: 'a', symbol: '222220', marketValue: 10, purchaseAmount: 10 };
  const nhRow = { ...storedRow, broker: 'nh', accountId: 'n', symbol: '333330', marketValue: 50, purchaseAmount: 50 };
  let nhOk = false;
  const posts: string[] = [];
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path === '/stored-holdings') return Response.json({ rows: [storedRow, nhRow, csvRow], fetchedAt: FETCHED_AT });
    if (path === '/accounts') return Response.json(['toss', 'nh', 'samsung'].map((id) => ({ id, configured: true })));
    if (path === '/holdings-store') return Response.json([csvRow]);
    if (path === '/cash-balances') return Response.json([]);
    if (path === '/accounts/nh' && nhOk) return Response.json([{ id: 'n' }]);
    if (path === '/holdings/nh/n') return Response.json({ broker: 'nh', accountId: 'n', cashBalanceKrw: 5, cashBalanceUsd: null, positions: [nhRow] });
    if (path === '/accounts/toss' || path === '/accounts/nh') return Response.json({ error: 'offline' }, { status: 500 });
    if (path === '/portfolio-snapshots' && init?.method === 'POST') posts.push(String(init.body));
    return ok(input, init);
  }) as typeof fetch;
  try {
    await showStoredFirst();
    await reloadOverview();
    let s = getOverviewState();
    assert.deepEqual([!!s.storedView, s.totalMarketKrw, s.lastLoadedAt], [true, 140, null]);
    assert.match(s.error ?? '', /앞서 받은 보유를 보여 줍니다/);
    assert.doesNotMatch(errorWithoutStored(s) ?? '', /보여 줍니다/, '분석은 저장된 보유를 보이지 않으므로 그렇게 말하지 않는다');
    // 하나라도 받으면 평소 규칙 — 받은 것만 합치고 빠진 증권사를 알린다
    nhOk = true;
    await reloadOverview();
    s = getOverviewState();
    assert.deepEqual([s.storedView, s.totalMarketKrw], [null, 60]);
    assert.match(s.error ?? '', /토스증권.*합계에서 빠졌습니다/);
    assert.equal(errorWithoutStored(s), s.error);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(posts, []);
  } finally {
    globalThis.fetch = ok;
  }
});

test('저장된 보유를 남기는 동안에도 CSV로 가져온 보유는 새로 읽은 것으로 바꾼다 — API 증권사만 저장된 행, 순자산은 기록하지 않는다', async () => {
  const { showStoredFirst } = await import('../src/pages/overview/overviewStore');
  const csv = (broker: string, symbol: string, value: number, currency = 'KRW') => ({ ...storedRow, broker, accountId: 'a', symbol, currency, lastPrice: value, marketValue: value, purchaseAmount: value });
  let store: Record<string, unknown[] | null> = { samsung: [csv('samsung', '222220', 10)], kb: [csv('kb', '444440', 5)] };
  const posts: string[] = [];
  const closes: string[] = [];
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    if (path === '/stored-holdings') return Response.json({ rows: [storedRow, csv('samsung', '222220', 10), csv('kb', '444440', 5)], fetchedAt: FETCHED_AT });
    if (path === '/accounts') return Response.json(['toss', 'samsung', 'kb'].map((id) => ({ id, configured: true })));
    if (path === '/accounts/toss') return Response.json({ error: 'offline' }, { status: 500 });
    if (path === '/holdings-store') {
      const rows = store[url.searchParams.get('broker') ?? ''];
      return rows ? Response.json(rows) : Response.json({ error: 'boom' }, { status: 500 });
    }
    if (path === '/cash-balances') return Response.json([]);
    if (path === '/trades-store') return Response.json([{ broker: 'samsung', symbol: '555550' }]);
    if (path === '/market-info/monthly-close-prices') closes.push(url.searchParams.get('symbols') ?? '');
    if (path === '/portfolio-snapshots' && init?.method === 'POST') posts.push(String(init.body));
    return ok(input, init);
  }) as typeof fetch;
  const shown = () => Object.fromEntries(getOverviewState().holdings.map((h) => [h.symbol, h.marketValue]));
  try {
    await showStoredFirst();
    await reloadOverview();
    assert.deepEqual(shown(), { '111110': 80, '222220': 10, '444440': 5 });
    // CSV 가져오기(종목 교체, 달러 포함) + KB 동기화로 전량 매도
    store = { samsung: [csv('samsung', '555550', 30), csv('samsung', 'FAKE', 2, 'USD')], kb: [] };
    await reloadOverview();
    let s = getOverviewState();
    assert.deepEqual(shown(), { '111110': 80, '555550': 30, FAKE: 2 });
    assert.deepEqual([s.totalMarketKrw, s.cash.unsupported], [80 + 30 + 2 * 1000, ['samsung']]);
    assert.deepEqual([s.storedView?.at?.toISOString(), s.lastLoadedAt], [FETCHED_AT, null], '여전히 저장된 보유로 표시한다');
    assert.match(s.error ?? '', /토스증권.*앞서 받은 보유를 보여 줍니다/);
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(closes.includes('555550'), '새로 들어온 종목의 월별 종가도 받는다');
    // 로컬 저장소를 못 읽은 증권사는 지우지 않고 보이던 행을 둔다
    store = { samsung: null, kb: [] };
    await reloadOverview();
    s = getOverviewState();
    assert.deepEqual(shown(), { '111110': 80, '555550': 30, FAKE: 2 });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(posts, []);
  } finally {
    globalThis.fetch = ok;
  }
});
