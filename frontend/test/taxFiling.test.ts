import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildTaxFiling, estimateSettlement, filingBrokers, filingCsv, filingFxDates, filingNotes, FILING_CSV_HEADER, settlementOf, type CostMethod, type FilingInput } from '../src/calc/taxFiling';
import { isKrBankDay, isUsSettlementDay, usTradeDateOf } from '../src/calc/settlementCalendar';
import { setHideAmounts } from '../src/format';
import type { BrokerId, StoredTrade } from '../src/types';

// 해외주식 양도세 신고 자료 — 계좌·종목·금액은 모두 지어낸 것.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

let seq = 0;
const trade = (side: 'BUY' | 'SELL', executedAt: string, quantity: number, price: number, over: Partial<StoredTrade> = {}): StoredTrade => ({
  broker: 'kis', accountId: '123-45-678901', id: `t${++seq}`, symbol: 'FAKE', name: '가짜', side, quantity, price, amount: quantity * price,
  currency: 'USD', commission: 0, tax: 0, executedAt, ...over,
});
const held = (quantity: number, over: Partial<StoredTrade> = {}) => ({ broker: 'kis' as BrokerId, accountId: '123-45-678901', symbol: 'FAKE', quantity, ...over });
/** 이 계좌의 보유를 받았다는 표시 — 다른 종목 하나. */
const other = held(1, { symbol: 'OTHER' });
const run = (trades: StoredTrade[], over: Partial<FilingInput> & { method?: CostMethod; rate?: (d: string) => number | null; today?: string } = {}) => {
  const { method = 'FIFO', rate = () => 1000, today = '2026-12-31', ...input } = over;
  return buildTaxFiling({
    trades, isGeneral: () => true, holdings: [other], year: 2026, methodOf: () => method, today, ...input,
    rateOn: (d) => { const v = rate(d); return v === null ? null : { rate: v, asOf: d }; },
  });
};

const days = (broker: BrokerId, date: string) => {
  const s = estimateSettlement(broker, date)!;
  return { date: s.date, earliest: s.earliest };
};

test('결제일 — 현지 T+1 다음의 한국 영업일, 2024-05-28 전 거래는 하루 더', () => {
  assert.deepEqual(days('kis', '2026-06-08'), { date: '2026-06-10', earliest: '2026-06-09' });
  assert.equal(estimateSettlement('kis', '2024-05-24')!.date, '2024-05-30'); // 금 → (메모리얼 데이) 화·수 → 목
  assert.equal(estimateSettlement('kis', '2024-05-28')!.date, '2024-05-30');
  assert.equal(estimateSettlement('kis', '2026-06-11')!.date, '2026-06-15'); // 현지 금요일 결제 → 월요일
  assert.equal(estimateSettlement('kis', '2026-09-22')!.date, '2026-09-28'); // 추석 연휴
  assert.equal(estimateSettlement('toss', '2026-06-13')!.date, '2026-06-16'); // 한국 토요일 새벽 = 미국 금요일
  for (const bad of ['', '2026-02-30', '20260608']) assert.equal(estimateSettlement('kis', bad), null);
});

test('연말 — 현지 12/29까지 그해, 12/30은 다음 해이고 확인 표시', () => {
  assert.deepEqual(days('kis', '2026-12-29'), { date: '2026-12-31', earliest: '2026-12-30' });
  assert.deepEqual(days('kis', '2026-12-30'), { date: '2027-01-04', earliest: '2026-12-31' });
  // 매매 날짜가 한국 날짜일 수 있으면 12/31 거래도 그해 결제였을 수 있다
  assert.equal(estimateSettlement('toss', '2026-12-31')!.earliest, '2026-12-31');
  assert.equal(estimateSettlement('kis', '2026-12-31')!.earliest, '2027-01-04');

  const trades = [trade('BUY', '2026-01-05', 10, 10), trade('SELL', '2026-12-30', 10, 20)];
  const before = run(trades, { today: '2027-02-01' });
  assert.equal(before.rows.length, 0);
  assert.equal(before.totals.gainKrw, 0);
  assert.deepEqual(before.maybeRows[0].remarks, ['year']);
  const after = run(trades, { year: 2027, today: '2027-02-01' });
  assert.equal(after.rows.length, 1);
  assert.deepEqual(after.rows[0].remarks, ['year']);
});

test('산 날과 판 날 각각의 결제일 환율, 수수료는 필요경비로', () => {
  const rates: Record<string, number> = { '2026-01-07': 1400, '2026-06-10': 1500 };
  const f = run([trade('BUY', '2026-01-05', 10, 100, { commission: 1 }), trade('SELL', '2026-06-08', 10, 120, { commission: 2, tax: 1 })], { rate: (d) => rates[d] ?? null });
  const [r] = f.rows;
  assert.deepEqual([r.proceedsKrw, r.costKrw, r.expensesKrw, r.gainKrw], [1_800_000, 1_400_000, 1400 + 4500, 394_100]);
  assert.deepEqual([r.sellRate, r.buyRate, r.acquiredFrom, r.settlement.date], [1500, 1400, '2026-01-07', '2026-06-10']);
});

const twoLots = () => [trade('BUY', '2026-01-05', 10, 100), trade('BUY', '2026-02-02', 10, 200), trade('SELL', '2026-06-08', 15, 300), trade('SELL', '2026-07-06', 5, 300)];

test('선입선출은 산 묶음마다 한 줄, 이동평균은 매도마다 한 줄 — 다 팔면 합계가 같다', () => {
  const fifo = run(twoLots());
  assert.deepEqual(fifo.rows.map((r) => [r.quantity, r.costKrw]), [[10, 1_000_000], [5, 1_000_000], [5, 1_000_000]]);
  const avg = run(twoLots(), { method: 'AVERAGE' });
  assert.deepEqual(avg.rows.map((r) => [r.quantity, r.costKrw, r.acquiredFrom, r.acquiredTo]), [[15, 2_250_000, '2026-01-07', '2026-02-04'], [5, 750_000, '2026-01-07', '2026-02-04']]);
  assert.deepEqual(avg.totals, fifo.totals);
});

test('산 날 환율은 고시된 값 그대로 — 원 단위로 반올림한 금액에서 되돌려 계산하지 않는다', () => {
  assert.equal(run([trade('BUY', '2026-01-05', 1, 1), trade('SELL', '2026-06-08', 1, 1)], { rate: () => 1400.5 }).rows[0].buyRate, 1400.5);
});

test('소수 수량과 끝수 — 줄을 더하면 합계이고 외화 전체의 환산액과 같다', () => {
  const buys = [0.333333, 0.1, 0.2, 1.7].map((q, i) => trade('BUY', `2026-0${i + 1}-05`, q, 33.33, { commission: 0.07 }));
  const total = buys.reduce((s, t) => s + t.quantity, 0);
  const sells = [trade('SELL', '2026-06-08', 0.5, 41.17, { commission: 0.03 }), trade('SELL', '2026-06-09', 0.7, 41.17), trade('SELL', '2026-06-10', total - 1.2, 41.17)];
  for (const method of ['FIFO', 'AVERAGE'] as const) {
    const f = run([...buys, ...sells], { method, rate: () => 1377.7 });
    assert.equal(f.excluded.length, 0);
    assert.ok(f.rows.every((r) => [r.proceedsKrw, r.costKrw, r.expensesKrw, r.gainKrw].every(Number.isInteger)));
    assert.equal(f.totals.costKrw, buys.reduce((s, t) => s + Math.round(t.amount * 1377.7), 0));
    assert.equal(f.totals.proceedsKrw, sells.reduce((s, t) => s + Math.round(t.amount * 1377.7), 0));
    assert.equal(f.totals.gainKrw, f.totals.proceedsKrw - f.totals.costKrw - f.totals.expensesKrw);
  }
});

test('계좌마다 따로 세고, 일반 계좌의 해외 종목만', () => {
  const f = run([
    trade('BUY', '2026-01-05', 1, 100), trade('BUY', '2026-01-05', 1, 500, { accountId: 'B' }),
    trade('SELL', '2026-06-08', 1, 600), trade('SELL', '2026-06-08', 1, 600, { accountId: 'B' }),
    trade('BUY', '2026-01-05', 1, 100, { accountId: 'ISA' }), trade('SELL', '2026-06-08', 1, 600, { accountId: 'ISA' }),
    trade('BUY', '2026-01-05', 1, 100, { symbol: '000000', currency: 'KRW' }), trade('SELL', '2026-06-08', 1, 600, { symbol: '000000', currency: 'KRW' }),
  ], { isGeneral: (_b, a) => a !== 'ISA' });
  assert.deepEqual(f.rows.map((r) => [r.accountId, r.costKrw]), [['123-45-678901', 100_000], ['B', 500_000]]);
});

test('계산할 수 없는 매도는 이유와 함께 빠진다', () => {
  const reasons = (f: ReturnType<typeof run>) => [f.rows.length, f.excluded.map((e) => e.reason)];
  const buy = trade('BUY', '2026-01-05', 10, 100);
  const sell = trade('SELL', '2026-06-08', 5, 300);
  // 매수 부족 — 같은 묶음의 앞 매도까지(분할이면 앞 매도의 원가도 틀리다)
  assert.deepEqual(reasons(run([buy, sell, trade('SELL', '2026-06-15', 35, 30)])), [0, ['oversold', 'oversold']]);
  // 분할 흔적 — 매매로는 5주, 보유는 35주
  assert.deepEqual(reasons(run([buy, sell], { holdings: [held(35)] })), [0, ['quantity']]);
  assert.deepEqual(reasons(run([buy, trade('SELL', '2026-06-08', 10, 300)], { holdings: [held(30)] })), [0, ['quantity']]);
  assert.deepEqual(reasons(run([buy, trade('BUY', '2026-03-03', 30, 0), sell], { holdings: [held(35)] })), [0, ['zero-cost']]);
  assert.deepEqual(reasons(run([buy, sell], { holdings: [held(5)], rate: (d) => (d === '2026-01-07' ? null : 1000) })), [0, ['fx']]);
  assert.deepEqual(reasons(run([buy, sell], { holdings: [held(5)], rate: (d) => (d === '2026-06-10' ? null : 1000) })), [0, ['fx']]);
  assert.deepEqual(reasons(run([buy, sell], { holdings: [held(5)], today: '2026-06-09' })), [0, ['unsettled']]);
  assert.deepEqual(reasons(run([buy, { ...sell, executedAt: '날짜 없음' }], { holdings: [held(5)] })), [0, ['date']]);
  assert.deepEqual(reasons(run([{ ...buy, currency: 'JPY' }, { ...sell, currency: 'JPY' }], { holdings: [held(5)] })), [0, ['currency']]);
  assert.deepEqual(reasons(run([buy, { ...sell, amount: 0, price: 0 }], { holdings: [held(5)] })), [0, ['amount']]);
  assert.deepEqual(reasons(run([buy, sell], { holdings: [held(5)] })), [1, []]);
});

test('확인할 것을 줄에 남긴다 — 보유를 모름, 수수료 없음, 앞 묶음', () => {
  const buy = trade('BUY', '2026-01-05', 10, 100);
  const sell = trade('SELL', '2026-06-08', 5, 300, { commission: null });
  assert.deepEqual(run([buy, sell], { holdings: null }).rows[0].remarks, ['fee', 'unverified']);
  const prev = buildTaxFiling({ trades: [buy, sell], isGeneral: () => true, holdings: [held(5)], year: 2026, methodOf: () => 'FIFO', today: '2026-12-31', rateOn: () => ({ rate: 1000, asOf: '2026-01-02' }) });
  assert.deepEqual([prev.rows.length, prev.excluded.map((e) => e.reason)], [0, ['fx']]); // 다음 고시일을 끝내 찾지 못했다
  // 0으로 끝난 앞 묶음은 남기되 표시한다
  const f = run([buy, trade('SELL', '2026-03-03', 10, 300), trade('BUY', '2026-04-01', 5, 300), trade('SELL', '2026-06-08', 1, 300)], { holdings: [held(34)] });
  assert.deepEqual([f.rows.map((r) => r.remarks), f.excluded.map((e) => e.reason)], [[['unverified']], ['quantity']]);
});

test('환율은 그 해 매도와 그 앞 매수의 결제일만 묻는다', () => {
  const trades = [
    trade('BUY', '2025-01-06', 10, 100), trade('SELL', '2025-03-03', 1, 100), trade('SELL', '2026-06-08', 1, 100), trade('BUY', '2026-08-03', 1, 100),
    trade('BUY', '2025-01-06', 1, 100, { symbol: 'KEEP' }),
  ];
  assert.deepEqual(filingFxDates({ trades, isGeneral: () => true, year: 2026 }, '2026-12-31'), ['2025-01-08', '2026-06-10']);
});

test('지난해 매도의 환율이 없어도 남은 수량의 원가는 맞는다', () => {
  const trades = [trade('BUY', '2025-01-06', 10, 100), trade('BUY', '2025-02-03', 10, 200), trade('SELL', '2025-03-03', 10, 100), trade('SELL', '2026-06-08', 10, 300)];
  const need = new Set(filingFxDates({ trades, isGeneral: () => true, year: 2026 }, '2026-12-31'));
  assert.equal(run(trades, { rate: (d) => (need.has(d) ? 1000 : null) }).rows[0].costKrw, 2_000_000);
});

const text = { broker: (b: BrokerId) => b, account: (_b: BrokerId, a: string) => a };

test('CSV — 줄·확인할 줄·뺀 줄·합계가 한 표이고 줄 합이 합계와 같다', () => {
  const f = run([
    ...twoLots(), trade('BUY', '2026-01-05', 1, 10, { symbol: 'LATE' }), trade('SELL', '2026-12-30', 1, 20, { symbol: 'LATE' }), trade('SELL', '2026-05-04', 1, 20, { symbol: 'NOBUY' }),
  ], { today: '2027-02-01' });
  const csv = filingCsv(f, text);
  assert.ok(csv.every((r) => r.length === FILING_CSV_HEADER.length));
  const col = (name: string) => FILING_CSV_HEADER.indexOf(name);
  const kinds = csv.slice(1).map((r) => r[0]);
  assert.deepEqual(kinds, ['합계 포함', '합계 포함', '합계 포함', '귀속 연도 확인 필요(합계 제외)', '계산 못 함(합계 제외)', '2026년 합계', '추정 세액']);
  const total = csv.find((r) => r[0] === '2026년 합계')!;
  for (const name of ['양도가액(원)', '취득가액(원)', '필요경비(원)', '양도소득금액(원)'])
    assert.equal(csv.filter((r) => r[0] === '합계 포함').reduce((s, r) => s + Number(r[col(name)]), 0), Number(total[col(name)]));
  assert.match(total[col('비고')], /뺀 매도 1건/);
  const tax = csv.at(-1)!; // 세액은 양도소득금액 칸에 섞이지 않는다
  assert.deepEqual([tax[col('양도소득금액(원)')], tax[col('추정 세액(원)')]], ['', String(f.totals.taxKrw)]);
  assert.ok(csv.slice(1, -1).every((r) => r[col('추정 세액(원)')] === ''));
  assert.match(csv[4][col('비고')], /귀속 연도 확인 필요/);
});

test('추정 세액 — 250만 원 공제 뒤 22%, 손실이면 0', () => {
  assert.equal(run([trade('BUY', '2026-01-05', 1, 1000), trade('SELL', '2026-06-08', 1, 4500)]).totals.taxKrw, 220_000);
  assert.equal(run([trade('BUY', '2026-01-05', 1, 1000), trade('SELL', '2026-06-08', 1, 500)]).totals.taxKrw, 0);
});

test('화면 — 뺀 매도와 연도 확인을 알리고, 금액 가리기를 따른다', async () => {
  const { TaxFilingView } = await import('../src/pages/realized/TaxFilingCard');
  const f = run([trade('BUY', '2026-01-05', 1, 987.654), trade('SELL', '2026-06-08', 1, 987.654), trade('BUY', '2026-01-05', 1, 1, { symbol: 'L' }), trade('SELL', '2026-12-30', 1, 1, { symbol: 'L' }), trade('SELL', '2026-05-04', 1, 20, { symbol: 'NOBUY' })], { today: '2027-02-01' });
  const html = () => renderToStaticMarkup(createElement(TaxFilingView, { filing: f, accountLabels: [] }));
  assert.match(html(), /합계에서 뺀 매도 1건이 있어 완전하지 않습니다/);
  assert.match(html(), /귀속 연도 확인 필요/);
  assert.match(html(), /매수 기록보다 많이/);
  assert.ok(html().indexOf('귀속 연도 확인 필요') < html().indexOf('양도가액')); // 안내는 합계 위
  assert.doesNotMatch(html(), /NaN|undefined/);
  assert.match(html(), /987,654/);
  setHideAmounts(true);
  try {
    assert.doesNotMatch(html(), /987/);
  } finally {
    setHideAmounts(false);
  }
});

const remarksOf = (f: ReturnType<typeof run>) => f.rows.map((r) => r.remarks);
const reasonsOf = (f: ReturnType<typeof run>) => f.excluded.map((e) => e.reason);

test('결제 달력 — 콜럼버스 데이·재향군인의 날은 미국 결제가 없고, 지난 해 한국 휴일을 안다', () => {
  assert.deepEqual(['2026-10-12', '2026-11-11', '2018-11-12', '2023-11-10', '2026-10-13'].map(isUsSettlementDay), [false, false, false, true, true]);
  assert.equal(estimateSettlement('kis', '2026-10-08')!.date, '2026-10-12'); // 한글날(10/9) 뒤 월요일
  assert.equal(estimateSettlement('kis', '2026-10-09')!.date, '2026-10-14'); // 월요일은 결제 없음 → 현지 화 → 수
  assert.equal(estimateSettlement('kis', '2026-11-10')!.date, '2026-11-13');
  // 임시공휴일·대체공휴일·선거일 — 거래소 휴장일 표
  assert.deepEqual(['2025-01-27', '2024-10-01', '2022-03-09', '2023-05-29', '2020-08-17', '2025-06-04'].map(isKrBankDay), [false, false, false, false, false, true]);
  assert.equal(estimateSettlement('kis', '2025-10-01')!.date, '2025-10-10'); // 개천절·추석·한글날
  for (const d of ['2025-12-31', '2023-12-29', '2022-12-30']) assert.equal(isKrBankDay(d), true); // 연말 휴장일은 증시만 쉰다
  // 거래일 + 3 (2017-09-05 전), + 2, + 1
  assert.deepEqual(['2017-06-01', '2017-09-05', '2024-05-24', '2024-05-28'].map((d) => estimateSettlement('kis', d)!.date), ['2017-06-07', '2017-09-08', '2024-05-30', '2024-05-30']);
});

test('휴일 표가 없는 해의 결제일은 확인 표시', () => {
  assert.equal(estimateSettlement('kis', '2009-06-01')!.noCalendar, true);
  assert.equal(estimateSettlement('kis', '2022-06-01')!.noCalendar, false);
  const f = run([trade('BUY', '2009-06-01', 1, 10), trade('SELL', '2026-06-08', 1, 20)]);
  assert.deepEqual(remarksOf(f), [['calendar']]);
  assert.ok(filingNotes(f).some((n) => n.title.includes('휴일 자료가 없는 해')));
});

test('가장 이를 수 있는 결제일은 실제로 결제될 수 있는 날이다', () => {
  assert.deepEqual(days('nh', '2026-05-05'), { date: '2026-05-07', earliest: '2026-05-06' }); // 어린이날엔 돈이 오가지 않는다
  assert.deepEqual(days('toss', '2026-06-13'), { date: '2026-06-16', earliest: '2026-06-15' }); // 토요일 새벽
  for (const broker of ['kis', 'toss', 'nh'] as BrokerId[])
    for (let i = 0; i < 1500; i++) {
      const day = new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10);
      const s = estimateSettlement(broker, day)!;
      assert.ok(isKrBankDay(s.earliest) && isKrBankDay(s.date) && s.earliest <= s.date && s.earliest >= day, `${broker} ${day}`);
    }
});

test('증권사가 알려 준 결제일을 추정 대신 쓴다 — 말이 안 되는 값은 쓰지 않는다', () => {
  const t = (settlementDate: string | null) => settlementOf(trade('SELL', '2026-06-10', 1, 1, { broker: 'toss', settlementDate }))!;
  assert.deepEqual([t('2026-06-11').date, t('2026-06-11').earliest, t('2026-06-11').source, t('2026-06-11').dayUnsure], ['2026-06-11', '2026-06-11', 'broker', false]);
  for (const bad of [null, '', '2026-06-09', '2026-13-01']) assert.deepEqual([t(bad).source, t(bad).dayUnsure], ['estimate', true]);

  const toss = { broker: 'toss' as BrokerId };
  const trades = [trade('BUY', '2025-01-07', 1, 10, toss), trade('SELL', '2026-12-31', 1, 20, { ...toss, settlementDate: '2026-12-31' })];
  const f = run(trades, { holdings: [held(1, { ...toss, symbol: 'OTHER' })] });
  assert.deepEqual([f.rows[0].settlement.date, f.rows[0].settlement.source, f.rows[0].acquiredSource, f.rows[0].remarks], ['2026-12-31', 'broker', 'estimate', ['day']]);
  assert.deepEqual(f.tossYears, ['2025']);
  assert.ok(filingNotes(f).some((n) => n.title.includes('토스증권') && n.title.includes('2025년')));
  const stated = run(trades.map((x) => ({ ...x, settlementDate: x.settlementDate ?? '2025-01-09' })), { holdings: [held(1, { ...toss, symbol: 'OTHER' })] });
  assert.deepEqual([stated.rows[0].remarks, stated.tossYears, filingNotes(stated)], [[], [], []]);
});

test('매매 날짜의 뜻을 모르는 증권사는 줄·CSV·안내에 하루 다를 수 있다고 적는다(한국투자는 현지 날짜라 아니다)', () => {
  const f = run([trade('BUY', '2026-01-05', 1, 10, { broker: 'nh' }), trade('SELL', '2026-06-08', 1, 20, { broker: 'nh' })], { holdings: [held(1, { broker: 'nh', symbol: 'OTHER' })] });
  assert.deepEqual(remarksOf(f), [['day']]);
  assert.match(filingCsv(f, text)[1].at(-1)!, /결제일·환율이 하루 다를 수 있음/);
  assert.match(filingNotes(f)[0].title, /하루 다를 수 있음: 1줄/);
  assert.deepEqual(remarksOf(run([trade('BUY', '2026-01-05', 1, 10), trade('SELL', '2026-06-08', 1, 20)])), [[]]);
});

test('추정한 날에 고시가 없으면 앞선 환율이 아니라 다음 고시일로 결제일을 옮긴다', () => {
  // 6/10과 6/11에 고시가 없었다(표에 없는 휴일)
  const closed: Record<string, string> = { '2026-06-10': '2026-06-09', '2026-06-11': '2026-06-09' };
  const rateOn = (d: string) => ({ rate: d === '2026-06-12' ? 1500 : 1000, asOf: closed[d] ?? d });
  const make = (sell: Partial<StoredTrade>, today = '2026-12-31', rates = rateOn) => {
    const input = { trades: [trade('BUY', '2026-01-05', 1, 10), trade('SELL', '2026-06-08', 1, 20, sell)], isGeneral: () => true, holdings: [other], year: 2026 };
    return { f: buildTaxFiling({ ...input, methodOf: () => 'FIFO', today, rateOn: rates }), dates: filingFxDates(input, today, rates) };
  };
  const { f, dates } = make({});
  assert.deepEqual([f.rows[0].settlement.date, f.rows[0].sellRate, f.rows[0].remarks], ['2026-06-12', 1500, ['moved']]);
  assert.deepEqual(dates, ['2026-01-07', '2026-06-10', '2026-06-11', '2026-06-12']); // 이어서 볼 날까지 묻는다
  // 증권사가 알려 준 날은 옮기지 않고 앞선 환율을 쓰되 적는다
  const stated = make({ settlementDate: '2026-06-10' }).f.rows[0];
  assert.deepEqual([stated.settlement.date, stated.sellRate, stated.remarks], ['2026-06-10', 1000, ['fx-previous']]);
  // 오늘 고시가 아직 없으면 기다린다, 옮긴 날이 아직 오지 않았으면 미결제
  assert.deepEqual(reasonsOf(make({}, '2026-06-10').f), ['fx-today']);
  assert.deepEqual(reasonsOf(make({}, '2026-06-11').f), ['fx-today']);
});

test('옮긴 결제일이 해를 넘기면 다음 해 자료에 들어가고, 앞 해에는 확인할 매도로 남는다', () => {
  const trades = [trade('BUY', '2026-01-05', 1, 10), trade('SELL', '2026-12-29', 1, 20)];
  const make = (year: number) => buildTaxFiling({ trades, isGeneral: () => true, holdings: [other], year, methodOf: () => 'FIFO', today: '2027-06-01', rateOn: (d) => ({ rate: 1000, asOf: d === '2026-12-31' ? '2026-12-30' : d }) });
  assert.deepEqual([make(2026).rows.length, make(2026).maybeRows.length, make(2027).rows.length], [0, 1, 1]);
  assert.deepEqual(make(2027).rows[0].remarks, ['year', 'moved']);
});

test('같은 날 순서에 따라 원가가 달라지면 표시하고, 저장 순서와 상관없이 같은 것은 표시하지 않는다', () => {
  // 비싼 매수와 싼 매수가 같은 날 — 어느 것이 먼저인지에 따라 선입선출 원가가 다르다
  const twoBuys = [trade('BUY', '2026-01-05', 10, 200), trade('BUY', '2026-01-05', 10, 100), trade('SELL', '2026-06-08', 10, 300)];
  const f = run(twoBuys, { holdings: [held(10)] });
  assert.deepEqual(remarksOf(f), [['order']]);
  assert.match(filingNotes(f)[0].title, /같은 날 매매 순서 확인 필요: 1줄/);
  assert.match(filingCsv(f, text).at(-2)!.at(-1)!, /같은 날 매매 순서 확인 필요: 1줄/);
  assert.deepEqual(remarksOf(run(twoBuys, { holdings: [held(10)], method: 'AVERAGE' })), [[]]);
  // 이동평균은 팔기 전에 산 것인지 뒤에 산 것인지가 중요하다. 선입선출은 앞서 산 것부터 나가 같다
  const buyAndSell = [trade('BUY', '2026-01-05', 10, 100), trade('SELL', '2026-06-08', 10, 300), trade('BUY', '2026-06-08', 10, 200)];
  assert.deepEqual(remarksOf(run(buyAndSell, { holdings: [held(10)], method: 'AVERAGE' })), [['order']]);
  assert.deepEqual(remarksOf(run(buyAndSell, { holdings: [held(10)] })), [[]]);
  // 그날 산 것을 그날 판 것 — 가능한 순서가 하나다(최근 것부터 저장돼 있어도)
  assert.deepEqual(remarksOf(run([trade('SELL', '2026-06-08', 10, 300), trade('BUY', '2026-06-08', 10, 200)], { method: 'AVERAGE' })), [[]]);
  // 나눠 판 것끼리는 하루 합이 같다. 같은 값의 매수도 같다
  assert.deepEqual(remarksOf(run([trade('BUY', '2026-01-05', 5, 100), trade('BUY', '2026-01-05', 5, 100), trade('SELL', '2026-06-08', 3, 300), trade('SELL', '2026-06-08', 7, 310)])), [[], [], []]);
});

test('매매로는 남았는데 보유에 없으면 합계에서 빼고, 보유를 못 받았으면 안내와 합계 줄에 적는다', () => {
  const trades = [trade('BUY', '2026-01-05', 100, 1), trade('SELL', '2026-06-08', 10, 9)];
  for (const holdings of [[], [other]]) {
    const f = run(trades, { holdings });
    assert.deepEqual([f.rows.length, reasonsOf(f), f.totals.gainKrw], [0, ['none-held'], 0]);
  }
  const unknown = run(trades, { holdings: null });
  assert.deepEqual(remarksOf(unknown), [['unverified']]);
  assert.match(filingNotes(unknown)[0].title, /보유 종목을 받지 못해/);
  assert.match(filingCsv(unknown, text).at(-2)!.at(-1)!, /보유 종목을 받지 못해/);
  // 다 팔았고 그 계좌의 보유가 하나도 없으면 받지 않은 것인지 알 수 없다
  const soldAll = [trade('BUY', '2026-01-05', 10, 1), trade('SELL', '2026-06-08', 10, 9)];
  assert.deepEqual([remarksOf(run(soldAll, { holdings: [] })), remarksOf(run(soldAll))], [[['unverified']], [[]]]);
});

test('원화로 기록된 해외 종목은 이유와 함께 빠지고, 국내 종목은 나오지 않는다', () => {
  const pair = (symbol: string, currency = 'KRW') => [trade('BUY', '2026-01-05', 1, 100, { symbol, currency }), trade('SELL', '2026-06-08', 1, 900, { symbol, currency })];
  const f = run(['AAPL', 'BRK.B', 'US0378331005', '000000', '0000A0', 'KR7000000000', '가짜펀드'].flatMap((s) => pair(s)));
  assert.deepEqual(f.excluded.map((e) => [e.trade.symbol, e.reason]), [['AAPL', 'won'], ['BRK.B', 'won'], ['US0378331005', 'won']]);
  // 달러 매매와 섞인 원화 매도도 말없이 사라지지 않는다
  const mixed = run([...pair('MIX', 'USD'), trade('SELL', '2026-07-06', 1, 5, { symbol: 'MIX', currency: 'KRW' })]);
  assert.deepEqual(reasonsOf(mixed), ['currency', 'currency']);
  const line = filingCsv(f, text)[1];
  assert.equal(line[FILING_CSV_HEADER.indexOf('양도 외화금액')], '');
});

test('빠진 까닭에 매매내역 기간과 보유 새로고침을 적는다', () => {
  const f = run([trade('BUY', '2026-01-05', 10, 100), trade('SELL', '2026-06-08', 5, 300)], { holdings: [held(8)] });
  const why = filingCsv(f, text)[1].at(-1)!;
  assert.match(why, /산 해부터 올해까지/);
  assert.match(why, /보유 종목을 새로고침/);
  assert.deepEqual(filingBrokers({ trades: [trade('BUY', '2025-01-06', 1, 1), trade('SELL', '2025-12-29', 1, 1)], isGeneral: () => true, year: 2026 }), []);
});

test('체결 시각 → 미국 거래일: 뉴욕 20시부터 다음 거래일, 서머타임을 따른다', () => {
  const kst = (at: string) => usTradeDateOf(`${at}:00.000+09:00`);
  // 토스 명세의 예 — 미국 영업일 2026-03-25: 데이마켓 3/25 09:00 ~ 애프터마켓 3/26 07:00
  assert.deepEqual(['2026-03-25T09:00', '2026-03-25T17:00', '2026-03-25T22:30', '2026-03-26T04:59', '2026-03-26T06:59'].map(kst), Array(5).fill('2026-03-25'));
  assert.equal(kst('2026-03-26T09:00'), '2026-03-26');
  // 겨울엔 한 시간 늦다: 09:50까지 앞 거래일, 10:00부터 그날
  assert.deepEqual(['2026-01-08T09:49', '2026-01-08T10:00'].map(kst), ['2026-01-07', '2026-01-08']);
  assert.deepEqual(['2026-03-09T09:00', '2026-11-02T09:59', '2026-11-02T10:00'].map(kst), ['2026-03-09', null, '2026-11-02']); // 서머타임 시작·끝난 주말
  assert.equal(kst('2026-06-13T03:00'), '2026-06-12'); // 토요일 새벽 = 금요일
  assert.equal(kst('2026-06-13T12:00'), null); // 장이 없는 토요일 낮 — 모르는 것으로
  assert.equal(kst('2026-07-03T12:00'), null); // 휴장일
  assert.equal(usTradeDateOf('2026-06-09T18:00:00Z'), '2026-06-09');
  for (const bad of [null, undefined, '', '2026-06-10', '2026-06-10T03:00:00', '엉뚱한 글자']) assert.equal(usTradeDateOf(bad), null); // 시차가 없으면 쓰지 않는다
});

const tossTrade = (side: 'BUY' | 'SELL', at: string, quantity: number, price: number, over: Partial<StoredTrade> = {}) =>
  trade(side, at.slice(0, 10), quantity, price, { broker: 'toss', filledAt: `${at}:00+09:00`, ...over });
const tossHeld = (quantity: number) => ({ holdings: [held(quantity, { broker: 'toss' }), held(1, { broker: 'toss', symbol: 'OTHER' })] });

test('체결 시각이 있으면 자정을 넘긴 토스 매매도 정확한 결제일이고 "하루 다를 수 있음"이 없다', () => {
  const f = run([tossTrade('BUY', '2026-01-06T00:30', 1, 10), tossTrade('SELL', '2026-06-10T03:00', 1, 20)], tossHeld(0));
  assert.deepEqual([f.rows[0].tradeDate, f.rows[0].settlement.date, f.rows[0].acquiredFrom, f.rows[0].remarks], ['2026-06-10', '2026-06-11', '2026-01-07', []]);
  assert.deepEqual([f.tossYears, filingNotes(f)], [[], []]);
  // 증권사 결제일이 있으면 그것이 먼저다
  assert.equal(settlementOf(tossTrade('SELL', '2026-06-10T03:00', 1, 1, { settlementDate: '2026-06-12' }))!.date, '2026-06-12');
  // 연말: 한국 12/31 새벽은 현지 12/30 거래 → 결제는 다음 해, 현지 결제일은 그해라 확인 표시
  assert.deepEqual(settlementOf(tossTrade('SELL', '2026-12-31T03:00', 1, 1))!.date, '2027-01-04');
});

test('체결 시각이 있으면 같은 날 순서를 그대로 쓰고 순서 표시가 없다', () => {
  const buys = (first: string, second: string) => [tossTrade('BUY', `2026-01-05T${first}`, 10, 200), tossTrade('BUY', `2026-01-05T${second}`, 10, 100), tossTrade('SELL', '2026-06-08T23:00', 10, 300)];
  const cost = (t: StoredTrade[]) => run(t, tossHeld(10)).rows.map((r) => [r.costKrw, r.remarks] as const);
  assert.deepEqual(cost(buys('22:00', '23:50')), [[2_000_000, []]]);
  assert.deepEqual(cost(buys('23:50', '22:00')), [[1_000_000, []]]); // 저장 순서와 상관없다
  for (const partly of [buys('23:00', '23:00'), buys('22:00', '23:50').map((t, i) => (i ? t : { ...t, filledAt: null }))]) assert.ok(cost(partly)[0][1].includes('order')); // 시각이 같거나 하나라도 모른다
  // 이동평균: 팔고 나서 산 것은 섞이지 않는다
  const avg = run([tossTrade('BUY', '2026-01-05T23:00', 10, 100), tossTrade('BUY', '2026-06-08T23:50', 10, 200), tossTrade('SELL', '2026-06-08T23:00', 10, 300)], { ...tossHeld(10), method: 'AVERAGE' });
  assert.deepEqual([avg.rows[0].costKrw, avg.rows[0].remarks], [1_000_000, []]);
});

test('다시 열라는 안내는 다시 열면 채워질 때만 — 그 해를 다시 받았거나 조회할 수 없는 계좌면 없다', () => {
  const old = [trade('BUY', '2025-01-07', 2, 10, { broker: 'toss' }), trade('SELL', '2026-06-09', 1, 20, { broker: 'toss' })];
  const years = (trades: StoredTrade[], over = {}) => run(trades, { ...tossHeld(1), ...over }).tossYears;
  assert.deepEqual(years(old), ['2025', '2026']);
  assert.deepEqual(years(old, { tossAccounts: new Set() }), []);
  // 2026년을 다시 받았는데(다른 종목에 칸이 생겼다) 이 행은 채워지지 않았다 — 더 할 수 있는 것이 없다
  assert.deepEqual(years([...old, trade('BUY', '2026-03-03', 1, 1, { broker: 'toss', symbol: 'ETC', filledAt: null })]), ['2025']);
  assert.deepEqual(years([...old, trade('BUY', '2026-03-03', 1, 1, { broker: 'toss', symbol: 'ETC', filledAt: null, accountId: 'B' })]), ['2025', '2026']);
  assert.deepEqual(years(old.map((t) => ({ ...t, filledAt: null }))), []);
  // 1/1 새벽 체결은 앞 해에 낸 주문일 수 있다
  assert.deepEqual(years([{ ...old[0], executedAt: '2026-01-01' }, old[1]]), ['2025', '2026']);
});

test('수수료 기록이 없는 줄 수를 합계 위와 CSV 합계 줄에 알린다', () => {
  const f = run([trade('BUY', '2026-01-05', 2, 10, { commission: null }), trade('SELL', '2026-06-08', 1, 20), trade('SELL', '2026-06-09', 1, 20, { commission: null })]);
  assert.ok(filingNotes(f).some((n) => n.title === '수수료 기록이 없는 것: 2줄. 필요경비가 실제보다 적습니다.'));
  assert.match(filingCsv(f, text).at(-2)!.at(-1)!, /수수료 기록이 없는 것: 2줄/);
});

test('같은 날 순서 — 가능한 모든 순서와 맞춰 본다(가격이 셋 이상인 날의 일부만 판 매도까지)', () => {
  // 하루에 산 세 묶음의 가운데를 가져가는 매도 — 비싼 것 먼저와 싼 것 먼저가 같은 값이 나온다
  const middle = run([75, 84, 20].map((p) => trade('BUY', '2026-01-05', 2, p)).concat(trade('SELL', '2026-02-03', 2, 90), trade('SELL', '2026-03-10', 2, 90), trade('SELL', '2026-04-07', 2, 90)));
  assert.deepEqual(remarksOf(middle), [['order'], ['order'], ['order']]);
  assert.ok(remarksOf(run([75, 84, 20, 1, 2, 3, 4].map((p) => trade('BUY', '2026-01-05', 1, p)).concat(trade('SELL', '2026-02-03', 1, 90)), { holdings: [held(6)] }))[0].includes('order')); // 많으면 재지 않고 표시

  let seed = 5;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const perms = <T,>(a: T[]): T[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  const dates = ['2026-01-05', '2026-02-03', '2026-03-10', '2026-04-07'];
  const costs = (seq: StoredTrade[], method: CostMethod) => {
    let lots: { q: number; c: number }[] = [];
    const out: Record<string, number> = {};
    for (const t of seq) {
      if (t.side === 'BUY') {
        lots.push({ q: t.quantity, c: t.amount * 1000 });
        continue;
      }
      const qty = lots.reduce((n, l) => n + l.q, 0);
      if (t.quantity > qty) return null;
      if (method === 'AVERAGE') lots = [{ q: qty, c: lots.reduce((n, l) => n + l.c, 0) }];
      for (let left = t.quantity; left > 0; ) {
        const l = lots[0];
        const q = Math.min(left, l.q);
        const c = (l.c * q) / l.q;
        out[t.executedAt] = (out[t.executedAt] ?? 0) + c;
        l.c -= c;
        l.q -= q;
        left -= q;
        if (!l.q) lots.shift();
      }
    }
    return out;
  };
  let marked = 0;
  for (let k = 0; k < 1500; k++) {
    const method = k % 2 ? 'FIFO' : 'AVERAGE';
    const trades = dates.flatMap((d, i) => Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => trade(i === 0 || rnd() < 0.5 ? 'BUY' : 'SELL', d, 1 + Math.floor(rnd() * 4), 10 + Math.floor(rnd() * 90))));
    const all = dates
      .reduce<StoredTrade[][]>((seqs, d) => seqs.flatMap((s) => perms(trades.filter((t) => t.executedAt === d)).map((p) => [...s, ...p])), [[]])
      .map((s) => costs(s, method))
      .filter((o) => o !== null);
    if (!all.length) continue;
    const net = trades.reduce((n, t) => n + (t.side === 'BUY' ? 1 : -1) * t.quantity, 0);
    const f = run(trades, { method, holdings: [held(net), other] });
    for (const d of dates) {
      const rows = f.rows.filter((r) => r.tradeDate === d);
      if (!rows.length) continue;
      const mine = rows.reduce((n, r) => n + r.costKrw, 0);
      const gap = Math.max(...all.map((o) => Math.abs((o[d] ?? 0) - mine)));
      const mark = rows.some((r) => r.remarks.includes('order'));
      if (mark) marked++;
      if (gap > 50) assert.ok(mark, `${method} ${d} ${gap} ${JSON.stringify(trades.map((t) => [t.executedAt, t.side, t.quantity, t.price]))}`);
      if (gap < 1) assert.ok(!mark, `${method} ${d}`);
    }
  }
  assert.ok(marked > 100);
});

test('매수 기록 없는 옛 매도가 있어도 뒤 매도의 같은 날 순서 표시가 빠지지 않는다', () => {
  const lots = [[4, 75], [2, 84], [2, 20]];
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) {
    const f = run(
      [
        trade('SELL', '2025-03-03', 5, 100),
        ...order.map((i) => trade('BUY', '2026-01-05', lots[i][0], lots[i][1])),
        trade('SELL', '2026-03-10', 3, 100),
        trade('SELL', '2026-04-07', 1, 100),
      ],
      { holdings: [held(4), other] },
    );
    // 매도 하나가 여러 취득분에 걸치면 줄이 나뉜다 — 두 매도의 모든 줄에 표시가 있어야 한다
    assert.deepEqual([...new Set(f.rows.map((r) => r.tradeDate))], ['2026-03-10', '2026-04-07']);
    assert.ok(f.rows.every((r) => r.remarks.includes('order')));
  }
});

test('토스 다시 열기 안내 — 1/1 매매는 앞 해를 다시 열었다는 근거가 아니다', () => {
  const f = run(
    [
      tossTrade('BUY', '2025-06-10T01:00', 10, 10, { filledAt: undefined }),
      tossTrade('BUY', '2026-01-01T01:00', 1, 10),
      tossTrade('SELL', '2026-06-10T01:00', 5, 20),
    ],
    tossHeld(6),
  );
  assert.deepEqual(f.tossYears, ['2025']);
});
