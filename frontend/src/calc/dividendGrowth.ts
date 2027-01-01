// 배당 성장(배당금 화면) — 순수 함수, 테스트 frontend/test/dividendGrowth.test.ts.
// 한 해 = 기준일이 그 해(1~12월)에 든 배당. 지급일은 원본에 빠진 것이 많아 쓰지 않는다. 금액은 세전, 그 종목의 통화 그대로.
// 두 해를 그대로 비교할 수 있을 때만 증감률을 낸다 — 아니면 이유(`GrowthIssue`)를 돌려주고, "줄었다"고 하지 않는다.
import type { DividendHistoryEvent, DividendHistoryResult, DividendRecord, StockDividendHistory, UpcomingDividend } from '../types';

export type GrowthIssue =
  | 'none' // 그 해 배당 기록이 없다(안 준 것인지 자료가 없는 것인지 모른다)
  | 'pending' // 금액 미정
  | 'unknown' // 기준일이 오래 지났는데도 금액이 없다(배당을 안 준 것인지 모른다)
  | 'conflict' // 같은 기준일에 다른 금액
  | 'split' // 분할·병합·무상증자
  | 'count' // 지급 횟수가 다르다(주기 변경, 연말연시로 밀린 지급, 자료 일부)
  | 'moved' // 횟수는 같지만 기준일이 다른 때로 옮겨졌다(결산배당 기준일이 이듬해로 넘어간 해 등)
  | 'special' // 특별배당 또는 한 해에만 한 번 크게 준 배당
  | 'jump' // 회당 금액이 1.5배 넘게 바뀌어 그 뒤(또는 앞)로 이어짐
  | 'short'; // 끝난 해가 하나뿐이거나 없다

export const GROWTH_ISSUE_TEXT: Record<GrowthIssue, string> = {
  none: '배당 기록 없는 해',
  pending: '금액 미정',
  unknown: '금액 확인 안 됨',
  conflict: '금액이 둘 이상',
  split: '분할·무상증자',
  count: '지급 횟수 다름',
  moved: '기준일 이동',
  special: '특별배당 가능성',
  jump: '회당 금액 급변',
  short: '비교할 해 부족',
};

export interface DividendYear {
  year: number;
  /** 주당 배당 합 — 금액을 다 알 때만. */
  total: number | null;
  /** 금액을 아는 지급만 더한 값 — 끝나지 않은 올해를 보일 때만 쓴다(비교에는 `total`). */
  knownSum: number;
  /** 금액을 아는 지급 횟수. */
  count: number;
  pending: number;
  issue: 'none' | 'pending' | 'unknown' | 'conflict' | null;
  /** 앞 해와의 비교(첫 해는 null). */
  change: YearChange | null;
}

/** `perPayment`면 매주 분배의 횟수가 달라(52·53번) 한 번 평균 × 52로 비교했다. */
export type YearChange = { rate: number; issue: null; perPayment?: true } | { rate: null; issue: GrowthIssue };

export interface StockDividendGrowth {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  /** 끝난 해(오래된 순, 첫 배당이 있는 해부터 지난해까지). */
  years: DividendYear[];
  /** 증감률의 기준 해 — 지난해. 지난해 금액이 미정이면 그 앞 해. 끝난 해의 배당이 없으면 null. */
  baseYear: number | null;
  yoy: YearChange;
  /** 기준 해의 주당 배당이 그 앞 해보다 적다. */
  lower: boolean;
  /** 연평균(복리) — 그 사이 모든 해를 비교할 수 있을 때만. */
  avg3: number | null;
  avg5: number | null;
  /** 이어서 비교할 수 있는 가장 긴 기간(2년 이상). */
  avgLongest: { years: number; rate: number } | null;
  /** 줄지 않고 이어진 해 수. `atLeast`면 그 앞은 비교할 수 없어 더 길 수 있다. 비교할 수 없으면 null. */
  noCut: { years: number; atLeast: boolean } | null;
  /** 올해 지금까지 — 끝나지 않은 해라 비교하지 않는다. */
  current: DividendYear;
}

const EPS = 1e-6; // 소수 합의 오차를 증감으로 보지 않게
/** 회당 금액이 이 배수 이상 바뀌면 분할과 구별할 수 없다(3:2 분할까지). */
const JUMP = 1.5;
/** 한 차례의 증감이 그해 다른 차례들의 중간값과 이만큼 다르면 특별배당으로 의심한다. */
const ONE_OFF = 1.75;
/** 1.5배 넘게 바뀐 차례에서 해의 시작이나 끝까지 이만큼은 같은 쪽으로 바뀌어 있어야 분할 모양이다. */
const JUMP_TAIL = 1.25;
/** 한 번의 지급이 그 해 둘째로 큰 지급의 이 배수 이상이면 튄 지급. */
const SPIKE = 2;
/** 튄 정도가 두 해 사이에 이 배수 이상 달라져야 "한 해에만 크게 준 배당"이다 — 기말이 중간의 2배 안팎인 종목은 해마다 그 모양이다. */
const SPIKE_CHANGE = 1.5;
/** 기준일이 이보다 많이(일, 연도 무시) 옮겨졌으면 같은 차례의 배당이 아니다. */
const MOVED_DAYS = 45;
/** 한 해에 이만큼 이상 주면 매주 분배 — 달력 때문에 52번과 53번이 갈린다. */
const WEEKLY = 50;
/** 국내 결산배당도 이듬해 봄이면 정해진다 — 기준일이 이보다 오래 지났는데 금액이 없으면 미정이 아니라 모르는 것. */
const PENDING_DAYS = 200;

const yearOf = (e: { recordDate: string }) => Number(e.recordDate.slice(0, 4));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function summarize(events: DividendHistoryEvent[], year: number, today: string): DividendYear {
  const known = events.flatMap((e) => (e.perShare === null ? [] : [e.perShare]));
  const pending = events.length - known.length;
  const issue = !events.length ? 'none' : events.some((e) => e.conflict) ? 'conflict' : events.some((e) => e.perShare === null && daysBetween(e.recordDate, today) > PENDING_DAYS) ? 'unknown' : pending ? 'pending' : null;
  const knownSum = known.reduce((s, v) => s + v, 0);
  return { year, total: issue ? null : knownSum, knownSum, count: known.length, pending, issue, change: null };
}

/** 가장 큰 지급이 둘째로 큰 지급의 몇 배인가. */
function peak(amounts: number[]): number {
  if (amounts.length < 2) return 1;
  const [first, second] = [...amounts].sort((a, b) => b - a);
  return first / second;
}

/** 한 해에만 한 번 크게 준 모양인가. */
function spikeChanged(a: number[], b: number[]): boolean {
  const [low, high] = [peak(a), peak(b)].sort((x, y) => x - y);
  // 두 해 다 튀는 종목(기말이 훨씬 많음)은 그 정도가 원래 오르내린다 — 두 배로 달라졌을 때만
  const need = low >= SPIKE * (1 - EPS) ? SPIKE : SPIKE_CHANGE;
  return high >= SPIKE * (1 - EPS) && high / low >= need * (1 - EPS);
}

/** 같은 차례의 배당이 해가 바뀌며 다른 때로 옮겨졌는가 — 횟수가 같아도 결산배당 하나가 빠지고 중간배당이 생긴 해가 있다. 매달·매주는 처음과 끝만. */
function datesMoved(ea: DividendHistoryEvent[], eb: DividendHistoryEvent[]): boolean {
  const dayOfYear = (e: DividendHistoryEvent) => daysBetween(`${e.recordDate.slice(0, 4)}-01-01`, e.recordDate);
  const far = (a: DividendHistoryEvent, b: DividendHistoryEvent) => Math.abs(dayOfYear(a) - dayOfYear(b)) > MOVED_DAYS;
  if (ea.length >= 12) return far(ea[0], eb[0]) || far(ea[ea.length - 1], eb[eb.length - 1]);
  return ea.some((e, i) => far(e, eb[i]));
}

/** 회당 금액이 분할처럼 바뀌었는가 — 1.5배 넘게 바뀐 차례부터 해의 끝까지(또는 시작부터 그 차례까지) 같은 쪽으로 이어진다. 가운데 한 번만 다른 것은 아니다. */
function levelShifted(a: number[], b: number[]): boolean {
  const la = levels(a);
  const ratios = levels(b).map((v, i) => v / la[i]);
  return [ratios, ratios.map((r) => 1 / r)].some((up) =>
    up.some((r, i) => {
      if (r < JUMP * (1 - EPS)) return false;
      const holds = (part: number[]) => part.every((x) => x >= JUMP_TAIL);
      return holds(up.slice(i)) || holds(up.slice(0, i + 1));
    })
  );
}

/** 3~6번 주는 종목에서 한 차례만 나머지와 크게 다르게 바뀌었는가 — 기말배당이 원래 많으면 중간에 낀 특별배당이 `spikeChanged`에 걸리지 않는다(국내 이력에는 특별배당 표시가 없다). */
function oneOffPayment(a: number[], b: number[]): boolean {
  if (a.length < 3 || a.length > 6) return false;
  const ratios = b.map((v, i) => v / a[i]);
  const mid = median(ratios);
  return ratios.some((r) => Math.max(r / mid, mid / r) >= ONE_OFF);
}

/** 비교에 쓰는 한 해의 값 — 매주 분배는 한 번 평균 × 52(횟수가 52·53번으로 갈려도 같은 자로 잰다). */
const comparable = (y: DividendYear) => (y.count >= WEEKLY ? (y.total! / y.count) * 52 : y.total!);

/** 한 해의 지급을 차례대로 최대 4묶음으로 — 매달·매주 분배는 묶음의 중간값으로 견줘 한두 번의 출렁임을 거른다. */
function levels(amounts: number[]): number[] {
  const k = Math.min(4, amounts.length);
  return Array.from({ length: k }, (_, i) => median(amounts.slice(Math.floor((i * amounts.length) / k), Math.floor(((i + 1) * amounts.length) / k))));
}

/** 이어진 두 해(`a` → `b`)의 비교. */
function compareYears(a: DividendYear, b: DividendYear, ea: DividendHistoryEvent[], eb: DividendHistoryEvent[], splits: string[]): YearChange {
  const no = (issue: GrowthIssue): YearChange => ({ rate: null, issue });
  if (a.issue || b.issue || a.total === null || b.total === null) return no(b.issue ?? a.issue ?? 'none');
  if (splits.some((d) => d > ea[0].recordDate && d <= eb[eb.length - 1].recordDate)) return no('split');
  if ([...ea, ...eb].some((e) => e.special)) return no('special');
  const weekly = Math.min(a.count, b.count) >= WEEKLY && Math.abs(a.count - b.count) <= 1;
  if (a.count !== b.count && !weekly) return no('count');
  if (datesMoved(ea, eb)) return no('moved');
  const pa = ea.map((e) => e.perShare!);
  const pb = eb.map((e) => e.perShare!);
  if (spikeChanged(pa, pb)) return no('special');
  if (levelShifted(pa, pb)) return no('jump');
  if (oneOffPayment(pa, pb)) return no('special');
  return { rate: comparable(b) / comparable(a) - 1, issue: null, ...(a.count !== b.count ? { perPayment: true as const } : {}) };
}

/** 한 종목. `today`(YYYY-MM-DD) 뒤의 기준일은 세지 않는다. */
export function stockDividendGrowth(h: StockDividendHistory, today: string): StockDividendGrowth {
  const thisYear = Number(today.slice(0, 4));
  const events = h.events.filter((e) => e.recordDate <= today).sort((a, b) => (a.recordDate < b.recordDate ? -1 : 1));
  const inYear = (y: number) => events.filter((e) => yearOf(e) === y);
  const years: DividendYear[] = [];
  for (let y = events.length ? yearOf(events[0]) : thisYear; y < thisYear; y++) years.push(summarize(inYear(y), y, today));
  for (let i = 1; i < years.length; i++) {
    years[i].change = compareYears(years[i - 1], years[i], inYear(years[i - 1].year), inYear(years[i].year), h.splits);
  }

  // 지난해 금액이 아직 미정이면(국내 결산배당은 이듬해 봄에 정해진다) 다 정해진 앞 해를 기준으로 — 화면이 연도를 같이 적는다. 기준일이 오래 지난
  // `unknown`은 그러지 않는다 — 배당을 안 준 해를 앞 해의 증감률로 가리게 된다
  let base = years.length - 1;
  if (base > 0 && years[base].issue === 'pending') base--;
  const yoy: YearChange = years[base]?.change ?? { rate: null, issue: years[base]?.issue ?? 'short' };

  let run = 0;
  while (base - run > 0 && years[base - run].change?.issue === null) run++;
  const avg = (n: number) => (n <= run ? Math.pow(comparable(years[base]) / comparable(years[base - n]), 1 / n) - 1 : null);
  let kept = 0;
  while (kept < run && years[base - kept].change!.rate! >= -EPS) kept++;

  return {
    symbol: h.symbol,
    name: h.name,
    currency: h.currency,
    years,
    baseYear: base >= 0 ? years[base].year : null,
    yoy,
    lower: yoy.rate !== null && yoy.rate < -EPS,
    avg3: avg(3),
    avg5: avg(5),
    avgLongest: run >= 2 ? { years: run, rate: avg(run)! } : null,
    noCut: run > 0 ? { years: kept, atLeast: kept === run } : null,
    current: summarize(inYear(thisYear), thisYear, today),
  };
}

export const stockKey = (s: { currency: string; symbol: string }) => `${s.currency}:${s.symbol}`;

/** 종목별 앞으로 받을 배당(세전, 원) — 다가오는 배당 12개월치. 환율이 없으면 null. */
export function expectedByStock(items: UpcomingDividend[], rateFor: (month: string) => number | null, today: string): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const i of items) {
    const key = stockKey(i);
    const rate = i.currency === 'USD' ? rateFor((i.payDate ?? i.recordDate ?? today).slice(0, 7)) : 1;
    const prev = out.has(key) ? out.get(key)! : 0;
    out.set(key, rate && prev !== null ? prev + i.grossAmount * rate : null);
  }
  return out;
}

export type ExcludeReason = GrowthIssue | 'lastYearPending' | 'noExpected' | 'noFx' | 'failed' | 'unsupported' | 'noSource';

export const EXCLUDE_TEXT: Record<ExcludeReason, string> = {
  ...GROWTH_ISSUE_TEXT,
  none: '지난해나 그 앞 해 배당 기록 없음',
  short: '끝난 해가 하나뿐이거나 없음',
  lastYearPending: '지난해 금액 미정',
  noExpected: '앞으로 12개월 예상 배당 없음',
  noFx: '환율 미적용',
  failed: '이력을 받지 못함',
  unsupported: '이력을 조회할 수 없는 종목코드',
  noSource: '배당은 받았지만 주당 이력이 없음',
};

/**
 * 보유 종목을 나눈다 — 이력이 있는 종목은 `rows`, 배당은 받는데 이력이 없는 종목은 이유와 함께 `others`, 이력도 최근 12개월에 받은 기록도 없는
 * 종목(배당을 주지 않는 종목)은 수만 `nonPayers`.
 */
export function dividendGrowthRows(
  result: DividendHistoryResult,
  records: DividendRecord[],
  today: string
): { rows: StockDividendGrowth[]; others: Array<{ name: string; reason: ExcludeReason }>; nonPayers: number } {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const received = new Set(records.filter((r) => r.paidDate > yearAgo).map(stockKey));
  const rows: StockDividendGrowth[] = [];
  const others: Array<{ name: string; reason: ExcludeReason }> = [];
  let nonPayers = 0;
  for (const h of result.stocks) {
    if (h.events.some((e) => e.recordDate <= today)) rows.push(stockDividendGrowth(h, today));
    else if (received.has(stockKey(h))) others.push({ name: h.name, reason: 'noSource' });
    else nonPayers++;
  }
  for (const s of result.failed) others.push({ name: s.name, reason: 'failed' });
  for (const s of result.unsupported) {
    if (received.has(stockKey(s))) others.push({ name: s.name, reason: 'unsupported' });
    else nonPayers++;
  }
  return { rows, others, nonPayers };
}

export interface PortfolioDividendGrowth {
  /** 비교한 해(지난해). */
  year: number;
  /** 지금 보유 비중(예상 배당)으로 본 배당 합계의 전년 대비 증감률 — 넣은 종목이 없으면 null. */
  rate: number | null;
  included: number;
  excluded: Array<{ reason: ExcludeReason; names: string[] }>;
}

/**
 * 전체 한 줄 — 지금 수량으로 두 해를 다 갖고 있었다면 배당 합계가 몇 % 달라졌나. 예상 배당(세전)은 오른(내린) 뒤의 금액이므로 종목마다 (1 + 증감률)로
 * 나눠 앞 해 금액으로 되돌린 뒤 합계끼리 견준다(증감률을 예상 배당으로 그냥 평균하면 많이 오른 종목이 부풀어 부호까지 바뀔 수 있다). `others`는 표에 없는 종목(받지 못함 등).
 */
export function portfolioDividendGrowth(
  rows: StockDividendGrowth[],
  expected: Map<string, number | null>,
  others: Array<{ name: string; reason: ExcludeReason }>,
  today: string
): PortfolioDividendGrowth {
  const year = Number(today.slice(0, 4)) - 1;
  const names = new Map<ExcludeReason, string[]>();
  const skip = (reason: ExcludeReason, name: string) => names.set(reason, [...(names.get(reason) ?? []), name]);
  let weight = 0;
  let before = 0;
  let included = 0;
  for (const r of rows) {
    const w = expected.get(stockKey(r));
    if (r.baseYear !== null && r.baseYear !== year) skip('lastYearPending', r.name);
    else if (r.yoy.rate === null) skip(r.yoy.issue, r.name);
    else if (w === null) skip('noFx', r.name);
    else if (!w) skip('noExpected', r.name);
    else {
      weight += w;
      before += w / (1 + r.yoy.rate);
      included++;
    }
  }
  for (const o of others) skip(o.reason, o.name);
  return { year, rate: weight > 0 ? weight / before - 1 : null, included, excluded: [...names].map(([reason, list]) => ({ reason, names: list })) };
}
