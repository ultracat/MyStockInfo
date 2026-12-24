import { appStore } from '../core/platform';
import type { BrokerId } from '../brokerIds';
import { type HoldingPosition as BrokerHoldingPosition } from '@ultracat/korea-broker-api';

/** 저장소에 넣는 포지션 — 증권사 포지션에 CSV 가져오기 전용 `memo`를 더한 것(예: IRP 계좌의 "개인납입액"/"회사납입액" —
 *  같은 심볼이 한 계좌에 여러 행일 때 구분하는 자유 텍스트). 라이브 증권사 어댑터는 채우지 않는다. */
export type HoldingPosition = BrokerHoldingPosition & { memo?: string | null };

export interface StoredHolding {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  averagePurchasePrice: number;
  purchaseAmount: number;
  marketValue: number;
  profitLossAmount: number;
  profitLossRate: number;
  commission: number | null;
  tax: number | null;
  /** CSV 가져오기에서만 쓰인다(예: IRP 계좌의 "개인납입액"/"회사납입액") — 같은
   *  심볼이 한 계좌에 여러 행으로 존재할 때 화면에 구분해 보여주기 위한 자유 텍스트. */
  memo: string | null;
  /** 이 행의 **내용이 마지막으로 바뀐** 조회·가져오기 시각. 값이 같은 조회는 올리지 않으므로 "마지막으로 받은 시각"은 `holdingFetchTimes()`로 읽는다. */
  updatedAt: string;
}

export interface UpsertHoldingInput {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  market?: string | null;
  currency?: string | null;
  quantity: number;
  lastPrice?: number;
  averagePurchasePrice: number;
  purchaseAmount?: number;
  marketValue?: number;
  profitLossAmount?: number;
  profitLossRate?: number;
  commission?: number | null;
  tax?: number | null;
  memo?: string | null;
}

function store() {
  return appStore<StoredHolding[]>('holdings.json', []);
}

export function listHoldings(filter?: { broker?: BrokerId; accountId?: string }): StoredHolding[] {
  return store()
    .read()
    .filter((h) => (filter?.broker ? h.broker === filter.broker : true))
    .filter((h) => (filter?.accountId ? h.accountId === filter.accountId : true));
}

// ---- 마지막으로 **받은** 시각 — `updatedAt`은 내용이 바뀔 때만 새로 적혀(값이 같으면 저장을 건너뛴다) 휴장일·움직임 없는 종목은 방금 받았어도 옛날로
// 보인다. 그래서 "받았는데 그대로였다"만 작은 파일에 따로 적는다. holdings.json을 다시 쓰지 않으므로 자동 내보내기(google/autoExport.ts
// WATCHED_FILES — 이 파일은 일부러 넣지 않는다)를 깨우지 않는다. 휴대폰용 내보내기의 "PC 기준" 시각이 쓴다. 노트: notes/Google-Sheets.md
const FETCH_MARKS_FILE = 'holdings-fetched.json';
/** 표시를 다시 쓰는 최소 간격 — 1분 자동 새로고침마다 쓰지 않게. 그만큼 시각이 실제보다 이를 수 있다(늦지는 않다). */
const FETCH_MARK_INTERVAL_MS = 10 * 60_000;

interface FetchMark {
  broker: BrokerId;
  accountId: string;
  /** 온전히 받았고 값이 그대로였던 마지막 조회. */
  fetchedAt: string;
  /** 그때 있던 행들의 `updatedAt`(중복 없이) — 이 값을 가진 행에만 `fetchedAt`이 맞다(그 뒤 바뀐 행·백업에서 복원한 행은 제 `updatedAt`을 쓴다). */
  rowTimes: string[];
}

function fetchMarkStore() {
  return appStore<FetchMark[]>(FETCH_MARKS_FILE, [], { onCorrupt: 'reset' });
}

function readFetchMarks(): FetchMark[] {
  const marks = fetchMarkStore().read();
  return Array.isArray(marks) ? marks.filter((m) => m && Array.isArray(m.rowTimes)) : [];
}

function markUnchangedFetch(broker: BrokerId, accountId: string, rows: StoredHolding[], now: string): void {
  if (rows.length === 0) return;
  try {
    const marks = readFetchMarks();
    const isThis = (m: FetchMark) => m.broker === broker && m.accountId === accountId;
    const rowTimes = [...new Set(rows.map((h) => h.updatedAt))].sort();
    const prev = marks.find(isThis);
    const age = prev ? Date.parse(now) - Date.parse(prev.fetchedAt) : NaN;
    if (prev && age >= 0 && age < FETCH_MARK_INTERVAL_MS && JSON.stringify(prev.rowTimes) === JSON.stringify(rowTimes)) return;
    fetchMarkStore().write([...marks.filter((m) => !isThis(m)), { broker, accountId, fetchedAt: now, rowTimes }]);
  } catch (err) {
    // 시각이 실제보다 옛것으로 남을 뿐이다 — 조회·동기화를 실패시키지 않는다.
    console.warn('[holdings-store] 조회 시각 기록 실패:', (err as Error)?.name);
  }
}

/** 저장된 보유 행을 증권사에서 마지막으로 받은 시각(ms)을 알려 주는 함수. 읽을 수 없거나 앞날의 시각(시계가 틀렸던 때)뿐이면 null = 모름. */
export function holdingFetchTimes(): (h: StoredHolding) => number | null {
  const marks = readFetchMarks();
  const now = Date.now();
  return (h) => {
    const mark = marks.find((m) => m.broker === h.broker && m.accountId === h.accountId && m.rowTimes.includes(h.updatedAt));
    const times = [Date.parse(h.updatedAt), mark ? Date.parse(mark.fetchedAt) : NaN].filter((t) => t <= now);
    return times.length > 0 ? Math.max(...times) : null;
  };
}

/** `updatedAt`을 뺀 내용이 같은지 비교 — 같은 호출에서 만든 객체끼리라 키 순서가
 *  항상 같으므로 `JSON.stringify` 비교로 충분하다(순서가 달라질 수 있는 입력이면
 *  오탐 가능성이 있지만, 그래도 "달라졌다"고 오판해 다시 쓰는 쪽으로만 안전하게
 *  어긋난다 — 데이터가 틀리게 저장될 위험은 없음). */
function sameHoldingsIgnoringUpdatedAt(a: StoredHolding[], b: StoredHolding[]): boolean {
  if (a.length !== b.length) return false;
  const strip = (h: StoredHolding) => {
    const { updatedAt, ...rest } = h;
    return rest;
  };
  return JSON.stringify(a.map(strip)) === JSON.stringify(b.map(strip));
}

/** 실시간 동기화(core/routes/brokers.ts `/holdings/:broker/:accountId`)용 — 해당 (broker,accountId)의 기존 행을 전부
 *  지우고 방금 받아온 포지션으로 교체한다. 보유종목은 "현재 상태"의 스냅샷이지
 *  누적 히스토리가 아니므로, 팔아서 사라진 종목이 로컬 DB에 유령처럼 남지 않게
 *  이렇게 전체 교체한다.
 *
 *  **내용이 전과 같으면 쓰기 자체를 건너뛴다** — 이 함수는 보유종목 화면을 열
 *  때마다(`core/routes/brokers.ts`(`/holdings/:broker/:accountId`)의 write-through) 호출되는데, 30초 캐시
 *  (`responseCache.ts`의 `PORTFOLIO_TTL_MS`) 때문에 짧은 시간 안에 화면을 오가면
 *  같은 데이터로 반복 호출된다. 그때마다 전체 파일을 다시 stringify+쓰기 하는 건
 *  이 백엔드가 Electron 메인 프로세스 안에서 돈다는 점(루트 CLAUDE.md 참고)을
 *  생각하면 불필요한 비용이다(받은 시각만 `markUnchangedFetch`로 따로 적는다) — `positions.map`이 매번 새 배열/객체를 만들어서
 *  참조 비교로는 못 거르므로, 내용을 직접 비교한다.
 *
 *  `keepMarkets`(= `PortfolioOverview.failedMarkets`): 이번 조회에서 **그 시장만 실패한 부분 결과**일 때, 그 시장의
 *  기존 저장 행은 지우지 않고 그대로 둔다(예: 해외 잔고 조회 실패 → 미국 행 유지, 국내 행만 교체). 실패한 시장의
 *  종목이 혹시 positions에 섞여 와도 쓰지 않는다 — 그 시장의 원천은 이번엔 기존 저장 행이다. */
export function replaceSnapshot(
  broker: BrokerId,
  accountId: string,
  positions: HoldingPosition[],
  options?: { keepMarkets?: string[] }
): void {
  const keep = new Set(options?.keepMarkets ?? []);
  const isKeptMarket = (market: string | null) => market !== null && keep.has(market);
  const now = new Date().toISOString();
  const current = store().read();
  const existing = current.filter((h) => h.broker === broker && h.accountId === accountId);
  const kept = existing.filter((h) => isKeptMarket(h.market));
  const replaced: StoredHolding[] = positions.filter((p) => !isKeptMarket(p.market)).map((p) => ({
    broker,
    accountId,
    symbol: p.symbol,
    name: p.name,
    market: p.market,
    currency: p.currency,
    quantity: p.quantity,
    lastPrice: p.lastPrice,
    averagePurchasePrice: p.averagePurchasePrice,
    purchaseAmount: p.purchaseAmount,
    marketValue: p.marketValue,
    profitLossAmount: p.profitLossAmount,
    profitLossRate: p.profitLossRate,
    commission: p.commission,
    tax: p.tax,
    memo: p.memo ?? null,
    updatedAt: now,
  }));
  // 유지 행은 교체 행 뒤에 붙인다 — 순서가 기존과 달라 아래 비교가 "달라졌다"로 나와도 한 번 더 쓸 뿐 데이터는 같다.
  const fresh = [...replaced, ...kept];
  if (sameHoldingsIgnoringUpdatedAt(existing, fresh)) {
    // 일부 시장을 못 받아 옛 행을 남겼으면 "받았다"로 적지 않는다.
    if (kept.length === 0) markUnchangedFetch(broker, accountId, existing, now);
    return;
  }

  store().write([...current.filter((h) => !(h.broker === broker && h.accountId === accountId)), ...fresh]);
}

/** CSV 가져오기 전용 — 가져온 CSV에 등장한 (broker,accountId) 조합마다, 그 계좌의
 *  기존 저장 행을 전부 지우고 이번 CSV로 받은 행으로 통째로 교체한다(실시간
 *  동기화 `replaceSnapshot`과 같은 "덮어쓰기" 방식 — CSV를 다시 가져오면 이전에
 *  넣어둔 행이 계속 누적되는 게 아니라 이번 CSV 내용이 곧 그 계좌의 전체가 된다).
 *  CSV에 등장하지 않은 다른 (broker,accountId)는 건드리지 않는다 — 계좌 하나만
 *  다시 가져와도 다른 계좌 데이터가 사라지지 않게.
 *
 *  같은 심볼이 CSV에 여러 번 나와도(예: IRP 계좌의 "개인납입액"/"회사납입액") 행별로
 *  식별해 병합하지 않고 CSV에 있는 그대로 각각 별도 행이 된다 — memo는 화면에
 *  구분 표시하기 위한 자유 텍스트일 뿐, 더 이상 행 식별에 쓰이지 않는다. */
function toStoredHolding(row: UpsertHoldingInput, now: string): StoredHolding {
  return {
    broker: row.broker,
    accountId: row.accountId,
    symbol: row.symbol,
    name: row.name,
    market: row.market ?? null,
    currency: row.currency ?? null,
    quantity: row.quantity,
    lastPrice: row.lastPrice ?? 0,
    averagePurchasePrice: row.averagePurchasePrice,
    purchaseAmount: row.purchaseAmount ?? row.averagePurchasePrice * row.quantity,
    marketValue: row.marketValue ?? 0,
    profitLossAmount: row.profitLossAmount ?? 0,
    profitLossRate: row.profitLossRate ?? 0,
    commission: row.commission ?? null,
    tax: row.tax ?? null,
    memo: row.memo?.trim() || null,
    updatedAt: now,
  };
}

/** `keep`: 이번 가져오기에서 **실패한** 행의 (broker, accountId, symbol) — 교체되는 계좌라도
 *  이 종목의 기존 저장 행은 남긴다. 실패 행(일시적인 종목명 조회 실패·형식 오류)은 "이번 CSV에서
 *  빠진 종목"이 아니라 "이번에 읽지 못한 종목"이라, 계좌 통째 교체에 휩쓸려 지워지면 안 된다. */
export function replaceHoldingsFromImport(
  rows: UpsertHoldingInput[],
  keep: ReadonlyArray<{ broker: string; accountId: string; symbol: string }> = []
): void {
  const now = new Date().toISOString();
  const touchedAccounts = new Set(rows.map((r) => `${r.broker}:${r.accountId}`));
  const keepKeys = new Set(keep.map((k) => `${k.broker}:${k.accountId}:${k.symbol.toUpperCase()}`));
  const fresh: StoredHolding[] = rows.map((row) => toStoredHolding(row, now));

  store().update((current) => [
    ...current.filter(
      (h) =>
        !touchedAccounts.has(`${h.broker}:${h.accountId}`) ||
        keepKeys.has(`${h.broker}:${h.accountId}:${h.symbol.toUpperCase()}`)
    ),
    ...fresh,
  ]);
}

/** Google Sheets 가져오기 전용 — `preserve`가 true인 기존 행(API·동기화 계좌,
 *  src/rowOwnership.ts)만 남기고 나머지 전부를 rows로 통째로 교체한다(위
 *  replaceHoldingsFromImport는 CSV에 등장한 (broker,accountId)만 덮어쓰지만, 이건
 *  시트에 없는 수동 계좌까지 지운다). Sheets 내보내기가 매번 로컬 전체를 시트에
 *  덮어쓰는 것과 대칭을 이루도록, 가져오기도 시트 내용을 수동 행의 유일한 진실로
 *  취급한다(부분 병합이 아님) — 사용자가 명시적으로 요청한 동작. */
export function replaceAllHoldings(rows: UpsertHoldingInput[], preserve: (h: StoredHolding) => boolean): void {
  const now = new Date().toISOString();
  store().update((current) => [...current.filter(preserve), ...rows.map((row) => toStoredHolding(row, now))]);
}
