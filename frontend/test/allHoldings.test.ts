import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// 모든 계좌 보유(allHoldings.ts)의 30초 재사용 캐시 — 비운(resetAllHoldingsCache) 뒤에는 비우기 전에 시작한 받기가 끝나도 캐시에 쓰지 않는지
// ("다른 기기에서 사용 중"을 다시 연결하기 직전에 409로 실패한 결과가 다시 연결 뒤에 재사용되던 문제). api.ts가 불러올 때 window.location.hash를
// 읽으므로 가짜 window와 가짜 fetch를 먼저 둔다. 값은 지어낸 것.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

let holdingsCalls = 0;
let delayMs = 0;
let quantity = 1;
globalThis.fetch = (async (input: string | URL) => {
  const path = new URL(String(input)).pathname.replace(/^\/api/, '');
  const q = quantity;
  if (path === '/holdings-store') holdingsCalls++;
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  const body: unknown =
    path === '/accounts' ? [{ id: 'samsung', configured: true }]
    : path === '/holdings-store' ? [{ broker: 'samsung', accountId: 'a', symbol: '111110', name: '가짜', currency: 'KRW', quantity: q, lastPrice: 100, purchaseAmount: 100, marketValue: 100, profitLossAmount: 0 }]
    : path === '/settings/fx-rate' ? { usdKrwRate: 1000 }
    : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

type Mod = typeof import('../src/allHoldings');
let loadAllHoldings: Mod['loadAllHoldings'];
let resetAllHoldingsCache: Mod['resetAllHoldingsCache'];
before(async () => {
  ({ loadAllHoldings, resetAllHoldingsCache } = await import('../src/allHoldings'));
});

beforeEach(() => {
  resetAllHoldingsCache();
  holdingsCalls = 0;
  delayMs = 0;
  quantity = 1;
});

test('30초 안에는 받은 값을 재사용한다', async () => {
  await loadAllHoldings();
  await loadAllHoldings();
  assert.equal(holdingsCalls, 1);
});

test('비우기 전에 시작한 받기는 끝나도 캐시에 쓰지 않는다 — 기다리던 호출부는 결과를 받는다', async () => {
  delayMs = 20;
  const stale = loadAllHoldings();
  resetAllHoldingsCache();
  assert.equal((await stale).lines[0].quantity, 1, '먼저 부른 쪽은 자기 결과를 받는다');
  quantity = 2;

  delayMs = 0;
  const fresh = await loadAllHoldings();
  assert.equal(holdingsCalls, 2, '비운 뒤에는 캐시가 비어 있어 새로 받는다');
  assert.equal(fresh.lines[0].quantity, 2);
});

test('비운 뒤 새로 시작한 받기가 먼저 끝난 옛 받기에 밀려 진행 중 표시를 잃지 않는다', async () => {
  delayMs = 30;
  const stale = loadAllHoldings();
  resetAllHoldingsCache();
  delayMs = 60;
  const fresh = loadAllHoldings();
  await stale; // 옛 받기의 finally가 새 받기의 pending을 지우면 아래 호출이 또 받는다
  const joined = loadAllHoldings({ skipCache: true }); // 캐시 재사용이 아니라 진행 중 합류를 본다
  await Promise.all([fresh, joined]);
  assert.equal(holdingsCalls, 2, '세 번째 호출은 진행 중인 새 받기에 합류한다');
});

test('리밸런싱용 보유: 모두 실패하면 계산할 보유가 없고(null) 알리며, 일부 실패·보유 없음은 그대로 계산한다', async () => {
  const { holdingsForCalc } = await import('../src/allHoldings');
  const all = await loadAllHoldings();
  assert.deepEqual(holdingsForCalc(all), { lines: all.lines, error: null });
  const unknown = holdingsForCalc({ ...all, lines: [], holdingsUnknown: true, failedBrokers: ['toss'] });
  assert.deepEqual(unknown, { lines: null, error: '토스증권을 불러오지 못해 계산하지 않았습니다.' });
  const partial = holdingsForCalc({ ...all, failedBrokers: ['toss'] });
  assert.equal(partial.lines, all.lines);
  assert.match(partial.error ?? '', /합계에서 빠졌습니다/);
  assert.deepEqual(holdingsForCalc({ ...all, lines: [] }), { lines: [], error: null });
});

test('모두 실패한 결과는 재사용하지 않는다 — 다음에 부르면 바로 다시 받는다', async () => {
  const realFetch = globalThis.fetch;
  let accountCalls = 0;
  globalThis.fetch = (async (input: string | URL) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, '');
    if (path === '/accounts') return new Response(JSON.stringify([{ id: 'toss', configured: true }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (path === '/holdings-store') return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (path === '/accounts/toss') accountCalls++;
    return new Response(JSON.stringify({ error: '가짜 실패' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    assert.equal((await loadAllHoldings()).holdingsUnknown, true);
    const first = accountCalls;
    assert.ok(first > 0);
    await loadAllHoldings();
    assert.ok(accountCalls > first);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('데이터가 바뀌면(가져오기·수정·환율 변경) 30초 안에도 다시 받는다', async () => {
  const { markDataChanged } = await import('../src/pageActivity');
  await loadAllHoldings();
  quantity = 7;
  assert.notEqual((await loadAllHoldings()).lines[0].quantity, 7); // 바뀐 줄 모르면 재사용
  markDataChanged();
  assert.equal((await loadAllHoldings()).lines[0].quantity, 7);
});
