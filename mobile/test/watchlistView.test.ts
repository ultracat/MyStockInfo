import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WatchlistEntry } from '@frontend/types';
import { WATCH_UPDATE_PC_TEXT, watchBasisText, watchCard, watchEmptyText, watchNotice, watchPriceNote, withoutPrices } from '../src/view/watchlist';

// 모바일 관심종목 문구 — 종목·가격은 가짜 값.

const entry = (over: Partial<WatchlistEntry> = {}): WatchlistEntry => ({
  symbol: '000001',
  name: '가짜전자',
  market: 'KOSPI',
  currency: 'KRW',
  addedAt: '2026-01-02T00:00:00.000Z',
  lastPrice: 1000,
  changeRate: 0.0123,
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
  assert.match(near.gapText!, /남음$/);
  assert.equal(near.reached, false);
  const hit = watchCard(entry(), { symbol: '000001', above: 1000, below: null });
  assert.equal(hit.gapText, '도달');
  assert.equal(watchCard(entry(), undefined).targetText, null);
});

test('withoutPrices: 저장된 목록에는 가격 필드가 없다 — 모르는 가격(null)으로', () => {
  const { lastPrice: _p, changeRate: _c, ...stored } = entry();
  assert.deepEqual(withoutPrices([stored as WatchlistEntry]).map((e) => [e.lastPrice, e.changeRate]), [[null, null]]);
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

test('watchPriceNote: 키가 없을 때·한국투자증권만 있을 때·조회 실패를 가르고, 키 상태를 모르면 짐작하지 않는다', () => {
  const none = [entry({ lastPrice: null })];
  assert.equal(watchPriceNote([entry()], {}), null);
  assert.equal(watchPriceNote([], {}), null);
  assert.match(watchPriceNote(none, {})!, /키를 넣으면/);
  assert.match(watchPriceNote(none, { kis: true })!, /국내 종목/);
  assert.match(watchPriceNote(none, { toss: true })!, /받지 못한/);
  assert.match(watchPriceNote(none, null)!, /받지 못한/);
});
