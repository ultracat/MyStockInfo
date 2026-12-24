// Shared Intl formatters. `Intl.NumberFormat` construction does locale-data
// lookup and isn't free — these must stay module-level singletons, never
// instantiated inside a render body or a function called per table row
// (found doing exactly that in HoldingsTable.tsx/Dashboard.tsx, up to a few
// hundred redundant constructions per render on a full portfolio).

// ---- 금액 가리기(2026-12-24) -------------------------------------------------------------------------------------------
// 켜면 **내 돈을 드러내는 숫자**(금액·손익·배당·합계·차트 축/말풍선 금액·수량)를 "•••••"로 바꾼다. 비율·비중·종목명은 그대로.
// 수량도 가린다 — 수량 × 공개 시세 = 평가금액이라 수량만 보여도 금액이 드러난다.
//
// 규칙: 아래 `krw`·`usdFmt`·`qtyFmt` 같은 **기본 포맷터가 가려지는 쪽**이다(새 화면이 그냥 쓰면 안전). 내 돈과 무관한 공개 값
// (시세·환율·시가총액·거래량)과 입력칸에 넣을 글자만 `plain.*`·`formatPriceIn`을 골라 쓴다 — `plain`을 쓸 수 있는 파일은
// `frontend/test/hideAmounts.test.ts`의 목록에 있어야 한다(없으면 테스트가 막는다). `toFixed` 등으로 직접 만든 금액 글자는 `maskAmount()`로 감싼다.
// 상태는 모듈 변수 하나 — 켜고 끄는 쪽(`hideAmounts.ts`)이 화면을 통째로 다시 만든다(useMemo에 든 글자까지 바뀌도록).
// CSV·Google Sheets 내보내기는 포맷터를 거치지 않으므로 가려지지 않는다.

/** 가린 자리에 보이는 글자. 단위("원"·"주")와 부호는 부르는 쪽이 붙인 그대로 남는다("+•••••원"). */
export const AMOUNT_MASK = '•••••';

let hidingAmounts = false;
const hideListeners = new Set<() => void>();

export function isHidingAmounts(): boolean {
  return hidingAmounts;
}

export function setHideAmounts(hide: boolean): void {
  if (hidingAmounts === hide) return;
  hidingAmounts = hide;
  for (const fn of [...hideListeners]) fn();
}

export function subscribeHideAmounts(fn: () => void): () => void {
  hideListeners.add(fn);
  return () => {
    hideListeners.delete(fn);
  };
}

/** 직접 만든 금액·수량 글자(`toFixed` 등)를 가린다 — 가리기가 꺼져 있으면 그대로. */
export function maskAmount(text: string): string {
  return hidingAmounts ? AMOUNT_MASK : text;
}

/** `format`만 있는 포맷터 — 메서드를 떼어 넘겨도(`formatCompact={krwCompact.format}`) 동작한다. */
export interface NumberFormatter {
  format: (value: number) => string;
}

function masked(fmt: Intl.NumberFormat): NumberFormatter {
  return { format: (value) => (hidingAmounts ? AMOUNT_MASK : fmt.format(value)) };
}

const krwIntl = new Intl.NumberFormat('ko-KR');
const krw2dpIntl = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const krwCompactIntl = new Intl.NumberFormat('ko-KR', {
  notation: 'compact',
  compactDisplay: 'short',
  maximumFractionDigits: 1,
});
const usdIntl = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usd4dpIntl = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const usdCompactIntl = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const qtyIntl = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });

/**
 * 가리지 않는 포맷터 — **내 돈과 무관한 공개 값**(시세·환율·시가총액·거래량)과 입력칸 글자에만 쓴다.
 * 쓰는 파일은 `frontend/test/hideAmounts.test.ts`의 허용 목록에 넣는다.
 */
export const plain = {
  krw: krwIntl,
  krw2dp: krw2dpIntl,
  krwCompact: krwCompactIntl,
  usd: usdIntl,
  usd4dp: usd4dpIntl,
  usdCompact: usdCompactIntl,
  qty: qtyIntl,
} as const;

export const krw = masked(krwIntl);

/** Matches HoldingsTable's original per-unit price/amount precision. */
export const krw2dp = masked(krw2dpIntl);

export const krwCompact = masked(krwCompactIntl);

export const usdFmt = masked(usdIntl);

/** 주당 배당처럼 센트 아래 자릿수가 있는 달러 값(예: $0.2715). */
export const usd4dp = masked(usd4dpIntl);

export const usdCompact = masked(usdCompactIntl);

/** 수량 — 소수 수량(해외 소수점 매매)은 6자리까지, 천 단위 쉼표. 금액 가리기 때는 수량도 가린다. */
export const qtyFmt = masked(qtyIntl);

/** 공개 시세(현재가·종가) — 금액 가리기와 무관하게 항상 보인다. 모양은 `formatMoneyIn`과 같다. */
export function formatPriceIn(value: number, currency: string | null): string {
  if (currency === 'USD') return usdIntl.format(value);
  if (currency && currency !== 'KRW') return `${krw2dpIntl.format(value)} ${currency}`;
  return `${krw2dpIntl.format(value)}원`;
}

/** 포지션 통화 그대로의 금액 — 원화는 "1,234.5원", 달러는 "$58.00"(예전엔 "58 USD"로 화면마다 달랐다, 2026-11-18). */
export function formatMoneyIn(value: number, currency: string | null): string {
  if (currency === 'USD') return usdFmt.format(value);
  if (currency && currency !== 'KRW') return `${krw2dp.format(value)} ${currency}`;
  return `${krw2dp.format(value)}원`;
}

export function formatKrw(value: number) {
  return `${krw.format(Math.round(value))}원`;
}

/** "1,234원" — 원 단위 반올림(여러 화면이 각자 복사해 두던 것을 모음, 2026-11-17). */
export function formatKrwValue(v: number): string {
  return `${krw.format(Math.round(v))}원`;
}

/** "+1,234원" / "-1,234원" — 손익 표시용. */
export function formatSignedKrw(v: number): string {
  return `${v >= 0 ? '+' : ''}${krw.format(Math.round(v))}원`;
}

/** 기준 금액 대비 비율 — "+12.34%"(`signed`면 양수에 +). 기준이 0 이하이면 null(비율 없음). */
export function ratioOf(amount: number, base: number): number | null {
  return base > 0 ? amount / base : null;
}
export function formatRatePct(rate: number | null, signed = true): string {
  if (rate === null || !Number.isFinite(rate)) return '-';
  return `${signed && rate >= 0 ? '+' : ''}${(rate * 100).toFixed(2)}%`;
}

/** 배당내역 팝업의 종목별 행 meta — 지금 보유 중이 아닌 종목(전량 매도 등)은 수량 정보가 없어 배당 건수만 보여준다. */
export function formatDividendMeta(count: number, quantity: number | undefined): string {
  return quantity ? `배당 ${count}건 · 보유 ${maskAmount(String(quantity))}주` : `배당 ${count}건`;
}

/** 이 PC 시간대 기준 YYYY-MM-DD — `toISOString().slice(0, 10)`은 UTC라 한국 오전 9시 전엔 하루 전 날짜가 된다(ESLint가 막는다). */
export function formatLocalDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** ISO 시각 → 이 PC 시간대의 "YYYY-MM-DD HH:mm". */
export function formatLocalDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${formatLocalDate(d)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const monthDayTimeFmt = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** ISO 시각 → 이 기기 시간대의 "12월 22일 오후 3:05". 읽을 수 없는 값은 null. */
export function formatMonthDayTime(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : monthDayTimeFmt.format(d);
}

/** "PC 기준" 표시가 오래됐다고 알리는 나이 — 7일. */
export const PC_BASIS_STALE_MS = 7 * 24 * 60 * 60_000;

/**
 * 휴대폰이 시트에서 받은 PC 값(대체 보유·환율)의 표시 — "PC 기준 · 12월 22일 오후 3:05 조회", 7일보다 오래되면 " (오래됨)".
 * `at`(ISO)은 `kind`가 'fetched'면 PC가 그 보유를 증권사에서 받은 시각("조회"), 'exported'면 PC가 내보낸 시각("내보냄" — 환율, 조회 시각이 없는 옛 시트·파일).
 */
export function pcBasisText(at: string, now: number = Date.now(), kind: 'exported' | 'fetched' = 'exported'): string {
  const when = formatMonthDayTime(at);
  if (when === null) return 'PC 기준 · 시각 모름';
  const stale = now - new Date(at).getTime() > PC_BASIS_STALE_MS;
  return `PC 기준 · ${when} ${kind === 'fetched' ? '조회' : '내보냄'}${stale ? ' (오래됨)' : ''}`;
}

/** 오늘(이 PC 날짜) YYYY-MM-DD — toISOString은 UTC라 한국 오전 9시 전엔 어제가 된다. */
export function localToday(): string {
  return formatLocalDate(new Date());
}

/** 올해(이 PC 날짜) — 모듈 상수로 두면 앱을 켜 둔 채 해가 바뀌어도 옛 연도로 남아서, 쓸 때마다 부른다(2026-11-26). */
export function currentYear(): number {
  return new Date().getFullYear();
}

/** 연도 선택지 — 올해부터 `count`년 거꾸로(렌더 때 부른다). */
export function recentYears(count = 5, from = currentYear()): number[] {
  return Array.from({ length: count }, (_, i) => from - i);
}
