import { cadenceOf, parseKsdDate, type ScheduleRow } from './upcomingDividends';

// 배당 변화 — 새로 들어온 배당의 **주당 금액**이 예전보다 크게 달라졌는지(순수 계산, 알림은 alerts.ts).
// 배당 기록에는 세후 금액만 있고 기준일 수량이 없어 주당 금액을 되짚으면 틀리기 쉽다 → 발표된 일정(국내 예탁원·미국 권리)의 주당 금액을 쓴다.
// 비교 대상:
// - 분기·반기·연 배당: 작년 같은 때(기준일 1년 전 ±45일 — 분기 간격의 절반), 없으면 직전 배당.
//   직전과는 **간격이 그동안의 주기와 맞을 때만** 비교한다 — 연 1회 주던 회사가 중간배당을 시작하면 회당 금액이 작아 "줄었다"로 보인다.
//   같은 이유로 작년과 비교할 때도 지급이 잦아졌는데 회당 금액이 줄었거나, 뜸해졌는데 늘었으면 알리지 않는다. 횟수가 아니라 **간격**으로 본다
//   — 횟수로 세면 특별배당 한 번이 주기 변화로 보여 진짜 삭감·증액이 묻힌다.
//   분기마다 금액이 다른 국내 종목(기말만 많음)을 직전과 비교하면 해마다 같은 변화를 알린다.
// - 매주·매달 분배: 최근 6회의 중간값과 비교하고, 그 6회의 **범위를 벗어날 때만**. 커버드콜 ETF처럼 늘 오르내리는 분배금은 조용하다.

/** 이만큼(20%) 이상 달라져야 알린다 — 해마다 조금씩 올리는 보통의 증액(한 자릿수~10%대)은 빼고, 삭감이나 정책이 바뀐 수준만 남긴다. */
export const DIVIDEND_CHANGE_THRESHOLD = 0.2;
const RECENT = 6;
/** 기준일 간격이 이 배수 이상 달라지면 지급 주기가 바뀐 것으로 본다. */
const CADENCE_SHIFT = 1.8;

export interface DividendChange {
  recordDate: string;
  current: number;
  base: number;
  /** 변화율(0.25 = 25% 늘어남). */
  rate: number;
  basis: 'lastYear' | 'previous' | 'recent';
}

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** `rows`(한 종목의 일정)에서 `paidDate`에 들어온 배당을 찾아 비교한다. 비교할 게 없거나 변화가 작으면 null,
 *  짝이 되는 일정이 없거나 아직 금액이 미정이면 'unmatched'(나중에 올라올 수 있다). */
export function findDividendChange(rows: ScheduleRow[], paidDate: string): DividendChange | 'unmatched' | null {
  const byRecord = new Map<string, { recordDate: string; payDate: string | null; perShare: number }>();
  for (const r of rows) {
    const recordDate = parseKsdDate(r.record_date);
    const perShare = Number(r.per_sto_divi_amt);
    if (!recordDate || !(perShare >= 0) || !Number.isFinite(perShare)) continue;
    const prev = byRecord.get(recordDate);
    if (!prev || (perShare > 0 && (!prev.perShare || (!prev.payDate && r.divi_pay_dt)))) byRecord.set(recordDate, { recordDate, payDate: parseKsdDate(r.divi_pay_dt), perShare });
  }
  const events = [...byRecord.values()].sort((a, b) => (a.recordDate < b.recordDate ? -1 : 1));

  // 입금은 지급일 당일이나 며칠 뒤(해외 배당·휴일)다 — 지급일을 모르는 일정과는 짝짓지 않는다.
  let cur: (typeof events)[number] | null = null;
  let best = Infinity;
  for (const e of events) {
    if (!e.payDate) continue;
    const late = days(e.payDate, paidDate);
    if (late < -1 || late > 7 || Math.abs(late) >= best) continue;
    best = Math.abs(late);
    cur = e;
  }
  if (!cur || !cur.perShare) return 'unmatched';
  const target = cur;
  const before = events.filter((e) => e.recordDate < target.recordDate && e.perShare > 0);
  if (before.length === 0) return null;
  const previous = before[before.length - 1];
  const gap = cadenceOf(days(previous.recordDate, target.recordDate));

  const recentAll = [...before, target].slice(-13);
  const cadence = cadenceOf(median(recentAll.slice(1).map((e, i) => days(recentAll[i].recordDate, e.recordDate))));
  let base: number;
  let basis: DividendChange['basis'];
  if (cadence === 'weekly' || cadence === 1) {
    const recent = before.slice(-RECENT).map((e) => e.perShare);
    if (recent.length < 3 || gap !== cadence) return null; // 간격이 바뀐 첫 회(매달 → 매주)는 회당 금액이 다른 게 당연하다
    if (target.perShare >= Math.min(...recent) && target.perShare <= Math.max(...recent)) return null;
    base = median(recent);
    basis = 'recent';
  } else {
    const off = (e: { recordDate: string }) => Math.abs(days(e.recordDate, target.recordDate) - 365);
    const lastYear = before.filter((e) => off(e) <= 45).sort((a, b) => off(a) - off(b))[0];
    if (lastYear) {
      const offBefore = (e: { recordDate: string }) => Math.abs(days(e.recordDate, lastYear.recordDate) - 365);
      const yearBefore = before.filter((e) => offBefore(e) <= 45).sort((a, b) => offBefore(a) - offBefore(b))[0];
      if (yearBefore) {
        const gaps = (from: string, to: string) => {
          const dates = [...before, target].map((e) => e.recordDate).filter((d) => d >= from && d <= to);
          return dates.slice(1).map((d, i) => days(dates[i], d));
        };
        const was = gaps(yearBefore.recordDate, lastYear.recordDate);
        const now = gaps(lastYear.recordDate, target.recordDate);
        // 주기가 바뀌면 간격이 두 배쯤 달라진다. 뜸해진 첫해엔 예전 간격이 더 많아 중간값에 안 잡히므로 가장 긴 간격으로 본다(특별배당은 간격을 늘리지 않는다)
        const moreOften = median(was) >= CADENCE_SHIFT * median(now);
        const lessOften = Math.max(...now) >= CADENCE_SHIFT * Math.max(...was);
        if ((moreOften && target.perShare < lastYear.perShare) || (lessOften && target.perShare > lastYear.perShare)) return null;
      }
      base = lastYear.perShare;
      basis = 'lastYear';
    } else {
      const usual = before.length >= 2 ? cadenceOf(median(before.slice(1).map((e, i) => days(before[i].recordDate, e.recordDate)))) : null;
      if (usual === null || gap !== usual) return null;
      base = previous.perShare;
      basis = 'previous';
    }
  }
  const rate = target.perShare / base - 1;
  // 부동소수 오차로 정확히 20%가 빠지지 않게
  if (Math.abs(rate) < DIVIDEND_CHANGE_THRESHOLD - 1e-9) return null;
  return { recordDate: target.recordDate, current: target.perShare, base, rate, basis };
}
