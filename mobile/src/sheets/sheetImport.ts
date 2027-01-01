import {
  ACCOUNT_LABELS_SHEET_HEADER,
  BROKER_IDS,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  KNOWN_BROKERS,
  META_HOLDINGS_FETCHED_PREFIX,
  META_SHEET_HEADER,
  PHONE_ACCOUNT_LABELS_SHEET_HEADER,
  PHONE_SNAPSHOTS_SHEET_HEADER,
  SHEET_SCHEMA_VERSION,
  SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  WATCHLIST_SHEET_HEADER,
  appStore,
  cellsToRecords,
  dividendsRowToInput,
  holdingsRowToInput,
  listAccountLabels,
  listAccountTaxTypes,
  listDividends,
  listHoldings,
  missingColumns,
  parseDividendImportRow,
  parseHoldingImportRow,
  parseTradeImportRow,
  platform,
  replaceAllAccountLabels,
  replaceAllAccountTaxTypes,
  replaceAllDividends,
  replaceAllHoldings,
  replaceAllSnapshots,
  replaceAllTrades,
  replaceAllWatchlist,
  sameAccountNumber,
  tradesRowToInput,
  type AccountLabel,
  type AccountTaxTypeEntry,
  type BrokerId,
  type HoldingImportRow,
  type ImportTradeInput,
  type NewDividendInput,
  type SheetTab,
  type SnapshotRecord,
  type StoredHolding,
  type StoredTrade,
  type WatchlistEntry,
} from '@mystock/backend/core';
import type { SheetSnapshot } from './sheetsClient';

// 시트 → 폰 저장소 반영(순수 계산 + 코어 저장소 함수). 규칙(설계 5절·5-1, 4단계 계획 작업 4):
//  1. Meta 탭이 있고 schemaVersion이 '1', exportedAt이 비지 않은 ISO 시각일 때만 반영한다 — 아니면(PC가 내보내는 중·옛 PC·다른 시트) 아무것도 안 바꾼다.
//  2. 데이터 탭이 없거나(빈 탭 포함 — PC 수동 탭 내보내기는 지운 뒤 쓴다) 헤더 컬럼이 모자라거나 형식이 틀린 행이 하나라도 있으면
//     **그 탭만** 건너뛰고 이전 로컬 데이터를 둔다. 헤더만 있는 탭은 정말 빈 것(비운다).
//     예외 — API 증권사의 매매·보유 행과 수량 0인 보유 행은 그 행만 빼고 센다(`checkHoldingRows`).
//  3. 배당·계좌 별칭·스냅숏은 통째 교체(폰은 배당 동기화·스냅숏 쓰기를 하지 않는다). CSV 전용 증권사(KB 포함)의 보유·매매도 통째 교체 —
//     폰이 실시간 조회로 쓴 API 증권사 행은 남긴다. API 증권사 보유 행은 전부 대체 보유 저장소(sheetFallback.json)로 — 키가 있는 증권사도
//     (조회 실패 때 쓰도록). 화면에 넣을지는 작업 5가 정한다.
//     API 증권사 매매는 매매내역 화면만 읽는 sheetTrades.json으로 — trades.json에 넣으면 대시보드가 그 종목들의 월말 종가를 증권사에 더 묻는다.
//     관심종목은 watchlist.json(코어 `/watchlist`가 이 기기 키로 현재가를 붙인다), 목표가는 sheetWatchlist.json.
//     FxMonthly(PC 배당 환산용 월평균 환율)는 sheetFxMonthly.json으로 통째 교체.
//     KB 계좌번호는 이 기기 KB 키에 적은 번호와 표기만 다르면(하이픈 유무) 그 표기로 바꿔 받는다(`ApplyOptions.kbAccountId`) — 같은 계좌가 두 번 합산되지 않게.
//  4. 행 형식 검증은 데스크톱 CSV·Sheets 가져오기와 같은 함수(코어 importRows.ts·sheetRows.ts). 종목명은 네트워크로 찾지 않는다 —
//     시트 Holdings의 `name`(휴대폰용 시트만, 옛 시트엔 없음) → 시트 Trades의 이름 → 종목명 캐시 → 이미 있는 로컬 기록 → 심볼 순(PC가 이미 조회해 둔 값이라 폰에서 다시 부르지 않는다).
//     보유 금액은 PC가 계산한 값을 그대로 쓰고 손익만 평가금액-매입금액으로 다시 계산한다(데스크톱 가져오기와 같은 규칙).
// 노트: mobile/notes/모바일-골격.md "Sheets 가져오기"

export const SHEET_FALLBACK_FILE = 'sheetFallback.json';

/** API 증권사 보유 행(시트 그대로 — 토스 accountId는 PC가 바꿔 쓴 표시용 계좌번호). 작업 5가 "PC 기준"으로 보인다. */
export interface SheetFallback {
  /** 이 행을 받은 시트 ID — 지금 연결된 시트와 다르면(또는 없으면) 화면이 쓰지 않는다(fallbackProvider.ts). */
  spreadsheetId?: string;
  exportedAt: string;
  /** 증권사 → PC가 그 행들을 증권사에서 마지막으로 받은 시각(Meta `holdingsFetchedAt.*`). 없으면(옛 PC·틀린 값) `exportedAt`으로 본다. */
  fetchedAt?: Partial<Record<string, string>>;
  usdKrwRate: number | null;
  holdings: StoredHolding[];
  /** 증권사 → 보유 탭에서 뺀 행 수(수량 0이거나 형식이 틀림) — 화면이 알린다. 없으면 0. */
  dropped?: Partial<Record<string, number>>;
}

export function readSheetFallback(): SheetFallback | null {
  return appStore<SheetFallback | null>(SHEET_FALLBACK_FILE, null, { onCorrupt: 'reset' }).read();
}

/** 지금 대체 보유를 받을 때 뺀 행 수 — 출처(시트 ID 또는 `'file'`)나 증권사를 주면 그것만. */
export function droppedHoldings(of: { source?: string | null; broker?: string }): number {
  const fb = readSheetFallback();
  if (!fb?.dropped || (of.source !== undefined && fb.spreadsheetId !== of.source)) return 0;
  return Object.entries(fb.dropped).reduce((sum, [broker, n]) => sum + (of.broker === undefined || of.broker === broker ? (n ?? 0) : 0), 0);
}

export const SHEET_FX_MONTHLY_FILE = 'sheetFxMonthly.json';

/**
 * PC가 달러 배당 환산에 쓰는 월평균 USD/KRW(시트 FxMonthly 탭) — 폰에는 한국수출입은행 키가 없어 이 값으로 PC와 같은 금액을 낸다
 * (`fxMonthlyRoute.ts`가 월평균 라우트 대신 돌려준다). 보유 대체 파일과 따로 둔다 — 두 탭은 따로 건너뛸 수 있다.
 */
export interface SheetFxMonthly {
  /** 이 값을 받은 시트 ID — 지금 연결된 시트와 다르면 쓰지 않는다. */
  spreadsheetId?: string;
  exportedAt: string;
  /** 'YYYY-MM' → 원/달러 */
  rates: Record<string, number>;
}

export function readSheetFxMonthly(): SheetFxMonthly | null {
  return appStore<SheetFxMonthly | null>(SHEET_FX_MONTHLY_FILE, null, { onCorrupt: 'reset' }).read();
}

export const SHEET_TRADES_FILE = 'sheetTrades.json';

/** PC가 내보낸 API 증권사 매매내역(계좌는 내부 id) — 매매내역 화면만 읽는다. 배당처럼 지난 기록이라 시트 연결을 해제해도 둔다. */
export interface SheetTrades {
  exportedAt: string;
  trades: StoredTrade[];
  /** 형식이 맞지 않아 뺀 행 수 — 화면이 알린다. */
  dropped: number;
}

export function readSheetTrades(): SheetTrades | null {
  return appStore<SheetTrades | null>(SHEET_TRADES_FILE, null, { onCorrupt: 'reset' }).read();
}

export const SHEET_WATCHLIST_FILE = 'sheetWatchlist.json';

export interface WatchTargetPrice {
  symbol: string;
  above: number | null;
  below: number | null;
}

/** 관심종목 목록(watchlist.json)의 출처와 목표가. */
export interface SheetWatchlist {
  /** 지금 목록을 PC가 내보낸 시각 — 아직 받은 적이 없으면 null. */
  exportedAt: string | null;
  targets: WatchTargetPrice[];
  /** 마지막으로 반영한 내보내기에 관심종목 탭이 없었다(옛 PC 앱) — 그 내보낸 시각. 목록은 그대로 둔다. */
  missingAt?: string;
}

export function readSheetWatchlist(): SheetWatchlist | null {
  return appStore<SheetWatchlist | null>(SHEET_WATCHLIST_FILE, null, { onCorrupt: 'reset' }).read();
}

const WATCH_SYMBOL_RE = /^[A-Z0-9.,-]{1,20}$/;
/** 관심종목 최대 수 — 넘으면 탭을 건너뛴다(현재가를 종목마다 묻는다). PC 목록은 보통 수십 개다. */
export const WATCHLIST_MAX = 1000;

/** 목표가 칸 — 빈칸은 null(없음), 0 이하·숫자가 아니면 undefined(틀림). */
function targetPrice(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

type WatchRow = { order: number; entry: WatchlistEntry; target: WatchTargetPrice };

function parseWatchRow(r: Record<string, string>): RowResult<WatchRow> {
  const order = Number(r.order.trim());
  const symbol = r.symbol.trim().toUpperCase();
  const name = r.name.trim();
  const above = targetPrice(r.targetAbove);
  const below = targetPrice(r.targetBelow);
  if (r.order.trim() === '' || !Number.isFinite(order) || !WATCH_SYMBOL_RE.test(symbol) || name.length > 200 || above === undefined || below === undefined) {
    return { error: '순서·종목코드·목표가 형식' };
  }
  return {
    input: {
      order,
      entry: { symbol, name: name || symbol, market: r.market.trim() || null, currency: r.currency.trim() || null, addedAt: r.addedAt.trim() },
      target: { symbol, above, below },
    },
  };
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 'apiRows'는 탭 전체가 아니라 API 증권사 매매만 이전 것을 둔 경우다 — CSV 증권사 매매는 새로 받았다. */
export type TabSkipReason = 'missing' | 'header' | 'rows' | 'apiRows';

export interface TabSkip {
  tab: SheetTab;
  reason: TabSkipReason;
  /** reason 'rows'·'apiRows' — 틀린 행 번호(헤더 다음 줄이 1). */
  rows?: number[];
}

export type ApplyResult =
  /** `unchanged`: 지난번에 다 반영한 것과 같은 내보내기라 저장소를 건드리지 않았다(`ApplyOptions.unchangedIf`). */
  | {
      ok: true;
      exportedAt: string;
      usdKrwRate: number | null;
      skipped: TabSkip[];
      unchanged?: true;
      /** `unchanged`인 이유가 "이미 반영한 더 새 값(파일)보다 오래된 내보내기"다(`ApplyOptions.skipIfOlderThan`) — 부른 쪽은 가져온 것으로 치지 않는다. */
      older?: true;
    }
  | { ok: false; reason: 'meta' };

export interface ApplyOptions {
  /**
   * 이 기기 KB 키에 적어 둔 계좌번호(없으면 null). 시트의 KB 계좌번호가 표기만 다르면(하이픈 유무) 이 표기로 바꿔 받는다 —
   * 폰의 KB 동기화는 이 번호로 저장하므로, 그대로 두면 같은 계좌가 두 계좌로 합계에 두 번 들어간다.
   */
  kbAccountId?: string | null;
  /** Meta `exportedAt`이 이 값과 같으면 아무것도 쓰지 않고 `unchanged`로 끝낸다 — 자동 가져오기가 같은 내보내기를 다시 쓰지 않게(sheetsSync.ts가 정한다). */
  unchangedIf?: string | null;
  /**
   * Meta `exportedAt`이 이 시각보다 이르면 아무것도 쓰지 않고 `unchanged`·`older`로 끝낸다 — 자동 시트 가져오기가 사용자가 방금 파일로 넣은
   * 더 새 값을 더 옛 시트 내보내기로 덮지 않게(sheetsSync.ts가 정한다. 사용자가 누른 가져오기에는 주지 않는다).
   */
  skipIfOlderThan?: string | null;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 날짜 칸 — PC는 'YYYY-MM-DD' 문자열로 쓰지만, 사람이 시트에서 고친 칸은 Sheets가 날짜 값으로 바꾸고 읽을 때 시트 로캘 형식
 * (FORMATTED_STRING, 한국 로캘 '2026. 1. 5', 그 밖 '2026/1/5')으로 온다. 연·월·일 순서인 것만 'YYYY-MM-DD'로 맞추고 나머지는 그대로(검증에서 걸린다).
 */
export function normalizeSheetDate(v: string): string {
  const t = v.trim();
  const m = /^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?$/.exec(t);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : t;
}

export function isApiBroker(broker: string): boolean {
  return KNOWN_BROKERS.some((b) => b.id === broker && b.hasApiIntegration);
}

const isIsoTime = (v: string): boolean => ISO_RE.test(v) && !Number.isNaN(Date.parse(v));

/** Meta의 PC 조회 시각 — 틀린 값과 내보낸 시각보다 늦은 값은 버린다(그 증권사는 내보낸 시각으로). */
function readFetchedAt(meta: Map<string, string>, exportedAt: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, at] of meta) {
    if (!key.startsWith(META_HOLDINGS_FETCHED_PREFIX)) continue;
    const broker = key.slice(META_HOLDINGS_FETCHED_PREFIX.length);
    if (isApiBroker(broker) && isIsoTime(at) && Date.parse(at) <= Date.parse(exportedAt)) out[broker] = at;
  }
  return out;
}

/** 이 내보내기의 관심종목을 이미 받았거나, 탭이 없다는 것까지 적어 두었다. */
function watchlistSeen(exportedAt: string): boolean {
  const w = readSheetWatchlist();
  return w !== null && (w.exportedAt === exportedAt || w.missingAt === exportedAt);
}

const TAX_DEFERRED_TYPES: readonly string[] = ['ISA', 'PENSION_SAVINGS', 'IRP'];

/** AccountLabels 탭의 세금 유형(ISA·연금저축·IRP만) — 컬럼이 없으면(옛 PC 앱) null. 모르는 값은 일반 계좌로 둔다(다른 데이터까지 막지 않게). */
function readTaxTypes(rows: string[][] | undefined, localAccountId: (broker: string, accountId: string) => string): AccountTaxTypeEntry[] | null {
  if (!rows || missingColumns(PHONE_ACCOUNT_LABELS_SHEET_HEADER, rows).length > 0) return null;
  const out = new Map<string, AccountTaxTypeEntry>();
  for (const r of cellsToRecords(PHONE_ACCOUNT_LABELS_SHEET_HEADER, rows)) {
    const broker = r.broker.trim().toLowerCase();
    const taxType = r.taxType.trim().toUpperCase();
    if (!BROKER_IDS.includes(broker as BrokerId) || !r.accountId.trim() || !TAX_DEFERRED_TYPES.includes(taxType)) continue;
    const accountId = localAccountId(broker, r.accountId.trim());
    if (!out.has(`${broker}|${accountId}`)) out.set(`${broker}|${accountId}`, { broker: broker as BrokerId, accountId, taxType: taxType as AccountTaxTypeEntry['taxType'] });
  }
  return [...out.values()];
}

function readMeta(rows: string[][] | undefined): { exportedAt: string; usdKrwRate: number | null; fetchedAt: Record<string, string> } | null {
  if (!rows || missingColumns(META_SHEET_HEADER, rows).length > 0) return null;
  const meta = new Map(cellsToRecords(META_SHEET_HEADER, rows).map((r) => [r.key.trim(), r.value.trim()]));
  if (meta.get('schemaVersion') !== String(SHEET_SCHEMA_VERSION)) return null;
  const exportedAt = meta.get('exportedAt') ?? '';
  if (!isIsoTime(exportedAt)) return null;
  const rate = Number(meta.get('usdKrwRate') ?? '');
  return { exportedAt, fetchedAt: readFetchedAt(meta, exportedAt), usdKrwRate: (meta.get('usdKrwRate') ?? '') !== '' && Number.isFinite(rate) && rate > 0 ? rate : null };
}

/** 탭 하나 검사 — 쓸 수 있으면 레코드, 아니면 건너뛸 이유. */
function tabRecords(
  snap: SheetSnapshot,
  tab: SheetTab,
  header: string[],
  skipped: TabSkip[],
): Record<string, string>[] | null {
  const rows = snap.tabs[tab];
  if (rows === undefined) {
    skipped.push({ tab, reason: 'missing' });
    return null;
  }
  if (missingColumns(header, rows).length > 0) {
    skipped.push({ tab, reason: rows.length === 0 ? 'missing' : 'header' });
    return null;
  }
  return cellsToRecords(header, rows);
}

type RowResult<T> = { input: T } | { error: string };

/** 행마다 검증 — 하나라도 틀리면 탭 전체를 건너뛴다(일부만 반영하면 틀린 행이 말없이 사라진다). */
function validateAll<T>(tab: SheetTab, items: Array<{ row: number; result: RowResult<T> }>, skipped: TabSkip[]): T[] | null {
  const bad = items.filter((i) => 'error' in i.result).map((i) => i.row);
  if (bad.length > 0) {
    skipped.push({ tab, reason: 'rows', rows: bad });
    return null;
  }
  return items.map((i) => (i.result as { input: T }).input);
}

/**
 * 보유 행 검증 — 뺄 행(세기만 한다)과 나머지(하나라도 틀리면 탭 전체를 건너뛴다)로 나눈다.
 * - 수량이 0인 것만 빼면 온전한 행: 당일 전량 매도한 종목(옛 PC 앱이 내보냈다). 보유가 아니므로 어느 증권사든 뺀다.
 * - 형식이 틀린 API 증권사 행: 매매처럼 그 행만 뺀다. 단 온전한 API 행이 하나도 없으면 탭이 깨진 것으로 보고 빼지 않는다(탭 전체를 건너뛴다).
 */
function checkHoldingRows(recs: Record<string, string>[]): { items: Array<{ row: number; result: RowResult<HoldingImportRow> }>; dropped: Record<string, number> } {
  // 표시 번호를 그대로 둔다(빈 역맵) — 대체 행은 시트의 계좌 id를 그대로 저장하고, 화면에 넘길 때 별칭으로 내부 id(토스 accountSeq)로
  // 되돌린다(fallbackProvider.ts `toInternalAccountIds` — 별칭 탭이 나중에 와도 맞게, 이미 저장된 파일도 그대로 쓰게).
  const rows = recs.map((r, i) => {
    const input = holdingsRowToInput(r, new Map());
    const result: RowResult<HoldingImportRow> = parseHoldingImportRow(input);
    const soldOut = r.quantity.trim() !== '' && input.quantity === 0 && 'input' in parseHoldingImportRow({ ...input, quantity: 1 });
    return { row: i + 1, result, soldOut, broker: String(input.broker), api: isApiBroker(String(input.broker)) };
  });
  const anyApiOk = rows.some((r) => r.api && 'input' in r.result);
  const dropped: Record<string, number> = {};
  const items = rows.filter((r) => {
    const drop = r.soldOut || ('error' in r.result && r.api && anyApiOk);
    if (drop) dropped[r.broker] = (dropped[r.broker] ?? 0) + 1;
    return !drop;
  });
  return { items, dropped };
}

export function applySheetSnapshot(snap: SheetSnapshot, spreadsheetId?: string, opts: ApplyOptions = {}): ApplyResult {
  const meta = readMeta(snap.tabs.meta);
  if (!meta) return { ok: false, reason: 'meta' };
  // PC는 내보낼 때마다 Meta 시각을 새로 쓴다 — 시각이 같으면 내용도 같다.
  // 대체 보유·월평균 환율 파일은 손상되면 말없이 비워지는 캐시라(onCorrupt 'reset') 여기서 같은 내보내기의 것이 남아 있는지 본다 — 없으면 다시 반영해 채운다.
  if (opts.skipIfOlderThan && Date.parse(meta.exportedAt) < Date.parse(opts.skipIfOlderThan)) {
    return { ok: true, exportedAt: meta.exportedAt, usdKrwRate: meta.usdKrwRate, skipped: [], unchanged: true, older: true };
  }
  const kbLinked = opts.kbAccountId?.trim() || null;
  /** KB 계좌번호를 이 기기 KB 키의 표기로(같은 번호일 때만). */
  const localAccountId = <T extends string | null | undefined>(broker: unknown, accountId: T): T | string =>
    broker === 'kb' && kbLinked && typeof accountId === 'string' && sameAccountNumber(accountId, kbLinked) ? kbLinked : accountId;
  const taxTypes = readTaxTypes(snap.tabs.accountLabels, localAccountId);
  if (
    opts.unchangedIf &&
    opts.unchangedIf === meta.exportedAt &&
    readSheetFallback()?.exportedAt === meta.exportedAt &&
    readSheetFxMonthly()?.exportedAt === meta.exportedAt &&
    readSheetTrades()?.exportedAt === meta.exportedAt &&
    watchlistSeen(meta.exportedAt) &&
    // 세금 유형을 모르던 앱 버전이 이미 반영한 시트 — 앱을 올린 뒤 한 번 다시 반영한다.
    (taxTypes === null || JSON.stringify(taxTypes) === JSON.stringify(listAccountTaxTypes()))
  ) {
    return { ok: true, exportedAt: meta.exportedAt, usdKrwRate: meta.usdKrwRate, skipped: [], unchanged: true };
  }
  const skipped: TabSkip[] = [];
  // ---- 계좌 별칭(토스 표시 번호 → accountSeq 역맵도 여기서)
  let labels: AccountLabel[] | null = null;
  const labelRecs = tabRecords(snap, 'accountLabels', ACCOUNT_LABELS_SHEET_HEADER, skipped);
  if (labelRecs) {
    labels = validateAll<AccountLabel>(
      'accountLabels',
      labelRecs.map((r, i) => {
        const broker = r.broker.trim().toLowerCase();
        const accountId = r.accountId.trim();
        const ok = BROKER_IDS.includes(broker as BrokerId) && accountId !== '';
        const result: RowResult<AccountLabel> = ok
            ? { input: { broker: broker as BrokerId, accountId, label: r.label.trim() || undefined, accountNumber: r.accountNumber.trim() || undefined } }
            : { error: 'broker·accountId가 필요합니다.' };
        return { row: i + 1, result };
      }),
      skipped,
    );
    if (labels && kbLinked) {
      // 표기를 바꾼 뒤 같은 계좌가 두 줄이 되면 첫 줄만
      const seen = new Set<string>();
      labels = labels
        .map((l) => ({ ...l, accountId: localAccountId(l.broker, l.accountId) }))
        .filter((l) => {
          const k = `${l.broker}|${l.accountId}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
    }
  }
  const tossReverse = new Map<string, string>();
  // 별칭 탭을 건너뛴 회차는 지난번에 받은 별칭으로(PC는 별칭 없는 토스 계좌도 행을 쓴다 — 역맵의 유일한 출처).
  for (const l of labels ?? listAccountLabels()) if (l.broker === 'toss' && l.accountNumber) tossReverse.set(l.accountNumber, l.accountId);

  // ---- 보유 탭의 종목명(배당·매매에서도 쓰므로 먼저 읽는다). 필수 컬럼이 아니다 — 옛 시트에는 없고 그때는 빈칸으로 읽힌다.
  const holdingNames = new Map<string, string>();
  for (const r of cellsToRecords(['symbol', 'name'], snap.tabs.holdings ?? [])) {
    const symbol = r.symbol.trim().toUpperCase();
    const name = r.name.trim();
    // 코드와 같은 이름은 이름이 아니다(어댑터에 따라 name = symbol) — 매매 행·캐시의 진짜 이름을 가리지 않게 뺀다.
    if (name && symbol && name.toUpperCase() !== symbol) holdingNames.set(symbol, name);
  }

  // ---- 매매(이름 출처로도 쓴다 — API 증권사 행까지)
  const tradeRecs = tabRecords(snap, 'trades', TRADES_SHEET_HEADER, skipped);
  const sheetNames = new Map<string, string>();
  for (const r of tradeRecs ?? []) if (r.name.trim() && r.symbol.trim()) sheetNames.set(r.symbol.trim().toUpperCase(), r.name.trim());
  const localNames = new Map<string, string>();
  for (const x of [...listHoldings(), ...listDividends()]) if (x.name) localNames.set(x.symbol.toUpperCase(), x.name);
  const nameOf = (symbol: string): string =>
    holdingNames.get(symbol.trim().toUpperCase()) ??
    sheetNames.get(symbol.toUpperCase()) ??
    platform().stockNames.get(symbol)?.name ??
    localNames.get(symbol.toUpperCase()) ??
    symbol;

  let trades: ImportTradeInput[] | null = null;
  let apiTrades: Omit<SheetTrades, 'exportedAt'> | null = null;
  if (tradeRecs) {
    const inputs = tradeRecs.map((r, i) => ({ row: i + 1, input: tradesRowToInput({ ...r, executedAt: normalizeSheetDate(r.executedAt) }, tossReverse) }));
    const items = inputs
      .filter((x) => !isApiBroker(String(x.input.broker)))
      .map((x) => ({ row: x.row, result: parseTradeImportRow(x.input) }));
    trades = validateAll('trades', items, skipped)?.map((t) => ({ ...t, accountId: localAccountId(t.broker, t.accountId), name: t.name ?? nameOf(t.symbol) })) ?? null;
    // API 증권사 행은 보기만 하는 값이다 — 틀린 행 때문에 CSV 증권사 매매까지 건너뛰지 않게, 빼고 몇 건인지 적어 둔다.
    if (trades) {
      const rows = inputs.filter((x) => isApiBroker(String(x.input.broker))).map((x) => ({ row: x.row, result: parseTradeImportRow(x.input) }));
      const ok = rows.flatMap((x) => ('input' in x.result ? [toTrade(x.result.input, x.row, nameOf)] : []));
      // 온전한 행이 하나도 없으면 탭의 칸이 깨진 것이다 — 앞서 받은 매매를 빈 목록으로 덮지 않는다(보유의 `checkHoldingRows`와 같은 생각).
      if (rows.length > 0 && ok.length === 0 && readSheetTrades()?.trades.length) skipped.push({ tab: 'trades', reason: 'apiRows', rows: rows.map((x) => x.row) });
      else apiTrades = { trades: ok, dropped: rows.length - ok.length };
    }
  }

  // ---- 보유
  let holdingRows: HoldingImportRow[] | null = null;
  let droppedRows: Record<string, number> = {};
  const holdingRecs = tabRecords(snap, 'holdings', HOLDINGS_SHEET_HEADER, skipped);
  if (holdingRecs) {
    const checked = checkHoldingRows(holdingRecs);
    droppedRows = checked.dropped;
    holdingRows = validateAll('holdings', checked.items, skipped)?.map((h) => ({ ...h, accountId: localAccountId(h.broker, h.accountId) })) ?? null;
  }

  // ---- 배당
  let dividends: NewDividendInput[] | null = null;
  const dividendRecs = tabRecords(snap, 'dividends', DIVIDENDS_SHEET_HEADER, skipped);
  if (dividendRecs) {
    const items = dividendRecs.map((r, i) => ({ row: i + 1, result: parseDividendImportRow(dividendsRowToInput({ ...r, paidDate: normalizeSheetDate(r.paidDate) }, tossReverse)) }));
    dividends = validateAll('dividends', items, skipped)?.map((d) => ({ ...d, accountId: localAccountId(d.broker, d.accountId), name: nameOf(d.symbol) })) ?? null;
  }

  // ---- 스냅숏
  let snapshots: SnapshotRecord[] | null = null;
  const snapshotRecs = tabRecords(snap, 'snapshots', SNAPSHOTS_SHEET_HEADER, skipped);
  if (snapshotRecs) {
    // 총자산은 있을 수도 없을 수도 있는 컬럼(옛 PC의 시트엔 없다) — 빈칸·형식 오류면 그 값만 뺀다. `snapshotRecs`와 같은 행 순서.
    const totals = cellsToRecords(PHONE_SNAPSHOTS_SHEET_HEADER, snap.tabs.snapshots ?? []).map((r) => r.totalAssetsKrw.trim());
    const items = snapshotRecs.map((r, i) => {
      const total = totals[i] ? Number(totals[i]) : NaN;
      const rec = {
        date: normalizeSheetDate(r.date),
        totalMarketValueKrw: Number(r.totalMarketValueKrw.trim()),
        totalPurchaseAmountKrw: Number(r.totalPurchaseAmountKrw.trim()),
        totalProfitLossKrw: Number(r.totalProfitLossKrw.trim()),
        ...(Number.isFinite(total) ? { totalAssetsKrw: total } : {}),
      };
      const nums = [r.totalMarketValueKrw, r.totalPurchaseAmountKrw, r.totalProfitLossKrw].every((v) => v.trim() !== '');
      const ok = DATE_RE.test(rec.date) && nums && [rec.totalMarketValueKrw, rec.totalPurchaseAmountKrw, rec.totalProfitLossKrw].every(Number.isFinite);
      const result: RowResult<SnapshotRecord> = ok ? { input: rec } : { error: '날짜·금액 형식' };
      return { row: i + 1, result };
    });
    snapshots = validateAll<SnapshotRecord>('snapshots', items, skipped);
  }

  // ---- 월평균 환율(PC 배당 환산용)
  let fxRates: Record<string, number> | null = null;
  const fxRecs = tabRecords(snap, 'fxMonthly', FX_MONTHLY_SHEET_HEADER, skipped);
  if (fxRecs) {
    const items = fxRecs.map((r, i) => {
      const month = r.month.trim();
      const rateText = r.usdKrwRate.trim();
      const rate = Number(rateText);
      const ok = MONTH_RE.test(month) && rateText !== '' && Number.isFinite(rate) && rate > 0;
      const result: RowResult<[string, number]> = ok ? { input: [month, rate] } : { error: '달·환율 형식' };
      return { row: i + 1, result };
    });
    const rows = validateAll<[string, number]>('fxMonthly', items, skipped);
    fxRates = rows ? Object.fromEntries(rows) : null;
  }

  // ---- 관심종목. 탭이 아예 없는 것(옛 PC 앱)은 건너뛴 탭으로 치지 않는다 — 치면 자동 가져오기가 5분마다 전부 다시 쓴다. 화면이 PC 앱 업데이트를 안내한다.
  let watch: WatchRow[] | null = null;
  const watchMissing = snap.tabs.watchlist === undefined;
  const watchRecs = watchMissing ? null : tabRecords(snap, 'watchlist', WATCHLIST_SHEET_HEADER, skipped);
  if (watchRecs && watchRecs.length > WATCHLIST_MAX) skipped.push({ tab: 'watchlist', reason: 'rows', rows: [WATCHLIST_MAX + 1] });
  else if (watchRecs) {
    const rows = validateAll('watchlist', watchRecs.map((r, i) => ({ row: i + 1, result: parseWatchRow(r) })), skipped);
    const seen = new Set<string>();
    watch = rows?.sort((a, b) => a.order - b.order).filter((r) => !seen.has(r.entry.symbol) && seen.add(r.entry.symbol)) ?? null;
  }

  // ---- 쓰기(검사가 다 끝난 뒤)
  if (labels) replaceAllAccountLabels(labels);
  if (taxTypes) replaceAllAccountTaxTypes(taxTypes);
  if (trades) replaceAllTrades(trades, (t) => isApiBroker(t.broker));
  if (apiTrades) appStore<SheetTrades | null>(SHEET_TRADES_FILE, null, { onCorrupt: 'reset' }).write({ exportedAt: meta.exportedAt, ...apiTrades });
  if (holdingRows) {
    const now = new Date().toISOString();
    const full = holdingRows.map((h) => toHolding(h, nameOf(h.symbol), now));
    replaceAllHoldings(
      full.filter((h) => !isApiBroker(h.broker)),
      (h) => isApiBroker(h.broker),
    );
    const fallback: SheetFallback = { spreadsheetId, exportedAt: meta.exportedAt, fetchedAt: meta.fetchedAt, usdKrwRate: meta.usdKrwRate, holdings: full.filter((h) => isApiBroker(h.broker)), ...(Object.keys(droppedRows).length > 0 ? { dropped: droppedRows } : {}) };
    appStore<SheetFallback | null>(SHEET_FALLBACK_FILE, null, { onCorrupt: 'reset' }).write(fallback);
  }
  if (dividends) replaceAllDividends(dividends);
  if (snapshots) replaceAllSnapshots(snapshots);
  if (fxRates) {
    const fx: SheetFxMonthly = { spreadsheetId, exportedAt: meta.exportedAt, rates: fxRates };
    appStore<SheetFxMonthly | null>(SHEET_FX_MONTHLY_FILE, null, { onCorrupt: 'reset' }).write(fx);
  }
  const watchFile = appStore<SheetWatchlist | null>(SHEET_WATCHLIST_FILE, null, { onCorrupt: 'reset' });
  if (watch) {
    replaceAllWatchlist(watch.map((w) => w.entry));
    watchFile.write({ exportedAt: meta.exportedAt, targets: watch.map((w) => w.target).filter((t) => t.above !== null || t.below !== null) });
  } else if (watchMissing) {
    watchFile.write({ exportedAt: null, targets: [], ...watchFile.read(), missingAt: meta.exportedAt });
  }

  return { ok: true, exportedAt: meta.exportedAt, usdKrwRate: meta.usdKrwRate, skipped };
}

function toTrade(t: ImportTradeInput, row: number, nameOf: (symbol: string) => string): StoredTrade {
  return {
    broker: t.broker,
    accountId: t.accountId,
    id: t.id ?? `pc-${row}`,
    symbol: t.symbol,
    name: t.name ?? nameOf(t.symbol),
    side: t.side,
    quantity: t.quantity,
    price: t.price,
    amount: t.amount,
    currency: t.currency,
    commission: t.commission ?? null,
    tax: t.tax ?? null,
    executedAt: t.executedAt,
  };
}

function toHolding(h: HoldingImportRow, name: string, updatedAt: string): StoredHolding {
  const purchaseAmount = h.purchaseAmount ?? h.averagePurchasePrice * h.quantity;
  const marketValue = h.marketValue ?? 0;
  const profitLossAmount = marketValue - purchaseAmount;
  return {
    broker: h.broker,
    accountId: h.accountId,
    symbol: h.symbol,
    name,
    market: h.market ?? null,
    currency: h.currency,
    quantity: h.quantity,
    lastPrice: h.lastPrice ?? 0,
    averagePurchasePrice: h.averagePurchasePrice,
    purchaseAmount,
    marketValue,
    profitLossAmount,
    profitLossRate: purchaseAmount > 0 ? profitLossAmount / purchaseAmount : 0,
    commission: h.commission ?? null,
    tax: h.tax ?? null,
    memo: h.memo ?? null,
    updatedAt,
  };
}
