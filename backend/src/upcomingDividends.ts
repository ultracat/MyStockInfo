import { isTaxDeferredAccount } from './db/accountTaxTypes';
import { fetchKisBusinessDays, fetchKisDividendSchedule, fetchKisOverseasDividendRights, fetchKisOverseasIceRights, fetchKisPeriodRights, getKisAccountId, isKisConfigured, type KisOverseasIceRight, type KisOverseasPeriodRight, withCache } from '@ultracat/korea-broker-api';
import { addDays, kstToday } from '@ultracat/korea-broker-api/util';
import { holdingFetchTimes, listHoldings, type StoredHolding } from './db/holdingsStore';
import { KNOWN_BROKERS } from './knownBrokers';
import { getBrokerAdapter } from './brokerIds';
import { knownAccountIds } from './knownAccounts';
import { usMarketClosedDays } from './usMarketCalendar';
import { appStore } from './core/platform';
import type { BrokerId } from './brokerIds';
import { krMarketClosedDays } from './krMarketCalendar';
import { canStillBuy, lastBuyDay } from './lastBuyDay';
import { listWatchlist } from './db/watchlist';

// 다가오는 배당 — 한국투자증권 API로 만든다(토스는 지급 예정 정보를 주지 않는다). 네 종류:
// 확정은 앞으로 120일, 예상·추정은 **이번 달 지급분까지만** 보여 준다(사용자 결정 — 줄이 너무 많아서).
// 1) **확정(KIS 계좌)**: 기간별계좌권리현황(`CTRGA011R`)의 현금지급일이 오늘 이후인 건 — 금액·세금이 정확하다.
// 2) **예상(국내)**: 모든 증권사의 국내 보유 종목 × 예탁원 배당일정(`HHKDB669102C0`)의 주당 배당금(세전).
//    **보유 종목마다 종목코드로** 지난 400일~앞으로 120일을 조회한다 — 시장 전체 조회는 앞으로의 일정이 기준일 직전에야
//    등록돼 듬성듬성했다(2026-11-10 실측: 120일 57건, 그중 27건 금액 미정, 매달 분배 ETF는 기준일 3일 전에도 없음).
//    조회 기간은 기준일 기준이라, 기준일은 지났고 지급만 남은 건은 지급일(> 오늘)로 거른다.
// 3) **추정(지난 일정)**: 예탁원에 아직 없는 다음 배당을 지난 일정으로 만든다 — 기준일 간격이 매주·매달·분기·반기·연 단위로
//    일정하면 마지막 기준일에 그 주기를 더하고(매주는 7일씩), 주당 금액은 **최근 3회의 중간값**(사용자 결정 2026-11-20 — 가끔 두 배로
//    나오는 달은 중간값이 거르고, 분배금이 한 단계 오르면 2회 뒤부터 따라간다; 예전 12회 중간값은 오른 분배금을 몇 달씩 옛 금액으로 잡았다).
//    예탁원에 일정은 있는데 금액이 미정(0)인 건도 같은 중간값으로 추정한다.
//    **휴일 반영**(국내휴장일조회 `CTCA0903R`, 하루 1회 저장): 기준일은 그 종목의 "매달 며칠"(지난 기준일의 일자 중간값,
//    전부 말일 무렵이면 말일)이 휴일이면 **직전 영업일**(실측: 15일이 토요일이면 14일), 지급일은 기준일에서 지난 일정의
//    **영업일 간격 중간값**만큼 뒤(실측: 매달 분배 ETF는 2영업일 — 설 연휴엔 달력상 7일). 휴장일 정보가 없는 날짜(과거·
//    조회 실패)는 주말만 쉬는 날로 본다.
//    KIS 계좌에 이미 확정 건이 있는 종목·달은 그 계좌에 대해서는 예상·추정을 만들지 않는다.
// 4) **해외(미국, 달러)**: 모든 증권사의 USD 보유 종목마다 두 TR을 합친다(2026-11-16 실측).
//    - 날짜 = 해외주식 권리종합(`HHDFS78330900`, ICE) — 발표된 미래 배당의 기준일·지급일이 미리 들어온다. 금액은 없다.
//    - 주당 금액 = 해외 기간별권리(`CTRGT011R`) — **상품유형코드(512/513/529)를 같이 줘야** 종목별로 나온다(예전엔 PDNO만 줘서
//      "자료 없음"이었다). 배당이 기준일 무렵에야 등록돼, 발표만 된 건은 금액이 없다 → 최근 3회 중간값(추정).
//    - 둘을 예탁원 일정과 같은 모양으로 바꿔 `planSymbolDividends`에 넣는다(주기 추정까지 같은 규칙). 휴일은 NYSE 정기
//      휴장일 규칙(`usMarketCalendar.ts`)으로 반영한다 — 임시 휴장은 모른다. 금액은 세전(미국 원천징수 15% 전).
// 보유 수량은 로컬 보유종목 저장소(토스·KIS는 실시간 조회 때 write-through, CSV 증권사는 가져온 값) 기준이다 — 키 없는 API 증권사의 옛 행은 빼고,
// 휴대폰은 시트의 PC 행을 더한다(`upcomingHoldings`).

export interface UpcomingDividend {
  /** confirmed = KIS 계좌 확정, estimated = 예탁원 일정의 주당 금액, projected = 지난 일정으로 추정. */
  status: 'confirmed' | 'estimated' | 'projected';
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  /** 지급일(알면 — 예탁원 일정은 미정이면 빈 값). */
  payDate: string | null;
  /** 기준일(배당 받을 권리가 정해지는 날). */
  recordDate: string | null;
  quantity: number;
  perShare: number | null;
  /** 세전 금액. */
  grossAmount: number;
  /** 원천징수 세금 — 확정 건은 API 값, **ISA·연금저축·IRP 계좌의 원화 건은 확정·예상·추정 모두 0**(원천징수 없음 — 화면 그래프가 15.4%를
   *  빼지 않게), 그 밖의 예상·추정은 null(화면이 국내 15.4%·미국 15%로 가정). */
  tax: number | null;
  /** kis-overseas = ICE 일정 + 해외 기간별권리의 주당 금액(미국). */
  source: 'kis-account' | 'ksd-schedule' | 'kis-overseas' | 'history';
  /** 이 배당을 받으려면 사야 하는 마지막 날(lastBuyDay.ts) — **기준일이 발표된 건만**, 지난 일정으로 짐작한 기준일이면 없다. */
  lastBuyDate?: string;
  /** false면 휴장일·배당락일을 확인하지 못해 하루 이틀 다를 수 있다. */
  lastBuyCertain?: boolean;
}

/** YYYYMMDD · YYYY/MM/DD · YYYY-MM-DD → YYYY-MM-DD. 예탁원 일정은 기준일이 YYYYMMDD, 지급일이 YYYY/MM/DD로 온다(실측). */
export function parseKsdDate(s: string | null | undefined): string | null {
  const m = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/.exec((s ?? '').trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

/** 그 달에 없는 날(31일 등)은 말일로. */
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** 날짜 → 영업일 여부. 없는 날짜는 주말만 쉬는 날로 본다. 국내는 KIS 국내휴장일조회 + 휴장일 표(`krMarketCalendar.ts`), 미국은 NYSE 규칙
 *  (`usMarketCalendar.ts`)으로 쉬는 날을 채워 넘긴다 — ⚠ 여기서 한 시장의 표로 대신 채우면 다른 시장 날짜에 섞인다(미국 달력은 쉬는 날만 담는다). */
export type BusinessDays = Record<string, boolean>;

function isBusinessDay(date: string, cal: BusinessDays): boolean {
  if (date in cal) return cal[date];
  const w = new Date(`${date}T00:00:00Z`).getUTCDay();
  return w !== 0 && w !== 6;
}

function previousBusinessDay(date: string, cal: BusinessDays): string {
  let d = date;
  for (let i = 0; i < 15 && !isBusinessDay(d, cal); i++) d = addDays(d, -1);
  return d;
}

function addBusinessDays(date: string, n: number, cal: BusinessDays): string {
  let d = date;
  for (let c = 0, i = 0; c < n && i < n * 3 + 30; i++) {
    d = addDays(d, 1);
    if (isBusinessDay(d, cal)) c++;
  }
  return d;
}

/** a 다음 날부터 b까지의 영업일 수. */
function businessDaysBetween(a: string, b: string, cal: BusinessDays): number {
  let n = 0;
  for (let d = addDays(a, 1), i = 0; d <= b && i < 400; d = addDays(d, 1), i++) if (isBusinessDay(d, cal)) n++;
  return n;
}

function lastDayOfMonth(monthStart: string): string {
  return addDays(addMonths(monthStart, 1), -1);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** 주당 금액 추정에 쓰는 최근 회차 수 — 중간값이라 한 번만 튄 분배(두 배 등)는 걸러지고, 분배금이 한 단계 오르거나 내리면
 *  2회 뒤부터 따라간다(2026-11-20 사용자 결정 — 예전 12회 중간값은 분배금이 한 단계 오른 ETF를 몇 달씩 옛 금액으로 잡아 12개월 예상이 낮았다). */
const PER_SHARE_RECENT = 3;

/** 기준일 간격(일)의 중간값 → 주기. 매주는 `'weekly'`(2026-11-20 — 주간 분배 ETF가 이번 달 뒤로 통째로 빠졌다), 그 밖은 개월 수.
 *  일정하지 않으면 null. */
export function cadenceOf(gapDays: number): number | 'weekly' | null {
  if (gapDays >= 6 && gapDays <= 8) return 'weekly';
  if (gapDays >= 25 && gapDays <= 35) return 1;
  if (gapDays >= 80 && gapDays <= 100) return 3;
  if (gapDays >= 170 && gapDays <= 200) return 6;
  if (gapDays >= 350 && gapDays <= 380) return 12;
  return null;
}

/** 매주 분배하는 종목인가 — 최근 기준일 간격의 중간값(`planSymbolDividends`의 주기 판정과 같다). */
function isWeeklyPayer(rows: ScheduleRow[]): boolean {
  const dates = [...new Set(rows.filter((r) => Number(r.per_sto_divi_amt) > 0).map((r) => parseKsdDate(r.record_date)))].filter((d) => d !== null).sort().slice(-13);
  const gap = median(dates.slice(1).map((d, i) => daysBetween(dates[i], d)));
  return gap !== null && cadenceOf(gap) === 'weekly';
}

/** 짐작한 기준일이 이미 아는 배당과 이만큼(일) 안이면 같은 배당이다 — 휴일로 달을 넘어 옮겨진 것(1월 1일 → 12월 31일). */
const SAME_PAYOUT_DAYS = 4;

/** "매달 며칠" — 지난 기준일 일자의 중간값. 1일 무렵과 말일 무렵뿐이면(휴일로 달을 넘나듦) 많은 쪽 달로 이어 붙여 센다 — 1일과 31일의 가운데가 16일이 되지 않게. */
function usualDayOfMonth(dates: string[]): number {
  const days = dates.map((d) => Number(d.slice(8, 10)));
  const low = days.filter((d) => d <= 4).length;
  const wraps = low > 0 && days.every((d) => d <= 4 || d >= 27);
  const joined = !wraps ? days : low * 2 >= days.length ? days.map((d) => (d >= 27 ? d - 31 : d)) : days.map((d) => (d <= 4 ? d + 31 : d));
  return Math.max(1, Math.round(median(joined)!));
}

/** 매주 분배의 원래 날짜 — 마지막 기준일이 휴일로 옮겨졌으면 최근 5번 중 3번 이상인 요일의 가장 가까운 날(앞뒤 3일). 그런 요일이 없으면 마지막 기준일 그대로. */
function weeklyBase(recordDates: string[]): string {
  const last = recordDates[recordDates.length - 1];
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const recent = recordDates.slice(-5).map(weekday);
  const usual = recent.find((w) => recent.filter((x) => x === w).length >= 3);
  if (usual === undefined) return last;
  const ahead = (usual - weekday(last) + 7) % 7;
  return addDays(last, ahead > 3 ? ahead - 7 : ahead);
}

export interface PlannedDividend {
  status: 'estimated' | 'projected';
  source: 'ksd-schedule' | 'history';
  recordDate: string;
  payDate: string | null;
  perShare: number;
  /** 기준일이 발표된 일정이면 true(금액은 미정일 수 있다) — 지난 일정으로 짐작한 기준일이면 없다. */
  announced?: true;
  /** 발표된 배당락일(미국 일정에만 있다). */
  exDate?: string;
}

/**
 * 한 종목의 예탁원 일정(지난 400일~앞으로)으로 `today` 뒤에 지급될 배당을 만든다 — 위 2)·3).
 * 지급 예정 판정: 지급일이 있으면 지급일 > 오늘, 없으면 기준일 ≥ 오늘. `until`(지급일, 없으면 기준일) 이후는 뺀다.
 */
export function planSymbolDividends(
  rows: ScheduleRow[],
  today: string,
  until: string,
  cal: BusinessDays = {}
): PlannedDividend[] {
  const byRecord = new Map<string, { recordDate: string; payDate: string | null; perShare: number; exDate?: string }>();
  for (const r of rows) {
    const recordDate = parseKsdDate(r.record_date);
    if (!recordDate) continue;
    const per = Number(r.per_sto_divi_amt);
    const exDate = parseKsdDate(r.ex_date);
    const ev = { recordDate, payDate: parseKsdDate(r.divi_pay_dt), perShare: Number.isFinite(per) && per > 0 ? per : 0, ...(exDate ? { exDate } : {}) };
    const prev = byRecord.get(recordDate);
    if (!prev || (!prev.perShare && ev.perShare)) byRecord.set(recordDate, ev); // 같은 기준일 중복은 금액 있는 쪽
  }
  const events = [...byRecord.values()].sort((a, b) => (a.recordDate < b.recordDate ? -1 : 1));
  const known = events.filter((e) => e.perShare > 0);
  const medianPer = median(known.slice(-PER_SHARE_RECENT).map((e) => e.perShare));
  const payGapRaw = median(events.filter((e) => e.payDate).map((e) => businessDaysBetween(e.recordDate, e.payDate!, cal)));
  const payGap = payGapRaw === null ? null : Math.round(payGapRaw);
  // 지급일 **당일까지** 남긴다 — 입금이 오후 늦게 되는 경우가 있어 당일 아침에 사라지면 헷갈린다(2026-11-17 사용자 요청). 다음 날 빠진다.
  const upcoming = (recordDate: string, payDate: string | null) =>
    (payDate ? payDate >= today : recordDate >= today) && (payDate ?? recordDate) <= until;

  const out: PlannedDividend[] = [];
  for (const e of events) {
    if (!upcoming(e.recordDate, e.payDate)) continue;
    if (e.perShare > 0) out.push({ status: 'estimated', source: 'ksd-schedule', ...e, announced: true });
    else if (medianPer !== null) out.push({ status: 'projected', source: 'history', ...e, perShare: medianPer, announced: true });
  }

  // 예탁원에 아직 없는 다음 배당 — 주기가 일정하고(매주·매달·분기는 3회, 반기·연은 2회 이상) 최근까지 이어진 종목만.
  // 주기는 최근 12번의 간격으로 본다(매달 분배하다 매주로 바꾼 ETF가 실제로 있다).
  const recentKnown = known.slice(-13);
  const step = medianPer !== null && known.length >= 2
    ? cadenceOf(median(recentKnown.slice(1).map((e, i) => daysBetween(recentKnown[i].recordDate, e.recordDate)))!)
    : null;
  if (step === 'weekly') {
    if (known.length >= 3 && events.length) {
      // 매주 — 마지막 기준일(금액 미정 일정 포함)이 든 주의 보통 요일에서 7일씩(`weeklyBase`). 휴일이면 직전 영업일, 다음 주는 다시 보통 요일.
      const last = events[events.length - 1].recordDate;
      const base = weeklyBase(events.map((e) => e.recordDate));
      if (last >= addDays(today, -21)) {
        for (let k = 1; k <= 60; k++) {
          const recordDate = previousBusinessDay(addDays(base, 7 * k), cal);
          if (recordDate <= last) continue;
          if (recordDate > until) break;
          const payDate = payGap !== null ? addBusinessDays(recordDate, payGap, cal) : null;
          if (upcoming(recordDate, payDate)) out.push({ status: 'projected', source: 'history', recordDate, payDate, perShare: medianPer! });
        }
      }
    }
  } else if (step !== null && (step >= 6 || known.length >= 3) && events.length) {
    const last = events[events.length - 1].recordDate; // 금액 미정 일정까지 포함한 마지막 기준일
    // "매달 며칠" — 휴일로 앞당겨진 날이 섞여도 중간값은 원래 일자. 최근 기준일이 전부 말일 3일 안이면 말일 기준.
    const recent = known.slice(-12).map((e) => e.recordDate);
    const monthEndAnchored = recent.every((d) => daysBetween(d, lastDayOfMonth(`${d.slice(0, 7)}-01`)) <= 3);
    const anchorDay = usualDayOfMonth(recent);
    const nominalIn = (monthStart: string) => {
      const monthLast = lastDayOfMonth(monthStart);
      return monthEndAnchored ? monthLast : `${monthStart.slice(0, 8)}${String(Math.min(anchorDay, Number(monthLast.slice(8)))).padStart(2, '0')}`;
    };
    // 마지막 기준일이 어느 달 몫인지 — 휴일로 달을 넘었으면(1월 1일 → 12월 31일, 1월 31일 → 2월 1일) 옆 달이다. 달력의 달로 세면 같은 배당을 한 번 더 만들거나 다음 배당을 빠뜨린다.
    const lastMonth = `${last.slice(0, 7)}-01`;
    const baseMonth = [addMonths(lastMonth, 1), addMonths(lastMonth, -1)].find((m) => Math.abs(daysBetween(last, nominalIn(m))) <= SAME_PAYOUT_DAYS) ?? lastMonth;
    if (last >= addMonths(today, -2 * step)) {
      for (let k = 1; k <= 24; k++) {
        const recordDate = previousBusinessDay(nominalIn(addMonths(baseMonth, k * step)), cal);
        if (daysBetween(last, recordDate) <= SAME_PAYOUT_DAYS) continue;
        if (recordDate > until) break;
        const payDate = payGap !== null ? addBusinessDays(recordDate, payGap, cal) : null;
        if (upcoming(recordDate, payDate)) out.push({ status: 'projected', source: 'history', recordDate, payDate, perShare: medianPer! });
      }
    }
  }
  return out;
}

/**
 * 미국 종목의 ICE 일정(`HHDFS78330900`)과 기간별권리(`CTRGT011R`)를 예탁원 일정 모양으로 합친다 — `planSymbolDividends` 입력.
 * ICE의 현금배당은 기준일(없으면 배당락일)로 기간별권리의 주당 금액(배당 `03`, 0보다 큰 것)을 붙이고(없으면 0 = 금액 미정),
 * ICE 범위 밖의 지난 권리는 지급일 없이 더한다 — 주당 중간값·주기 추정에 쓰인다.
 */
export function overseasScheduleRows(
  ice: KisOverseasIceRight[],
  rights: KisOverseasPeriodRight[]
): ScheduleRow[] {
  const perByRecord = new Map<string, number>();
  for (const r of rights) {
    const record = parseKsdDate(r.acpl_bass_dt);
    const per = Number(r.alct_frcr_unpr);
    if (r.rght_type_cd !== '03' || !record || !(per > 0) || (r.crcy_cd && r.crcy_cd !== 'USD')) continue;
    perByRecord.set(record, per);
  }
  const rows: ScheduleRow[] = [];
  const seen = new Set<string>();
  for (const e of ice) {
    if (!(e.ca_title ?? '').includes('배당')) continue;
    const record = parseKsdDate(e.record_dt) ?? parseKsdDate(e.div_lock_dt);
    if (!record || seen.has(record)) continue;
    seen.add(record);
    const ex = parseKsdDate(e.div_lock_dt); // 배당락일 — 마지막 매수일 계산용(lastBuyDay.ts)
    rows.push({ record_date: record, per_sto_divi_amt: String(perByRecord.get(record) ?? 0), divi_pay_dt: e.pay_dt ?? '', ...(ex ? { ex_date: ex } : {}) });
  }
  for (const [record, per] of perByRecord) {
    if (!seen.has(record)) rows.push({ record_date: record, per_sto_divi_amt: String(per), divi_pay_dt: '' });
  }
  return rows;
}

// ---- 저장된 일정 + 하루 한 번 갱신 --------------------------------------------------------------------------------------
// 종목마다 KIS를 여러 번 불러야 해서(실측 — 종목 수십 개에 십수 초) 앱을 켤 때마다 처음부터 계산하면 배당금 화면이 오래 빈다
// (예전엔 메모리 6시간 캐시라 재시작하면 사라졌다). 그래서 **종목별 일정(예탁원·해외 권리 원본 줄)과 확정 건을 파일에 저장**하고
// (`upcoming-dividends.json`), 요청 때마다 **오늘 날짜·지금 보유 수량**으로 다시 계산한다(`itemsFromSnapshot`) —
// 결과(금액)를 통째로 저장하면 그날 산 종목·바뀐 수량이 다음 갱신까지 안 맞기 때문이다(사용자 결정 2026-11-16).
// - 저장일(한국 날짜)이 오늘이 아니면 저장본을 바로 주고 **백그라운드로 다시 받는다**(`refreshing: true` — 화면이 다시 부른다).
// - 저장본에 없는 보유 종목(새로 산 종목)만 그 자리에서 받아 더한다(같은 종목은 하루 한 번만 시도).
// - 새로고침(`refresh`)은 오늘 이미 받았어도 다시 받는다. 저장본이 아예 없거나 KIS 계좌가 바뀌었으면 기다려서 받는다.
// - 종목 하나·확정 조회가 실패하면 저장본의 이전 값을 그대로 둔다(일부 실패로 일정이 사라지지 않게).

export type ScheduleRow = { record_date: string; per_sto_divi_amt: string; divi_pay_dt: string; ex_date?: string };

/** 저장 형식 — 저장하는 내용이 바뀌면 올린다. 다르면 저장본을 보여 주되 뒤에서 다시 받는다.
 *  2: 확정 건에 기준일 보유 수량·주당 금액(`cblc_qty`)을 넣음 — 1은 수량 0·주당 null이라 "수량 × 주당"이 비었다.
 *  3: 미국 일정에 배당락일(`ex_date`)을 넣음 — 마지막 매수일 계산용. */
const SNAPSHOT_VERSION = 3;

export interface UpcomingSnapshot {
  version?: number;
  /** 받은 날(한국 날짜) — 오늘이 아니면 다시 받는다. */
  builtDate: string;
  /** 받은 시각(ISO). */
  builtAt: string;
  /** 받을 때의 KIS 계좌 — 키·계좌가 바뀌면 확정 건이 다른 계좌 것이라 버린다. */
  kisAccountId: string;
  /** 확정 — KIS 계좌의 지급 예정 권리(받은 날 기준 지급일 > 그날). */
  confirmed: UpcomingDividend[];
  /** 국내휴장일(받은 날 기준 이번 달~다음 달 초). */
  krCalendar: BusinessDays;
  /** 국내 종목별 예탁원 일정 원본 줄. */
  kr: Record<string, ScheduleRow[]>;
  /** 미국 종목별 ICE+기간별권리를 합친 줄(`overseasScheduleRows`) — 배당 없는 종목은 빈 배열. */
  us: Record<string, ScheduleRow[]>;
  /** 종목(`kr:코드`·`us:코드`)마다 이어서 실패한 횟수 — 받으면 지운다. 날이 바뀌거나 앱을 다시 켜도 이어 세어, 하루에 한 번만 켜도 `GIVE_UP_AFTER`에 닿는다. */
  failCounts?: Record<string, number>;
}

export interface UpcomingDividendsResult {
  items: UpcomingDividend[];
  /** 보유 종목의 발표된 배당 중 아직 살 수 있는 것(매수일 순) — 지급이 몇 달 뒤라 `items`에 없는 것도 들어 있다(기준일 12월 말, 지급 4월).
   *  표시 전용이고 합계·예상·달력·주간 요약은 `items`만 쓴다. KIS 키가 없으면 없다. */
  buyable?: AnnouncedDividend[];
  available: boolean;
  /** 지금 보여 주는 일정을 받은 시각(ISO) — 없으면 null. */
  builtAt: string | null;
  /** 일정을 받지 못한 채 받은 날을 적은 보유 종목 — 화면이 빠졌다고 알린다. */
  failed?: { symbol: string; name: string }[];
  /** 저장된 일정이 아예 없는 보유 종목(방금 산 종목의 조회 실패 등, 횟수와 무관) — 배당이 없는 종목과 다르다. 캘린더 파일이 덜 찼는지 본다. */
  missing?: { symbol: string; name: string }[];
  /** 발표됐고 아직 지급 전인 배당(`unpaidAnnounced`) — `items`에 없는 것(기준일이 지났는데 지급일 미정, 금액을 짐작할 수 없음)까지. 캘린더 파일만 쓴다. */
  unpaid?: UnpaidDividend[];
  /** 백그라운드로 다시 받는 중 — 화면은 잠시 뒤 다시 부른다. */
  refreshing: boolean;
}

const snapshotStore = () => appStore<UpcomingSnapshot | null>('upcoming-dividends.json', null, { onCorrupt: 'reset' }); /* 다시 받으면 되는 캐시 — 손상되면 격리 후 비운 채로(jsonStore.ts) */

type HoldingRow = ReturnType<typeof listHoldings>[number];

/**
 * 증권사 하나의 "PC 기준" 보유(휴대폰 — 시트에서 받은 PC 행). 실시간 조회가 저장소에 남긴 행 대신 쓸 수 있는 값과 그 기준 시각(ISO — PC가 증권사에서 받은 시각, 모르면 내보낸 시각).
 * 없으면 null. 계좌 id는 저장소와 같은 내부 id여야 한다(토스는 accountSeq — 세금 유형·별칭이 그 id로 붙는다).
 */
export type UpcomingHoldingsFallback = (broker: BrokerId) => { asOf: string; rows: StoredHolding[] } | null;

let holdingsFallback: UpcomingHoldingsFallback | null = null;

/** 휴대폰 boot.ts만 부른다 — 데스크톱은 주입하지 않는다(그러면 아래 `upcomingHoldings`는 저장소 행만 본다). */
export function setUpcomingHoldingsFallback(provider: UpcomingHoldingsFallback | null): void {
  holdingsFallback = provider;
}

/**
 * 다가오는 배당이 수량을 읽는 보유 행(순수 계산 — 테스트용으로 내보낸다).
 * - CSV 전용 증권사(KB 포함): 저장소 행 그대로.
 * - API 증권사, 키 있음: 저장소 행(실시간 조회의 write-through). PC 기준 값이 있고 그게 저장소 행보다 **새로우면**(또는 저장소에 그 증권사 행이
 *   없으면) PC 기준 값 — 휴대폰에서 토스가 허용 IP 밖이라 한 번도(또는 오래) 조회하지 못한 경우. 한 증권사 안에서 둘을 섞지 않는다.
 * - API 증권사, 키 없음: PC 기준 값이 있으면 그것, 없으면 **뺀다** — 키를 지운 증권사가 예전에 남긴 행으로 예상 배당을 만들지 않게
 *   (대시보드·보유 화면도 키 없는 API 증권사는 보이지 않는다).
 * - `knownAccounts`가 그 API 증권사의 지금 계좌 목록을 알면, 목록에 없는 계좌의 저장소 행은 뺀다(키를 다른 계좌로 바꾼 뒤 남은 옛 행 —
 *   저장소에서 지우지는 않는다). 모르면(null — 조회 실패·아직 안 받음) 빼지 않는다.
 */
export function upcomingHoldings(
  stored: StoredHolding[],
  isConfigured: (broker: BrokerId) => boolean,
  fallback: UpcomingHoldingsFallback | null,
  knownAccounts: (broker: BrokerId) => ReadonlySet<string> | null = () => null,
  /** 저장소 행을 마지막으로 받은 시각(ms, 모르면 null) — `updatedAt`은 내용이 바뀔 때만 새로워진다. */
  fetchedAt: (h: StoredHolding) => number | null = (h) => Date.parse(h.updatedAt)
): StoredHolding[] {
  const out: StoredHolding[] = [];
  for (const b of KNOWN_BROKERS) {
    let rows = stored.filter((h) => h.broker === b.id);
    if (!b.hasApiIntegration) {
      out.push(...rows);
      continue;
    }
    let fb: ReturnType<UpcomingHoldingsFallback> = null;
    try {
      fb = fallback?.(b.id) ?? null;
    } catch {
      fb = null; // 공급자 오류는 없는 것으로
    }
    if (!isConfigured(b.id)) {
      if (fb) out.push(...fb.rows);
      continue;
    }
    const ids = knownAccounts(b.id);
    if (ids) rows = rows.filter((h) => ids.has(h.accountId));
    const newest = rows.reduce((max, h) => Math.max(max, fetchedAt(h) || 0), 0);
    out.push(...(fb && fb.rows.length > 0 && (rows.length === 0 || Date.parse(fb.asOf) > newest) ? fb.rows : rows));
  }
  return out;
}

function brokerConfigured(broker: BrokerId): boolean {
  try {
    return getBrokerAdapter(broker).isConfigured();
  } catch {
    return false;
  }
}

/** 한국투자증권은 키에 계좌번호가 들어 있어 목록을 받지 않아도 지금 계좌를 안다. */
function currentHoldings(kisAccountId: string | null): StoredHolding[] {
  return upcomingHoldings(
    listHoldings(),
    brokerConfigured,
    holdingsFallback,
    (b) => (b !== 'kis' ? knownAccountIds(b) : kisAccountId ? new Set([kisAccountId]) : null),
    holdingFetchTimes()
  );
}

/** 지금 보유로 치는 저장소 행 — 키를 지운 API 증권사·바꾸기 전 계좌의 옛 행은 뺀다(`upcomingHoldings`). 공시·매수 유의사항 알림도 이걸 본다. */
export async function listCurrentHoldings(): Promise<StoredHolding[]> {
  return currentHoldings(isKisConfigured() ? await getKisAccountId().catch(() => null) : null);
}

function heldSymbols(holdings: HoldingRow[]): { kr: string[]; us: string[] } {
  const live = holdings.filter((h) => h.quantity > 0);
  return {
    kr: [...new Set(live.filter((h) => h.currency !== 'USD').map((h) => h.symbol))],
    us: [...new Set(live.filter((h) => h.currency === 'USD').map((h) => h.symbol))],
  };
}

function missingSchedules(snap: Pick<UpcomingSnapshot, 'kr' | 'us'>, holdings: HoldingRow[]): { symbol: string; name: string }[] {
  const out = new Map<string, { symbol: string; name: string }>();
  for (const h of holdings) {
    if (h.quantity > 0 && !(h.currency === 'USD' ? snap.us : snap.kr)[h.symbol]) out.set(h.symbol, { symbol: h.symbol, name: h.name || h.symbol });
  }
  return [...out.values()];
}

export interface UnpaidDividend {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  recordDate: string;
  /** 지급일 — 미정이면 null. */
  payDate: string | null;
}

/** 기준일 뒤 이만큼(일) 지나도 지급일이 비어 있으면 더 기다리지 않는다 — 12월 말 기준 결산 배당이 이듬해 4월에 지급된다. */
const PAY_DATE_WAIT_DAYS = 130;

/**
 * 보유 종목의 발표된 배당 중 아직 지급 전인 것(종목 × 기준일마다 한 번). `items`는 지급일이 미정이면 기준일 다음 날 빠지고 금액을 짐작할 수 없으면
 * 처음부터 없다 — 목록·합계는 그대로 두고 여기로만 준다. 지급일이 빈 지난 줄은 국내만 본다(미국은 ICE 범위 밖 지난 권리가 지급일 없이 들어 있다).
 * 뒤 회차의 지급일이 이미 나왔으면 앞 회차는 지급일이 적히지 않은 지난 배당으로 본다.
 */
export function unpaidAnnounced(snap: Pick<UpcomingSnapshot, 'kr' | 'us'>, holdings: HoldingRow[], today: string): UnpaidDividend[] {
  const out = new Map<string, UnpaidDividend>();
  for (const h of holdings) {
    if (h.quantity <= 0) continue;
    const usd = h.currency === 'USD';
    const dated = ((usd ? snap.us : snap.kr)[h.symbol] ?? []).flatMap((r) => {
      const recordDate = parseKsdDate(r.record_date);
      return recordDate ? [{ recordDate, payDate: parseKsdDate(r.divi_pay_dt) }] : [];
    });
    const lastPaid = dated.reduce((m, r) => (r.payDate && r.recordDate > m ? r.recordDate : m), '');
    for (const { recordDate, payDate } of dated) {
      const waiting = payDate ? payDate >= today : recordDate >= today || (!usd && recordDate >= addDays(today, -PAY_DATE_WAIT_DAYS) && recordDate > lastPaid);
      const k = `${h.symbol}|${recordDate}`;
      if (waiting && !out.get(k)?.payDate) out.set(k, { symbol: h.symbol, name: h.name || h.symbol, currency: usd ? 'USD' : 'KRW', recordDate, payDate });
    }
  }
  return [...out.values()];
}

function monthEndOf(today: string): string {
  return addDays(addMonths(`${today.slice(0, 7)}-01`, 1), -1);
}

/**
 * 저장된 일정 + 지금 보유 수량 → 화면 줄(순수 함수). `taxDeferred`(계좌가 ISA·연금이면 true)가 있으면 그 계좌의 원화 건은 세금 0 —
 * 계좌 세금 유형을 바꾸면 저장본을 다시 받지 않아도 바로 반영된다. 확정은 지급일 당일까지, 예상·추정은 `planSymbolDividends`를
 * 오늘 기준으로 다시 돌린다(이번 달 지급분까지). KIS 계좌에 확정된 배당은 그 계좌엔 예상·추정을 안 만든다.
 */
export function itemsFromSnapshot(
  snap: Pick<UpcomingSnapshot, 'confirmed' | 'krCalendar' | 'kr' | 'us'>,
  holdings: HoldingRow[],
  today: string,
  kisAccountId: string,
  taxDeferred: (broker: string, accountId: string) => boolean = () => false,
  until: string = monthEndOf(today)
): UpcomingDividend[] {
  // 예상·추정의 끝 — 기본은 이번 달 말(다가오는 배당 목록), "앞으로 12개월 예상"은 1년 뒤까지(`horizonMonths`).
  const monthEnd = until;
  const deferred = (broker: string, accountId: string | null, currency: string) =>
    currency === 'KRW' && accountId !== null && taxDeferred(broker, accountId);
  const items: UpcomingDividend[] = snap.confirmed
    .filter((c) => c.payDate !== null && c.payDate >= today) // 지급일 당일까지
    .map((c) => (deferred(c.broker, c.accountId, c.currency) ? { ...c, tax: 0 } : c));
  // KIS 계좌에 확정 건이 있는 배당은 그 계좌에 예상·추정을 또 만들지 않는다. 기준일이 3일 안이면 같은 배당이다. 달로만 견주면 매주 분배 ETF의
  // 같은 달 다른 배당이 빠진다 → 달은 짐작한 기준일이 며칠 어긋날 수 있는 **추정**(매주가 아닌 종목)과, 확정 건에 기준일이 없을 때만 본다.
  const confirmed = [...items];
  const weekly = new Map<string, boolean>();
  const isConfirmed = (symbol: string, p: PlannedDividend) =>
    confirmed.some((c) => {
      if (c.symbol !== symbol) return false;
      const sameMonth = (c.recordDate ?? c.payDate!).slice(0, 7) === p.recordDate.slice(0, 7);
      if (!c.recordDate) return sameMonth;
      if (Math.abs(daysBetween(c.recordDate, p.recordDate)) <= 3) return true;
      if (p.announced || !sameMonth) return false;
      if (!weekly.has(symbol)) weekly.set(symbol, isWeeklyPayer(snap.kr[symbol] ?? []));
      return !weekly.get(symbol);
    });

  const krPlans = new Map<string, PlannedDividend[]>();
  const usPlans = new Map<string, PlannedDividend[]>();
  // 미국 휴장일은 규칙으로 계산하므로 추정 끝(`until`, 12개월 예상이면 1년 뒤)까지 넉넉히 만든다
  const usCal = usMarketClosedDays(addDays(today, -420), addDays(until > addDays(today, 150) ? until : today, 30));
  // 국내: KIS 국내휴장일조회 값 위에 휴장일 표(설·추석 등, 12개월 예상까지)의 쉬는 날을 덮는다 — 한쪽이라도 쉬면 쉬는 날이다.
  // KIS 값은 영업일(`bzdy_yn`)이라 증시만 쉬는 연말 휴장일이 true로 올 수 있다(2026-12-30 — 예전엔 KIS 값이 표를 덮었다).
  const krCal: BusinessDays = { ...snap.krCalendar, ...krMarketClosedDays(addDays(today, -420), addDays(until > addDays(today, 150) ? until : today, 30)) };
  // 같은 증권사·계좌·종목의 보유 행은 수량을 합쳐 한 번만 계산한다 — IRP처럼 한 종목을 메모(개인·회사 납입)로 나눈 행이 같은 날짜의
  // 배당 줄을 둘로 만들던 것(2026-12-01 사용자 요청). 지급일이 다른 배당은 그대로 따로 둔다.
  const merged = new Map<string, HoldingRow>();
  for (const h of holdings) {
    if (h.quantity <= 0) continue;
    const k = `${h.broker}|${h.accountId}|${h.symbol}|${h.currency}`;
    const prev = merged.get(k);
    merged.set(k, prev ? { ...prev, quantity: prev.quantity + h.quantity } : h);
  }
  for (const h of merged.values()) {
    const usd = h.currency === 'USD';
    const plans = usd ? usPlans : krPlans;
    if (!plans.has(h.symbol)) {
      const rows = (usd ? snap.us : snap.kr)[h.symbol];
      plans.set(h.symbol, rows ? planSymbolDividends(rows, today, monthEnd, usd ? usCal : krCal) : []);
    }
    for (const p of plans.get(h.symbol)!) {
      if (!usd && h.broker === 'kis' && h.accountId === kisAccountId && isConfirmed(h.symbol, p)) continue;
      items.push({
        status: p.status, broker: h.broker, accountId: h.accountId, symbol: h.symbol, name: h.name, currency: usd ? 'USD' : 'KRW',
        payDate: p.payDate, recordDate: p.recordDate, quantity: h.quantity, perShare: p.perShare,
        grossAmount: usd ? Math.round(p.perShare * h.quantity * 100) / 100 : Math.round(p.perShare * h.quantity),
        tax: deferred(h.broker, h.accountId, usd ? 'USD' : 'KRW') ? 0 : null,
        source: usd ? (p.source === 'ksd-schedule' ? 'kis-overseas' : p.source) : p.source,
        ...(p.announced ? lastBuyFields({ recordDate: p.recordDate, exDate: p.exDate, currency: usd ? 'USD' : 'KRW' }, snap.krCalendar) : {}),
      });
    }
  }
  const key = (i: UpcomingDividend) => i.payDate ?? i.recordDate ?? '9999';
  return items.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

function lastBuyFields(e: Parameters<typeof lastBuyDay>[0], krCalendar: BusinessDays): Pick<UpcomingDividend, 'lastBuyDate' | 'lastBuyCertain'> {
  const { date, certain } = lastBuyDay(e, krCalendar);
  return { lastBuyDate: date, lastBuyCertain: certain };
}

/** 1) 확정 — KIS 계좌의 지급 예정 권리. 실패하면 null(이전 값 유지). */
async function fetchConfirmed(today: string, kisAccountId: string): Promise<UpcomingDividend[] | null> {
  try {
    const rights = await fetchKisPeriodRights(addDays(today, -60), '2099-12-31');
    // ISA·연금저축·IRP는 세금을 떼지 않는다(kisDividendSync.ts) — API의 계산상 세금을 보여 주지 않는다.
    const taxDeferred = isTaxDeferredAccount('kis', kisAccountId);
    const out: UpcomingDividend[] = [];
    for (const r of rights) {
      const pay = parseKsdDate(r.cash_dfrm_dt);
      const gross = Number(r.last_alct_amt);
      if (!pay || pay < today || !Number.isFinite(gross) || gross <= 0) continue; // 지급일 당일까지(입금이 오후 늦게 되기도 함)
      const tax = Number(r.tax_amt);
      const qty = Number(r.cblc_qty); // 기준일 잔고수량 — 없으면 수량·주당을 비워 둔다(화면은 "-")
      const hasQty = Number.isFinite(qty) && qty > 0;
      out.push({
        status: 'confirmed', broker: 'kis', accountId: kisAccountId, symbol: (r.shtn_pdno || r.pdno).trim(), name: r.prdt_name.trim(),
        currency: 'KRW', payDate: pay, recordDate: parseKsdDate(r.bass_dt), quantity: hasQty ? qty : 0,
        perShare: hasQty ? gross / qty : null, grossAmount: gross,
        tax: taxDeferred ? 0 : Number.isFinite(tax) ? tax : null, source: 'kis-account',
      });
    }
    return out;
  } catch (e) {
    console.warn(`[upcoming-dividends] 확정 배당 조회 실패 — 이전 값 유지: ${(e as Error).message}`);
    return null;
  }
}

/** 연 1회 배당의 지난 기준일이 두 번 이상 들어오는 기간. */
const YEARLY_LOOKBACK_DAYS = 800;

/** 배당은 있는데 금액이 나온 기준일이 둘이 안 돼 주기를 모르는 종목 — 기간을 넓혀 다시 본다(이런 종목만 한 번 더 부른다). */
const needsLongerLookback = (rows: ScheduleRow[]) =>
  rows.length > 0 && new Set(rows.filter((r) => Number(r.per_sto_divi_amt) > 0).map((r) => r.record_date)).size < 2;

/** 2)·3) 국내 — 종목마다 예탁원 일정을 지난 400일~앞으로 120일(기준일 기준), 주기를 모르면 800일. 실패한 종목은 결과에 없다. */
export async function fetchKrRows(symbols: string[], today: string, lookbackDays = 400): Promise<Record<string, ScheduleRow[]>> {
  const out: Record<string, ScheduleRow[]> = {};
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const rowsSince = (days: number): Promise<ScheduleRow[]> => fetchKisDividendSchedule(addDays(today, -days), addDays(today, 120), symbol);
        let rows = await rowsSince(lookbackDays);
        if (needsLongerLookback(rows) && lookbackDays < YEARLY_LOOKBACK_DAYS) rows = await rowsSince(YEARLY_LOOKBACK_DAYS);
        out[symbol] = rows;
      } catch (e) {
        console.warn(`[upcoming-dividends] ${symbol} 배당일정 조회 실패: ${(e as Error).message}`);
      }
    })
  );
  return out;
}

/** 추정 날짜의 휴일 보정용 — 이번 달 1일부터 다음 달 10일 무렵까지(한 페이지 24일). 실패하면 null(주말만 반영). */
async function fetchKrCalendar(today: string): Promise<BusinessDays | null> {
  try {
    return await fetchKisBusinessDays(`${today.slice(0, 7)}-01`, addDays(monthEndOf(today), 10));
  } catch (e) {
    console.warn(`[upcoming-dividends] 휴장일 조회 실패 — 주말만 반영: ${(e as Error).message}`);
    return null;
  }
}

/** 4) 미국 — 종목마다 ICE 일정 + 기간별권리 주당 금액. 배당 없는 종목은 빈 배열, 실패한 종목은 결과에 없다. */
export async function fetchUsRows(symbols: string[], today: string, lookbackDays = 400): Promise<Record<string, ScheduleRow[]>> {
  const out: Record<string, ScheduleRow[]> = {};
  const until = addDays(today, 120);
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        // ICE는 한 번에 50건까지라 기간을 짧게(지급 간격·발표된 일정용), 주당 중간값·주기는 기간별권리 400일로 본다.
        const ice = await fetchKisOverseasIceRights(symbol, addDays(today, -120), until);
        // ICE에 배당이 없어도 기간별권리를 본다 — 연·반기 배당 종목은 마지막 기준일이 120일보다 오래되고 다음 것이 아직 발표되지 않은
        // 동안 여기서 "배당 없음"으로 끝나 예상에서 사라졌다(2027-01-02). 둘 다 없으면 빈 배열이 된다.
        const rowsSince = async (days: number) => overseasScheduleRows(ice, await fetchKisOverseasDividendRights(symbol, addDays(today, -days), until));
        let rows = await rowsSince(lookbackDays);
        if (needsLongerLookback(rows) && lookbackDays < YEARLY_LOOKBACK_DAYS) rows = await rowsSince(YEARLY_LOOKBACK_DAYS);
        out[symbol] = rows;
      } catch (e) {
        console.warn(`[upcoming-dividends] ${symbol} 해외 배당 일정 조회 실패: ${(e as Error).message}`);
      }
    })
  );
  return out;
}

/** 지금 보유 종목만 남기고, 새로 받은 값이 없는 종목은 이전 값을 쓴다. */
function mergeRows(prev: Record<string, ScheduleRow[]> | undefined, next: Record<string, ScheduleRow[]>, keep: string[]) {
  const out: Record<string, ScheduleRow[]> = {};
  for (const s of keep) {
    const rows = next[s] ?? prev?.[s];
    if (rows) out[s] = rows;
  }
  return out;
}

let rebuildJob: Promise<void> | null = null;
let missingJob: Promise<void> | null = null;
/** 저장본에 없는 종목을 받다가 실패했을 때 다시 해 볼 시각(ms) — 요청마다 다시 시도해 화면이 느려지지 않게. */
const missingRetryAt = new Map<string, number>();
const RETRY_MIN_MS = 10 * 60_000;
const RETRY_MAX_MS = 30 * 60_000;
/** 이만큼 이어서 실패한 종목은 하루에 한 번만 해 보고, 못 받아도 받은 날을 적는다. */
const GIVE_UP_AFTER = 3;

/** 덜 받은 갱신 — 못 받은 것만 10·20·30분 뒤(그 뒤 30분마다) 다시 받는다. 다 받으면 null. 메모리에만 둔다(다시 켜면 바로 다시 받는다). */
interface PartialRebuild {
  /** `받은 날|KIS 계좌` — 달라지면 버린다. */
  key: string;
  failures: number;
  retryAt: number;
  /** 이미 받은 것 — `confirmed`·`calendar`·`kr:코드`·`us:코드`. */
  got: Set<string>;
}
let partial: PartialRebuild | null = null;

/**
 * 지금 보유 종목 전체를 다시 받아 저장한다(같은 시각에 두 번 돌지 않음). 확정 건이나 종목 하나라도 못 받았으면 받은 것만 섞어 저장하고
 * **받은 날·시각은 예전 그대로** 둔다 — 다 받은 것처럼 적으면 내일까지 다시 받지 않고 화면의 "기준" 시각도 틀린다. 못 받은 것은 `partial`의 시각에
 * 다시 받는다. 단 확정 건은 받았고 남은 종목이 모두 `GIVE_UP_AFTER`번 넘게 이어서 실패했으면(펀드 코드처럼 늘 실패하는 종목) 다 받은 것으로 친다 —
 * 한 종목 때문에 받은 시각이 영영 멈추지 않게. `all`이면 오늘 받은 것까지 전부(새로고침 단추).
 */
function startRebuild(kisAccountId: string, all = false): Promise<void> {
  if (rebuildJob) return rebuildJob;
  const today = kstToday();
  const key = `${today}|${kisAccountId}`;
  const before = !all && partial?.key === key ? partial : null;
  const got = new Set(before?.got);
  rebuildJob = (async () => {
    const store = snapshotStore();
    const usable = () => {
      const s = store.read();
      return s && s.kisAccountId === kisAccountId ? s : null;
    };
    const saved = usable();
    if (!saved) got.clear(); // 저장본이 없어졌으면 받은 것도 없다
    const wanted = heldSymbols(currentHoldings(kisAccountId));
    const kr = wanted.kr.filter((s) => !(got.has(`kr:${s}`) && saved?.kr[s]));
    const us = wanted.us.filter((s) => !(got.has(`us:${s}`) && saved?.us[s]));
    missingRetryAt.clear();
    const [confirmed, krCalendar, krRows, usRows] = await Promise.all([
      got.has('confirmed') ? null : fetchConfirmed(today, kisAccountId),
      got.has('calendar') ? null : wanted.kr.length ? fetchKrCalendar(today) : ({} as BusinessDays),
      fetchKrRows(kr, today),
      fetchUsRows(us, today),
    ]);
    if (confirmed) got.add('confirmed');
    if (krCalendar) got.add('calendar');
    for (const s of Object.keys(krRows)) got.add(`kr:${s}`);
    for (const s of Object.keys(usRows)) got.add(`us:${s}`);
    const missing = [...kr.filter((s) => !krRows[s]).map((s) => `kr:${s}`), ...us.filter((s) => !usRows[s]).map((s) => `us:${s}`)];
    // 휴장일은 표로 대신할 수 있어 못 받아도 덜 받은 것으로 치지 않는다
    const prev = usable();
    // 하나도 못 받았는데 예전에 받아 둔 종목이 있으면 그 종목이 아니라 조회 자체가 안 되는 것 — 세지 않는다
    const outage = ![...got].some((g) => /^(kr|us):/.test(g)) && missing.some((m) => (m.startsWith('kr:') ? prev?.kr : prev?.us)?.[m.slice(3)]);
    const failCounts = Object.fromEntries(missing.map((m) => [m, (prev?.failCounts?.[m] ?? 0) + (outage ? 0 : 1)]));
    const complete = got.has('confirmed') && !(outage && missing.length) && missing.every((m) => failCounts[m] >= GIVE_UP_AFTER);
    for (const m of missing) missingRetryAt.set(m, Date.now() + RETRY_MAX_MS); // 바로 이어서 `fetchMissing`이 또 부르지 않게
    partial = complete ? null : nextPartial(key, before, got);
    if (!complete && !prev && !confirmed && Object.keys(krRows).length + Object.keys(usRows).length === 0) return; // 하나도 못 받음 — 저장할 것이 없다
    // 받는 사이 보유가 바뀌었을 수 있다 — 지금 보유 기준으로 남긴다.
    const held = heldSymbols(currentHoldings(kisAccountId));
    store.write({
      version: complete ? SNAPSHOT_VERSION : prev?.version,
      builtDate: complete ? today : (prev?.builtDate ?? ''),
      builtAt: complete ? new Date().toISOString() : (prev?.builtAt ?? ''),
      kisAccountId,
      confirmed: confirmed ?? prev?.confirmed ?? [],
      krCalendar: krCalendar ?? prev?.krCalendar ?? {},
      kr: mergeRows(prev?.kr, krRows, held.kr),
      us: mergeRows(prev?.us, usRows, held.us),
      failCounts,
    });
  })()
    .catch((e) => {
      partial = nextPartial(key, before, got);
      console.warn(`[upcoming-dividends] 다가오는 배당 갱신 실패: ${(e as Error).message}`);
    })
    .finally(() => {
      rebuildJob = null;
    });
  return rebuildJob;
}

function nextPartial(key: string, before: PartialRebuild | null, got: Set<string>): PartialRebuild {
  const failures = (before?.failures ?? 0) + 1;
  return { key, failures, retryAt: Date.now() + Math.min(RETRY_MAX_MS, failures * RETRY_MIN_MS), got };
}

/** 저장본에 없는 보유 종목만 받아 더한다(그날 새로 산 종목). */
function fetchMissing(kr: string[], us: string[], today: string): Promise<void> {
  if (missingJob) return missingJob;
  for (const s of kr) missingRetryAt.set(`kr:${s}`, Date.now() + RETRY_MAX_MS);
  for (const s of us) missingRetryAt.set(`us:${s}`, Date.now() + RETRY_MAX_MS);
  missingJob = (async () => {
    const [krRows, usRows] = await Promise.all([fetchKrRows(kr, today), fetchUsRows(us, today)]);
    snapshotStore().update((cur) =>
      cur ? { ...cur, kr: { ...cur.kr, ...krRows }, us: { ...cur.us, ...usRows } } : cur
    );
  })()
    .catch((e) => console.warn(`[upcoming-dividends] 새 종목 배당 일정 조회 실패: ${(e as Error).message}`))
    .finally(() => {
      missingJob = null;
    });
  return missingJob;
}

/** `horizonMonths`가 있으면 예상·추정을 이번 달 말이 아니라 그만큼 뒤까지 만든다(앞으로 12개월 예상 배당 — 확정은 원래대로 120일). */
export async function getUpcomingDividends(opts: { refresh?: boolean; horizonMonths?: number } = {}): Promise<UpcomingDividendsResult> {
  if (!isKisConfigured()) return { items: [], available: false, builtAt: null, refreshing: false };
  const today = kstToday();
  const kisAccountId = await getKisAccountId();
  const usable = () => {
    const s = snapshotStore().read();
    return s && s.kisAccountId === kisAccountId ? s : null;
  };

  let snap = usable();
  // 덜 받았으면 정한 시각까지 쉰다 — 새로고침은 바로 다시 받는다
  const waiting = !opts.refresh && partial?.key === `${today}|${kisAccountId}` && Date.now() < partial.retryAt;
  if (!snap) {
    if (!waiting) await startRebuild(kisAccountId, opts.refresh); // 처음(또는 KIS 계좌가 바뀜) — 보여 줄 게 없으니 기다린다
    snap = usable();
  } else if (!waiting && (opts.refresh || snap.builtDate !== today || snap.version !== SNAPSHOT_VERSION)) {
    void startRebuild(kisAccountId, opts.refresh); // 저장본을 먼저 보여 주고 뒤에서 다시 받는다
  }

  const holdings = currentHoldings(kisAccountId);
  if (snap && !rebuildJob) {
    const held = heldSymbols(holdings);
    const { builtDate, failCounts } = snap;
    const due = (k: string) => !(builtDate === today && (failCounts?.[k] ?? 0) >= GIVE_UP_AFTER) && Date.now() >= (missingRetryAt.get(k) ?? 0);
    const kr = held.kr.filter((s) => !(s in snap!.kr) && due(`kr:${s}`));
    const us = held.us.filter((s) => !(s in snap!.us) && due(`us:${s}`));
    if (kr.length || us.length) {
      await fetchMissing(kr, us, today);
      snap = usable();
    }
  }

  return {
    items: snap
      ? itemsFromSnapshot(
          snap,
          holdings,
          today,
          kisAccountId,
          (b, a) => isTaxDeferredAccount(b as BrokerId, a),
          opts.horizonMonths ? addDays(addMonths(today, opts.horizonMonths), -1) : undefined
        )
      : [],
    buyable: snap
      ? heldAnnounced(snap, holdings, today)
          .filter((d) => canStillBuy(d, Date.now()))
          .sort((a, b) => (a.lastBuyDate === b.lastBuyDate ? 0 : a.lastBuyDate < b.lastBuyDate ? -1 : 1))
      : [],
    available: true,
    failed: Object.entries(snap?.failCounts ?? {}).flatMap(([m, n]) => {
      const h = n >= GIVE_UP_AFTER && holdings.find((x) => x.symbol === m.slice(3) && x.quantity > 0);
      return h ? [{ symbol: h.symbol, name: h.name ?? h.symbol }] : [];
    }),
    missing: snap ? missingSchedules(snap, holdings) : [],
    unpaid: snap ? unpaidAnnounced(snap, holdings, today) : [],
    builtAt: snap?.builtAt || null, // 처음부터 덜 받았으면 빈 값
    refreshing: rebuildJob !== null,
  };
}

// ---- 관심종목 상세: 종목 하나의 배당 이력·다음 배당(2026-11-19) -----------------------------------------------------------
// 보유와 무관하게 종목코드 하나로 같은 원본(국내 예탁원 일정 / 미국 ICE + 기간별권리)을 받아, 지난 1년여의 배당과
// 앞으로 12개월의 예상·추정(`planSymbolDividends`, 같은 규칙)을 준다. 6시간 캐시(일정은 하루에 몇 번 안 바뀐다).

/**
 * 저장본으로만 만든 다가오는 배당 — `getUpcomingDividends`와 달리 **다시 받기를 시작하지 않고 아무것도 쓰지 않는다**(AI 연결이 읽는다).
 * 저장본이 없거나 지금 KIS 계좌의 것이 아니면 null.
 */
export async function storedUpcomingDividends(horizonMonths: number): Promise<{ items: UpcomingDividend[]; builtAt: string | null } | null> {
  if (!isKisConfigured()) return null;
  const kisAccountId = await getKisAccountId().catch(() => null);
  const snap = snapshotStore().read();
  if (!snap || kisAccountId === null || snap.kisAccountId !== kisAccountId) return null;
  const today = kstToday();
  const until = addDays(addMonths(today, horizonMonths), -1);
  return {
    items: itemsFromSnapshot(snap, currentHoldings(kisAccountId), today, kisAccountId, (b, a) => isTaxDeferredAccount(b as BrokerId, a), until),
    builtAt: snap.builtAt || null,
  };
}

export interface SymbolDividendEvent {
  recordDate: string;
  payDate: string | null;
  /** 주당 세전 금액(그 종목 통화). 예탁원에 금액 미정이면 0. */
  perShare: number;
}

export interface SymbolDividends {
  currency: 'KRW' | 'USD';
  /** 오늘 이전 기준일의 배당(오래된 순). */
  history: SymbolDividendEvent[];
  /** 앞으로 12개월 — estimated = 발표된 금액, projected = 지난 일정으로 추정. */
  upcoming: PlannedDividend[];
}

export async function getSymbolDividends(symbol: string, currency: 'KRW' | 'USD'): Promise<SymbolDividends> {
  return withCache(`symbolDividends:${currency}:${symbol}`, 6 * 60 * 60 * 1000, async () => {
    const today = kstToday();
    const until = addDays(today, 366);
    const usd = currency === 'USD';
    const rowsBySymbol = usd ? await fetchUsRows([symbol], today) : await fetchKrRows([symbol], today);
    const rows = rowsBySymbol[symbol];
    if (!rows) throw new Error('배당 일정을 받지 못했습니다.');
    const cal: BusinessDays = usd
      ? usMarketClosedDays(addDays(today, -420), addDays(until, 30))
      : krMarketClosedDays(addDays(today, -420), addDays(until, 30));
    const seen = new Map<string, SymbolDividendEvent>();
    for (const r of rows) {
      const recordDate = parseKsdDate(r.record_date);
      if (!recordDate || recordDate >= today) continue;
      const per = Number(r.per_sto_divi_amt);
      const ev = { recordDate, payDate: parseKsdDate(r.divi_pay_dt), perShare: Number.isFinite(per) && per > 0 ? per : 0 };
      const prev = seen.get(recordDate);
      if (!prev || (!prev.perShare && ev.perShare)) seen.set(recordDate, ev);
    }
    const history = [...seen.values()].sort((a, b) => (a.recordDate < b.recordDate ? -1 : 1));
    return { currency, history, upcoming: planSymbolDividends(rows, today, until, cal) };
  });
}

// ---- 알림용: 발표된 기준일·지난 주당 배당(2026-12-30, alerts.ts) ------------------------------------------------------------

export interface AnnouncedDividend {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  recordDate: string;
  /** 지급일 — 미정이면 null. */
  payDate: string | null;
  lastBuyDate: string;
  lastBuyCertain: boolean;
  /** 주당 금액 — 미정이거나(국내) 조회하지 못했으면(미국) null. */
  perShare: number | null;
}

/** 한 종목의 일정에서 **발표된** 배당 중 아직 살 수 있는 것(마지막 매수일이 오늘 이후). 짐작한 기준일은 넣지 않는다. */
export function announcedDividends(
  stock: { symbol: string; name: string; currency: 'KRW' | 'USD' },
  rows: ScheduleRow[],
  today: string,
  krCalendar: BusinessDays = {}
): AnnouncedDividend[] {
  const out = new Map<string, AnnouncedDividend>();
  for (const r of rows) {
    const recordDate = parseKsdDate(r.record_date);
    if (!recordDate) continue;
    const perShare = Number(r.per_sto_divi_amt) > 0 ? Number(r.per_sto_divi_amt) : null;
    const payDate = parseKsdDate(r.divi_pay_dt);
    const prev = out.get(recordDate);
    if (prev) {
      prev.payDate ??= payDate;
      if (prev.perShare === null) prev.perShare = perShare; // 같은 기준일 중복은 금액 있는 쪽
      continue;
    }
    const { date, certain } = lastBuyDay({ recordDate, exDate: parseKsdDate(r.ex_date), currency: stock.currency }, krCalendar);
    // 기준일이 아니라 매수일로 거른다 — 미국의 큰 특별배당은 배당락일이 기준일보다 뒤라, 기준일이 지나도 살 수 있다
    if (date >= today) out.set(recordDate, { ...stock, recordDate, payDate, lastBuyDate: date, lastBuyCertain: certain, perShare });
  }
  return [...out.values()];
}

/** 보유 종목(종목마다 한 번 — 증권사·계좌가 달라도)의 저장된 일정에서 발표된 배당. */
function heldAnnounced(snap: Pick<UpcomingSnapshot, 'krCalendar' | 'kr' | 'us'>, holdings: HoldingRow[], today: string): AnnouncedDividend[] {
  const out: AnnouncedDividend[] = [];
  const done = new Set<string>();
  for (const h of holdings) {
    if (h.quantity <= 0 || done.has(h.symbol)) continue;
    done.add(h.symbol);
    const usd = h.currency === 'USD';
    const rows = (usd ? snap.us : snap.kr)[h.symbol];
    if (rows) out.push(...announcedDividends({ symbol: h.symbol, name: h.name, currency: usd ? 'USD' : 'KRW' }, rows, today, snap.krCalendar));
  }
  return out;
}

/** 한 번에 일정을 받는 관심종목 수 — KIS를 종목마다 부른다. */
const MAX_WATCH_SCHEDULES = 40;

/** 보유 종목(저장된 일정)과 관심종목(그 자리에서 조회, 6시간 캐시)의 발표된 기준일. 한국투자증권 키가 없으면 빈 배열. */
export async function getAnnouncedDividends(): Promise<{ items: AnnouncedDividend[]; krCalendar: BusinessDays }> {
  if (!isKisConfigured()) return { items: [], krCalendar: {} };
  await getUpcomingDividends(); // 저장본이 어제 것이면 뒤에서 다시 받기 시작한다
  if (rebuildJob) await rebuildJob;
  const today = kstToday();
  const kisAccountId = await getKisAccountId();
  const snap = snapshotStore().read();
  const krCalendar = snap?.krCalendar ?? {};
  const holdings = currentHoldings(kisAccountId);
  const done = new Set(holdings.filter((h) => h.quantity > 0).map((h) => h.symbol));
  const items = snap && snap.kisAccountId === kisAccountId ? heldAnnounced(snap, holdings, today) : [];
  const watch = listWatchlist().filter((w) => !done.has(w.symbol)).slice(0, MAX_WATCH_SCHEDULES);
  await Promise.all(
    watch.map(async (w) => {
      const usd = w.currency ? w.currency === 'USD' : !KR_SYMBOL.test(w.symbol);
      const rows = await withCache(`watchDividendRows:${w.symbol}`, 6 * 60 * 60 * 1000, () => (usd ? fetchUsScheduleOnly(w.symbol) : fetchSymbolRows(w.symbol, false))).catch(() => null);
      if (rows) items.push(...announcedDividends({ symbol: w.symbol, name: w.name, currency: usd ? 'USD' : 'KRW' }, rows, today, krCalendar));
    })
  );
  return { items, krCalendar };
}

export const KR_SYMBOL = /^[0-9][0-9A-Z]{5}$/;

/** 미국 관심종목 — 날짜만 필요하므로 ICE 일정 한 번만 부른다(주당 금액 조회는 뺀다). */
async function fetchUsScheduleOnly(symbol: string): Promise<ScheduleRow[]> {
  const today = kstToday();
  return overseasScheduleRows(await fetchKisOverseasIceRights(symbol, addDays(today, -30), addDays(today, 120)), []);
}

async function fetchSymbolRows(symbol: string, usd: boolean, lookbackDays?: number): Promise<ScheduleRow[]> {
  const today = kstToday();
  const rows = (usd ? await fetchUsRows([symbol], today, lookbackDays) : await fetchKrRows([symbol], today, lookbackDays))[symbol];
  if (!rows) throw new Error('배당 일정을 받지 못했습니다.'); // 실패를 캐시하지 않게
  return rows;
}

/**
 * 배당 변화 비교용 일정(dividendChange.ts) — 지난 900일. 연 배당은 기준일 뒤 넉 달쯤 지나 지급되기도 해서 저장본의 400일로는
 * 작년 기준일이 빠지고, 지급 횟수가 바뀌었는지 보려면 그 전해까지 필요하다. 통화와 종목코드가 어긋나거나(외화 세금 환급 등) 한국투자증권 키가 없으면 null, 조회에 실패하면 던진다.
 */
export async function getDividendHistoryRows(symbol: string, currency: 'KRW' | 'USD'): Promise<ScheduleRow[] | null> {
  if (!isKisConfigured() || KR_SYMBOL.test(symbol) !== (currency === 'KRW')) return null;
  return fetchSymbolRows(symbol, currency === 'USD', 900);
}
