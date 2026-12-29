import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyManualAssetDraft, cashNotes, resolveCash, snapshotTotal, summarizeCash, totalAssets, type AccountCash } from '../src/calc/totalAssets';
import { CASH_TARGET_SYMBOL, currentWeights, rebalance } from '../src/calc/rebalance';
import type { CashBalanceRecord, ManualAsset } from '../src/types';

// 총자산(calc/totalAssets.ts)과 리밸런싱의 현금 목표 — 값은 지어낸 것.
const NOW = new Date('2026-12-30T06:00:00.000Z').getTime();
const HOUR_AGO = new Date(NOW - 3_600_000).toISOString();
const OLD = new Date(NOW - 31 * 86_400_000).toISOString();
const live = (broker: AccountCash['broker'], accountId: string, krw: number | null, usd: number | null = 0) => ({ broker, accountId, krw, usd });
const known = (over: Partial<CashBalanceRecord>): CashBalanceRecord => ({ broker: 'toss', accountId: '1', krw: { amount: 700, fetchedAt: HOUR_AGO }, usd: null, ...over });
const summary = (cash: AccountCash[], unsupported: Parameters<typeof summarizeCash>[1] = []) => summarizeCash(cash, unsupported);
const asset = (kind: ManualAsset['kind'], amountKrw: number, id: string = kind): ManualAsset => ({ id, name: id, kind, amountKrw, updatedOn: '2026-12-01' });
const total = (cash: AccountCash[], manualAssets: ManualAsset[] | null = [], fxRate: number | null = 1000, unsupported: Parameters<typeof summarizeCash>[1] = []) =>
  totalAssets({ stockKrw: 10_000, cash: summary(cash, unsupported), manualAssets, fxRate });

test('resolveCash: 받은 값은 그대로, 못 받은 통화만 마지막 값과 시각으로', () => {
  const r = resolveCash([live('toss', '1', null, 5), live('nh', '9', 0, null)], [known({})], [], NOW);
  assert.deepEqual(r[0], { broker: 'toss', accountId: '1', krw: 700, usd: 5, krwAsOf: HOUR_AGO, usdAsOf: null });
  assert.deepEqual(r[1], { broker: 'nh', accountId: '9', krw: 0, usd: null, krwAsOf: null, usdAsOf: null });
});

test('resolveCash: 30일 넘은 값은 모름, 목록부터 실패한 증권사는 남겨 둔 계좌로(없으면 모름 한 줄)', () => {
  assert.equal(resolveCash([live('toss', '1', null)], [known({ krw: { amount: 1, fetchedAt: OLD } })], [], NOW)[0].krw, null);
  const r = resolveCash([], [known({}), known({ accountId: '2' })], ['toss', 'kis'], NOW);
  assert.deepEqual(r.map((c) => [c.broker, c.accountId, c.krw]), [['toss', '1', 700], ['toss', '2', 700], ['kis', '', null]]);
});

test('총자산 = 주식 + 예수금(달러 환산) + 직접 입력 − 대출', () => {
  const t = total(resolveCash([live('toss', '1', 500, 2)], [], [], NOW), [asset('DEPOSIT', 3000), asset('REAL_ESTATE', 1000), asset('LOAN', 20_000)]);
  assert.deepEqual([t.cashKrw, t.manualKrw, t.loanKrw, t.totalKrw], [2500, 4000, 20_000, -3500]);
  assert.equal(snapshotTotal(t, 3), -3500);
});

test('모르는 예수금은 0이 아니라 null이고, 빠진 증권사를 알린다', () => {
  const t = total(resolveCash([live('toss', '1', null, null)], [], [], NOW), [], 1000, ['kb']);
  assert.equal(t.cashKrw, null);
  assert.deepEqual(cashNotes(t.cash, {}, NOW), ['예수금을 받지 못해 일부 또는 전부 빠졌습니다: 토스증권', '예수금을 알 수 없어 뺐습니다: KB증권']);
});

test('기록할 총자산: 모르는 것·마지막 값·환율 없음·직접 입력 자산 못 받음이면 undefined', () => {
  const cashOf = (l: ReturnType<typeof live>, k: CashBalanceRecord[] = []) => resolveCash([l], k, [], NOW);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', null))), 0), undefined);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', null), [known({})])), 0), undefined);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', 1, null), [known({ usd: { amount: 1, fetchedAt: HOUR_AGO } })])), 0), undefined);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', 1, 2)), [], null), 0), undefined);
  // 달러 조회 실패 — 남은 값이 없거나 30일이 지났어도 빠진 총자산을 기록하지 않는다
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', 1, null))), 0), undefined);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', 1, null), [known({ usd: { amount: 1, fetchedAt: OLD } })])), 0), undefined);
  assert.equal(snapshotTotal(total(cashOf(live('toss', '1', 1)), null), 0), undefined);
});

test('기록할 총자산: CSV 증권사와 달러 줄이 없는 계좌는 막지 않고, 더할 것이 없으면 null', () => {
  assert.equal(snapshotTotal(total(resolveCash([{ ...live('kis', '1', 500, null), usdNone: true }], [], [], NOW), [], null, ['kb']), 0), 10_500);
  assert.equal(snapshotTotal(total([], [], null, ['kb']), 0), null);
  assert.equal(snapshotTotal(total([], [asset('CASH', 0)]), 1), 10_000);
});

test('달러 줄이 없는 계좌는 모르는 것으로 알리지 않고, 키움 달러의 마지막 값은 하루만 쓴다', () => {
  const none = resolveCash([{ ...live('kis', '1', 5, null), usdNone: true }], [known({ broker: 'kis', usd: { amount: 9, fetchedAt: HOUR_AGO } })], [], NOW);
  assert.equal(none[0].usd, null);
  assert.deepEqual(cashNotes(summary(none), {}, NOW), []);
  const kiwoom = (fetchedAt: string) => resolveCash([live('kiwoom', '1', 5, null)], [known({ broker: 'kiwoom', usd: { amount: 9, fetchedAt } })], [], NOW)[0];
  assert.deepEqual([kiwoom(HOUR_AGO).usd, kiwoom(HOUR_AGO).usdAsOf], [9, HOUR_AGO]);
  assert.equal(kiwoom(new Date(NOW - 25 * 3_600_000).toISOString()).usd, null);
});

test('마지막 값을 쓴 증권사는 가장 오래된 시각 하나로 알리고, krwOnly면 달러 문구가 없다', () => {
  const c = summary(resolveCash([live('toss', '1', 5, null), live('kis', '2', 5, null)], [known({ usd: { amount: 1, fetchedAt: HOUR_AGO } })], [], NOW));
  const notes = cashNotes(c, { usdUnconverted: true }, NOW);
  assert.equal(notes.length, 3);
  assert.match(notes[0], /달러 예수금을 알 수 없어.*한국투자증권/);
  assert.match(notes[2], /토스증권 예수금 — 마지막 조회 .*1시간 전/);
  assert.deepEqual(cashNotes(c, { krwOnly: true, usdUnconverted: true }, NOW), []);
});

test('직접 입력 자산: 추가·수정·검증, 금액이 그대로면 기준일을 바꾸지 않는다', () => {
  const list = [asset('DEPOSIT', 1000, 'x')];
  const draft = { id: null, name: ' 전세 ', kind: 'OTHER' as const, amount: '2,000' };
  const added = applyManualAssetDraft(list, draft, '2026-12-30', 'n1');
  assert.deepEqual('list' in added && added.list[1], { id: 'n1', name: '전세', kind: 'OTHER', amountKrw: 2000, updatedOn: '2026-12-30' });
  const edit = (amount: string) => applyManualAssetDraft(list, { id: 'x', name: '이름', kind: 'DEPOSIT', amount }, '2026-12-30', 'n1');
  const renamed = edit('1000');
  assert.deepEqual('list' in renamed && renamed.list, [{ ...list[0], name: '이름' }]);
  const changed = edit('5');
  assert.equal('list' in changed && changed.list[0].updatedOn, '2026-12-30');
  for (const amount of ['', '-1', 'abc', '1e14']) assert.ok('error' in edit(amount), amount);
  assert.ok('error' in applyManualAssetDraft(list, { ...draft, name: ' ' }, '2026-12-30', 'n1'));
});

// ---- 리밸런싱의 현금 목표 ----
const h = (symbol: string, value: number) => ({ symbol, name: symbol, currency: 'KRW', quantity: value / 100, lastPrice: 100, marketValue: value });
const w = (symbol: string, weight: number) => ({ symbol, name: symbol, weight });

test('현금 목표가 없으면 예수금을 넘겨도 결과가 같다', () => {
  const holdings = [h('A', 600), h('CASH', 200)];
  const targets = [w('A', 50), w('CASH', 50)];
  assert.deepEqual(rebalance(holdings, targets, null, 100, 9999), rebalance(holdings, targets, null, 100));
});

test('현금 목표: 예수금을 함께 맞추고, 전체 평가금액에는 넣지 않는다', () => {
  const r = rebalance([h('A', 600), h('B', 400)], [w('A', 80), w(CASH_TARGET_SYMBOL, 20)], null, 0, 400);
  assert.deepEqual([r.baseKrw, r.totalKrw, r.cashIgnored], [1000, 1000, false]);
  const cash = r.rows.find((x) => x.symbol === CASH_TARGET_SYMBOL)!;
  assert.deepEqual([cash.valueKrw, cash.currentPct, cash.diffKrw, cash.diffShares], [400, 40, -200, null]);
  assert.equal(r.rows.find((x) => x.symbol === 'A')!.diffKrw, 200);
  const pct = currentWeights(r.rows);
  assert.deepEqual([pct.A, pct[CASH_TARGET_SYMBOL], pct.B].map((v) => Math.round(v * 10) / 10), [42.8, 28.6, 28.6]);
});

test('예수금을 모르면 현금 목표를 빼고 계산하고 알린다', () => {
  const r = rebalance([h('A', 600)], [w('A', 80), w(CASH_TARGET_SYMBOL, 20)], null);
  assert.equal(r.cashIgnored, true);
  assert.deepEqual(r.rows.map((x) => [x.symbol, x.targetPct, x.diffKrw]), [['A', 100, 0]]);
  // "현재 비중으로 채우기"가 적어 둔 현금 목표를 지우지 않는다
  assert.deepEqual(currentWeights(r.rows, 20), { A: 80, [CASH_TARGET_SYMBOL]: 20 });
  assert.deepEqual(currentWeights(r.rows), { A: 100 });
});

test('현재 비중으로 채우기 — 목표가 일부만 있어도 합이 100%이고, 작은 종목도 0%가 되지 않는다', () => {
  const total = (o: Record<string, number>) => Math.round(Object.values(o).reduce((a, v) => a + v, 0) * 10) / 10;
  // 셋이 똑같으면 33.3 × 3 = 99.9였다
  const thirds = currentWeights(rebalance([h('A', 100), h('B', 100), h('C', 100)], [], null).rows);
  assert.equal(total(thirds), 100);
  // 목표 있는 종목과 없는 종목의 currentPct는 기준이 달라 그대로 더하면 100%를 넘었다
  const mixed = currentWeights(rebalance([h('A', 600), h('B', 400)], [w('A', 50)], null).rows);
  assert.deepEqual(mixed, { A: 60, B: 40 });
  const tiny = currentWeights(rebalance([h('A', 99_990), h('B', 10)], [], null).rows);
  assert.deepEqual(tiny, { A: 99.9, B: 0.1 });
  assert.equal(total(currentWeights(rebalance([h('A', 1), h('B', 1), h('C', 1)], [w(CASH_TARGET_SYMBOL, 15.5)], null).rows, 15.5)), 100);
  assert.deepEqual(currentWeights([]), {});
});
