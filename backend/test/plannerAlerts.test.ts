import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHECK_LIMITS, DEFAULT_TAX_LIMITS, getPlanner, PlannerValidationError, updatePlanner } from '../src/db/planner';
import { appStore } from '../src/core/platform';
import { marketMaybeOpen, maybeBackgroundDividendSync, maybeWeeklySummary, notifyDividends, setNotifier, weeklySummaryText } from '../src/alerts';
import { addDividend, listDividends, replaceSyncedDividends, type DividendRecord } from '../src/db/dividends';
import { setHideAmounts } from '../src/desktopSettings';

// 계획·목표 저장소(db/planner.ts)와 알림(alerts.ts) — 값은 지어낸 것.
beforeEach(() => resetDataDir());

test('planner: 기본값, 보낸 필드만 바뀌고 나머지는 그대로', () => {
  const p = getPlanner();
  assert.deepEqual(p.taxLimits, DEFAULT_TAX_LIMITS);
  assert.deepEqual(p.alerts, { targetPrice: true, dividendReceived: true, warnings: true, weeklySummary: true, dividendRecordDate: true, dividendChange: true, disclosures: true, hideDetails: false });
  assert.equal(p.simulation, null);
  assert.deepEqual(p.savingsPlans, []);
  updatePlanner({ dividendGoalMonthlyKrw: 500000 });
  updatePlanner({ targets: [{ symbol: 'schd', name: 'SCHD', weight: 40 }] });
  const q = getPlanner();
  assert.equal(q.dividendGoalMonthlyKrw, 500000);
  assert.deepEqual(q.targets, [{ symbol: 'SCHD', name: 'SCHD', weight: 40 }]);
  updatePlanner({ alerts: { warnings: false } });
  assert.deepEqual(getPlanner().alerts, { targetPrice: true, dividendReceived: true, warnings: false, weeklySummary: true, dividendRecordDate: true, dividendChange: true, disclosures: true, hideDetails: false });
  updatePlanner({ taxLimits: { isaGeneral: 5_000_000 } });
  assert.equal(getPlanner().taxLimits.isaGeneral, 5_000_000);
  assert.equal(getPlanner().taxLimits.pensionTotal, DEFAULT_TAX_LIMITS.pensionTotal);
});

test('planner: 잘못된 값은 거절하고 저장하지 않는다', () => {
  assert.throws(() => updatePlanner({ targets: [{ symbol: 'A', weight: 120 }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ targets: [{ symbol: 'A', weight: 10 }, { symbol: 'a', weight: 10 }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ taxAccounts: [{ broker: 'nope', accountId: '1', contributions: {} }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ taxAccounts: [{ broker: 'kis', accountId: '1', openedOn: '2026/01/01', contributions: {} }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ dividendGoalMonthlyKrw: -1 }), PlannerValidationError);
  assert.deepEqual(getPlanner().targets, []);
  // 목표가가 둘 다 비면 그 종목은 지운다
  updatePlanner({ watchTargets: [{ symbol: 'AAA', above: 10, below: null }, { symbol: 'BBB', above: null, below: null }] });
  assert.deepEqual(getPlanner().watchTargets, [{ symbol: 'AAA', above: 10, below: null }]);
});

const div = (p: Partial<DividendRecord>): DividendRecord =>
  ({ id: 'x', broker: 'kis', accountId: '1', symbol: '123456', name: '가짜리츠', currency: 'KRW', amount: 10000, tax: 0, paidDate: '2026-11-17', memo: null, ...p }) as DividendRecord;

test('배당 알림: 최근 7일 지급분만, 4건 이상이면 한 번에, 끄면 안 알림', () => {
  const got: string[] = [];
  setNotifier((title, body) => void got.push(`${title}|${body}`));
  assert.equal(notifyDividends([div({}), div({ paidDate: '2026-10-01' })], '2026-11-17'), 1);
  assert.match(got[0], /배당 입금 — 가짜리츠\|10,000원/);
  got.length = 0;
  notifyDividends([div({ symbol: 'A1' }), div({ symbol: 'A2' }), div({ symbol: 'A3' }), div({ symbol: 'U1', currency: 'USD', amount: 1.5 })], '2026-11-17');
  assert.deepEqual(got, ['배당 입금 4건|30,000원 · $1.50 (세후)']);
  // 같은 배당(증권사·계좌·종목·지급일)이 세금 정정 등으로 새 id가 돼도 다시 알리지 않는다
  got.length = 0;
  assert.equal(notifyDividends([div({ id: 'other', tax: 1540, amount: 8460 })], '2026-11-17'), 0);
  assert.deepEqual(got, []);
  // 숨기기를 켜면 종류만
  updatePlanner({ alerts: { hideDetails: true } });
  notifyDividends([div({ symbol: 'H1' })], '2026-11-17');
  assert.deepEqual(got, ['배당 입금|MyStock에서 확인하세요.']);
  updatePlanner({ alerts: { dividendReceived: false } });
  assert.equal(notifyDividends([div({ symbol: 'Z9' })], '2026-11-17'), 0);
});

test('금액 가리기 중: 배당 알림은 종류·종목만 — 금액이 나오지 않는다. 끄면 다시 나온다', () => {
  const got: string[] = [];
  setNotifier((title, body) => void got.push(`${title}|${body}`));
  setHideAmounts(true);
  notifyDividends([div({})], '2026-11-17');
  assert.deepEqual(got, ['배당 입금 — 가짜리츠|MyStock에서 확인하세요.']);
  got.length = 0;
  notifyDividends([div({ symbol: 'A1' }), div({ symbol: 'A2' }), div({ symbol: 'A3' }), div({ symbol: 'U1', currency: 'USD', amount: 1.5 })], '2026-11-17');
  assert.deepEqual(got, ['배당 입금 4건|MyStock에서 확인하세요.']);
  // "알림에 종목·금액 숨기기"가 먼저다 — 종류만
  got.length = 0;
  updatePlanner({ alerts: { hideDetails: true } });
  notifyDividends([div({ symbol: 'H1' })], '2026-11-17');
  assert.deepEqual(got, ['배당 입금|MyStock에서 확인하세요.']);
  // 둘 다 끄면 금액이 다시 보인다
  got.length = 0;
  updatePlanner({ alerts: { hideDetails: false } });
  setHideAmounts(false);
  notifyDividends([div({ symbol: 'B1' })], '2026-11-17');
  assert.match(got[0], /배당 입금 — 가짜리츠\|10,000원/);
});

test('금액 가리기 중: 주간 요약 알림 본문에 금액이 없다', async () => {
  const got: string[] = [];
  setNotifier((title, body) => void got.push(`${title}|${body}`));
  addDividend({ broker: 'samsung', symbol: '005930', name: '삼성전자', paidDate: '2026-11-18', amount: 12345, currency: 'KRW' });
  setHideAmounts(true);
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-20T09:30:00Z')), true); // 금 18시 30분(KST)
  assert.deepEqual(got, ['이번 주 요약|MyStock에서 확인하세요.']);
});

test('목표가 확인 시간: 국내는 평일 장중, 미국은 평일 밤~다음 날 아침(KST)', () => {
  const kst = (iso: string) => Date.parse(iso) - 9 * 3600_000; // iso를 KST 시각으로 읽는다
  assert.equal(marketMaybeOpen('111110', kst('2026-11-17T10:00:00Z')), true); // 화 10시
  assert.equal(marketMaybeOpen('111110', kst('2026-11-17T20:00:00Z')), false);
  assert.equal(marketMaybeOpen('111110', kst('2026-11-21T10:00:00Z')), false); // 토
  assert.equal(marketMaybeOpen('AAPL', kst('2026-11-17T23:30:00Z')), true); // 화 밤
  assert.equal(marketMaybeOpen('AAPL', kst('2026-11-21T05:00:00Z')), true); // 토 새벽(금요일 장)
  assert.equal(marketMaybeOpen('AAPL', kst('2026-11-22T05:00:00Z')), false); // 일 새벽
  assert.equal(marketMaybeOpen('AAPL', kst('2026-11-17T12:00:00Z')), false);
});

test('planner: 한도·납입액은 객체만, 납입 연도 범위', () => {
  assert.throws(() => updatePlanner({ taxLimits: 'x' }), PlannerValidationError);
  assert.throws(() => updatePlanner({ taxAccounts: [{ broker: 'kis', accountId: '1', contributions: [1] }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ taxAccounts: [{ broker: 'kis', accountId: '1', contributions: { '9999': 1 } }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ alerts: 5 }), PlannerValidationError);
});

test('백그라운드 배당 동기화: 한국 시간 9~21시, 4시간 간격', async () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(await maybeBackgroundDividendSync(at('2026-11-17T13:00:00Z')), false); // KST 22시
  assert.equal(await maybeBackgroundDividendSync(at('2026-11-17T01:00:00Z')), true); // KST 10시 — 연동 증권사가 없어 빈 동기화
  assert.equal(await maybeBackgroundDividendSync(at('2026-11-17T03:00:00Z')), false); // 2시간 뒤
  assert.equal(await maybeBackgroundDividendSync(at('2026-11-17T05:30:00Z')), true); // 4시간 반 뒤
});

test('planner: 시뮬레이션·적립 계획 저장과 검증', () => {
  const sim = { startKrw: null, monthlyKrw: 1000000, annualReturnPct: 6, dividendYieldPct: 3, reinvest: true, contributionGrowthPct: 0, inflationPct: 2.5, years: 20, targetAssetsKrw: null, targetMonthlyDividendKrw: 1000000 };
  updatePlanner({ simulation: sim });
  assert.deepEqual(getPlanner().simulation, sim);
  assert.throws(() => updatePlanner({ simulation: { ...sim, years: 100 } }), PlannerValidationError);
  assert.throws(() => updatePlanner({ simulation: { ...sim, annualReturnPct: 'x' } }), PlannerValidationError);
  updatePlanner({ savingsPlans: [{ symbol: 'aaa', name: 'AAA', monthlyKrw: 300000, startMonth: '2026-01' }] });
  assert.deepEqual(getPlanner().savingsPlans, [{ symbol: 'AAA', name: 'AAA', monthlyKrw: 300000, startMonth: '2026-01' }]);
  assert.throws(() => updatePlanner({ savingsPlans: [{ symbol: 'A', monthlyKrw: 1, startMonth: '2026-1' }] }), PlannerValidationError);
  updatePlanner({ simulation: null });
  assert.equal(getPlanner().simulation, null);
});

test('주간 요약 문구: 자산 변화·받은 배당·다음 주 예정·적립 남음', () => {
  const text = weeklySummaryText({
    today: '2026-11-20',
    snapshots: [
      { date: '2026-11-12', totalMarketValueKrw: 1000000, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 },
      { date: '2026-11-13', totalMarketValueKrw: 1100000, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 },
      { date: '2026-11-20', totalMarketValueKrw: 1050000, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 },
    ],
    dividends: [div({ paidDate: '2026-11-17' }), div({ paidDate: '2026-11-01' }), div({ paidDate: '2026-11-18', currency: 'USD', amount: 2 })],
    upcoming: [{ payDate: '2026-11-25', grossAmount: 5000, currency: 'KRW' }, { payDate: '2026-12-25', grossAmount: 1, currency: 'KRW' }],
    savingsPlans: [{ symbol: 'A', name: '가짜A', monthlyKrw: 100000, startMonth: '2026-01' }, { symbol: 'B', name: '가짜B', monthlyKrw: 100000, startMonth: '2026-01' }],
    boughtThisMonthKrw: { B: 100000 },
  });
  assert.equal(text, '자산 -50,000원(11-13→11-20) · 배당 2건 10,000원·$2.00 · 다음 주 배당 예정 1건 5,000원(세전) · 이번 달 적립 남음: 가짜A');
  assert.equal(
    weeklySummaryText({ today: '2026-11-20', snapshots: [], dividends: [], upcoming: [], savingsPlans: [], boughtThisMonthKrw: {} }),
    '이번 주는 기록된 변화가 없습니다.'
  );
});

test('주간 요약 문구: 최근 7일 안의 순자산 기록이 없거나 비교할 이전 기록이 없으면 자산 줄을 빼고 나머지만', () => {
  const snap = (date: string, v: number) => ({ date, totalMarketValueKrw: v, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 });
  const text = (snapshots: ReturnType<typeof snap>[]) =>
    weeklySummaryText({ today: '2026-11-20', snapshots, dividends: [div({ paidDate: '2026-11-17' })], upcoming: [], savingsPlans: [], boughtThisMonthKrw: {} });
  const rest = '배당 1건 10,000원';
  assert.equal(text([snap('2026-11-01', 1000000), snap('2026-11-10', 1100000)]), rest, '마지막 기록이 7일보다 오래됨');
  assert.equal(text([snap('2026-11-13', 1000000)]), rest, '7일 전 기록 하나뿐 — 자기 자신과 비교하지 않는다');
  assert.equal(text([snap('2026-11-19', 1000000)]), rest, '비교할 이전 기록 없음');
  assert.equal(text([snap('2026-11-05', 1000000), snap('2026-11-19', 1100000)]), rest, '비교 기록이 14일보다 오래됨 — 이번 주 변화가 아니다');
  assert.equal(text([snap('2026-11-06', 1000000), snap('2026-11-19', 1100000)]), `자산 +100,000원(11-06→11-19) · ${rest}`);
  assert.equal(text([snap('2026-11-13', 1000000), snap('2026-11-14', 1000000)]), `자산 +0원(11-13→11-14) · ${rest}`, '실제로 비교해 0이면 그대로 보인다');
});

test('주간 요약: 금요일 18시(KST) 이후 하루 한 번, 끄면 안 보냄', async () => {
  const got: string[] = [];
  setNotifier((title) => void got.push(title));
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-20T08:00:00Z')), false); // 금 17시
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-20T09:30:00Z')), true); // 금 18시 30분
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-20T11:00:00Z')), false); // 같은 날 두 번째
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-21T09:30:00Z')), false); // 토요일
  assert.deepEqual(got, ['이번 주 요약']);
  updatePlanner({ alerts: { weeklySummary: false } });
  assert.equal(await maybeWeeklySummary(Date.parse('2026-11-27T09:30:00Z')), false);
});

test('planner: 한도를 일부만 보내면 나머지는 지금 값 그대로(기본값으로 되돌리지 않음)', () => {
  updatePlanner({ taxLimits: { isaAnnualContribution: 40000000 } });
  updatePlanner({ taxLimits: { isaGeneral: 5000000 } });
  const t = getPlanner().taxLimits;
  assert.deepEqual([t.isaGeneral, t.isaAnnualContribution], [5000000, 40000000]);
});

test('planner: 포트폴리오 점검 기준 — 옛 파일은 기본값, 비운 칸은 기준 없음, 범위 밖은 거절, null은 기본값으로', () => {
  updatePlanner({ dividendGoalMonthlyKrw: 1 }); // checkLimits가 없는 파일
  assert.deepEqual(getPlanner().checkLimits, DEFAULT_CHECK_LIMITS);
  updatePlanner({ checkLimits: { top1: 33.33, cash: null } });
  assert.deepEqual(getPlanner().checkLimits, { ...DEFAULT_CHECK_LIMITS, top1: 33.3, cash: null });
  updatePlanner({ checkLimits: { warning: 5, 모르는칸: 1 } }); // 보낸 칸만 바뀐다
  assert.deepEqual(getPlanner().checkLimits, { ...DEFAULT_CHECK_LIMITS, top1: 33.3, cash: null, warning: 5 });
  for (const bad of [{ top1: -1 }, { top1: 101 }, { top1: '20' }, { top1: NaN }, [], 3]) assert.throws(() => updatePlanner({ checkLimits: bad }), PlannerValidationError);
  assert.equal(getPlanner().checkLimits.top1, 33.3);
  assert.deepEqual(updatePlanner({ checkLimits: null }).checkLimits, DEFAULT_CHECK_LIMITS);
});

test('planner: 저장 파일의 점검 기준이 숫자가 아니거나 범위를 벗어나면 그 칸만 기본값으로 읽는다', () => {
  const file = appStore<Record<string, unknown>>('planner.json', {});
  const before = file.read();
  try {
    file.write({ ...before, checkLimits: { top1: 'x', top3: '30', top5: -1, sector: 101, currency: {}, broker: 55, cash: null, 모르는칸: 1 } });
    assert.deepEqual(getPlanner().checkLimits, { ...DEFAULT_CHECK_LIMITS, broker: 55, cash: null });
    for (const bad of ['x', 3, null, []]) {
      file.write({ ...before, checkLimits: bad });
      assert.deepEqual(getPlanner().checkLimits, DEFAULT_CHECK_LIMITS);
    }
  } finally {
    file.write(before);
  }
});

test('planner: 생산적금융 ISA 유형을 저장하고, 모르는 유형은 비운다', () => {
  const acct = (isaType: string) => ({ broker: 'kis', accountId: '123-45-678901', isaType, openedOn: '2027-03-02', contributions: { '2027': 0 } });
  assert.equal(updatePlanner({ taxAccounts: [acct('PRODUCTIVE')] }).taxAccounts[0].isaType, 'PRODUCTIVE');
  assert.deepEqual(getPlanner().taxAccounts[0].contributions, { '2027': 0 }); // 적은 0원은 남는다(안 적은 해와 다르다)
  assert.equal(updatePlanner({ taxAccounts: [acct('X')] }).taxAccounts[0].isaType, undefined);
});

test('planner: 고배당기업 표시·다른 종합소득 과세표준 — 연도별 저장, 범위 밖은 거절', () => {
  assert.deepEqual([getPlanner().highDividendMarks, getPlanner().otherTaxBaseKrw], [[], {}]);
  updatePlanner({ highDividendMarks: [{ year: '2026', symbol: '00000a', name: '가짜전자' }, { year: '2027', symbol: '00000A' }], otherTaxBaseKrw: { '2026': 0 } });
  assert.deepEqual(getPlanner().highDividendMarks, [
    { year: '2026', symbol: '00000A', name: '가짜전자' },
    { year: '2027', symbol: '00000A', name: '00000A' },
  ]);
  assert.deepEqual(getPlanner().otherTaxBaseKrw, { '2026': 0 });
  const mark = { year: '2026', symbol: '000001', name: 'A' };
  for (const bad of ['x', [mark, mark], [{ ...mark, year: '26' }], [{ ...mark, year: 2026 }], [{ ...mark, symbol: '<b>' }], Array.from({ length: 1001 }, () => mark)]) {
    assert.throws(() => updatePlanner({ highDividendMarks: bad }), PlannerValidationError);
  }
  for (const bad of [[1], { '2026': -1 }, { '2026': '1' }, { '9999': 1 }, { '2026': 1e14 }]) {
    assert.throws(() => updatePlanner({ otherTaxBaseKrw: bad }), PlannerValidationError);
  }
  assert.equal(getPlanner().highDividendMarks.length, 2);
});

test('배당 동기화 교체: 증권사가 0건을 주면 기존 기록을 지우지 않는다', () => {
  replaceSyncedDividends('toss', () => true, [
    { broker: 'toss', accountId: '1', symbol: '123456', name: '가짜', currency: 'KRW', amount: 100, tax: 0, paidDate: '2026-11-01', memo: null },
  ] as never);
  const r = replaceSyncedDividends('toss', () => true, []);
  assert.deepEqual([r.removed, listDividends().length], [0, 1]);
});
