import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTransport } from '@frontend/api';
import { clearRevoked, revokedBrokers } from '@frontend/brokerSession';
import type { WatchlistEntry } from '@frontend/types';
import {
  carryQuotes,
  markStale,
  mergeQuotes,
  WATCH_UPDATE_PC_TEXT,
  watchBasisText,
  watchCard,
  watchEmptyText,
  watchNotice,
  watchPriceNote,
  type WatchRow,
} from '../src/view/watchlist';

// 모바일 관심종목 문구 — 종목·가격은 가짜 값.

const AT = '2026-12-30T01:00:00.000Z';
const LATER = '2026-12-30T02:00:00.000Z';

const entry = (over: Partial<WatchRow> = {}): WatchRow => ({
  symbol: '000001',
  name: '가짜전자',
  market: 'KOSPI',
  currency: 'KRW',
  addedAt: '2026-01-02T00:00:00.000Z',
  lastPrice: 1000,
  changeRate: 0.0123,
  pricedAt: AT,
  stale: false,
  ...over,
});

test('watchCard: 현재가를 모르면 "-"이고 0원·등락률·남은 비율을 지어내지 않는다', () => {
  const card = watchCard(entry({ lastPrice: null, changeRate: null }), { symbol: '000001', above: 1100, below: null });
  assert.equal(card.priceText, '-');
  assert.equal(card.changeText, null);
  assert.equal(card.gapText, null);
  assert.equal(card.targetText, '목표가 1,100원 이상');
});

test('watchCard: 목표가까지 남은 비율과 도달, 위·아래 둘 다', () => {
  const near = watchCard(entry(), { symbol: '000001', above: 1100, below: 800 });
  assert.equal(near.targetText, '목표가 1,100원 이상 · 800원 이하');
  assert.match(near.gapText!, /^1,100원까지 [\d.]+% 남음$/); // 둘이면 가까운 쪽이 어느 것인지
  assert.match(watchCard(entry(), { symbol: '000001', above: 1100, below: null }).gapText!, /^[\d.]+% 남음$/);
  assert.equal(near.reached, false);
  const hit = watchCard(entry(), { symbol: '000001', above: 1000, below: null });
  assert.equal(hit.gapText, '도달');
  assert.equal(watchCard(entry(), undefined).targetText, null);
});

/** 라우트가 준 모양(화면 필드 없음). */
const fetched = (symbol: string, lastPrice: number | null, changeRate: number | null = null): WatchlistEntry => ({
  symbol, name: '가짜', market: null, currency: 'KRW', addedAt: '2026-01-02T00:00:00.000Z', lastPrice, changeRate,
});

test('mergeQuotes: 못 받은 종목은 예전 현재가·등락률을 짝으로 두고 예전 값으로 표시, 받은 종목은 새 값', () => {
  const shown = mergeQuotes([fetched('A', 1000, 0.01), fetched('B', 2000, 0.02)], [], AT);
  assert.deepEqual(shown.map((r) => [r.lastPrice, r.pricedAt, r.stale]), [[1000, AT, false], [2000, AT, false]]);
  const next = mergeQuotes([fetched('A', null), fetched('B', 2100, 0.05), fetched('C', null)], shown, LATER);
  assert.deepEqual(next.map((r) => [r.lastPrice, r.changeRate, r.pricedAt, r.stale]), [
    [1000, 0.01, AT, true],
    [2100, 0.05, LATER, false],
    [null, null, null, false], // 받은 적 없으면 예전 값도 없다
  ]);
  assert.ok(watchCard(next[0], undefined).staleText?.includes('받은 시세'));
  assert.equal(watchCard(next[1], undefined).staleText, null);
  assert.equal(watchCard(next[2], undefined).staleText, null);
  assert.equal(mergeQuotes([fetched('A', 1010, 0.02)], next, LATER)[0].stale, false); // 다시 받으면 표시가 사라진다
});

test('mergeQuotes: 새 현재가에 등락률만 없으면 예전 등락률을 붙이지 않는다', () => {
  const shown = mergeQuotes([fetched('A', 1000, 0.01)], [], AT);
  assert.deepEqual(mergeQuotes([fetched('A', 1100, null)], shown, LATER).map((r) => [r.lastPrice, r.changeRate, r.stale]), [[1100, null, false]]);
});

test('carryQuotes: 시트를 다시 가져와 목록이 바뀌어도 남은 종목의 시세는 이어 쓴다. markStale은 시세가 있는 줄만', () => {
  const shown = mergeQuotes([fetched('A', 1000, 0.01), fetched('B', 2000)], [], AT);
  const { lastPrice: _p, changeRate: _c, ...stored } = fetched('A', null); // 저장된 목록에는 시세 필드가 없다
  const rows = carryQuotes([fetched('C', null), stored as WatchlistEntry], shown);
  assert.deepEqual(rows.map((r) => [r.symbol, r.lastPrice, r.pricedAt]), [['C', null, null], ['A', 1000, AT]]);
  assert.deepEqual(markStale(rows).map((r) => r.stale), [false, true]);
});

test('listWatchlistQuotes: 200에 실린 밀려남도 배너에 표시한다 — 다른 토스 오류는 표시하지 않는다', async () => {
  clearRevoked('toss');
  let tossError: unknown = { error: '실패', detail: 'ip-not-allowed' };
  setTransport(async () => ({ status: 200, json: { entries: [], tossError } }));
  await api.listWatchlistQuotes();
  assert.deepEqual(revokedBrokers(), []);
  tossError = { error: '끊김', code: 'BROKER_TOKEN_REVOKED', broker: 'toss' };
  await api.listWatchlistQuotes();
  assert.deepEqual(revokedBrokers(), ['toss']);
  clearRevoked('toss');
});

test('안내: 옛 PC 앱이면 업데이트 문구, 받은 적 없으면 가져오기, 받았는데 비었으면 등록한 종목 없음', () => {
  const at = '2026-12-22T06:05:00.000Z';
  assert.equal(watchNotice(null), null);
  assert.equal(watchNotice({ exportedAt: at, targets: [] }), null);
  assert.equal(watchNotice({ exportedAt: null, targets: [], missingAt: at }), WATCH_UPDATE_PC_TEXT);
  assert.match(WATCH_UPDATE_PC_TEXT, /PC 앱을 업데이트하고 다시 내보내 주세요/);
  assert.match(watchEmptyText(null), /가져와 주세요/);
  assert.match(watchEmptyText({ exportedAt: at, targets: [] }), /없습니다/);
  assert.equal(watchBasisText({ exportedAt: null, targets: [], missingAt: at }), null);
  assert.ok(watchBasisText({ exportedAt: at, targets: [] }));
});

test('watchPriceNote: 다 받았으면 없음, 키 없음·한국투자증권만·조회 실패를 가르고, 키 상태를 모르면 짐작하지 않는다', () => {
  const none = [entry({ lastPrice: null, changeRate: null, pricedAt: null })];
  assert.equal(watchPriceNote([entry()], {}, null), null);
  assert.equal(watchPriceNote([], {}, null), null);
  assert.match(watchPriceNote(none, {}, null)!, /키를 넣으면/);
  assert.match(watchPriceNote(none, { toss: true }, null)!, /"-"/);
  assert.match(watchPriceNote(none, null, null)!, /"-"/);
  // 한국투자증권 키만: 해외가 비었을 때만 해외 이야기를, 국내가 비면(등락률만 비어도) 조회 실패를 말한다
  const overseas = entry({ symbol: 'FAKE', lastPrice: null, changeRate: null, pricedAt: null });
  assert.match(watchPriceNote([entry(), overseas], { kis: true }, null)!, /^한국투자증권 키로는.*해외 종목은 토스증권 키가 필요합니다\.$/);
  for (const row of [none[0], entry({ changeRate: null }), entry({ stale: true }), entry({ symbol: '0005A0', lastPrice: null, changeRate: null })]) {
    const text = watchPriceNote([row], { kis: true }, null)!;
    assert.match(text, /한국투자증권에서 일부 시세를 받지 못했습니다/);
    assert.doesNotMatch(text, /해외/);
  }
});

test('watchPriceNote: 토스 허용 IP·밀려남·그 밖의 실패, 예전 값이 있으면 그 설명도. 한국투자증권이 다 채웠으면 없음', () => {
  const stale = [entry({ stale: true })];
  const ip = { error: '토스 오류', detail: '{"code":"ip-not-allowed"}' };
  assert.match(watchPriceNote(stale, { toss: true }, ip)!, /등록해 둔 네트워크.*마지막으로 받은 시세/);
  assert.match(watchPriceNote(stale, { toss: true }, { code: 'BROKER_TOKEN_REVOKED' })!, /다시 연결/);
  assert.match(watchPriceNote(stale, { toss: true }, { error: '500' })!, /잠시 뒤/);
  assert.equal(watchPriceNote([entry()], { toss: true, kis: true }, ip), null);
});
