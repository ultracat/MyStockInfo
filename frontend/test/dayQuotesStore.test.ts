import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// "오늘 손익" 시세 저장소(pages/overview/dayQuotesStore.ts) — 같은 보유로는 한 번만, 늦게 온 옛 응답은 버리고, 실패하면 비우는지. 값은 지어낸 것.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

/** 요청마다 테스트가 직접 답한다. */
let waiting: Array<{ symbols: string; reply: (price: number | null, tossError?: unknown) => void }> = [];
globalThis.fetch = ((input: string | URL) =>
  new Promise<Response>((resolve) => {
    const symbols = new URL(String(input)).searchParams.get('symbols') ?? '';
    waiting.push({
      symbols,
      reply: (price, tossError = null) =>
        resolve(
          new Response(
            JSON.stringify(price === null ? { error: '실패' } : { quotes: symbols.split(',').map((symbol) => ({ symbol, price, previousClose: 100, currency: 'KRW', source: 'kis' })), untraded: [], tossError }),
            { status: price === null ? 500 : 200, headers: { 'Content-Type': 'application/json' } }
          )
        ),
    });
  })) as typeof fetch;

let store: typeof import('../src/pages/overview/dayQuotesStore');
let session: typeof import('../src/brokerSession');
before(async () => {
  store = await import('../src/pages/overview/dayQuotesStore');
  session = await import('../src/brokerSession');
});
beforeEach(() => {
  store.resetDayQuotes();
  waiting = [];
});
const at = (n: number) => new Date(1_800_000_000_000 + n);
const price = (s: string) => {
  const q = store.getDayQuotesState().quotes.get(s);
  return q === 'untraded' ? q : q?.price;
};

test('같은 보유로는 한 번만 받고, 보유를 새로 받으면 다시 받는다', async () => {
  const first = store.loadDayQuotes(['111110', '222220'], at(1));
  await store.loadDayQuotes(['111110', '222220'], at(1)); // 화면을 옮겼다 돌아온 것 — 받는 중이면 건너뛴다
  assert.equal(waiting.length, 1);
  assert.equal(store.getDayQuotesState().loading, true);
  waiting[0].reply(110);
  await first;
  assert.deepEqual([price('111110'), store.getDayQuotesState().loading], [110, false]);
  const second = store.loadDayQuotes(['111110', '222220'], at(2));
  assert.equal(price('111110'), 110, '새 시세가 올 때까지 앞의 것을 둔다');
  waiting[1].reply(120);
  await second;
  assert.equal(price('111110'), 120);
});

test('늦게 온 옛 응답은 새 응답을 덮어쓰지 않는다', async () => {
  const old = store.loadDayQuotes(['111110'], at(1));
  const now = store.loadDayQuotes(['222220'], at(2));
  waiting[1].reply(120);
  await now;
  waiting[0].reply(110);
  await old;
  assert.deepEqual([price('111110'), price('222220'), store.getDayQuotesState().loading], [undefined, 120, false]);
});

test('실패하면 앞의 시세도 비우고(—), 채울 종목이 없으면 부르지 않는다', async () => {
  const first = store.loadDayQuotes(['111110'], at(1));
  waiting[0].reply(110);
  await first;
  const failed = store.loadDayQuotes(['111110'], at(2));
  waiting[1].reply(null);
  await failed;
  assert.deepEqual([store.getDayQuotesState().quotes.size, store.getDayQuotesState().loading], [0, false]);
  await store.loadDayQuotes([], at(3));
  assert.equal(waiting.length, 2);
});

test('토스가 다른 기기에 밀려났으면 배너에 표시만 한다 — 받은 시세는 그대로', async () => {
  const p = store.loadDayQuotes(['111110'], at(1));
  waiting[0].reply(110, { error: '끊김', code: 'BROKER_TOKEN_REVOKED', broker: 'toss' });
  await p;
  assert.equal(price('111110'), 110);
  assert.deepEqual(session.revokedBrokers(), ['toss']);
  assert.equal(waiting.length, 1);
});

test('아직 받지 않은 보유는 받기 전부터 "받는 중"으로 친다 — 받기 시작했거나 채울 종목이 없으면 아니다', async () => {
  assert.equal(store.isDayQuotesPending(['111110'], at(1)), true);
  assert.equal(store.isDayQuotesPending(['111110'], null), false);
  assert.equal(store.isDayQuotesPending([], at(1)), false);
  const p = store.loadDayQuotes(['111110'], at(1));
  waiting[0].reply(110);
  await p;
  assert.equal(store.isDayQuotesPending(['111110'], at(1)), false);
});
