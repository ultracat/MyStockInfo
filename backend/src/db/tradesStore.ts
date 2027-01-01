import { appStore } from '../core/platform';
import type { BrokerId } from '../brokerIds';
import { KNOWN_BROKERS } from '../knownBrokers';
import { marketOf, normalizeSymbol } from '../importRows';
import { type TradeRecord } from '@ultracat/korea-broker-api';

export interface StoredTrade {
  broker: BrokerId;
  accountId: string;
  id: string;
  symbol: string;
  /** KIS/KB는 체결 내역 API가 종목명을 같이 내려줘서 write-through로 바로
   *  채워진다. 토스는 체결 API에 종목명이 없어 routes/trades.ts가
   *  stockNameResolver.ts로 별도 조회해 채운다. CSV 가져오기는 name 컬럼이
   *  있으면 그 값을, 없으면 같은 조회로 채운다 — routes/tradesStore.ts 참고. */
  name: string | null;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  amount: number;
  currency: string;
  commission: number | null;
  tax: number | null;
  executedAt: string;
  /** 증권사가 알려 준 결제일(YYYY-MM-DD, 지금은 토스만) — 없으면 항목이 없다. 양도세 신고 자료가 추정 대신 쓴다.
   *  CSV·시트에는 칸이 없다: 다시 가져올 때 같은 id의 저장된 값을 이어받는다(`keepBrokerTimes`). */
  settlementDate?: string | null;
  /** 증권사가 준 체결 시각 그대로(시차가 붙은 ISO, 지금은 토스만) — `executedAt`(날짜)의 뜻은 바뀌지 않는다. null은 물었는데 없었다는 뜻이고,
   *  항목이 없으면 이 칸이 생기기 전에 받은 행이다(신고 자료가 "다시 여세요"를 띄울지 이것으로 정한다). */
  filledAt?: string | null;
}

export interface ImportTradeInput {
  broker: BrokerId;
  accountId: string;
  id?: string;
  symbol: string;
  name?: string | null;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  amount: number;
  currency: string;
  commission?: number | null;
  tax?: number | null;
  executedAt: string;
}

// ─── 한 번만 하는 이관: KIS 국내 체결 id `주문번호` → `주문일자-주문번호` ─────────────────────────────
// KIS 주문번호(odno)는 영업일마다 새로 매겨진다 — 예전엔 국내 체결 id가 odno뿐이라 날짜가 다른 체결이 같은 id로
// 서로를 덮어썼다(kisAdapter.ts의 `kisDomesticTradeId`). 지금 쓰는 id로 옛 저장 행을 옮겨야 다음 실시간 조회가 같은
// 체결을 새 id로 한 벌 더 쌓지 않는다.
// - 대상: broker 'kis'이고 id가 **숫자만**인 행(옛 odno) — 해외(`ovrs-…`), 가져오기 UUID, 이미 옮긴 `YYYYMMDD-…`는
//   숫자만이 아니라 건드리지 않는다 → 몇 번을 돌려도 결과가 같다(멱등).
// - 날짜는 그 행의 executedAt(국내는 주문일자 = 체결일, YYYY-MM-DD)에서 뽑는다. 날짜를 못 뽑으면 그대로 둔다.
// - 옮긴 id가 이미 있는 행(같은 계좌)과 겹치면 옛 행은 버린다 — 같은 체결의 사본이고, 새 id 쪽이 더 최근 조회분이다.
// - 이미 덮어써져 사라진 옛 체결은 되살릴 수 없다 — 다음 실시간 조회(그 연도 다시 보기)가 새 id로 다시 채운다.
// 이관을 **언제** 하는지(저장소를 열 때, 바뀐 게 있을 때만 한 번 쓴다)는 데스크톱 전용 부작용이라 desktopPlatform.ts에 있다 —
// 옛 저장 행이 있는 건 데스크톱뿐이다. 여기는 순수 변환만.
const KIS_LEGACY_DOMESTIC_ID_RE = /^\d+$/;

export function migrateKisDomesticTradeIds(trades: StoredTrade[]): StoredTrade[] | null {
  if (!trades.some((t) => t.broker === 'kis' && KIS_LEGACY_DOMESTIC_ID_RE.test(t.id))) return null;
  const taken = new Set(
    trades.filter((t) => !(t.broker === 'kis' && KIS_LEGACY_DOMESTIC_ID_RE.test(t.id))).map((t) => tradeKey(t.broker, t.accountId, t.id))
  );
  const next: StoredTrade[] = [];
  for (const t of trades) {
    if (!(t.broker === 'kis' && KIS_LEGACY_DOMESTIC_ID_RE.test(t.id))) {
      next.push(t);
      continue;
    }
    const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(t.executedAt);
    if (!ymd) {
      next.push(t);
      continue;
    }
    const id = `${ymd[1]}${ymd[2]}${ymd[3]}-${t.id}`;
    const key = tradeKey(t.broker, t.accountId, id);
    if (taken.has(key)) continue;
    taken.add(key);
    next.push({ ...t, id });
  }
  return next;
}

// ─── 한 번만 하는 이관: 앞자리 0이 빠진 원화 종목코드 `5930` → `005930` ───────────────────────────────────
// 가져올 때 0을 채우기 전에(2026-12-30) 저장된 행을 그대로 두면 새로 가져온 `005930`과 다른 종목으로 계산된다. id는 그대로 두고
// 달러·영문 코드는 건드리지 않는다. 채운 뒤 내용이 같은 `005930` 행이 이미 있으면 같은 거래를 고쳐 다시 넣은 사본이라 1:1로 버린다
// (가져오기가 발급한 id일 때만 — 위 "중복 방지"와 같은 기준). 바뀔 게 없으면 null.
export function migrateKrwTradeSymbols(trades: StoredTrade[]): StoredTrade[] | null {
  const padded = trades.map((t) => normalizeSymbol(t.symbol, marketOf(null, t.currency)));
  if (padded.every((s, i) => s === trades[i].symbol)) return null;
  const existing = new Map<string, number>();
  trades.forEach((t, i) => {
    if (padded[i] === t.symbol) existing.set(fingerprint(t), (existing.get(fingerprint(t)) ?? 0) + 1);
  });
  const next: StoredTrade[] = [];
  trades.forEach((t, i) => {
    if (padded[i] === t.symbol) return void next.push(t);
    const fixed = { ...t, symbol: padded[i] };
    const copies = existing.get(fingerprint(fixed)) ?? 0;
    if (copies > 0 && isImportGeneratedId(t.id)) existing.set(fingerprint(fixed), copies - 1);
    else next.push(fixed);
  });
  return next;
}

/** 체결 내역 파일 — 데스크톱 Platform이 이 이름을 보고 열 때 옛 행을 한 번 이관한다(KIS 국내 체결 id, 원화 종목코드 — desktopPlatform.ts). */
export const TRADES_FILE = 'trades.json';

function store() {
  return appStore<StoredTrade[]>(TRADES_FILE, []);
}

// upsert 대상 행을 찾을 때 레코드마다 전체를 findIndex로 훑으면 O(저장 건수 ×
// 새 건수)라, 매매내역이 쌓일수록 연도별 재조회/CSV 가져오기가 눈에 띄게
// 느려진다 — (broker, accountId, id) → 배열 인덱스 맵을 한 번만 만들어 쓴다.
function tradeKey(broker: BrokerId, accountId: string, id: string): string {
  return `${broker}\u0000${accountId}\u0000${id}`;
}

function indexByKey(trades: StoredTrade[]): Map<string, number> {
  const index = new Map<string, number>();
  trades.forEach((t, i) => index.set(tradeKey(t.broker, t.accountId, t.id), i));
  return index;
}

function upsertInto(next: StoredTrade[], index: Map<string, number>, entry: StoredTrade): void {
  const key = tradeKey(entry.broker, entry.accountId, entry.id);
  const idx = index.get(key);
  if (idx === undefined) {
    index.set(key, next.length);
    next.push(entry);
  } else {
    next[idx] = keepBrokerTimes(entry, next[idx]);
  }
}

// ─── 중복 방지 ───────────────────────────────────────────────────────────────
// CSV/Google Sheets 내보내기에 예전엔 `id` 컬럼이 없어서, 내보냈다 다시 가져올
// 때마다 같은 체결 건이 새 randomUUID()로 한 벌씩 더 쌓였다 — 그 뒤 실시간
// 조회(write-through)가 브로커 고유 id로 같은 건을 또 저장해서, 토스 체결 하나가
// 최대 4벌까지 중복된 실사례가 있다(배당금 화면의 연도별 투자금이 실제의 2배로
// 부풀려져 발견, 2026-10-19). 지금은 내보내기에 `id`가 들어가지만, `id` 없는 옛
// 파일을 다시 가져오는 경우까지 막으려고 "같은 거래"를 내용으로도 식별한다.
// 수수료/세금/종목명은 경로마다 채워지는 정도가 달라서 비교에서 뺐다.
// 증권사 응답이 표준코드(`KR7005930003`)로 오고 CSV는 6자리(`005930`)인 경우(KB)가 있어 비교할 때만 6자리로 맞춘다 — 저장값은 그대로다.
const KR_ISIN_RE = /^KR7([0-9][0-9A-Z]{5})\d{3}$/;
const comparableSymbol = (symbol: string) => symbol.toUpperCase().replace(KR_ISIN_RE, '$1');

function fingerprint(t: {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  executedAt: string;
}): string {
  return [t.broker, t.accountId, comparableSymbol(t.symbol), t.side, t.quantity, t.price, t.executedAt].join('\u0000');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 가져오기가 발급한 id(randomUUID)인가 — 브로커 고유 체결번호(토스 orderId,
 *  KIS `주문일자-odno`, KB `날짜-순번`)는 이 형식이 아니다. */
function isImportGeneratedId(id: string): boolean {
  return UUID_RE.test(id);
}

/** id 없이 들어온 가져오기 행에 기존 저장 행의 id를 물려준다 — 내용이 같은 기존
 *  행을 1:1로만 짝짓는다(같은 날 같은 가격·수량으로 실제로 두 번 체결된 경우,
 *  가져온 두 행이 기존 두 행에 각각 대응되도록 한 번 쓴 id는 다시 안 씀).
 *  이번에 가져오는 행(`rows`)이 직접 적은 id는 물려주지 않는다 — 그 행의 것이라, 내용이 같은 id 없는 행이 물려받으면
 *  서로 덮어써 한 건이 사라지거나(CSV) 두 행이 같은 id가 된다(시트). */
function createIdReuser(existing: StoredTrade[], rows: ImportTradeInput[]): (row: ImportTradeInput) => string | undefined {
  const stated = new Set(rows.filter((r) => r.id).map((r) => tradeKey(r.broker, r.accountId, r.id!)));
  const pool = new Map<string, string[]>();
  for (const t of existing) {
    if (stated.has(tradeKey(t.broker, t.accountId, t.id))) continue;
    const fp = fingerprint(t);
    if (!pool.has(fp)) pool.set(fp, []);
    pool.get(fp)!.push(t.id);
  }
  return (row) => pool.get(fingerprint(row))?.shift();
}

/** 스프레드시트에서 행을 `id`까지 복사해 고친 행을 푼다(2026-12-31) — 그대로 두면 CSV는 뒤 행이 앞 행을 덮어써 한 건이 사라지고, 시트는
 *  두 건이 한 id가 돼 하나를 지우면 둘 다 지워진다. 적힌 id마다:
 *  1. 저장된 그 id의 행과 내용이 전부 같은 행이 id를 갖는다(파일 순서를 바꿔도 원래 행이 유지되게).
 *  2. 다른 저장된 행과 전부 같은 행은 그 행이다(지난번에 나눠 저장한 복사본) — 1:1로만, 파일의 다른 행이 직접 적은 id는 빼고.
 *  3. 1이 없었으면 남은 행 중 하나(체결 내용이 같은 행, 없으면 첫 행)가 id를 갖는다 — 그 거래를 고친 것으로 본다.
 *  4. 나머지는 새 id를 받는다. 파일에는 여전히 옛 id가 적혀 있어, 다시 내보내지 않고 그 행을 또 고치면 다른 거래로 쌓인다 —
 *     그래서 바뀐 수(`newIds`)를 화면에 알린다.
 *  금액·수수료·세금까지 전부 같은 행은 `dropIdentical`(CSV)일 때만 뺀다. 전체 교체(시트)에서는 실제 두 체결일 수 있어 둘 다 남긴다. */
function resolveCopiedIds<T extends ImportTradeInput>(input: T[], existing: StoredTrade[], dropIdentical: boolean): { rows: T[]; newIds: number } {
  const full = (r: ImportTradeInput) => [fingerprint(r), r.amount, r.commission ?? '', r.tax ?? ''].join('\u0000');
  const keyOf = (r: ImportTradeInput) => tradeKey(r.broker, r.accountId, r.id!);
  const seen = new Set<string>();
  const rows = input.filter((r) => {
    if (!dropIdentical || !r.id) return true;
    const key = `${keyOf(r)}\u0000${full(r)}`;
    return !seen.has(key) && !!seen.add(key);
  });
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (r.id) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), i]);
  });
  const stored = new Map(existing.map((t) => [keyOf(t), t]));
  const free = new Map<string, string[]>();
  for (const t of existing) if (!groups.has(keyOf(t))) free.set(full(t), [...(free.get(full(t)) ?? []), t.id]);

  let newIds = 0;
  const reassign = (i: number, id: string) => {
    rows[i] = { ...rows[i], id };
    newIds++;
  };
  for (const [key, group] of groups) {
    const at = stored.get(key);
    if (!at && group.length === 1) continue; // 처음 보는 id 하나 — 직접 추가. 내용이 같은 거래가 있어도 별개다.
    let owner = at && group.find((i) => full(rows[i]) === full(at));
    const rest = group.filter((i) => {
      if (i === owner) return false;
      const id = free.get(full(rows[i]))?.shift();
      if (id) reassign(i, id);
      return !id;
    });
    if (owner === undefined) owner = (at && rest.find((i) => fingerprint(rows[i]) === fingerprint(at))) ?? rest[0];
    for (const i of rest) if (i !== owner) reassign(i, globalThis.crypto.randomUUID());
  }
  return { rows, newIds };
}

/** 예전 시트 가져오기가 한 id로 저장해 둔 여러 거래를 나눈다 — 그대로 두면 화면에서 하나를 고칠 때 다른 행이 바뀌고, 하나를 지우면 둘 다
 *  지워진다. 첫 행이 id를 갖고 나머지는 새 id를 받는다. 증권사 체결번호는 바꾸지 않는다: API 연동 증권사의 행은 빼고, KB증권(연동 계좌와
 *  직접 관리하는 계좌가 섞여 있다)은 가져오기가 발급한 id만 본다. 나눌 게 없으면 null. */
export function splitSharedTradeIds(trades: StoredTrade[]): StoredTrade[] | null {
  const seen = new Set<string>();
  const shared = trades.some((t) => {
    const key = tradeKey(t.broker, t.accountId, t.id);
    return seen.has(key) || !seen.add(key);
  });
  if (!shared) return null;
  const manual = (t: StoredTrade) =>
    !KNOWN_BROKERS.some((b) => b.id === t.broker && b.hasApiIntegration) && (t.broker !== 'kb' || isImportGeneratedId(t.id));
  const { rows, newIds } = resolveCopiedIds(trades.filter(manual), [], false);
  if (newIds === 0) return null;
  let i = 0;
  return trades.map((t) => (manual(t) ? rows[i++] : t));
}

function toStored(row: ImportTradeInput, id: string): StoredTrade {
  return {
    broker: row.broker,
    accountId: row.accountId,
    id,
    symbol: row.symbol,
    name: row.name ?? null,
    side: row.side,
    quantity: row.quantity,
    price: row.price,
    amount: row.amount,
    currency: row.currency,
    commission: row.commission ?? null,
    tax: row.tax ?? null,
    executedAt: row.executedAt,
  };
}

/** 새로 쓰는 행에 결제일·체결 시각이 없으면 저장된 같은 id의 값을 이어받는다 — 가져오기(CSV·시트에 칸이 없다)와, 증권사가 이번에는 값을 주지 않은 조회.
 *  종목·매매·수량·단가·날짜가 바뀐 행은 다른 거래로 보고 이어받지 않는다. */
function keepBrokerTimes(entry: StoredTrade, before: StoredTrade | undefined): StoredTrade {
  if (!before || (before.settlementDate === undefined && before.filledAt === undefined) || fingerprint(entry) !== fingerprint(before)) return entry;
  const settlementDate = entry.settlementDate ?? before.settlementDate;
  const filledAt = entry.filledAt ?? before.filledAt;
  return { ...entry, ...(settlementDate !== undefined && { settlementDate }), ...(filledAt !== undefined && { filledAt }) };
}

export interface TradeImportSummary {
  saved: StoredTrade[];
  /** 파일에 적힌 id가 겹쳐 다른 id로 저장한 행 수. */
  newIds: number;
}

// 기존 저장분엔 name 필드 자체가 없던 레코드가 있다(이 필드가 생기기 전에 저장된
// 행) — JsonStore가 그대로 읽으면 undefined가 되는데, holdings의 memo/dividends의
// accountId와 같은 이유로 여기서 null로 정규화해 프론트가 항상 string | null만
// 다루게 한다. 예전에 가져온 `krw`·`usd`도 여기서 대문자로 맞춘다.
function normalize(t: StoredTrade): StoredTrade {
  return { ...t, name: t.name ?? null, currency: t.currency.trim().toUpperCase() };
}

// 필터 두 번 + normalize 한 번, 총 세 번 배열을 훑는 대신 한 번에 처리한다 —
// trades.json은 누적 히스토리라 다른 저장소보다 훨씬 커지는데("전체" 모드가
// 필터 없이 매번 전체를 받는다), normalize도 name이 이미 있는(지금은 모든
// write 경로가 항상 채우는) 대다수 행에 대해 매번 새 객체를 복제해 쓸모없는
// 할당을 반복했다 — 실제로 바꿔야 하는(undefined인) 행만 새로 만든다.
export function listTrades(filter?: { broker?: BrokerId; accountId?: string }): StoredTrade[] {
  const result: StoredTrade[] = [];
  for (const t of store().read()) {
    if (filter?.broker && t.broker !== filter.broker) continue;
    if (filter?.accountId && t.accountId !== filter.accountId) continue;
    result.push(t.name === undefined || (t.currency !== 'KRW' && t.currency !== 'USD') ? normalize(t) : t);
  }
  return result;
}

/** 실시간 동기화(routes/trades.ts)용 — 브로커가 내려준 `id` 기준 upsert. 매매내역은
 *  보유종목과 달리 누적 히스토리라(연도별로 반복 조회돼도 같은 체결 건은 같은 id로
 *  다시 온다) 전체 교체가 아니라 upsert가 맞다. */
export function upsertTrades(broker: BrokerId, accountId: string, records: TradeRecord[]): void {
  store().update((current) => {
    // 브로커가 지금 내려준 체결과 내용이 같은데 id만 가져오기가 발급한 UUID인
    // 행은 그 체결의 사본이다 — 위 "중복 방지" 주석 참고.
    const liveFingerprints = new Set(
      records.map((r) => fingerprint({ broker, accountId, ...r }))
    );
    const next = current.filter((t) => !(isImportGeneratedId(t.id) && liveFingerprints.has(fingerprint(t))));
    const index = indexByKey(next);
    for (const r of records) {
      const entry: StoredTrade = {
        broker,
        accountId,
        id: r.id,
        symbol: r.symbol,
        name: r.name ?? null,
        side: r.side,
        quantity: r.quantity,
        price: r.price,
        amount: r.amount,
        currency: r.currency,
        commission: r.commission,
        tax: r.tax,
        executedAt: r.executedAt,
        ...(r.settlementDate ? { settlementDate: r.settlementDate } : {}),
        ...(r.filledAt !== undefined ? { filledAt: r.filledAt } : {}),
      };
      upsertInto(next, index, entry);
    }
    return next;
  });
}

/** CSV 가져오기용 — `id`가 있으면 그 id로 upsert. 없으면(`id` 컬럼이 없던
 *  예전 CSV — 화면의 직접 추가는 새 id를 보낸다) 내용이 같은 기존 행의 id를 이어받아 덮어쓰고, 그런 행도
 *  없을 때만 새로 발급한다. */
export function upsertFromImport(input: ImportTradeInput[]): TradeImportSummary {
  const result: TradeImportSummary = { saved: [], newIds: 0 };
  store().update((stored) => {
    // 데스크톱은 저장소를 열 때 이미 나눴다(desktopPlatform.ts) — 여기는 그 이관이 없는 휴대폰 몫.
    const current = splitSharedTradeIds(stored) ?? stored;
    const { rows, newIds } = resolveCopiedIds(input, current, true);
    const next = [...current];
    const index = indexByKey(next);
    const reuseId = createIdReuser(current, rows);
    result.saved = rows.map((row) => toStored(row, row.id || reuseId(row) || globalThis.crypto.randomUUID()));
    result.newIds = newIds;
    for (const entry of result.saved) upsertInto(next, index, entry);
    return next;
  });
  return result;
}

/** 화면의 인라인 수정 — 적힌 id의 행을 그대로 바꾼다. 가져오기와 달리 복사본인지 따지지 않는다(다른 거래와 같은 내용으로 고치는 것도 수정이다).
 *  그 행이 없으면 false. */
export function updateTrade(input: ImportTradeInput): boolean {
  let found = false;
  store().update((current) => {
    const i = current.findIndex((t) => t.broker === input.broker && t.accountId === input.accountId && t.id === input.id);
    if (i < 0) return current;
    found = true;
    const next = [...current];
    next[i] = keepBrokerTimes(toStored(input, current[i].id), current[i]);
    return next;
  });
  return found;
}

/** Google Sheets 가져오기 전용 — `preserve`가 true인 기존 행(API·동기화 계좌,
 *  src/rowOwnership.ts)만 남기고 나머지 전부를 rows로 통째로 교체한다(위
 *  upsertFromImport는 id 기준으로 병합/누적하지만, 이건 시트에 없는 수동 계좌
 *  매매내역까지 전부 지운다). Sheets 내보내기가 매번 로컬 전체를 시트에
 *  덮어쓰는 것과 대칭을 이루도록, 가져오기도 시트 내용을 로컬의 유일한 진실로
 *  취급한다(부분 병합이 아님) — 사용자가 명시적으로 요청한 동작. `id` 컬럼이
 *  비어 있는 행(예전에 내보낸 시트, 시트에서 직접 추가한 행)은 upsertFromImport와
 *  같은 방식으로 기존 행의 id를 이어받는다 — 안 그러면 다음 실시간 조회가 같은
 *  체결을 브로커 id로 또 저장해 중복이 생긴다. */
export function replaceAllTrades(input: ImportTradeInput[], preserve: (t: StoredTrade) => boolean): TradeImportSummary {
  const stored = store().read();
  const current = splitSharedTradeIds(stored) ?? stored;
  const { rows, newIds } = resolveCopiedIds(input, current, false);
  const reuseId = createIdReuser(current, rows);
  const before = new Map(current.map((t) => [tradeKey(t.broker, t.accountId, t.id), t]));
  const saved = rows
    .map((row) => toStored(row, row.id || reuseId(row) || globalThis.crypto.randomUUID()))
    .map((t) => keepBrokerTimes(t, before.get(tradeKey(t.broker, t.accountId, t.id))));
  store().write([...current.filter(preserve), ...saved]);
  return { saved, newIds };
}

/** 이미 저장된 매매내역 중 이름이 비어 있는 행만 채운다(`routes/tradesStore.ts`의
 *  `POST /refresh-names`) — name 필드가 생기기 전에 저장됐던 행(그래서 항상
 *  null)이나, 그때는 API 연동이 없어서 못 채웠던 행을 위한 일괄 백필용. 이미
 *  이름이 있는 행(CSV로 직접 입력한 이름 포함)은 덮어쓰지 않는다 — dividends의
 *  `updateDividendNames`(오타 정리 목적으로 전부 덮어씀)와 다른 점. */
export function updateTradeNames(namesBySymbol: Record<string, string>): number {
  let updated = 0;
  store().update((current) =>
    current.map((t) => {
      if (t.name) return t;
      const resolved = namesBySymbol[t.symbol.toUpperCase()];
      if (!resolved) return t;
      updated += 1;
      return { ...t, name: resolved };
    })
  );
  return updated;
}

export function deleteTrade(broker: BrokerId, accountId: string, id: string): boolean {
  let removed = false;
  store().update((current) => {
    const next = current.filter((t) => !(t.broker === broker && t.accountId === accountId && t.id === id));
    removed = next.length !== current.length;
    return next;
  });
  return removed;
}
