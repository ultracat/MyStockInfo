import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { compareHighDividend, financialIncomeTax, grossUpRateFor, highDividendSummary, incomeTax, looksLikeFund, separateTax } from '../src/calc/highDividend';
import { AMOUNT_MASK, setHideAmounts } from '../src/format';
import { HighDividendCard } from '../src/pages/realized/HighDividendCard';
import type { DividendRecord, PlannerState } from '../src/types';

// 고배당기업 배당 분리과세 — 종목·금액은 전부 지어낸 것.
afterEach(() => setHideAmounts(false));

const MAN = 10_000;
let seq = 0;
const rec = (p: Partial<DividendRecord>): DividendRecord =>
  ({ id: `d${++seq}`, broker: 'kis', accountId: '1', symbol: '000001', name: '가짜전자', currency: 'KRW', amount: 846_000, tax: 154_000, paidDate: '2026-04-10', memo: null, ...p }) as DividendRecord;
const inputs = (highMan: number, otherMan: number, eligibleMan = highMan + otherMan) => ({ highKrw: highMan * MAN, financialKrw: (highMan + otherMan) * MAN, grossUpEligibleKrw: eligibleMan * MAN, unconvertedCount: 0 });

test('세율 구간 경계: 분리과세(제104조의27)와 기본세율(제55조)의 누적 세액', () => {
  assert.deepEqual([2_000, 30_000, 500_000, 600_000].map((m) => Math.round(separateTax(m * MAN) / MAN)), [280, 5_880, 123_380, 153_380]);
  assert.deepEqual([1_400, 5_000, 8_800, 15_000, 30_000, 50_000, 100_000].map((m) => Math.round(incomeTax(m * MAN) / MAN)), [84, 624, 1_536, 3_706, 9_406, 17_406, 38_406]);
  assert.equal(separateTax(0), 0);
});

test('국세청 2026-03-09 자료의 비교 사례(배당가산 없이 계산한 값)와 맞는다', () => {
  // [근로소득, 종합과세 전체 세액, 분리과세 선택 전체 세액] — 고배당 3천만, 일반 3천만
  for (const [other, comprehensive, separate] of [[7_000, 2_586, 2_104], [1_000, 904, 960]]) {
    const base = incomeTax(other * MAN);
    assert.equal(Math.round((base + financialIncomeTax(6_000 * MAN, 6_000 * MAN, other * MAN, 0)) / MAN), comprehensive);
    assert.equal(Math.round((base + separateTax(3_000 * MAN) + financialIncomeTax(3_000 * MAN, 3_000 * MAN, other * MAN, 0)) / MAN), separate);
  }
});

test('배당가산: 초과분에만 더하고 같은 금액을 세액공제한다, 원천징수 14%보다 줄지는 않는다', () => {
  // 초과 4,000만 → 가산 400만: T(7,000+4,000+400) + 280 − 400 − T(7,000) = 2,446 + 280 − 400 − 1,104
  assert.equal(Math.round(financialIncomeTax(6_000 * MAN, 6_000 * MAN, 7_000 * MAN, 0.1) / MAN), 1_222);
  // 가산하지 않는 배당(달러·ETF)이 초과분을 채우면 가산 없음과 같다
  assert.equal(financialIncomeTax(6_000 * MAN, 0, 7_000 * MAN, 0.1), financialIncomeTax(6_000 * MAN, 6_000 * MAN, 7_000 * MAN, 0));
  assert.equal(financialIncomeTax(6_000 * MAN, 6_000 * MAN, 0, 0.1), 840 * MAN);
  assert.deepEqual([grossUpRateFor(2026), grossUpRateFor(2027)], [0.1, 0.11]);
});

test('비교: 지방소득세 10%를 더하고, 소득이 많으면 분리과세·적으면 종합과세가 적다', () => {
  const rich = compareHighDividend(inputs(3_000, 0), 20_000 * MAN, 2026);
  assert.equal(rich.status, 'COMPARED');
  assert.equal(rich.highSeparateTaxKrw, 528 * MAN);
  assert.equal(rich.separateTaxKrw, 528 * MAN);
  assert.ok(rich.comprehensiveTaxKrw! > rich.separateTaxKrw!);
  const poor = compareHighDividend(inputs(3_000, 0), 0, 2026);
  assert.equal(poor.comprehensiveTaxKrw, 462 * MAN); // 14% 바닥
  assert.ok(poor.comprehensiveTaxKrw! < poor.separateTaxKrw!);
});

test('비교하지 않는 경우: 대상 아닌 해, 표시 없음, 다른 소득 미입력(0과 다르다), 2,000만원 이하', () => {
  for (const y of [2025, 2030]) assert.deepEqual(compareHighDividend(inputs(3_000, 0), 0, y), { status: 'NOT_APPLICABLE', highSeparateTaxKrw: null, comprehensiveTaxKrw: null, separateTaxKrw: null });
  assert.equal(compareHighDividend(inputs(0, 3_000), 0, 2026).status, 'NO_MARKED');
  const need = compareHighDividend(inputs(3_000, 0), null, 2026);
  assert.deepEqual([need.status, need.highSeparateTaxKrw, need.comprehensiveTaxKrw, need.separateTaxKrw], ['NEED_OTHER_BASE', 528 * MAN, null, null]);
  const same = compareHighDividend(inputs(1_500, 500), null, 2026); // 딱 2,000만원
  assert.deepEqual([same.status, same.comprehensiveTaxKrw, same.separateTaxKrw], ['NO_DIFFERENCE', 308 * MAN, 308 * MAN]);
});

test('환율이 없어 빠진 달러 배당이 있으면 2,000만원 이하여도, 다른 소득을 적었어도 비교하지 않는다', () => {
  for (const s of [inputs(1_000, 0), inputs(3_000, 0)]) {
    const c = compareHighDividend({ ...s, unconvertedCount: 1 }, 0, 2026);
    assert.deepEqual([c.status, c.comprehensiveTaxKrw, c.separateTaxKrw], ['MISSING_RATE', null, null]);
    assert.ok(c.highSeparateTaxKrw! > 0); // 원화 배당만으로 정해지는 값
  }
});

test('ETF·리츠 이름만 걸러내고 비슷한 회사 이름은 남긴다', () => {
  for (const n of ['KODEX 가짜배당', 'TIGER 리츠부동산인프라', '가짜리츠', '가짜인프라', '가짜 고배당 ETF', '이리츠코크렙', '맵스리얼티1', '한국ANKOR유전', 'TRUSTON 가짜', 'KCGI 가짜', 'VITA 가짜', 'HK 가짜액티브', '더제이 가짜', '아이엠에셋 가짜']) assert.equal(looksLikeFund(n), true, n);
  for (const n of ['메리츠금융지주', '가짜인프라코어', 'SOLUM', '키움증권', 'TIGERSOFT', 'HK이노엔', 'HK 이노엔', 'HK inno.N', '비타민가짜', '더제이엔터', '가짜유전자']) assert.equal(looksLikeFund(n), false, n);
});

test('집계: 일반 계좌의 그해 배당만, 표시는 그해 것만, 달러는 금융소득에만', () => {
  const s = highDividendSummary(
    [
      rec({}),
      rec({ amount: 500_000, tax: null }),
      rec({ paidDate: '2025-04-10' }),
      rec({ accountId: 'isa' }),
      rec({ symbol: '000002', name: 'KODEX 가짜배당' }),
      rec({ symbol: 'FAKE', name: 'FAKE', currency: 'USD', amount: 85, tax: 15 }),
      rec({ symbol: 'FAKE', name: 'FAKE', currency: 'USD', paidDate: '2026-05-10' }),
    ],
    [
      { year: '2026', symbol: '000001', name: '가짜전자' },
      { year: '2026', symbol: '000002', name: 'KODEX 가짜배당' },
      { year: '2026', symbol: '000003', name: '가짜화학' },
      { year: '2025', symbol: 'FAKE', name: 'FAKE' },
    ],
    2026,
    (d) => (d.accountId === 'isa' ? 'ISA' : 'GENERAL'),
    (m) => (m === '2026-04' ? 1_000 : null)
  );
  assert.equal(s.highKrw, 1_500_000); // ETF로 보이는 종목은 표시돼 있어도 뺀다
  assert.equal(s.financialKrw, 2_600_000);
  assert.equal(s.grossUpEligibleKrw, 1_500_000);
  assert.deepEqual([s.unconvertedCount, s.taxUnknownCount], [1, 1]);
  assert.deepEqual(s.rows.map((r) => [r.symbol, r.grossKrw, r.marked, r.eligible]), [
    ['000001', 1_500_000, true, true],
    ['000002', 1_000_000, true, false],
    ['000003', null, true, true],
  ]);
});

test('카드: 금액 가리기를 켜면 배당·세금·과세표준 칸이 모두 가려진다', () => {
  const html = () =>
    renderToStaticMarkup(
      createElement(HighDividendCard, {
        year: 2026,
        dividends: [rec({ amount: 30_987_654, tax: 0 })],
        taxTypeOf: () => 'GENERAL' as const,
        rateFor: () => null,
        planner: { highDividendMarks: [{ year: '2026', symbol: '000001', name: '가짜전자' }], otherTaxBaseKrw: { '2026': 70_987_654 } } as unknown as PlannerState,
        onUpdate: async () => undefined,
      })
    );
  assert.match(html(), /30,987,654원/);
  assert.match(html(), /value="70987654"/);
  setHideAmounts(true);
  const hidden = html();
  assert.ok(hidden.includes(AMOUNT_MASK));
  assert.doesNotMatch(hidden, /987|\d{1,3},\d{3},\d{3}/);
  assert.match(hidden, /가짜전자/);
});
