import {
  ACCOUNT_LABELS_SHEET_HEADER,
  BROKER_IDS,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  KNOWN_BROKERS,
  META_SHEET_HEADER,
  SHEET_SCHEMA_VERSION,
  SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  appStore,
  cellsToRecords,
  dividendsRowToInput,
  holdingsRowToInput,
  listAccountLabels,
  listDividends,
  listHoldings,
  missingColumns,
  parseDividendImportRow,
  parseHoldingImportRow,
  parseTradeImportRow,
  platform,
  replaceAllAccountLabels,
  replaceAllDividends,
  replaceAllHoldings,
  replaceAllSnapshots,
  replaceAllTrades,
  tradesRowToInput,
  type AccountLabel,
  type BrokerId,
  type HoldingImportRow,
  type ImportTradeInput,
  type NewDividendInput,
  type SheetTab,
  type SnapshotRecord,
  type StoredHolding,
} from '@mystock/backend/core';
import type { SheetSnapshot } from './sheetsClient';

// 시트 → 폰 저장소 반영(순수 계산 + 코어 저장소 함수). 규칙(설계 5절·5-1, 4단계 계획 작업 4):
//  1. Meta 탭이 있고 schemaVersion이 '1', exportedAt이 비지 않은 ISO 시각일 때만 반영한다 — 아니면(PC가 내보내는 중·옛 PC·다른 시트) 아무것도 안 바꾼다.
//  2. 데이터 탭이 없거나(빈 탭 포함 — PC 수동 탭 내보내기는 지운 뒤 쓴다) 헤더 컬럼이 모자라거나 형식이 틀린 행이 하나라도 있으면
//     **그 탭만** 건너뛰고 이전 로컬 데이터를 둔다. 헤더만 있는 탭은 정말 빈 것(비운다).
//  3. 배당·계좌 별칭·스냅숏은 통째 교체(폰은 배당 동기화·스냅숏 쓰기를 하지 않는다). CSV 전용 증권사(KB 포함)의 보유·매매도 통째 교체 —
//     폰이 실시간 조회로 쓴 API 증권사 행은 남긴다. API 증권사 보유 행은 전부 대체 보유 저장소(sheetFallback.json)로 — 키가 있는 증권사도
//     (조회 실패 때 쓰도록). 화면에 넣을지는 작업 5가 정한다. API 증권사 매매는 폰이 받지 않는다.
//     FxMonthly(PC 배당 환산용 월평균 환율)는 sheetFxMonthly.json으로 통째 교체.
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
  usdKrwRate: number | null;
  holdings: StoredHolding[];
}

export function readSheetFallback(): SheetFallback | null {
  return appStore<SheetFallback | null>(SHEET_FALLBACK_FILE, null, { onCorrupt: 'reset' }).read();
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

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export type TabSkipReason = 'missing' | 'header' | 'rows';

export interface TabSkip {
  tab: SheetTab;
  reason: TabSkipReason;
  /** reason 'rows' — 틀린 행 번호(헤더 다음 줄이 1). */
  rows?: number[];
}

export type ApplyResult =
  | { ok: true; exportedAt: string; usdKrwRate: number | null; skipped: TabSkip[] }
  | { ok: false; reason: 'meta' };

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

function readMeta(rows: string[][] | undefined): { exportedAt: string; usdKrwRate: number | null } | null {
  if (!rows || missingColumns(META_SHEET_HEADER, rows).length > 0) return null;
  const meta = new Map(cellsToRecords(META_SHEET_HEADER, rows).map((r) => [r.key.trim(), r.value.trim()]));
  if (meta.get('schemaVersion') !== String(SHEET_SCHEMA_VERSION)) return null;
  const exportedAt = meta.get('exportedAt') ?? '';
  if (!ISO_RE.test(exportedAt) || Number.isNaN(Date.parse(exportedAt))) return null;
  const rate = Number(meta.get('usdKrwRate') ?? '');
  return { exportedAt, usdKrwRate: (meta.get('usdKrwRate') ?? '') !== '' && Number.isFinite(rate) && rate > 0 ? rate : null };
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

export function applySheetSnapshot(snap: SheetSnapshot, spreadsheetId?: string): ApplyResult {
  const meta = readMeta(snap.tabs.meta);
  if (!meta) return { ok: false, reason: 'meta' };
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
  if (tradeRecs) {
    const items = tradeRecs
      .map((r, i) => ({ row: i + 1, input: tradesRowToInput({ ...r, executedAt: normalizeSheetDate(r.executedAt) }, tossReverse) }))
      .filter((x) => !isApiBroker(String(x.input.broker)))
      .map((x) => ({ row: x.row, result: parseTradeImportRow(x.input) }));
    trades = validateAll('trades', items, skipped)?.map((t) => ({ ...t, name: t.name ?? nameOf(t.symbol) })) ?? null;
  }

  // ---- 보유
  let holdingRows: HoldingImportRow[] | null = null;
  const holdingRecs = tabRecords(snap, 'holdings', HOLDINGS_SHEET_HEADER, skipped);
  if (holdingRecs) {
    // 표시 번호를 그대로 둔다(빈 역맵) — 대체 행은 시트의 계좌 id를 그대로 쓴다(Review Focus 1).
    const items = holdingRecs.map((r, i) => ({ row: i + 1, result: parseHoldingImportRow(holdingsRowToInput(r, new Map())) }));
    holdingRows = validateAll('holdings', items, skipped);
  }

  // ---- 배당
  let dividends: NewDividendInput[] | null = null;
  const dividendRecs = tabRecords(snap, 'dividends', DIVIDENDS_SHEET_HEADER, skipped);
  if (dividendRecs) {
    const items = dividendRecs.map((r, i) => ({ row: i + 1, result: parseDividendImportRow(dividendsRowToInput({ ...r, paidDate: normalizeSheetDate(r.paidDate) }, tossReverse)) }));
    dividends = validateAll('dividends', items, skipped)?.map((d) => ({ ...d, name: nameOf(d.symbol) })) ?? null;
  }

  // ---- 스냅숏
  let snapshots: SnapshotRecord[] | null = null;
  const snapshotRecs = tabRecords(snap, 'snapshots', SNAPSHOTS_SHEET_HEADER, skipped);
  if (snapshotRecs) {
    const items = snapshotRecs.map((r, i) => {
      const rec = {
        date: normalizeSheetDate(r.date),
        totalMarketValueKrw: Number(r.totalMarketValueKrw.trim()),
        totalPurchaseAmountKrw: Number(r.totalPurchaseAmountKrw.trim()),
        totalProfitLossKrw: Number(r.totalProfitLossKrw.trim()),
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

  // ---- 쓰기(검사가 다 끝난 뒤)
  if (labels) replaceAllAccountLabels(labels);
  if (trades) replaceAllTrades(trades, (t) => isApiBroker(t.broker));
  if (holdingRows) {
    const now = new Date().toISOString();
    const full = holdingRows.map((h) => toHolding(h, nameOf(h.symbol), now));
    replaceAllHoldings(
      full.filter((h) => !isApiBroker(h.broker)),
      (h) => isApiBroker(h.broker),
    );
    const fallback: SheetFallback = { spreadsheetId, exportedAt: meta.exportedAt, usdKrwRate: meta.usdKrwRate, holdings: full.filter((h) => isApiBroker(h.broker)) };
    appStore<SheetFallback | null>(SHEET_FALLBACK_FILE, null, { onCorrupt: 'reset' }).write(fallback);
  }
  if (dividends) replaceAllDividends(dividends);
  if (snapshots) replaceAllSnapshots(snapshots);
  if (fxRates) {
    const fx: SheetFxMonthly = { spreadsheetId, exportedAt: meta.exportedAt, rates: fxRates };
    appStore<SheetFxMonthly | null>(SHEET_FX_MONTHLY_FILE, null, { onCorrupt: 'reset' }).write(fx);
  }

  return { ok: true, exportedAt: meta.exportedAt, usdKrwRate: meta.usdKrwRate, skipped };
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
