// 고배당기업 배당 분리과세(조세특례제한법 제104조의27) vs 종합과세 — 순수 함수, 테스트 frontend/test/highDividend.test.ts.
//
// - 2026~2029년에 받은 배당만(국세청 2026-03-09 보도참고자료). 고배당기업인지는 회사가 해마다 공시하고 앱은 모른다 — 사용자가 표시한다.
// - 분리과세를 신청하면 그 배당은 금융소득 2,000만원 기준을 셀 때도 빠진다(같은 자료). 나머지 금융소득은 원래 규칙대로.
// - 종합과세(소득세법 제62조): ① 2,000만원 초과분 + 배당가산 + 다른 소득에 기본세율 + 2,000만원 × 14% − 배당세액공제와
//   ② 금융소득 전부 × 14% + 다른 소득 세액 중 큰 쪽. 배당가산율은 2026년 10%, 2027년에 받은 배당부터 11%(제17조제3항).
//   초과분은 가산하지 않는 배당부터 채운다(시행령 제116조의2).
// - 국세청 자료의 비교 사례 둘은 배당가산을 뺀 계산이라 가산율 0으로 그대로 맞는다(테스트).
// - 지방소득세는 소득세의 10%로 본다.
import type { AccountTaxType, DividendRecord, HighDividendMark } from '../types';
import { FINANCIAL_INCOME_THRESHOLD_KRW } from './realizedGains';

export const HIGH_DIVIDEND_FIRST_YEAR = 2026;
export const HIGH_DIVIDEND_LAST_YEAR = 2029;
const WITHHOLDING_RATE = 0.14;
const WITH_LOCAL_TAX = 1.1;

/** [이 금액 초과, 그 구간 세율] — 낮은 구간부터. */
type Brackets = ReadonlyArray<readonly [over: number, rate: number]>;
const SEPARATE_BRACKETS: Brackets = [
  [0, 0.14],
  [20_000_000, 0.2],
  [300_000_000, 0.25],
  [5_000_000_000, 0.3],
];
/** 종합소득 기본세율(소득세법 제55조). */
const INCOME_BRACKETS: Brackets = [
  [0, 0.06],
  [14_000_000, 0.15],
  [50_000_000, 0.24],
  [88_000_000, 0.35],
  [150_000_000, 0.38],
  [300_000_000, 0.4],
  [500_000_000, 0.42],
  [1_000_000_000, 0.45],
];

function progressive(amount: number, brackets: Brackets): number {
  return brackets.reduce((tax, [over, rate], i) => {
    const upTo = brackets[i + 1]?.[0] ?? Infinity;
    return tax + Math.max(0, Math.min(amount, upTo) - over) * rate;
  }, 0);
}

/** 고배당기업 배당의 분리과세 세액(지방소득세 제외). */
export const separateTax = (highKrw: number) => progressive(highKrw, SEPARATE_BRACKETS);
/** 종합소득 산출세액(지방소득세 제외). */
export const incomeTax = (baseKrw: number) => progressive(baseKrw, INCOME_BRACKETS);
export const grossUpRateFor = (year: number) => (year >= 2027 ? 0.11 : 0.1);

/** 금융소득 때문에 내는 소득세(원천징수분 포함, 지방소득세 제외) — 전체 세액에서 다른 소득만 있을 때의 세액을 뺀 값. */
export function financialIncomeTax(financialKrw: number, grossUpEligibleKrw: number, otherTaxBaseKrw: number, grossUpRate: number): number {
  const withheld = financialKrw * WITHHOLDING_RATE;
  const excess = financialKrw - FINANCIAL_INCOME_THRESHOLD_KRW;
  if (excess <= 0) return withheld;
  const grossUp = Math.min(excess, grossUpEligibleKrw) * grossUpRate;
  const comprehensive = incomeTax(excess + grossUp + otherTaxBaseKrw) + FINANCIAL_INCOME_THRESHOLD_KRW * WITHHOLDING_RATE - grossUp;
  return Math.max(withheld, comprehensive - incomeTax(otherTaxBaseKrw));
}

/** ETF·리츠·인프라 펀드처럼 보이는 이름 — 법으로 빠지는 투자회사류라 표시할 수 없게 한다. 공식 분류가 없어 이름으로 짐작한다. */
export function looksLikeFund(name: string): boolean {
  const n = name.trim();
  return (
    /^(KODEX|TIGER|ACE|SOL|RISE|KBSTAR|PLUS|ARIRANG|HANARO|KOSEF|KIWOOM|KINDEX|TIMEFOLIO|TIME|WON|WOORI|BNK|FOCUS|TREX|UNICORN|1Q|ITF|KOACT|DAISHIN343|TRUSTON|KCGI|VITA|더제이|아이엠에셋|마이다스|마이티|파워|히어로즈|에셋플러스)\s/i.test(n) ||
    /^HK\s+(?!이노엔|inno)/i.test(n) ||
    /(^|[\s(])ET[FN]([\s()]|$)/i.test(n) || // "… ETN(H)"처럼 괄호가 바로 붙기도 한다
    /투자신탁|펀드/.test(n) ||
    /(리츠|인프라)$/.test(n) ||
    /^(이리츠코크렙|맵스리얼티|한국ANKOR유전)/i.test(n) // 끝 글자로 못 잡는 상장 리츠·펀드
  );
}

export interface HighDividendRow {
  symbol: string;
  name: string;
  /** 그해 일반 계좌에서 받은 세전 배당 — 표시만 있고 배당 기록이 없으면 null. */
  grossKrw: number | null;
  count: number;
  marked: boolean;
  /** 표시할 수 있는 종목인지(ETF·리츠로 보이면 false). */
  eligible: boolean;
}

export interface HighDividendSummary {
  rows: HighDividendRow[];
  /** 표시한 종목의 세전 배당 합. */
  highKrw: number;
  /** 일반 계좌 배당 전체(세전, 달러는 원화 환산) — 이자는 앱이 모른다. */
  financialKrw: number;
  /** 배당가산 대상으로 본 배당 — 국내 상장이고 ETF·리츠로 보이지 않는 것. */
  grossUpEligibleKrw: number;
  /** 환율이 없어 빠진 달러 배당 건수. */
  unconvertedCount: number;
  /** 세금 칸이 비어 적힌 금액을 세전으로 본 건수. */
  taxUnknownCount: number;
}

/** 그해 일반 계좌 배당을 종목별로 모은다(ISA·연금 제외). 표시할 수 있는 것은 국내 상장 종목(원화, 6자리 코드)뿐. */
export function highDividendSummary(
  dividends: DividendRecord[],
  marks: HighDividendMark[],
  year: number,
  taxTypeOf: (d: DividendRecord) => AccountTaxType,
  rateFor: (month: string) => number | null
): HighDividendSummary {
  const marked = new Map(marks.filter((m) => m.year === String(year)).map((m) => [m.symbol, m]));
  const bySymbol = new Map<string, HighDividendRow>();
  const out: HighDividendSummary = { rows: [], highKrw: 0, financialKrw: 0, grossUpEligibleKrw: 0, unconvertedCount: 0, taxUnknownCount: 0 };
  for (const d of dividends) {
    if (d.paidDate.slice(0, 4) !== String(year) || taxTypeOf(d) !== 'GENERAL') continue;
    const rate = d.currency === 'USD' ? rateFor(d.paidDate.slice(0, 7)) : 1;
    if (!rate) {
      out.unconvertedCount += 1;
      continue;
    }
    if (d.tax === null) out.taxUnknownCount += 1;
    const gross = (d.amount + (d.tax ?? 0)) * rate;
    out.financialKrw += gross;
    const symbol = d.symbol.trim().toUpperCase();
    if (d.currency !== 'KRW' || !/^[0-9A-Z]{6}$/.test(symbol)) continue;
    const row = bySymbol.get(symbol) ?? { symbol, name: d.name, grossKrw: 0, count: 0, marked: false, eligible: !looksLikeFund(d.name) };
    row.grossKrw = (row.grossKrw ?? 0) + gross;
    row.count += 1;
    bySymbol.set(symbol, row);
  }
  for (const [symbol, m] of marked) {
    const row = bySymbol.get(symbol) ?? { symbol, name: m.name, grossKrw: null, count: 0, marked: false, eligible: !looksLikeFund(m.name) };
    row.marked = true;
    bySymbol.set(symbol, row);
  }
  for (const row of bySymbol.values()) {
    if (!row.eligible) continue;
    out.grossUpEligibleKrw += row.grossKrw ?? 0;
    if (row.marked) out.highKrw += row.grossKrw ?? 0;
  }
  out.rows = [...bySymbol.values()].sort((a, b) => (b.grossKrw ?? -1) - (a.grossKrw ?? -1) || a.symbol.localeCompare(b.symbol));
  return out;
}

export interface HighDividendComparison {
  /** MISSING_RATE: 환율이 없어 금융소득 합계를 모름, NO_DIFFERENCE: 배당이 2,000만원 이하, NEED_OTHER_BASE: 다른 종합소득을 적지 않아 비교할 수 없음. */
  status: 'NOT_APPLICABLE' | 'NO_MARKED' | 'MISSING_RATE' | 'NO_DIFFERENCE' | 'NEED_OTHER_BASE' | 'COMPARED';
  /** 고배당 배당만의 분리과세 세금(지방소득세 포함) — 다른 소득과 상관없이 정해진다. */
  highSeparateTaxKrw: number | null;
  /** 신청하지 않을 때·신청할 때 금융소득 전체에 붙는 세금(지방소득세 포함) — 비교할 수 없으면 null. */
  comprehensiveTaxKrw: number | null;
  separateTaxKrw: number | null;
}

export function compareHighDividend(
  s: Pick<HighDividendSummary, 'highKrw' | 'financialKrw' | 'grossUpEligibleKrw' | 'unconvertedCount'>,
  otherTaxBaseKrw: number | null,
  year: number,
  grossUpRate = grossUpRateFor(year)
): HighDividendComparison {
  const none = { highSeparateTaxKrw: null, comprehensiveTaxKrw: null, separateTaxKrw: null };
  if (year < HIGH_DIVIDEND_FIRST_YEAR || year > HIGH_DIVIDEND_LAST_YEAR) return { status: 'NOT_APPLICABLE', ...none };
  if (s.highKrw <= 0) return { status: 'NO_MARKED', ...none };
  const high = separateTax(s.highKrw);
  const won = (v: number) => Math.round(v * WITH_LOCAL_TAX);
  if (s.unconvertedCount > 0) return { status: 'MISSING_RATE', ...none, highSeparateTaxKrw: won(high) };
  if (s.financialKrw <= FINANCIAL_INCOME_THRESHOLD_KRW) {
    const tax = won(s.financialKrw * WITHHOLDING_RATE);
    return { status: 'NO_DIFFERENCE', highSeparateTaxKrw: won(high), comprehensiveTaxKrw: tax, separateTaxKrw: tax };
  }
  if (otherTaxBaseKrw === null) return { status: 'NEED_OTHER_BASE', ...none, highSeparateTaxKrw: won(high) };
  return {
    status: 'COMPARED',
    highSeparateTaxKrw: won(high),
    comprehensiveTaxKrw: won(financialIncomeTax(s.financialKrw, s.grossUpEligibleKrw, otherTaxBaseKrw, grossUpRate)),
    separateTaxKrw: won(high + financialIncomeTax(s.financialKrw - s.highKrw, s.grossUpEligibleKrw - s.highKrw, otherTaxBaseKrw, grossUpRate)),
  };
}
