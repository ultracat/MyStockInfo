import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsFromSnapshot, overseasScheduleRows, parseKsdDate, planSymbolDividends, unpaidAnnounced, upcomingHoldings } from '../src/upcomingDividends';
import type { StoredHolding } from '../src/db/holdingsStore';
import { sameAccountNumber } from '../src/accountNumber';
import type { BrokerId } from '../src/brokerIds';
import type { UpcomingDividend } from '../src/upcomingDividends';
import { type KisOverseasIceRight, type KisOverseasPeriodRight } from '@ultracat/korea-broker-api';

// 예탁원 배당일정(HHKDB669102C0) 행 — 기준일은 YYYYMMDD, 지급일은 YYYY/MM/DD로 온다(2026-11-10 실측). 값은 지어낸 것.
const row = (record: string, per: number, pay = '') => ({ record_date: record, per_sto_divi_amt: String(per), divi_pay_dt: pay });

/** 매달 15일 기준·2일 뒤 지급, 한 달만 두 배인 분배 ETF(실측 모양). */
const monthly = [
  row('20251215', 29, '2025/12/17'),
  row('20260115', 29, '2026/01/17'),
  row('20260215', 30, '2026/02/17'),
  row('20260315', 29, '2026/03/17'),
  row('20260415', 30, '2026/04/17'),
  row('20260515', 30, '2026/05/17'),
  row('20260615', 29, '2026/06/17'),
  row('20260715', 31, '2026/07/17'),
  row('20260815', 30, '2026/08/17'),
  row('20260915', 29, '2026/09/17'),
  row('20261015', 60, '2026/10/17'),
];

test('parseKsdDate: YYYYMMDD·빗금·하이픈을 모두 읽는다', () => {
  assert.equal(parseKsdDate('20261019'), '2026-10-19');
  assert.equal(parseKsdDate('2026/10/19'), '2026-10-19');
  assert.equal(parseKsdDate('2026-10-19'), '2026-10-19');
  assert.equal(parseKsdDate(''), null);
  assert.equal(parseKsdDate('미정'), null);
});

test('planSymbolDividends: 예탁원에 아직 없는 다음 달 분배를 지난 일정으로 추정한다(금액은 최근 3회 중간값 — 한 번 튄 60원은 걸러짐, 주말 반영)', () => {
  const out = planSymbolDividends(monthly, '2026-11-10', '2027-03-10');
  // 지난 지급은 기준일 뒤 2영업일(중간값). 2026-11-15는 일요일 → 직전 영업일 13일(금), 지급 17일(화).
  // 2027-01-15는 금요일 → 지급은 주말을 건너 19일(화).
  assert.deepEqual(
    out.map((p) => [p.status, p.recordDate, p.payDate, p.perShare]),
    [
      ['projected', '2026-11-13', '2026-11-17', 30],
      ['projected', '2026-12-15', '2026-12-17', 30],
      ['projected', '2027-01-15', '2027-01-19', 30],
      ['projected', '2027-02-15', '2027-02-17', 30],
    ]
  );
});

test('planSymbolDividends: 분배금이 한 단계 오르면 2회 뒤부터 오른 금액으로 추정한다(최근 3회 중간값)', () => {
  // 30원 안팎이 이어지다 최근 두 번 45원 — 예전 12회 중간값이면 계속 30원이었다.
  const raised = [...monthly.slice(0, 9), row('20260915', 45, '2026/09/17'), row('20261015', 45, '2026/10/17')];
  assert.deepEqual(planSymbolDividends(raised, '2026-11-10', '2026-12-31').map((p) => p.perShare), [45, 45]);
  // 오른 지 한 번뿐이면 아직 예전 금액(튄 달과 구별할 수 없다)
  assert.deepEqual(planSymbolDividends(monthly, '2026-11-10', '2026-11-30').map((p) => p.perShare), [30]);
});

test('planSymbolDividends: 매주 분배는 7일씩 이어서 추정한다(휴일이면 직전 영업일)', () => {
  // 목요일 기준·다음 날 지급. 마지막 두 건은 일정만 있고 금액 미정.
  const thursdays = ['20261008', '20261015', '20261022', '20261029', '20261105', '20261112'];
  const pays = ['2026/10/09', '2026/10/16', '2026/10/23', '2026/10/30', '2026/11/06', '2026/11/13'];
  const weekly = [
    ...thursdays.map((d, i) => row(d, [0.08, 0.07, 0.075, 0.09, 0.085, 0.07][i], pays[i])),
    row('20261119', 0, '2026/11/20'),
  ];
  const cal = { '2026-11-26': false }; // 추수감사절(목) 휴장 가정 → 25일(수)
  const out = planSymbolDividends(weekly, '2026-11-16', '2026-12-31', cal);
  const per = 0.085; // 최근 3회(0.09, 0.085, 0.07) 중간값
  assert.deepEqual(
    out.map((p) => [p.status, p.recordDate, p.payDate, p.perShare]),
    [
      ['projected', '2026-11-19', '2026-11-20', per], // 일정은 있는데 금액 미정
      ['projected', '2026-11-25', '2026-11-27', per], // 26일(목) 휴장 → 기준 25일, 지급은 휴장 건너 27일
      ['projected', '2026-12-03', '2026-12-04', per], // 다음 주는 원래 요일(목)로
      ['projected', '2026-12-10', '2026-12-11', per],
      ['projected', '2026-12-17', '2026-12-18', per],
      ['projected', '2026-12-24', '2026-12-25', per],
      // 12-31 기준분은 지급(1-1)이 범위 밖이라 빠진다
    ]
  );
  // 오래 끊긴 주간 분배(마지막 기준일이 3주 넘게 전)는 추정하지 않는다
  assert.equal(planSymbolDividends(weekly.slice(0, 4), '2026-11-30', '2026-12-31', cal).length, 0);
});

test('planSymbolDividends: 휴장일 정보로 기준일을 앞당기고 지급일은 휴일을 건너뛴다', () => {
  // 가상의 휴일: 2026-11-13(금)·11-16(월) 휴장 → 기준일 15일(일)은 12일(목)로, 지급은 12일 뒤 2영업일 = 18일(수).
  const cal = { '2026-11-12': true, '2026-11-13': false, '2026-11-14': false, '2026-11-15': false, '2026-11-16': false, '2026-11-17': true };
  const out = planSymbolDividends(monthly, '2026-11-10', '2026-11-30', cal);
  assert.deepEqual(out.map((p) => [p.recordDate, p.payDate]), [['2026-11-12', '2026-11-18']]);
});

test('planSymbolDividends: 말일 기준 분기 배당은 말일(휴일이면 직전 영업일)로 추정한다', () => {
  const quarterly = [row('20251231', 100, '2026/01/05'), row('20260331', 100, '2026/04/02'), row('20260630', 110, '2026/07/02'), row('20260930', 100, '2026/10/02')];
  const out = planSymbolDividends(quarterly, '2026-11-10', '2027-04-30');
  assert.deepEqual(out.map((p) => [p.recordDate, p.perShare]), [['2026-12-31', 100], ['2027-03-31', 100]]);
});

test('planSymbolDividends: 기준일이 지났어도 지급 전이면 예탁원 금액으로 예상하고, 그 뒤부터 추정한다', () => {
  const rows = [...monthly, row('20261115', 28, '2026/11/17')];
  const out = planSymbolDividends(rows, '2026-11-16', '2026-12-31');
  assert.deepEqual(out.map((p) => [p.status, p.source, p.recordDate, p.perShare]), [
    ['estimated', 'ksd-schedule', '2026-11-15', 28],
    ['projected', 'history', '2026-12-15', 29], // 최근 3회(29·60·28) 중간값
  ]);
  // 지급일 당일까지는 남고(입금이 오후 늦게 되기도 함 — 2026-11-17 사용자 요청), 다음 날 빠진다
  assert.equal(planSymbolDividends(rows, '2026-11-17', '2026-11-30').length, 1);
  assert.equal(planSymbolDividends(rows, '2026-11-18', '2026-11-30').length, 0);
});

test('planSymbolDividends: 금액 미정(0) 일정은 중간값으로 추정하고, 다음 추정은 그다음 달 "매달 며칠"로 잇는다', () => {
  const rows = [...monthly, row('20261116', 0)];
  const out = planSymbolDividends(rows, '2026-11-10', '2026-12-31');
  assert.deepEqual(out.map((p) => [p.status, p.recordDate, p.payDate, p.perShare]), [
    ['projected', '2026-11-16', null, 30],
    ['projected', '2026-12-15', '2026-12-17', 30], // 지난 기준일의 일자 중간값(15일)
  ]);
});

test('planSymbolDividends: 주기가 일정하지 않거나 기록이 부족하거나 오래 끊긴 종목은 추정하지 않는다', () => {
  // 연 1회 결산 배당 — 2회면 추정(다음 기준일이 범위 안일 때만)
  const annual = [row('20241231', 1000, '2025/04/18'), row('20251231', 1100, '2026/04/17')];
  assert.deepEqual(
    planSymbolDividends(annual, '2026-11-10', '2027-05-01').map((p) => [p.recordDate, p.payDate, p.perShare]),
    [['2026-12-31', '2027-04-20', 1050]] // 지급까지 영업일 78일(중간값)
  );
  assert.equal(planSymbolDividends(annual, '2026-11-10', '2027-03-10').length, 0); // 지급일이 범위 밖
  // 매달인데 2회뿐 → 추정 안 함
  assert.equal(planSymbolDividends(monthly.slice(-2), '2026-11-10', '2027-03-10').length, 0);
  // 간격이 불규칙(1·5·2개월) → 추정 안 함
  const irregular = [row('20260115', 10), row('20260215', 10), row('20260715', 10), row('20260915', 10)];
  assert.equal(planSymbolDividends(irregular, '2026-11-10', '2027-03-10').length, 0);
  // 매달 주다가 넉 달 전에 끊김 → 추정 안 함
  assert.equal(planSymbolDividends(monthly.slice(0, 7), '2026-11-10', '2027-03-10').length, 0);
  // 일정 없음
  assert.equal(planSymbolDividends([], '2026-11-10', '2027-03-10').length, 0);
});

// --- 미국(달러): ICE 일정(HHDFS78330900) + 해외 기간별권리(CTRGT011R) 주당 금액 — 2026-11-16 실측 모양, 값은 지어낸 것 ---
// ICE 응답 한 줄 — 앱이 안 읽는 날짜 칸은 빈 문자열(실제 응답도 대개 비어 있다).
const ice = (record: string, pay: string, title = '현금배당'): KisOverseasIceRight => ({
  anno_dt: '', ca_title: title, div_lock_dt: record, pay_dt: pay, record_dt: record,
  delist_dt: '', early_redempt_dt: '', effective_dt: '', local_end_dt: '', lock_dt: '', redempt_dt: '', validity_dt: '',
});
// 해외 기간별권리 한 줄 — 앱이 읽는 칸만 채운다(나머지 응답 칸은 이 계산이 안 본다).
const right = (record: string, per: string, type = '03'): KisOverseasPeriodRight => ({ pdno: 'X', rght_type_cd: type, acpl_bass_dt: record, alct_frcr_unpr: per, crcy_cd: 'USD', dfnt_yn: 'Y' }) as KisOverseasPeriodRight;

test('overseasScheduleRows: ICE 날짜에 기간별권리 주당 금액을 붙이고, 금액 없는 발표 건은 0(미정), 지난 권리는 지급일 없이 더한다', () => {
  const rows = overseasScheduleRows(
    [ice('20261030', '20261113'), ice('20261130', '20261215'), ice('20261101', '', '티커변경')],
    [right('20260930', '0.27150'), right('20261030', '0.27150'), right('20261030', '1', '02')]
  );
  assert.deepEqual(rows, [
    { record_date: '2026-10-30', per_sto_divi_amt: '0.2715', divi_pay_dt: '20261113', ex_date: '2026-10-30' },
    { record_date: '2026-11-30', per_sto_divi_amt: '0', divi_pay_dt: '20261215', ex_date: '2026-11-30' },
    { record_date: '2026-09-30', per_sto_divi_amt: '0.2715', divi_pay_dt: '' },
  ]);
});

test('미국 배당: 권리 금액이 있으면 예상, 발표만 된 건은 최근 중간값으로 추정(이번 달 지급분만)', () => {
  // 주간 분배 ETF — 11-12 기준분은 금액 등록됨, 11-19·11-27 기준분은 ICE에만 있음.
  const rows = overseasScheduleRows(
    [ice('20261105', '20261106'), ice('20261112', '20261113'), ice('20261119', '20261120'), ice('20261127', '20261130')],
    [right('20261029', '0.05'), right('20261105', '0.06'), right('20261112', '0.0537')]
  );
  const out = planSymbolDividends(rows, '2026-11-16', '2026-11-30');
  assert.deepEqual(
    out.map((p) => [p.status, p.recordDate, p.payDate, p.perShare]),
    [
      ['projected', '2026-11-19', '2026-11-20', 0.0537],
      ['projected', '2026-11-27', '2026-11-30', 0.0537],
    ]
  );
  // 11-12 기준·11-13 지급분은 이미 지급돼(오늘 11-16 — 지급 다음 날 이후) 빠진다. 지급 전이면 예상(estimated)으로 나온다.
  const before = planSymbolDividends(rows, '2026-11-12', '2026-11-30');
  assert.deepEqual(before[0], { status: 'estimated', source: 'ksd-schedule', recordDate: '2026-11-12', payDate: '2026-11-13', perShare: 0.0537, announced: true, exDate: '2026-11-12' });
});

// ---- 저장된 일정 → 화면 줄(itemsFromSnapshot) ----

const holding = (broker: string, accountId: string, symbol: string, quantity: number, currency = 'KRW') =>
  ({
    broker, accountId, symbol, name: symbol, market: null, currency, quantity, lastPrice: 0, averagePurchasePrice: 0,
    purchaseAmount: 0, marketValue: 0, profitLossAmount: 0, profitLossRate: 0, commission: null, tax: null, memo: null,
    updatedAt: '2026-11-16T00:00:00Z',
  }) as Parameters<typeof itemsFromSnapshot>[1][number];

const confirmedRow = (symbol: string, record: string, pay: string): UpcomingDividend => ({
  status: 'confirmed', broker: 'kis', accountId: '12345678-01', symbol, name: symbol, currency: 'KRW', payDate: pay,
  recordDate: record, quantity: 0, perShare: null, grossAmount: 1000, tax: 154, source: 'kis-account',
});

test('itemsFromSnapshot: 저장된 일정에 지금 보유 수량을 곱한다(저장 뒤 수량이 바뀌어도 맞음)', () => {
  const snap = { confirmed: [], krCalendar: {}, kr: { '111110': monthly }, us: {} };
  const [p] = planSymbolDividends(monthly, '2026-11-16', '2026-11-30');
  const items = itemsFromSnapshot(snap, [holding('toss', '1', '111110', 10), holding('samsung', 'a', '111110', 3)], '2026-11-16', '');
  assert.deepEqual(
    items.map((i) => [i.broker, i.quantity, i.grossAmount, i.recordDate]),
    [
      ['toss', 10, Math.round(p.perShare * 10), p.recordDate],
      ['samsung', 3, Math.round(p.perShare * 3), p.recordDate],
    ]
  );
  // 같은 저장본, 수량만 바뀜 → 금액도 따라간다.
  const more = itemsFromSnapshot(snap, [holding('toss', '1', '111110', 20)], '2026-11-16', '');
  assert.equal(more[0].grossAmount, Math.round(p.perShare * 20));
});

test('itemsFromSnapshot: 같은 계좌·종목을 메모로 나눈 보유 행은 수량을 합쳐 한 줄, 다른 계좌는 따로', () => {
  const snap = { confirmed: [], krCalendar: {}, kr: { '111110': monthly }, us: {} };
  const [p] = planSymbolDividends(monthly, '2026-11-16', '2026-11-30');
  const items = itemsFromSnapshot(
    snap,
    [holding('kb', 'irp', '111110', 6), holding('kb', 'irp', '111110', 4), holding('kb', 'other', '111110', 3)],
    '2026-11-16',
    ''
  );
  assert.deepEqual(
    items.map((i) => [i.accountId, i.quantity, i.grossAmount]),
    [
      ['irp', 10, Math.round(p.perShare * 10)],
      ['other', 3, Math.round(p.perShare * 3)],
    ]
  );
});

test('itemsFromSnapshot: 저장본에 없는 종목·수량 0은 빼고, 확정 건은 지급일 당일까지 남기고 지난 건은 거른다', () => {
  const snap = {
    confirmed: [
      confirmedRow('222220', '2026-09-30', '2026-11-15'),
      confirmedRow('222220', '2026-10-31', '2026-11-16'),
      confirmedRow('222220', '2026-11-30', '2026-12-20'),
    ],
    krCalendar: {},
    kr: { '111110': monthly },
    us: {},
  };
  const items = itemsFromSnapshot(snap, [holding('toss', '1', '333330', 5), holding('toss', '1', '111110', 0)], '2026-11-16', '12345678-01');
  assert.deepEqual(items.map((i) => [i.status, i.payDate]), [['confirmed', '2026-11-16'], ['confirmed', '2026-12-20']]);
});

test('itemsFromSnapshot: KIS 계좌에 같은 종목·기준월 확정이 있으면 그 계좌엔 예상·추정을 안 만든다', () => {
  const [p] = planSymbolDividends(monthly, '2026-11-16', '2026-11-30');
  const snap = { confirmed: [confirmedRow('111110', p.recordDate, '2026-11-25')], krCalendar: {}, kr: { '111110': monthly }, us: {} };
  const items = itemsFromSnapshot(snap, [holding('kis', '12345678-01', '111110', 10), holding('toss', '1', '111110', 4)], '2026-11-16', '12345678-01');
  assert.deepEqual(items.map((i) => [i.status, i.broker]).sort(), [['confirmed', 'kis'], ['projected', 'toss']]);
});

test('itemsFromSnapshot: ISA·연금 계좌(세금 이연)의 원화 건은 확정·예상·추정 모두 세금 0, 다른 계좌·달러는 그대로', () => {
  const [p] = planSymbolDividends(monthly, '2026-11-16', '2026-11-30');
  const snap = { confirmed: [{ ...confirmedRow('222220', '2026-11-30', '2026-12-20'), tax: 154 }], krCalendar: {}, kr: { '111110': monthly }, us: {} };
  const deferred = (broker: string, accountId: string) => broker === 'kis' ? accountId === '12345678-01' : accountId === 'isa';
  const items = itemsFromSnapshot(snap, [holding('toss', 'isa', '111110', 10), holding('toss', '1', '111110', 4)], '2026-11-16', '12345678-01', deferred);
  assert.ok(p);
  assert.deepEqual(items.map((i) => [i.status, i.accountId, i.tax]).sort(), [
    ['confirmed', '12345678-01', 0],
    [p.status, '1', null],
    [p.status, 'isa', 0],
  ].sort());
  // 함수를 안 주면 예전 그대로(확정은 API 세금, 예상·추정은 null)
  assert.deepEqual(itemsFromSnapshot(snap, [holding('toss', 'isa', '111110', 10)], '2026-11-16', '12345678-01').map((i) => i.tax).sort(), [154, null].sort());
});

test('itemsFromSnapshot: 미국 종목은 달러·센트 반올림, 출처는 kis-overseas/history', () => {
  const rows = overseasScheduleRows(
    [ice('20261105', '20261106'), ice('20261112', '20261113'), ice('20261119', '20261120')],
    [right('20261029', '0.05'), right('20261105', '0.06'), right('20261119', '0.0537')]
  );
  const items = itemsFromSnapshot({ confirmed: [], krCalendar: {}, kr: {}, us: { XYZ: rows } }, [holding('toss', '1', 'XYZ', 7, 'USD')], '2026-11-16', '');
  assert.deepEqual(items.map((i) => [i.currency, i.source, i.grossAmount]), [['USD', 'kis-overseas', Math.round(0.0537 * 7 * 100) / 100]]);
});

// ---- 수량을 읽는 보유 행(upcomingHoldings) — 키 없는 API 증권사의 옛 행, 휴대폰의 PC 기준 행. 계좌·종목·수량은 지어낸 값.
const stored = (broker: BrokerId, accountId: string, symbol: string, quantity: number, updatedAt: string): StoredHolding => ({
  broker,
  accountId,
  symbol,
  name: '가짜',
  market: 'KR',
  currency: 'KRW',
  quantity,
  lastPrice: 100,
  averagePurchasePrice: 100,
  purchaseAmount: 100 * quantity,
  marketValue: 100 * quantity,
  profitLossAmount: 0,
  profitLossRate: 0,
  commission: null,
  tax: null,
  memo: null,
  updatedAt,
});
const keyOf = (rows: StoredHolding[]) => rows.map((h) => `${h.broker}:${h.accountId}:${h.symbol}:${h.quantity}`).sort();

test('upcomingHoldings: 키를 지운 API 증권사가 남긴 옛 행은 빼고, CSV 전용 증권사(KB 포함)와 키 있는 증권사는 그대로', () => {
  const rows = [
    stored('kis', '12345678-01', '000010', 3, '2026-12-20T00:00:00.000Z'),
    stored('nh', '123-45-678901', '000020', 5, '2026-11-01T00:00:00.000Z'), // 키를 지운 증권사
    stored('kb', '123-45-678902', '000030', 7, '2026-12-01T00:00:00.000Z'),
    stored('samsung', '123-45-678903', '000040', 9, '2026-12-01T00:00:00.000Z'),
  ];
  assert.deepEqual(keyOf(upcomingHoldings(rows, (b) => b === 'kis', null)), [
    'kb:123-45-678902:000030:7',
    'kis:12345678-01:000010:3',
    'samsung:123-45-678903:000040:9',
  ]);
});

test('upcomingHoldings: 휴대폰 — 키 없는 증권사는 PC 기준 행으로, 키가 있어도 저장소에 없거나 PC 값이 더 새로우면 PC 기준 행(섞지 않는다)', () => {
  const rows = [
    stored('kis', '12345678-01', '000010', 3, '2026-12-22T00:00:00.000Z'),
    stored('toss', '1', '000050', 1, '2026-12-01T00:00:00.000Z'), // 와이파이에서 예전에 받은 값
    stored('nh', '123-45-678901', '000020', 5, '2026-11-01T00:00:00.000Z'), // 키 없음 — 옛 행
  ];
  const pc: Partial<Record<BrokerId, StoredHolding[]>> = {
    kis: [stored('kis', '12345678-01', '000010', 99, '2026-12-21T00:00:00.000Z')], // 저장소가 더 새롭다 → 쓰지 않는다
    toss: [stored('toss', '1', '000050', 4, '2026-12-21T00:00:00.000Z'), stored('toss', '1', '000060', 2, '2026-12-21T00:00:00.000Z')],
    nh: [stored('nh', '123-45-678901', '000020', 6, '2026-12-21T00:00:00.000Z')],
    kiwoom: [stored('kiwoom', '1234-5678', '000070', 8, '2026-12-21T00:00:00.000Z')], // 키는 있는데 한 번도 못 받음
  };
  const fallback = (b: BrokerId) => (pc[b] ? { asOf: '2026-12-21T06:00:00.000Z', rows: pc[b]! } : null);
  assert.deepEqual(keyOf(upcomingHoldings(rows, (b) => b !== 'nh', fallback)), [
    'kis:12345678-01:000010:3',
    'kiwoom:1234-5678:000070:8',
    'nh:123-45-678901:000020:6',
    'toss:1:000050:4',
    'toss:1:000060:2',
  ]);
  // 공급자가 던지면 없는 것으로(저장소 행만)
  assert.deepEqual(
    keyOf(
      upcomingHoldings(rows, () => true, () => {
        throw new Error('x');
      })
    ),
    ['kis:12345678-01:000010:3', 'nh:123-45-678901:000020:5', 'toss:1:000050:1']
  );
});

test('upcomingHoldings: 키를 다른 계좌로 바꾸면 옛 계좌 행은 뺀다 — 계좌 목록을 확실히 알 때만, CSV 전용·KB는 그대로', () => {
  const rows = [
    stored('kis', '12345678-01', '000010', 3, '2026-12-01T00:00:00.000Z'), // 예전 키의 계좌
    stored('kis', '87654321-01', '000010', 4, '2026-12-22T00:00:00.000Z'),
    stored('toss', '1', '000050', 1, '2026-12-01T00:00:00.000Z'),
    stored('toss', '2', '000050', 2, '2026-12-01T00:00:00.000Z'),
    stored('kb', '123-45-678902', '000030', 7, '2026-12-01T00:00:00.000Z'),
    stored('samsung', '123-45-678903', '000040', 9, '2026-12-01T00:00:00.000Z'),
  ];
  // KB·CSV는 목록을 준다고 해도 보지 않는다. 토스는 목록을 모른다(조회 실패) → 그대로 센다.
  const known = (b: BrokerId) => (b === 'toss' ? null : new Set(['87654321-01']));
  assert.deepEqual(keyOf(upcomingHoldings(rows, () => true, null, known)), [
    'kb:123-45-678902:000030:7',
    'kis:87654321-01:000010:4',
    'samsung:123-45-678903:000040:9',
    'toss:1:000050:1',
    'toss:2:000050:2',
  ]);
});

test('upcomingHoldings: 새 계좌를 아직 못 받았으면 PC 기준 행과 견줄 때 옛 계좌 행의 시각을 보지 않는다', () => {
  const rows = [stored('toss', '9', '000050', 1, '2026-12-23T00:00:00.000Z')]; // 옛 계좌, PC 값보다 새롭다
  const pc = [stored('toss', '1', '000060', 2, '2026-12-21T00:00:00.000Z')];
  const fallback = (b: BrokerId) => (b === 'toss' ? { asOf: '2026-12-21T06:00:00.000Z', rows: pc } : null);
  assert.deepEqual(keyOf(upcomingHoldings(rows, (b) => b === 'toss', fallback, () => new Set(['1']))), ['toss:1:000060:2']);
});

test('upcomingHoldings → itemsFromSnapshot: PC 기준 행의 수량으로 예상 배당이 나온다', () => {
  const rows = upcomingHoldings([], () => false, (b) => (b === 'toss' ? { asOf: '2026-12-21T06:00:00.000Z', rows: [stored('toss', '1', '000050', 10, '2026-12-21T00:00:00.000Z')] } : null));
  const items = itemsFromSnapshot({ confirmed: [], krCalendar: {}, kr: { '000050': monthly }, us: {} }, rows, '2026-11-10', '12345678-01');
  assert.deepEqual(items.map((i) => [i.broker, i.accountId, i.symbol, i.quantity]), [['toss', '1', '000050', 10]]);
});

test('sameAccountNumber: 하이픈·공백만 다른 계좌번호는 같은 계좌, 글자가 섞였거나 짧은 내부 id는 문자열이 같을 때만', () => {
  assert.equal(sameAccountNumber('12345678901', '123-45-678901'), true);
  assert.equal(sameAccountNumber('123 45 678901', '123-45-678901'), true);
  assert.equal(sameAccountNumber('123-45-678901', '123-45-678902'), false);
  assert.equal(sameAccountNumber('IRP 12345678901', '12345678901'), false); // 글자가 섞인 id는 다른 계좌로 둔다
  assert.equal(sameAccountNumber('IRP 12345678901', 'IRP 12345678901'), true);
  assert.equal(sameAccountNumber('1', '1'), true);
  assert.equal(sameAccountNumber('1', '01'), false); // 짧은 내부 id(토스 accountSeq 등)
});

test('upcomingHoldings: 저장소 행의 나이는 마지막으로 받은 시각으로 — 값이 그대로라 updatedAt이 옛날이어도 PC 행으로 바꾸지 않는다', () => {
  const rows = [stored('toss', '1', '000050', 1, '2026-12-01T00:00:00.000Z')];
  const fallback = (b: BrokerId) => (b === 'toss' ? { asOf: '2026-12-21T06:00:00.000Z', rows: [stored('toss', '1', '000050', 4, '2026-12-21T00:00:00.000Z')] } : null);
  const at = (iso: string | null) => () => (iso === null ? null : Date.parse(iso));
  assert.deepEqual(keyOf(upcomingHoldings(rows, () => true, fallback, undefined, at('2026-12-22T00:00:00.000Z'))), ['toss:1:000050:1']);
  assert.deepEqual(keyOf(upcomingHoldings(rows, () => true, fallback, undefined, at(null))), ['toss:1:000050:4'], '모르면 PC 행');
});

test('unpaidAnnounced: 기준일이 지났는데 지급일이 미정인 결산 배당과 금액을 짐작할 수 없는 배당까지, 목록은 그대로', () => {
  const h = (symbol: string, currency = 'KRW', accountId = 'a') => ({ broker: 'samsung', accountId, symbol, name: `가짜${symbol}`, currency, quantity: 1 }) as StoredHolding;
  const kr = {
    '000010': [row('20251231', 500, '2026/04/20'), row('20261231', 0)], // 지급일 미정
    '000020': [row('20261231', 0, '2027/04/20')], // 지난 배당이 없어 금액을 짐작하지 못한다
    '000030': [row('20261130', 10), row('20261215', 10, '2026/12/17')], // 뒤 회차가 이미 지급 — 지급일이 안 적힌 지난 배당
    '000040': [row('20260630', 10)], // 너무 오래됨
  };
  const us = { FAKE: [row('20261210', 0.1), row('20270115', 0.1, '2027/01/20')] };
  const holdings = [h('000010'), h('000010', 'KRW', 'b'), h('000020'), h('000030'), h('000040'), h('FAKE', 'USD')];
  assert.deepEqual(unpaidAnnounced({ kr, us }, holdings, '2027-01-04').map((d) => [d.symbol, d.recordDate, d.payDate]), [
    ['000010', '2026-12-31', null],
    ['000020', '2026-12-31', '2027-04-20'],
    ['FAKE', '2027-01-15', '2027-01-20'],
  ]);
  assert.deepEqual(itemsFromSnapshot({ confirmed: [], krCalendar: {}, kr, us: {} }, [h('000010'), h('000020')], '2027-01-04', 'k'), []);
});

// ---- 휴일로 옮겨진 마지막 기준일 다음의 추정 ------------------------------------------------------------------------------

const paid = (d: string, per = 10) => row(d.replaceAll('-', ''), per, d.replaceAll('-', '/'));
const planned = (dates: string[], today: string, until: string, cal = {}) => planSymbolDividends(dates.map((d) => paid(d)), today, until, cal).map((p) => `${p.status === 'estimated' ? '발표' : '추정'} ${p.recordDate}`);
const NEW_YEAR = { '2027-01-01': false };

test('planSymbolDividends: 매월 1일 기준이 휴일로 전달 말에 발표되면 그 배당을 한 번 더 추정하지 않는다', () => {
  const first = ['2026-07-01', '2026-07-31', '2026-09-01', '2026-10-01', '2026-10-30', '2026-12-01', '2026-12-31'];
  assert.deepEqual(planned(first, '2026-12-31', '2027-03-31', NEW_YEAR), ['발표 2026-12-31', '추정 2027-02-01', '추정 2027-03-01']);
  assert.deepEqual(planned(first, '2026-12-31', '2027-03-31').slice(0, 2), ['발표 2026-12-31', '추정 2027-02-01'], '휴장일을 몰라도');
  // 1일과 말일이 반반이어도 달 가운데로 추정하지 않는다
  assert.deepEqual(planned(['2026-10-01', '2026-10-30', '2026-12-01', '2026-12-31'], '2026-12-31', '2027-03-31', NEW_YEAR), ['발표 2026-12-31', '추정 2027-02-01', '추정 2027-03-01']);
});

test('planSymbolDividends: 말일 기준이 다음 달 초로 발표돼도 다음 말일을 빠뜨리지 않는다', () => {
  assert.deepEqual(planned(['2026-09-30', '2026-10-30', '2026-11-30', '2026-12-31', '2027-02-01'], '2027-02-01', '2027-03-31'), ['발표 2027-02-01', '추정 2027-02-26', '추정 2027-03-30']); // 일자 중간값 30일
});

test('planSymbolDividends: 정기 사이의 특별 배당은 다음 정기 배당을 지우지 않는다', () => {
  assert.deepEqual(planned(['2026-08-14', '2026-09-15', '2026-10-15', '2026-11-13', '2026-12-15', '2026-12-29'], '2026-12-20', '2027-02-28'), ['발표 2026-12-29', '추정 2027-01-15', '추정 2027-02-15']);
});

test('planSymbolDividends: 분기·연 배당은 그대로 잇는다(1일 기준은 분기 첫 달로)', () => {
  assert.deepEqual(planned(['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-30'], '2026-12-30', '2027-06-30'), ['발표 2026-12-30', '추정 2027-03-31', '추정 2027-06-30']);
  assert.deepEqual(planned(['2026-02-10', '2026-05-12', '2026-08-11', '2026-11-10'], '2026-11-11', '2027-06-01'), ['추정 2027-02-11', '추정 2027-05-11']);
  assert.deepEqual(planned(['2026-04-01', '2026-07-01', '2026-10-01', '2026-12-31'], '2026-12-31', '2027-07-31', NEW_YEAR), ['발표 2026-12-31', '추정 2027-04-01', '추정 2027-07-01']);
  assert.deepEqual(planned(['2024-12-31', '2025-12-30'], '2026-11-10', '2027-12-30'), ['추정 2026-12-31']);
});

test('planSymbolDividends: 매주 분배 — 마지막 기준일이 휴일로 옮겨져도 보통 요일로 잇고, 요일이 바뀌면 세 번째부터 따라간다', () => {
  const mondays = ['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11'];
  const mlk = { '2027-01-18': false };
  assert.deepEqual(planned(mondays, '2027-01-12', '2027-02-01', mlk), ['추정 2027-01-15', '추정 2027-01-25', '추정 2027-02-01']);
  assert.deepEqual(planned([...mondays, '2027-01-15'], '2027-01-12', '2027-02-01', mlk), ['발표 2027-01-15', '추정 2027-01-25', '추정 2027-02-01'], '앞 금요일로 발표');
  assert.deepEqual(planned([...mondays, '2027-01-19'], '2027-01-12', '2027-02-01', mlk), ['발표 2027-01-19', '추정 2027-01-25', '추정 2027-02-01'], '화요일로 발표');
  // 목 → 금으로 요일을 바꿈
  const moved = ['2026-12-10', '2026-12-17', '2026-12-24', '2027-01-01', '2027-01-08'];
  assert.deepEqual(planned(moved, '2027-01-09', '2027-01-15'), ['추정 2027-01-14']);
  assert.deepEqual(planned([...moved, '2027-01-15'], '2027-01-16', '2027-01-22'), ['추정 2027-01-22']);
  // 뚜렷한 요일이 없으면 마지막 기준일에서 7일씩
  assert.deepEqual(planned(['2026-12-14', '2026-12-22', '2026-12-30', '2027-01-07'], '2027-01-08', '2027-01-21'), ['추정 2027-01-14', '추정 2027-01-21']);
});
