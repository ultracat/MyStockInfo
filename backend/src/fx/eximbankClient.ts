import { withCache } from '@ultracat/korea-broker-api';
import { addDays, compactYmd, daysInMonth, kstToday, weekdayOf, fetchWithTimeout } from '@ultracat/korea-broker-api/util';
import { platform } from '../core/platform';
import { getCachedRate, setCachedRate } from './eximbankCache';

// 한국수출입은행 Open API(환율, data=AP01). 공공데이터포털 공지("도메인이
// 2025-06-25에 www.koreaexim.go.kr로 이전, 구 도메인은 2026-04-30 폐쇄 예정")를
// 보고 처음엔 신 도메인(www.koreaexim.go.kr)을 썼는데, **실측 결과 신 도메인은
// 쿼리 파라미터가 붙은 요청에 응답 자체를 안 주고(WAF/봇 차단 추정 — authkey만
// 붙여도 재현됨), 오히려 "폐쇄 예정"이라던 구 도메인(oapi.koreaexim.go.kr)이
// 실제 인증키로 정상 응답했다**(200 OK, 사용자 실제 발급 키로 확인,
// checked 2026-08-17) — 그래서 문서상 공지와 반대로 구 도메인을 쓴다. 응답
// 필드(result/cur_unit/ttb/tts/deal_bas_r/cur_nm 등)는 이 실제 응답과 공식 사용
// 예제(Java/Spring Boot, Python)를 교차 확인해 반영했다. 구 도메인이 나중에 진짜
// 폐쇄되면 이 URL도 www.koreaexim.go.kr로 다시 바꿔야 한다 — 그땐 이 파일의
// 타임아웃/재시도 로직이 그대로 안전망 역할을 한다.
const BASE_URL = 'https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON';

// 인증키는 사용자가 설정에서 입력한다(데스크톱 저장: fx/eximbankKey.ts) — Platform 비밀값으로 읽는다. 없으면 이 파일의 조회는 전부 즉시 null이다.
function getEximbankAuthKey(): Promise<string | null> {
  return platform().secrets.get('eximbank-key');
}

/** 캐시 키에 쓸 짧은 지문(SHA-256 앞 12자리 hex) — 키를 바꾸면 이전 키로 받은 "없음" 결과를 다시 쓰지 않게(원문은 남기지 않는다).
 *  node:crypto 대신 Web Crypto — 모바일 WebView에서도 같은 값이 나온다. */
export async function eximbankKeyFingerprint(authKey: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(authKey));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

export async function isEximbankConfigured(): Promise<boolean> {
  return (await getEximbankAuthKey()) !== null;
}

interface EximbankRateItem {
  result: number;
  cur_unit: string;
  cur_nm: string;
  ttb: string;
  tts: string;
  deal_bas_r: string;
  [key: string]: unknown;
}

// "1,320.1"처럼 천단위 콤마가 붙은 숫자 문자열을 파싱한다.
function parseKoreanNumber(s: unknown): number {
  const n = Number(String(s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

// 날짜는 전부 **한국 날짜**로 센다(kstDate.ts) — 수출입은행 고시일이 한국 날짜라, PC 시간대가 다르면 OS 지역 시간
// (getDate/getDay)으로는 "오늘"과 요일이 하루 어긋났다.
function daysAgoCompact(daysAgo: number): string {
  return compactYmd(addDays(kstToday(), -daysAgo));
}

// fetch엔 기본 타임아웃이 없다 — 위 BASE_URL 주석에 적은 대로 신 도메인이
// 응답 없이 계속 걸리는(hang) 걸 실제로 겪어봐서, 도메인을 구 도메인으로
// 바꾼 지금도 방어적으로 타임아웃을 건다(구 도메인이 정상 응답할 땐 0.1초
// 남짓이라 5초면 넉넉하다). 타임아웃이 없으면 "토스 실패 시 몇 초 안에 대체"
// 라는 이 기능의 목적이 최악의 경우 무한 대기로 무너진다 — 5초 × 아래 최대
// 6회 재시도로 총 대기 시간을 30초 안쪽으로 묶어둔다.
const REQUEST_TIMEOUT_MS = 5_000;

// 공용 헬퍼(brokers/src/util/fetchWithTimeout.ts — 본문까지 제한, 오류 메시지에 URL을 넣지 않아 쿼리의 인증키가 안 샌다)에
// 이 API만의 짧은 제한(5초)을 준다.
function fetchEximbank(url: string): Promise<Response> {
  return fetchWithTimeout(url, { timeoutMs: REQUEST_TIMEOUT_MS, label: '한국수출입은행' });
}

// 동시에 진행할 수 있는 실제 네트워크 요청 수 상한 — 월평균 환율은 달 하나에
// 평일 20여 개를 Promise.all로 쏘고, 라우트가 여러 달을 다시 Promise.all로
// 묶어서, 콜드 캐시에서 배당 이력이 긴 계정은 수백 건이 한꺼번에 나갔다. 앱에
// 사용자 발급 키라(fx/eximbankKey.ts) 일일 한도를 아끼려고 요청 폭주는 피하고 싶고, 개별 응답이
// 0.1~0.2초라 이 정도 상한이면 전체 소요 시간도 크게 안 늘어난다. 캐시 히트는
// 이 상한과 무관하게 즉시 반환된다(아래 fetchEximbankRateForDate).
const MAX_CONCURRENT_REQUESTS = 6;
let activeRequests = 0;
const waitQueue: (() => void)[] = [];

async function withRequestSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeRequests++;
  try {
    return await fn();
  } finally {
    activeRequests--;
    waitQueue.shift()?.();
  }
}

function isPastDate(searchdate: string): boolean {
  return searchdate < compactYmd(kstToday());
}

// 인증키가 없으면 즉시 null(예외 아님 — 미연동은 정상 상태). 그 외 실패
// 사유(주말/공휴일이라 그날 데이터가 없음, 타임아웃, 응답 형식 이상 등)는
// 세분화하지 않고 전부 null로 뭉뚱그린다 — 호출부(아래 두 함수) 각자가
// "그 날짜는 없다"는 사실만 알면 되고, 왜 없는지는 알 필요가 없어서다.
//
// **디스크 캐시(eximbankCache.ts)를 이 경계에서 확인/기록한다** — 이 인증키가
// 사용자 발급 키의 일일 호출 한도를 아끼려고, 한 번
// 확인한 날짜는 다시 API를 안 부르게 한다. 지나간 날짜의 결과(환율이든 "그날
// 데이터 없음"이든)는 캐시하지만, **오늘 날짜는 "데이터 없음"을 캐시하지
// 않는다** — 매매기준율이 보통 11시경에야 고시되므로, 그 전에 조회하면 아직
// null이 정상이고 그날 나중에 다시 물으면 값이 생겨야 한다(반면 한 번 값이
// 생기면 그 값은 그날 다시 안 바뀌므로 정상 캐시). 네트워크/타임아웃/응답
// 형식 오류는 일시적 문제일 수 있어 아예 캐시하지 않는다(다음 호출에 재시도).
async function fetchEximbankRateForDate(authKey: string, searchdate: string): Promise<number | null> {
  return (await fetchEximbankRateForDateDetailed(authKey, searchdate)).rate;
}

/** 위와 같고, 그 답이 **확정**인지(`settled`)도 준다 — 값이 있거나, 지난 날짜인데 그날 USD가 없다고 확인됨(휴일).
 *  네트워크·타임아웃·키 오류(result 2·3·4)·오늘 고시 전은 미확정 — 월평균이 이걸로 "일부만 받은 평균"을 가린다. */
async function fetchEximbankRateForDateDetailed(
  authKey: string,
  searchdate: string
): Promise<{ rate: number | null; settled: boolean }> {
  const cached = getCachedRate(searchdate);
  if (cached.hit && (cached.rate !== null || isPastDate(searchdate))) {
    return { rate: cached.rate, settled: true };
  }
  const unsettled = { rate: null, settled: false };

  let items: unknown;
  try {
    items = await withRequestSlot(async () => {
      const res = await fetchEximbank(
        `${BASE_URL}?authkey=${encodeURIComponent(authKey)}&searchdate=${searchdate}&data=AP01`
      );
      return res.ok ? res.json() : null;
    });
  } catch {
    return unsettled; // 타임아웃(AbortError) 포함
  }
  if (!Array.isArray(items)) return unsettled;

  // result 2(DATA 코드 오류)·3(인증키 오류)·4(일일 한도 마감)는 키/요청 문제지 "그날 환율 없음"이 아니다 —
  // 캐시하면 키를 고친 뒤에도 그 날짜가 영영 비어 보인다(사용자 입력 키라 잘못 넣는 일이 생긴다).
  if ((items as EximbankRateItem[]).some((i) => i.result !== 1)) return unsettled;
  const usd = (items as EximbankRateItem[]).find((i) => i.cur_unit === 'USD');
  if (!usd) {
    if (isPastDate(searchdate)) {
      setCachedRate(searchdate, null);
      return { rate: null, settled: true };
    }
    return unsettled;
  }

  const rate = parseKoreanNumber(usd.deal_bas_r);
  const result = Number.isFinite(rate) && rate > 0 ? rate : null;
  if (result !== null) setCachedRate(searchdate, result);
  return { rate: result, settled: result !== null };
}

/**
 * USD/KRW 매매기준율(`deal_bas_r`) 조회 — 매 영업일 11시경 갱신되는 일별
 * 환율이라 주말/공휴일엔 그날 데이터가 없다. `searchdate`를 오늘부터 최대
 * 5일 전까지 하루씩 거슬러 올라가며 USD 항목이 있는 첫 응답을 쓴다(5일이면
 * 주말 낀 연휴는 대부분 커버되고, 매 시도 최대 5초 타임아웃(위)과 곱해도
 * 최악의 경우 총 대기가 30초 안쪽이다). 인증키가 설정 안 돼 있으면 즉시 null.
 */
export async function fetchEximbankUsdKrwRate(): Promise<{ rate: number; asOf: string } | null> {
  const authKey = await getEximbankAuthKey();
  if (!authKey) return null;

  for (let daysAgo = 0; daysAgo <= 5; daysAgo++) {
    const searchdate = daysAgoCompact(daysAgo);

    const rate = await fetchEximbankRateForDate(authKey, searchdate);
    if (rate === null) continue;

    return { rate, asOf: `${searchdate.slice(0, 4)}-${searchdate.slice(4, 6)}-${searchdate.slice(6, 8)}` };
  }

  return null;
}

type MonthlyAvg = { rate: number; sampleCount: number } | null;

/** `complete`: 그 달 평일 전부의 답이 확정(값 또는 휴일 확인)됐는가 — 아니면 평균이 일부 날짜만으로 나온 것이다. */
async function computeEximbankMonthlyAvgUsdKrwRate(
  month: string,
  authKey: string
): Promise<{ result: MonthlyAvg; complete: boolean }> {
  const invalid = { result: null, complete: true }; // 형식이 틀린 달 — 다시 물어도 같다
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return invalid;
  const year = Number(m[1]);
  const monthNum = Number(m[2]);
  if (monthNum < 1 || monthNum > 12) return invalid;

  const today = kstToday();
  const lastDayOfMonth = daysInMonth(year, monthNum);
  const isCurrentMonth = today.slice(0, 7) === month;
  if (month > today.slice(0, 7)) return { result: null, complete: false }; // 아직 오지 않은 달
  const lastDay = isCurrentMonth ? Math.min(lastDayOfMonth, Number(today.slice(8, 10))) : lastDayOfMonth;

  const weekdaySearchdates: string[] = [];
  for (let day = 1; day <= lastDay; day++) {
    const ymd = `${month}-${String(day).padStart(2, '0')}`;
    const weekday = weekdayOf(ymd); // 0=일, 6=토
    if (weekday === 0 || weekday === 6) continue;
    weekdaySearchdates.push(compactYmd(ymd));
  }
  if (weekdaySearchdates.length === 0) return { result: null, complete: !isCurrentMonth };

  const answers = await Promise.all(weekdaySearchdates.map((d) => fetchEximbankRateForDateDetailed(authKey, d)));
  const complete = answers.every((a) => a.settled);
  const valid = answers.map((a) => a.rate).filter((r): r is number => r !== null);
  if (valid.length === 0) return { result: null, complete };

  return { result: { rate: valid.reduce((sum, r) => sum + r, 0) / valid.length, sampleCount: valid.length }, complete };
}

// 이미 끝난 달의 평균은 다시 안 바뀌니 길게(30일, 이 프로세스가 사는 동안은
// 사실상 영구) 캐싱한다. 아직 진행 중인 이번 달만 새 영업일이 마감될 때마다
// 평균이 계속 움직이므로 짧게(4시간, 토스 일봉 캐시(tossClient.ts의
// CANDLE_CACHE_TTL_MS)와 같은 근거) 캐싱한다.
const PAST_MONTH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CURRENT_MONTH_TTL_MS = 4 * 60 * 60 * 1000;
// 그 달 평일 중 답을 못 받은 날(네트워크·타임아웃·한도 마감·키 오류)이 있거나 결과가 null이면 10분만 — 예전엔 일부
// 날짜만으로 낸 평균(또는 null)도 30일 동안 그대로 썼다. 확정된 날짜는 디스크 캐시(eximbankCache.ts)에 있어 다시
// 계산해도 못 받은 날만 다시 부른다.
const INCOMPLETE_TTL_MS = 10 * 60 * 1000;

/**
 * 어느 한 달("YYYY-MM")의 영업일별 매매기준율 평균 — 배당금처럼 특정 날짜에
 * 귀속되는 달러 금액을 "오늘 환율"이 아니라 "그 달 평균 환율"로 환산하고
 * 싶을 때 쓴다(`Overview.tsx`/`Dividends.tsx`의 배당금 원화 환산이 이걸
 * 쓴다). 그 달의 평일(주말은 애초에 데이터가 없어 API를 아예 안 부름)마다
 * `fetchEximbankRateForDate`를 병렬로 호출해 값이 나온 날짜만 평균낸다 —
 * 공휴일은 그 날짜만 자연히 null로 빠지므로 별도 휴일 목록이 필요 없다.
 * 이번 달처럼 아직 안 끝난 달은 오늘까지만 센다. 값을 하나도 못 구했으면
 * (인증키 없음, 그 달 전체가 응답 실패 등) null.
 */
export async function fetchEximbankMonthlyAvgUsdKrwRate(
  month: string
): Promise<{ rate: number; sampleCount: number } | null> {
  const authKey = await getEximbankAuthKey();
  if (!authKey) return null; // 키 없음은 캐시하지 않는다 — 키를 넣는 즉시 다음 요청부터 받아진다
  const isCurrentMonth = month === kstToday().slice(0, 7);
  // 캐시 키에 인증키 지문을 넣는다 — 잘못된 키로 받은 null을 새 키에서 30일 동안 다시 쓰지 않게.
  const { result } = await withCache(
    `eximbank:monthly-avg:${await eximbankKeyFingerprint(authKey)}:${month}`,
    (v: { result: MonthlyAvg; complete: boolean }) =>
      v.result === null || !v.complete ? INCOMPLETE_TTL_MS : isCurrentMonth ? CURRENT_MONTH_TTL_MS : PAST_MONTH_TTL_MS,
    () => computeEximbankMonthlyAvgUsdKrwRate(month, authKey)
  );
  return result;
}

/** 고시가 없는 날(주말·연휴)에 거슬러 올라가는 최대 일수 — 추석·설에 대체공휴일이 붙은 연휴까지 덮는다. */
const ON_DATE_LOOKBACK_DAYS = 10;
const ON_DATE_GROUP = 6;

/**
 * 날짜마다 그날(고시가 없으면 그 직전 영업일)의 매매기준율 — 시간가중 수익률이 월말 평가와 매매일·배당일 금액을 원화로 바꿀 때 쓴다.
 * 월평균(달마다 평일 20여 회)보다 호출이 훨씬 적고, 날짜별 디스크 캐시를 같이 써서 지난 날짜는 한 번만 부른다.
 * 네트워크 오류·한도 마감처럼 **확인하지 못한** 날은 더 앞 날짜로 대신하지 않고 null(오늘만 예외 — 11시 고시 전이 정상이다).
 * 6개씩 묶어 부르고 한 묶음이 전부 실패하면 나머지는 부르지 않는다(한도 마감·끊김 때 수백 번 헛부르지 않게).
 */
export async function fetchEximbankUsdKrwRatesOnDates(
  dates: string[]
): Promise<Record<string, { rate: number; asOf: string } | null>> {
  const out: Record<string, { rate: number; asOf: string } | null> = Object.fromEntries(dates.map((d) => [d, null]));
  const authKey = await getEximbankAuthKey();
  if (!authKey) return out;
  const today = kstToday();

  const one = async (date: string): Promise<'ok' | 'none' | 'failed'> => {
    for (let back = 0; back <= ON_DATE_LOOKBACK_DAYS; back++) {
      const day = addDays(date, -back);
      const weekday = weekdayOf(day);
      if (weekday === 0 || weekday === 6) continue;
      const { rate, settled } = await fetchEximbankRateForDateDetailed(authKey, compactYmd(day));
      if (rate !== null) {
        out[date] = { rate, asOf: day };
        return 'ok';
      }
      if (!settled && day !== today) return 'failed';
    }
    return 'none';
  };

  const valid = dates.filter((d) => d <= today);
  for (let i = 0; i < valid.length; i += ON_DATE_GROUP) {
    const results = await Promise.all(valid.slice(i, i + ON_DATE_GROUP).map(one));
    if (results.every((r) => r === 'failed')) break;
  }
  return out;
}

export type EximbankKeyCheck = 'ok' | 'invalid' | 'limit' | 'unreachable';

/**
 * 설정 화면에서 저장하기 전에 키가 맞는지 확인한다 — 최근 평일부터 거슬러 올라가며 한 번 조회해 본다(오늘은 11시
 * 고시 전이면 비어 있어 어제부터). 응답 코드: 1 성공, 3 인증키 오류, 4 일일 한도 마감. 캐시를 거치지 않는다.
 */
export async function checkEximbankAuthKey(authKey: string): Promise<EximbankKeyCheck> {
  for (let daysAgo = 1; daysAgo <= 7; daysAgo++) {
    const searchdate = daysAgoCompact(daysAgo);
    const weekday = weekdayOf(searchdate);
    if (weekday === 0 || weekday === 6) continue;
    let items: unknown;
    try {
      const res = await fetchEximbank(`${BASE_URL}?authkey=${encodeURIComponent(authKey)}&searchdate=${searchdate}&data=AP01`);
      if (!res.ok) return 'unreachable';
      items = await res.json();
    } catch {
      return 'unreachable';
    }
    if (!Array.isArray(items) || items.length === 0) continue; // 공휴일 등 — 하루 더 앞으로
    const results = (items as EximbankRateItem[]).map((i) => i.result);
    if (results.includes(3)) return 'invalid';
    if (results.includes(4)) return 'limit';
    if (results.includes(1)) return 'ok';
    return 'invalid';
  }
  return 'unreachable';
}
