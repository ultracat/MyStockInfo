import { appStore } from '../core/platform';
import { BROKER_IDS } from '../knownBrokers';
import type { BrokerId } from '../brokerIds';

/**
 * 사용자가 정해 두는 계획·목표 값 한 곳(`planner.json`, 2026-11-17) — 화면 여러 곳이 쓰는 작은 설정이라 저장소를 하나로 모았다.
 * - 월 배당 목표(배당금 화면 "앞으로 12개월 예상 배당")
 * - 세제 혜택 계좌: ISA 유형(일반/서민형/생산적금융)·가입일, 연도별 납입액(실현손익 화면 "ISA·연금 한도")과 한도 수치
 * - 고배당기업으로 표시한 종목(배당 받은 연도별)과 다른 종합소득 과세표준(실현손익 화면 "고배당기업 배당 분리과세")
 * - 목표 비중(리밸런싱 화면)
 * - 알림 켜기/끄기와 관심종목 목표가(alerts.ts)
 * - 은퇴·목표 시뮬레이션 입력(분석 화면), 적립식 계획(매매내역 화면)
 * - 포트폴리오 점검 기준(분석 화면)
 * - 직접 입력 자산·대출(대시보드 총자산 — 증권사 예수금은 API가 따로 더한다)
 * 계산은 전부 화면(`frontend/src/calc/*`)이 한다 — 여기는 저장·검증만.
 */
export interface TaxLimits {
  /** ISA 비과세 한도(계좌 전체 기간 손익 합계 기준) — 일반형·서민형. */
  isaGeneral: number;
  isaSeomin: number;
  /** ISA 연간 납입 한도. */
  isaAnnualContribution: number;
  /** ISA 총 납입 한도. */
  isaTotalContribution: number;
  /** 생산적금융 ISA 연간·총 납입 한도(1명당 — 모든 금융회사 합계). */
  productiveAnnualContribution: number;
  productiveTotalContribution: number;
  /** 연금저축 세액공제 한도(연). */
  pensionSavings: number;
  /** 연금저축 + IRP 합산 세액공제 한도(연). */
  pensionTotal: number;
}

/** 2027-01-01 시행 법(2026-12-22 공포)으로 확인했다 — 조세특례제한법 제91조의18(ISA 비과세 200만/400만, 연 2,000만·총 1억),
 *  제91조의29(생산적금융 ISA, 연 2,000만·총 2억), 소득세법 제59조의3(연금저축 600만·합산 900만). 법이 바뀌면 사용자가 화면에서 고친다. */
export const DEFAULT_TAX_LIMITS: TaxLimits = {
  isaGeneral: 2_000_000,
  isaSeomin: 4_000_000,
  isaAnnualContribution: 20_000_000,
  isaTotalContribution: 100_000_000,
  productiveAnnualContribution: 20_000_000,
  productiveTotalContribution: 200_000_000,
  pensionSavings: 6_000_000,
  pensionTotal: 9_000_000,
};

export type IsaType = 'GENERAL' | 'SEOMIN' | 'PRODUCTIVE';
const ISA_TYPES: readonly IsaType[] = ['GENERAL', 'SEOMIN', 'PRODUCTIVE'];

export interface TaxAccountPlan {
  broker: BrokerId;
  accountId: string;
  /** ISA만 — 비과세 한도가 다르다. PRODUCTIVE(생산적금융 ISA)는 이자·배당이 전액 비과세라 한도가 없다. */
  isaType?: IsaType;
  /** ISA 가입일(YYYY-MM-DD) — 비과세 한도는 계좌 전체 기간 합계라 그 날부터 센다. 없으면 기록 전체. */
  openedOn?: string;
  /** 연도별 납입액(원) — 증권사 API가 입금 내역을 주지 않는 계좌가 많아 직접 적는다. */
  contributions: Record<string, number>;
}

/** 고배당기업으로 표시한 종목 — 해마다 회사가 새로 공시하므로 배당 받은 연도별로 적는다. */
export interface HighDividendMark {
  /** 배당을 받은 연도(YYYY) */
  year: string;
  symbol: string;
  name: string;
}

/** 리밸런싱의 현금 목표가 쓰는 자리 — 종목코드에 못 쓰는 `@`로 시작해 실제 종목(`CASH`도 있다)과 겹치지 않는다. */
export const CASH_TARGET_SYMBOL = '@CASH';

export interface TargetWeight {
  /** 종목코드 또는 `CASH_TARGET_SYMBOL`(현금). */
  symbol: string;
  name: string;
  /** 목표 비중(%) — 합이 100이 아니어도 저장은 된다(화면이 차이를 알린다). */
  weight: number;
}

export interface AlertSettings {
  /** 관심종목 목표가 도달 */
  targetPrice: boolean;
  /** 배당 입금(동기화로 새 배당 기록이 생김) */
  dividendReceived: boolean;
  /** 보유 종목에 새 매수 유의사항 */
  warnings: boolean;
  /** 금요일 저녁 주간 요약 */
  weeklySummary: boolean;
  /** 발표된 배당의 마지막 매수일(보유·관심종목) */
  dividendRecordDate: boolean;
  /** 새로 들어온 배당의 주당 금액이 크게 달라짐 */
  dividendChange: boolean;
  /** 내 종목의 중요한 공시(OpenDART 인증키 필요) */
  disclosures: boolean;
  /** 알림에 종목·금액을 숨기고 종류만(잠금 화면·화면 공유 대비) */
  hideDetails: boolean;
}

/** 은퇴·목표 시뮬레이션 입력(분석 화면) — 화면이 그대로 저장·복원한다. 시작 자산은 비우면 지금 평가금액. */
export interface SimulationPlan {
  startKrw: number | null;
  monthlyKrw: number;
  annualReturnPct: number;
  dividendYieldPct: number;
  reinvest: boolean;
  contributionGrowthPct: number;
  inflationPct: number;
  years: number;
  targetAssetsKrw: number | null;
  targetMonthlyDividendKrw: number | null;
}

/** 적립식 계획 — 이 종목을 매달 얼마씩 산다(매매내역 화면이 실제 매수와 맞춰 본다). */
export interface SavingsPlan {
  symbol: string;
  name: string;
  monthlyKrw: number;
  /** 시작한 달(YYYY-MM) — 그 전 달은 비교하지 않는다. */
  startMonth: string;
}

export interface WatchTarget {
  symbol: string;
  /** 이 값 이상이 되면 알림 */
  above: number | null;
  /** 이 값 이하가 되면 알림 */
  below: number | null;
}

/**
 * 포트폴리오 점검 기준(%, 분석 화면) — 사용자가 스스로 정하는 참고 값이고 권하는 값이 아니다. null = 기준 없음(값만 보인다).
 * `cash`만 "이상", 나머지는 "이하". 값의 뜻은 화면 calc/portfolioCheck.ts.
 */
export interface CheckLimits {
  top1: number | null;
  top3: number | null;
  top5: number | null;
  sector: number | null;
  currency: number | null;
  broker: number | null;
  cash: number | null;
  lookThrough: number | null;
  warning: number | null;
  unclassified: number | null;
}

export const DEFAULT_CHECK_LIMITS: CheckLimits = {
  top1: 20, top3: 50, top5: 70, sector: 40, currency: 80, broker: 80, cash: 5, lookThrough: 25, warning: 0, unclassified: 20,
};

export const MANUAL_ASSET_KINDS = ['DEPOSIT', 'CASH', 'REAL_ESTATE', 'OTHER', 'LOAN'] as const;
export type ManualAssetKind = (typeof MANUAL_ASSET_KINDS)[number];

/** 직접 입력 자산(예금·현금·부동산·기타)과 대출 — 총자산에 더하고, 대출은 뺀다. 금액은 늘 0 이상. */
export interface ManualAsset {
  id: string;
  name: string;
  kind: ManualAssetKind;
  amountKrw: number;
  /** 금액을 적은 날(YYYY-MM-DD) — 화면이 "언제 값인지" 보인다. */
  updatedOn: string;
}

export interface PlannerState {
  dividendGoalMonthlyKrw: number | null;
  taxLimits: TaxLimits;
  taxAccounts: TaxAccountPlan[];
  highDividendMarks: HighDividendMark[];
  /** 연도별 "다른 종합소득 과세표준"(이자·배당 제외, 원) — 적지 않은 해는 키가 없다(0과 다르다). */
  otherTaxBaseKrw: Record<string, number>;
  targets: TargetWeight[];
  alerts: AlertSettings;
  watchTargets: WatchTarget[];
  simulation: SimulationPlan | null;
  savingsPlans: SavingsPlan[];
  manualAssets: ManualAsset[];
  checkLimits: CheckLimits;
}

const DEFAULT_STATE: PlannerState = {
  dividendGoalMonthlyKrw: null,
  taxLimits: DEFAULT_TAX_LIMITS,
  taxAccounts: [],
  highDividendMarks: [],
  otherTaxBaseKrw: {},
  targets: [],
  alerts: { targetPrice: true, dividendReceived: true, warnings: true, weeklySummary: true, dividendRecordDate: true, dividendChange: true, disclosures: true, hideDetails: false },
  watchTargets: [],
  simulation: null,
  savingsPlans: [],
  manualAssets: [],
  checkLimits: DEFAULT_CHECK_LIMITS,
};

function store() {
  return appStore<Partial<PlannerState>>('planner.json', {});
}

/** 저장된 점검 기준 — 칸마다 0~100의 숫자나 null만 믿고 나머지는 기본값. 손댄 파일의 글자가 기준이면 어떤 비중도 "넘지 않음"(통과)이 된다. */
function storedCheckLimits(raw: unknown): CheckLimits {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const limits = { ...DEFAULT_CHECK_LIMITS };
  for (const k of Object.keys(limits) as Array<keyof CheckLimits>) {
    const v = s[k];
    if (Object.hasOwn(s, k) && (v === null || (typeof v === 'number' && v >= 0 && v <= 100))) limits[k] = v;
  }
  return limits;
}

/** 저장본 + 기본값(필드가 나중에 늘어도 예전 파일이 그대로 읽히게). */
export function getPlanner(): PlannerState {
  const s = store().read();
  return {
    ...DEFAULT_STATE,
    ...s,
    taxLimits: { ...DEFAULT_TAX_LIMITS, ...(s.taxLimits ?? {}) },
    checkLimits: storedCheckLimits(s.checkLimits),
    // 배당 변화는 백그라운드 배당 동기화를 켠다 — 배당 입금을 꺼 둔 사람에게 기본값으로 동기화가 되살아나지 않게 그때는 끈 채로 시작한다
    alerts: { ...DEFAULT_STATE.alerts, dividendChange: s.alerts?.dividendReceived !== false, ...(s.alerts ?? {}) },
  };
}

export class PlannerValidationError extends Error {}

const money = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e13) throw new PlannerValidationError(`${what}은(는) 0 이상의 숫자여야 합니다.`);
  return Math.round(v);
};
const optMoney = (v: unknown, what: string): number | null => (v === null || v === undefined ? null : money(v, what));
const symbolOf = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9.\-]{1,20}$/.test(v.trim())) throw new PlannerValidationError('종목코드 형식이 올바르지 않습니다.');
  return v.trim().toUpperCase();
};
const brokerOf = (v: unknown): BrokerId => {
  if (typeof v !== 'string' || !(BROKER_IDS as readonly string[]).includes(v)) throw new PlannerValidationError('증권사가 올바르지 않습니다.');
  return v as BrokerId;
};
const textOf = (v: unknown, max: number, what: string): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new PlannerValidationError(`${what}이(가) 올바르지 않습니다.`);
  return v.trim();
};

/** 평범한 객체만(배열·원시값·null 거절) — `k in t`가 원시값에서 던지거나 배열이 키로 섞이지 않게. */
const plainObject = (v: unknown, what: string): Record<string, unknown> => {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw new PlannerValidationError(`${what} 형식이 올바르지 않습니다.`);
  return v as Record<string, unknown>;
};

/** 연도(YYYY) → 금액 — 연도는 1990~2100, 120개까지. 저장 파일(요청·알림마다 읽는다)이 끝없이 커지지 않게(2026-11-17 보안 점검). */
const yearAmounts = (v: unknown, what: string): Record<string, number> => {
  const out: Record<string, number> = {};
  const entries = Object.entries(plainObject(v, what));
  if (entries.length > 120) throw new PlannerValidationError(`${what} 연도가 너무 많습니다.`);
  for (const [year, amount] of entries) out[yearOf(year, what)] = money(amount, what);
  return out;
};
const yearOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !/^\d{4}$/.test(v) || Number(v) < 1990 || Number(v) > 2100) throw new PlannerValidationError(`${what} 연도 형식이 올바르지 않습니다.`);
  return v;
};

/** 일부 필드만 바꾼다 — 보낸 필드만 검증해 덮어쓴다. */
export function updatePlanner(patch: Record<string, unknown>): PlannerState {
  const next: Partial<PlannerState> = {};
  if ('dividendGoalMonthlyKrw' in patch) next.dividendGoalMonthlyKrw = optMoney(patch.dividendGoalMonthlyKrw, '월 배당 목표');
  if ('taxLimits' in patch) {
    const t = plainObject(patch.taxLimits, '한도');
    const limits = { ...getPlanner().taxLimits }; // 보낸 한도만 바꾸고 나머지는 지금 값 그대로
    for (const k of Object.keys(DEFAULT_TAX_LIMITS) as Array<keyof TaxLimits>) if (k in t) limits[k] = money(t[k], '한도');
    next.taxLimits = limits;
  }
  if ('taxAccounts' in patch) {
    if (!Array.isArray(patch.taxAccounts) || patch.taxAccounts.length > 100) throw new PlannerValidationError('계좌 목록이 올바르지 않습니다.');
    next.taxAccounts = patch.taxAccounts.map((raw) => {
      const a = plainObject(raw, '계좌');
      const contributions = yearAmounts(a.contributions, '납입액');
      const openedOn = a.openedOn === undefined || a.openedOn === null || a.openedOn === '' ? undefined : String(a.openedOn);
      if (openedOn !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(openedOn)) throw new PlannerValidationError('가입일은 YYYY-MM-DD 형식이어야 합니다.');
      const isaType = ISA_TYPES.find((t) => t === a.isaType);
      return { broker: brokerOf(a.broker), accountId: textOf(a.accountId, 100, '계좌'), isaType, openedOn, contributions };
    });
  }
  if ('highDividendMarks' in patch) {
    if (!Array.isArray(patch.highDividendMarks) || patch.highDividendMarks.length > 1000) throw new PlannerValidationError('고배당기업 목록이 올바르지 않습니다.');
    const seen = new Set<string>();
    next.highDividendMarks = patch.highDividendMarks.map((raw) => {
      const m = plainObject(raw, '고배당기업');
      const year = yearOf(m.year, '고배당기업');
      const symbol = symbolOf(m.symbol);
      if (seen.has(`${year}|${symbol}`)) throw new PlannerValidationError(`${year}년 ${symbol}이(가) 두 번 들어 있습니다.`);
      seen.add(`${year}|${symbol}`);
      return { year, symbol, name: typeof m.name === 'string' ? m.name.slice(0, 100) : symbol };
    });
  }
  if ('otherTaxBaseKrw' in patch) next.otherTaxBaseKrw = yearAmounts(patch.otherTaxBaseKrw, '다른 종합소득 과세표준');
  if ('targets' in patch) {
    if (!Array.isArray(patch.targets) || patch.targets.length > 300) throw new PlannerValidationError('목표 비중 목록이 올바르지 않습니다.');
    const seen = new Set<string>();
    next.targets = patch.targets.map((raw) => {
      const t = (raw ?? {}) as Record<string, unknown>;
      const symbol = t.symbol === CASH_TARGET_SYMBOL ? CASH_TARGET_SYMBOL : symbolOf(t.symbol);
      if (seen.has(symbol)) throw new PlannerValidationError(`${symbol}이(가) 두 번 들어 있습니다.`);
      seen.add(symbol);
      const weight = t.weight;
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 100) throw new PlannerValidationError('목표 비중은 0~100(%)이어야 합니다.');
      return { symbol, name: typeof t.name === 'string' ? t.name.slice(0, 100) : symbol, weight: Math.round(weight * 100) / 100 };
    });
  }
  if ('alerts' in patch) {
    const a = plainObject(patch.alerts, '알림 설정');
    const cur = getPlanner().alerts;
    next.alerts = {
      targetPrice: typeof a.targetPrice === 'boolean' ? a.targetPrice : cur.targetPrice,
      dividendReceived: typeof a.dividendReceived === 'boolean' ? a.dividendReceived : cur.dividendReceived,
      warnings: typeof a.warnings === 'boolean' ? a.warnings : cur.warnings,
      weeklySummary: typeof a.weeklySummary === 'boolean' ? a.weeklySummary : cur.weeklySummary,
      dividendRecordDate: typeof a.dividendRecordDate === 'boolean' ? a.dividendRecordDate : cur.dividendRecordDate,
      dividendChange: typeof a.dividendChange === 'boolean' ? a.dividendChange : cur.dividendChange,
      disclosures: typeof a.disclosures === 'boolean' ? a.disclosures : cur.disclosures,
      hideDetails: typeof a.hideDetails === 'boolean' ? a.hideDetails : cur.hideDetails,
    };
  }
  if ('watchTargets' in patch) {
    if (!Array.isArray(patch.watchTargets) || patch.watchTargets.length > 300) throw new PlannerValidationError('목표가 목록이 올바르지 않습니다.');
    next.watchTargets = patch.watchTargets
      .map((raw) => {
        const w = (raw ?? {}) as Record<string, unknown>;
        return { symbol: symbolOf(w.symbol), above: optPrice(w.above), below: optPrice(w.below) };
      })
      .filter((w) => w.above !== null || w.below !== null);
  }
  if ('simulation' in patch) {
    const s = patch.simulation as Record<string, unknown> | null;
    if (s === null) next.simulation = null;
    else {
      if (!s || typeof s !== 'object') throw new PlannerValidationError('시뮬레이션 입력이 올바르지 않습니다.');
      const pct = (v: unknown, what: string, lo: number, hi: number) => {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new PlannerValidationError(`${what}은(는) ${lo}~${hi} 사이여야 합니다.`);
        return v;
      };
      next.simulation = {
        startKrw: optMoney(s.startKrw, '시작 자산'),
        monthlyKrw: money(s.monthlyKrw ?? 0, '월 적립액'),
        annualReturnPct: pct(s.annualReturnPct, '연 수익률', -50, 50),
        dividendYieldPct: pct(s.dividendYieldPct, '배당수익률', 0, 30),
        reinvest: s.reinvest !== false,
        contributionGrowthPct: pct(s.contributionGrowthPct ?? 0, '적립 증가율', -50, 50),
        inflationPct: pct(s.inflationPct ?? 0, '물가상승률', -10, 30),
        years: Math.round(pct(s.years, '기간(년)', 1, 60)),
        targetAssetsKrw: optMoney(s.targetAssetsKrw, '목표 자산'),
        targetMonthlyDividendKrw: optMoney(s.targetMonthlyDividendKrw, '목표 월 배당'),
      };
    }
  }
  if ('savingsPlans' in patch) {
    if (!Array.isArray(patch.savingsPlans) || patch.savingsPlans.length > 100) throw new PlannerValidationError('적립 계획 목록이 올바르지 않습니다.');
    const seen = new Set<string>();
    next.savingsPlans = patch.savingsPlans.map((raw) => {
      const p = (raw ?? {}) as Record<string, unknown>;
      const symbol = symbolOf(p.symbol);
      if (seen.has(symbol)) throw new PlannerValidationError(`${symbol} 계획이 두 번 들어 있습니다.`);
      seen.add(symbol);
      const startMonth = String(p.startMonth ?? '');
      if (!/^\d{4}-\d{2}$/.test(startMonth)) throw new PlannerValidationError('시작 달은 YYYY-MM 형식이어야 합니다.');
      return { symbol, name: typeof p.name === 'string' ? p.name.slice(0, 100) : symbol, monthlyKrw: money(p.monthlyKrw, '월 적립액'), startMonth };
    });
  }
  if ('manualAssets' in patch) {
    if (!Array.isArray(patch.manualAssets) || patch.manualAssets.length > 100) throw new PlannerValidationError('직접 입력 자산은 100개까지 넣을 수 있습니다.');
    const seen = new Set<string>();
    next.manualAssets = patch.manualAssets.map((raw) => {
      const a = plainObject(raw, '직접 입력 자산');
      if (typeof a.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(a.id) || seen.has(a.id)) throw new PlannerValidationError('직접 입력 자산의 id가 올바르지 않습니다.');
      seen.add(a.id);
      if (!(MANUAL_ASSET_KINDS as readonly unknown[]).includes(a.kind)) throw new PlannerValidationError('직접 입력 자산의 종류가 올바르지 않습니다.');
      if (!isRealDate(a.updatedOn)) throw new PlannerValidationError('기준일은 YYYY-MM-DD 형식이어야 합니다.');
      return { id: a.id, name: textOf(a.name, 50, '자산 이름'), kind: a.kind as ManualAssetKind, amountKrw: money(a.amountKrw, '자산 금액'), updatedOn: a.updatedOn };
    });
  }
  if ('checkLimits' in patch) {
    // null을 통째로 보내면 기본값으로 되돌린다. 칸 하나가 null이면 그 항목은 기준 없음
    const c = plainObject(patch.checkLimits, '점검 기준');
    const limits = { ...(patch.checkLimits === null ? DEFAULT_CHECK_LIMITS : getPlanner().checkLimits) };
    for (const k of Object.keys(DEFAULT_CHECK_LIMITS) as Array<keyof CheckLimits>) {
      if (!(k in c)) continue;
      const v = c[k];
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100)) throw new PlannerValidationError('점검 기준은 0~100(%) 사이의 숫자여야 합니다.');
      limits[k] = v === null ? null : Math.round(v * 10) / 10;
    }
    next.checkLimits = limits;
  }
  store().update((cur) => ({ ...cur, ...next }));
  return getPlanner();
}

/** YYYY-MM-DD이고 달력에 있는 날짜(2026-02-30은 아님). */
function isRealDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

function optPrice(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new PlannerValidationError('목표가는 0보다 큰 숫자여야 합니다.');
  return v;
}
