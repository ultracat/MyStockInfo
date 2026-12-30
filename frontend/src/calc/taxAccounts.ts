// ISA·연금 한도 관리(실현손익 화면) — 순수 함수, 테스트 frontend/test/taxAccounts.test.ts.
//
// - ISA: 비과세 한도는 **계좌 전체 기간**의 순이익(매매 손익 + 배당·분배금, 손익통산) 기준이다 — 만기·해지 때 한도를 넘는 몫만 9.9%
//   분리과세. **국내 상장 주식은 차익을 빼고 차손만 넣는다**(`countedInIsa`). 가입일(없으면 기록 전체)부터 합친다. 아직 팔지 않은 평가손익은 "지금 해지한다면"으로 따로 더해 보여 준다.
// - 연금저축·IRP: 세액공제는 **그해 납입액** 기준 — 연금저축은 연 600만원까지, 연금저축 + IRP 합쳐 900만원까지(기본값, 바꿀 수 있음).
//   공제율은 총급여 5,500만원 이하 16.5%, 초과 13.2%(지방소득세 포함) — 소득을 모르므로 둘 다 보여 준다. 2027년부터 청년의
//   퇴직연금(IRP) 납입액은 소득과 상관없이 높은 쪽이다(소득세법 제59조의3) — 나이를 모르므로 화면에 적기만 한다.
// - 생산적금융 ISA(조특법 제91조의29, 2027년부터 가입): 이자·배당이 전액 비과세라 한도·초과분 세금이 없다. 계좌 세금 유형은 그대로 'ISA'
//   (일반 계좌 계산에서 빠지는 규칙을 같이 쓴다)이고 planner의 isaType만 'PRODUCTIVE'다.
// - ISA 납입 한도: 연 한도 × (1 + 가입 후 경과한 연수) − 누적 납입액(`isaContributionRoom`). ⚠ 법·시행령은 경과 연수를 달력 연도로 세는지
//   가입일로 세는지 정하지 않았다 — 증권사 안내("가입일이 속하는 당해연도부터", 매년 1월 1일 갱신)대로 **달력 연도**로 센다.
// 납입액은 대부분 증권사 API가 주지 않아 사용자가 연도별로 적는다(planner.json).
import type { AccountTaxType, DividendRecord, IsaType, StoredHolding, TaxAccountPlan, TaxLimits } from '../types';
import type { RealizedSale } from './realizedGains';
import { looksLikeFund } from './highDividend';

export const ISA_OVER_LIMIT_TAX_RATE = 0.099;
export const PENSION_CREDIT_RATE_LOW_INCOME = 0.165;
export const PENSION_CREDIT_RATE_HIGH_INCOME = 0.132;

/** 납입 한도에 더하는 경과 연수의 상한. */
const MAX_ELAPSED_YEARS = { ISA: 4, PRODUCTIVE: 9 } as const;
/** 생산적금융 ISA에 가입할 수 있는 첫 해. */
export const PRODUCTIVE_ISA_FIRST_YEAR = 2027;

export interface TaxAccountRef {
  broker: string;
  accountId: string;
  taxType: AccountTaxType;
}

/**
 * ISA 순이익에 넣을 손익인가. 한도와 견주는 것은 이자·배당소득이고(조특법 제91조의18제1항), 상장주식의 양도차익은 소득이 아니지만
 * 양도차손은 뺀다(시행령 제93조의4제9항, 시행규칙 제42조의3). ETF·리츠·펀드는 차익이 배당소득이라 넣는다 — 국내 주식형 ETF의 손익은
 * 원래 대부분 빠지지만 이름만으로 가를 수 없어 화면에 적는다. 이름을 모르는 종목도 가를 수 없어 넣는다.
 * 차익을 빼는 것은 상장 종목 모양의 코드(6자리)뿐이다 — 펀드·예금 코드의 이익은 넣는다.
 */
export function countedInIsa(x: { name: string | null; symbol: string; currency: string | null }, gainKrw: number): boolean {
  const known = !!x.name?.trim() && x.name.trim() !== x.symbol;
  return gainKrw <= 0 || x.currency !== 'KRW' || !known || !/^\d[0-9A-Z]{5}$/.test(x.symbol) || looksLikeFund(x.name!);
}

export interface IsaStatus {
  broker: string;
  accountId: string;
  isaType: IsaType;
  openedOn: string | null;
  /** 과세 대상 매매 손익 — 국내 상장 주식의 차익은 뺐다. */
  realizedKrw: number;
  /** 뺀 국내 상장 주식 차익(판 것 / 아직 안 판 것). */
  exemptGainKrw: number;
  exemptUnrealizedKrw: number;
  /** 세전 배당·분배금(ISA는 원천징수가 없어 기록 금액 + 세금 칸). */
  dividendsKrw: number;
  /** 매매 + 배당 — 비과세 한도와 비교하는 값. */
  netIncomeKrw: number;
  /** 지금 보유분의 평가손익 중 과세 대상(해지하면 더해진다) — 보유 기록이 없으면 null. */
  unrealizedKrw: number | null;
  /** 비과세 한도 — 전액 비과세(생산적금융 ISA)면 null. */
  limitKrw: number | null;
  /** 한도를 넘는 몫(지금까지 기준) — 0 이상. */
  overKrw: number;
  /** 넘는 몫 × 9.9%. */
  estimatedTaxKrw: number;
  contribution: IsaContributionRoom;
}

export interface IsaContributionRoom {
  /** NEED_OPENED: 가입일 없음, NOT_OPENED: 고른 해가 가입 전, BEFORE_START: 생산적금융 ISA인데 가입일이 2027년 전. OK가 아니면 금액은 null. */
  status: 'OK' | 'NEED_OPENED' | 'NOT_OPENED' | 'BEFORE_START';
  /** 이월을 뺀 연 납입 한도. */
  annualLimitKrw: number;
  totalLimitKrw: number;
  /** 고른 해의 납입액 — 적지 않았으면 null(계산에는 0). */
  contributedKrw: number | null;
  /** 고른 해의 한도(이월 포함) = 연 한도 × (1 + 경과 연수) − 지난해까지 납입액. */
  yearLimitKrw: number | null;
  /** 그중 지난해까지 못 채워 넘어온 몫. */
  carriedOverKrw: number | null;
  /** 고른 해에 더 넣을 수 있는 금액. */
  roomKrw: number | null;
  /** 총한도에서 남은 금액. */
  totalRoomKrw: number | null;
  /** 적은 납입액이 한도를 넘은 몫(잘못 적었거나 만기 계좌를 옮겨 넣은 경우). */
  overKrw: number;
  /** 가입한 해부터 고른 해까지 납입액을 적지 않아 0원으로 센 해. */
  missingYears: string[];
  /** 금액을 적었지만 가입한 해보다 앞이라 계산에서 뺀 해. */
  ignoredYears: string[];
}

type ContributionPlan = Pick<TaxAccountPlan, 'isaType' | 'openedOn' | 'contributions'>;

/** 가입한 해부터의 납입액만 — 그 전 해에 적은 것은 이 계좌의 납입액일 수 없다. 가입일이 없으면 전부(한도를 작게 잡는 쪽). */
const contributionsSinceOpening = (p: Pick<ContributionPlan, 'openedOn' | 'contributions'>) =>
  Object.entries(p.contributions).filter(([y]) => !p.openedOn || y >= p.openedOn.slice(0, 4));

/**
 * ISA 납입 한도 — `otherPlans`는 같은 사람의 다른 생산적금융 ISA(한도가 1명당 합계라 그 납입액도 뺀다, 각자의 가입한 해부터).
 * 경과 연수는 이 계좌의 가입일로 센다 — 여러 개일 때 어느 가입일이 기준인지는 법에 없어, 계좌마다 남은 금액이 다를 수 있다.
 */
export function isaContributionRoom(
  plan: ContributionPlan | undefined,
  limits: TaxLimits,
  year: string,
  otherPlans: Pick<ContributionPlan, 'openedOn' | 'contributions'>[] = []
): IsaContributionRoom {
  const productive = plan?.isaType === 'PRODUCTIVE';
  const annualLimitKrw = productive ? limits.productiveAnnualContribution : limits.isaAnnualContribution;
  const totalLimitKrw = productive ? limits.productiveTotalContribution : limits.isaTotalContribution;
  const contributions = plan?.contributions ?? {};
  const base = {
    annualLimitKrw,
    totalLimitKrw,
    contributedKrw: contributions[year] ?? null,
    yearLimitKrw: null,
    carriedOverKrw: null,
    roomKrw: null,
    totalRoomKrw: null,
    overKrw: 0,
    missingYears: [],
    ignoredYears: [],
  };
  if (!plan?.openedOn) return { ...base, status: 'NEED_OPENED' };
  const openedYear = Number(plan.openedOn.slice(0, 4));
  if (productive && openedYear < PRODUCTIVE_ISA_FIRST_YEAR) return { ...base, status: 'BEFORE_START' };
  if (openedYear > Number(year)) return { ...base, status: 'NOT_OPENED' };

  const elapsed = Math.min(Number(year) - openedYear, productive ? MAX_ELAPSED_YEARS.PRODUCTIVE : MAX_ELAPSED_YEARS.ISA);
  const all = [plan, ...otherPlans].flatMap(contributionsSinceOpening);
  const prior = all.filter(([y]) => y < year).reduce((s, [, v]) => s + v, 0);
  const thisYear = all.filter(([y]) => y === year).reduce((s, [, v]) => s + v, 0);
  const allowed = Math.min(annualLimitKrw * (1 + elapsed), totalLimitKrw); // 고른 해까지 넣을 수 있는 누적액
  const yearLimitKrw = Math.max(0, allowed - prior);
  const missingYears: string[] = [];
  for (let y = openedYear; y <= Number(year); y++) if (contributions[String(y)] === undefined) missingYears.push(String(y));
  return {
    ...base,
    status: 'OK',
    yearLimitKrw,
    carriedOverKrw: Math.max(0, yearLimitKrw - annualLimitKrw),
    roomKrw: Math.max(0, allowed - prior - thisYear),
    totalRoomKrw: Math.max(0, totalLimitKrw - prior - thisYear),
    overKrw: Math.max(0, prior + thisYear - allowed),
    missingYears,
    ignoredYears: Object.keys(contributions).filter((y) => Number(y) < openedYear && contributions[y] > 0).sort(),
  };
}

export interface PensionStatus {
  year: string;
  accounts: Array<{ broker: string; accountId: string; taxType: 'PENSION_SAVINGS' | 'IRP'; contribution: number }>;
  savingsTotal: number;
  irpTotal: number;
  /** 세액공제 대상 납입액 = min(연금저축, 연금저축 한도) + IRP, 합산 한도까지. */
  deductibleKrw: number;
  /** 합산 한도까지 더 넣을 수 있는 금액(연금저축은 따로 `savingsRoom`). */
  totalRoom: number;
  savingsRoom: number;
  creditLowIncome: number;
  creditHighIncome: number;
}

const planOf = (plans: TaxAccountPlan[], broker: string, accountId: string) =>
  plans.find((p) => p.broker === broker && p.accountId === accountId);

/** ISA 계좌별 비과세 한도 현황. `dividendAccountOf`는 배당 기록의 계좌 칸(표시용 번호일 수 있음)을 내부 계좌 id로 되돌린다. */
export function isaStatuses(
  accounts: TaxAccountRef[],
  plans: TaxAccountPlan[],
  limits: TaxLimits,
  sales: RealizedSale[],
  dividends: DividendRecord[],
  holdings: StoredHolding[],
  dividendAccountOf: (d: DividendRecord) => string | null,
  rateFor: (month: string) => number | null,
  year: string,
  currentMonth: string
): IsaStatus[] {
  const isaAccounts = accounts.filter((a) => a.taxType === 'ISA');
  return isaAccounts
    .map((a) => {
      const plan = planOf(plans, a.broker, a.accountId);
      const openedOn = plan?.openedOn ?? null;
      const after = (date: string) => !openedOn || date >= openedOn;
      const own = sales.filter((s) => s.broker === a.broker && s.accountId === a.accountId && after(s.date));
      const sumGain = (rows: RealizedSale[]) => Math.round(rows.reduce((sum, s) => sum + s.gainKrw, 0));
      const realizedKrw = sumGain(own.filter((s) => countedInIsa(s, s.gainKrw)));
      const exemptGainKrw = sumGain(own.filter((s) => !countedInIsa(s, s.gainKrw)));
      let dividendsKrw = 0;
      for (const d of dividends) {
        if (d.broker !== a.broker || dividendAccountOf(d) !== a.accountId || !after(d.paidDate)) continue;
        const gross = d.amount + (d.tax ?? 0);
        const rate = d.currency === 'USD' ? rateFor(d.paidDate.slice(0, 7)) : 1;
        if (rate) dividendsKrw += gross * rate;
      }
      dividendsKrw = Math.round(dividendsKrw);
      const held = holdings.filter((h) => h.broker === a.broker && h.accountId === a.accountId);
      let unrealizedKrw: number | null = null;
      let exemptUnrealizedKrw = 0;
      if (held.length) {
        unrealizedKrw = 0;
        for (const h of held) {
          const rate = h.currency === 'USD' ? rateFor(currentMonth) : 1;
          if (!rate) continue;
          if (countedInIsa(h, h.profitLossAmount)) unrealizedKrw += h.profitLossAmount * rate;
          else exemptUnrealizedKrw += h.profitLossAmount * rate;
        }
        unrealizedKrw = Math.round(unrealizedKrw);
      }
      const isaType = plan?.isaType ?? 'GENERAL';
      const limitKrw = isaType === 'PRODUCTIVE' ? null : isaType === 'SEOMIN' ? limits.isaSeomin : limits.isaGeneral;
      const netIncomeKrw = realizedKrw + dividendsKrw;
      const overKrw = limitKrw === null ? 0 : Math.max(0, netIncomeKrw - limitKrw);
      const otherProductive =
        isaType === 'PRODUCTIVE'
          ? isaAccounts
              .filter((o) => o !== a)
              .map((o) => planOf(plans, o.broker, o.accountId))
              .filter((p): p is TaxAccountPlan => p?.isaType === 'PRODUCTIVE')
          : [];
      return {
        broker: a.broker,
        accountId: a.accountId,
        isaType,
        openedOn,
        realizedKrw,
        exemptGainKrw,
        exemptUnrealizedKrw: Math.round(exemptUnrealizedKrw),
        dividendsKrw,
        netIncomeKrw,
        unrealizedKrw,
        limitKrw,
        overKrw,
        estimatedTaxKrw: Math.round(overKrw * ISA_OVER_LIMIT_TAX_RATE),
        contribution: isaContributionRoom(plan, limits, year, otherProductive),
      };
    });
}

/** 그해 연금저축·IRP 세액공제 현황. */
export function pensionStatus(accounts: TaxAccountRef[], plans: TaxAccountPlan[], limits: TaxLimits, year: string): PensionStatus {
  const rows = accounts
    .filter((a): a is TaxAccountRef & { taxType: 'PENSION_SAVINGS' | 'IRP' } => a.taxType === 'PENSION_SAVINGS' || a.taxType === 'IRP')
    .map((a) => ({ broker: a.broker, accountId: a.accountId, taxType: a.taxType, contribution: planOf(plans, a.broker, a.accountId)?.contributions[year] ?? 0 }));
  const savingsTotal = rows.filter((r) => r.taxType === 'PENSION_SAVINGS').reduce((s, r) => s + r.contribution, 0);
  const irpTotal = rows.filter((r) => r.taxType === 'IRP').reduce((s, r) => s + r.contribution, 0);
  const deductibleKrw = Math.min(Math.min(savingsTotal, limits.pensionSavings) + irpTotal, limits.pensionTotal);
  return {
    year,
    accounts: rows,
    savingsTotal,
    irpTotal,
    deductibleKrw,
    totalRoom: Math.max(0, limits.pensionTotal - deductibleKrw),
    savingsRoom: Math.max(0, Math.min(limits.pensionSavings - savingsTotal, limits.pensionTotal - deductibleKrw)),
    creditLowIncome: Math.round(deductibleKrw * PENSION_CREDIT_RATE_LOW_INCOME),
    creditHighIncome: Math.round(deductibleKrw * PENSION_CREDIT_RATE_HIGH_INCOME),
  };
}

/** 계획 목록에서 한 계좌를 바꾼 새 목록(없으면 추가). */
export function withAccountPlan(plans: TaxAccountPlan[], next: TaxAccountPlan): TaxAccountPlan[] {
  const idx = plans.findIndex((p) => p.broker === next.broker && p.accountId === next.accountId);
  if (idx === -1) return [...plans, next];
  const out = [...plans];
  out[idx] = next;
  return out;
}
