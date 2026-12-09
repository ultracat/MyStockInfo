import { Router } from 'express';
import {
  listHoldings,
  replaceAllHoldings,
  replaceHoldingsFromImport,
  type UpsertHoldingInput,
} from '../db/holdingsStore';
import { resolveStockNames, resolveStockPrices } from '../stockNameResolver';
import { isTossConfigured } from '@ultracat/korea-broker-api';
import { BROKER_IDS } from '../knownBrokers';
import { loadSyncOwnership } from '../rowOwnership';
import type { ImportResult } from './importResult';
import type { BrokerId } from '../brokerIds';

export const holdingsStoreRouter = Router();

holdingsStoreRouter.get('/', (req, res) => {
  const broker = typeof req.query.broker === 'string' ? (req.query.broker as BrokerId) : undefined;
  const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
  res.json(listHoldings({ broker, accountId }));
});

interface ImportRowShape {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  currency: 'KRW' | 'USD';
  quantity: number;
  averagePurchasePrice: number;
  market?: string | null;
  lastPrice?: number;
  purchaseAmount?: number;
  marketValue?: number;
  commission?: number | null;
  tax?: number | null;
  memo?: string | null;
}

// 국내(KR) 심볼은 6자리다 — CSV에 "5930"처럼 앞자리 0이 빠진 채로 입력되면
// 이름/현재가 자동조회(토스 API)가 못 찾는다. market이 KR이고 숫자만 6자리
// 이하면 0으로 채워 6자리로 맞춘다. 해외 심볼(예: AAPL)이나 market이 KR이
// 아닌 행은 그대로 둔다.
export function normalizeSymbol(symbol: string, market: string | null | undefined): string {
  if (market === 'KR' && /^\d{1,6}$/.test(symbol)) {
    return symbol.padStart(6, '0');
  }
  return symbol;
}

function parseImportRowShape(body: unknown): { input: ImportRowShape } | { error: string } {
  const {
    broker,
    accountId,
    symbol,
    currency,
    quantity,
    averagePurchasePrice,
    market,
    lastPrice,
    purchaseAmount,
    marketValue,
    commission,
    tax,
    memo,
  } = (body ?? {}) as Record<string, unknown>;

  if (
    typeof broker !== 'string' ||
    !BROKER_IDS.includes(broker as BrokerId) ||
    typeof accountId !== 'string' ||
    !accountId ||
    typeof symbol !== 'string' ||
    !symbol ||
    (currency !== 'KRW' && currency !== 'USD') ||
    typeof quantity !== 'number' ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    typeof averagePurchasePrice !== 'number' ||
    !Number.isFinite(averagePurchasePrice) ||
    averagePurchasePrice < 0
  ) {
    return {
      error:
        `broker(${BROKER_IDS.join('|')}), accountId, symbol, currency(KRW|USD), ` +
        `quantity(양수), averagePurchasePrice(0 이상)가 필요합니다.`,
    };
  }

  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const numOrNull = (v: unknown): number | null | undefined =>
    v === null || v === '' || v === undefined ? undefined : num(v);
  const marketValueNorm = typeof market === 'string' && market ? market : null;

  return {
    input: {
      broker: broker as BrokerId,
      accountId,
      symbol: normalizeSymbol(symbol, marketValueNorm),
      currency,
      quantity,
      averagePurchasePrice,
      market: marketValueNorm,
      lastPrice: num(lastPrice),
      purchaseAmount: num(purchaseAmount),
      marketValue: num(marketValue),
      commission: numOrNull(commission) ?? null,
      tax: numOrNull(tax) ?? null,
      memo: typeof memo === 'string' && memo.trim() ? memo.trim() : null,
    },
  };
}

// CSV 가져오기 — name(종목명)은 CSV에 없다(배당금과 같은 이유: 심볼로 자동조회).
// lastPrice/marketValue/profitLossAmount/profitLossRate 넷 다 사용자가 CSV/시트에
// 뭘 적어놨든 서버가 항상 다시 계산해서 덮어쓴다 — broker/accountId/symbol/
// quantity/averagePurchasePrice/currency/market만 채운 최소 CSV도 지원하려는
// 목적이자, 화면에 보이는 평가금액/손익이 항상 실제 시세 기준이게 하려는 목적
// 둘 다다. **lastPrice/marketValue는 API(토스→KIS) 시세 조회가 성공하면 그
// 값을 우선한다** — CSV/시트의 값은 API로 그 종목을 못 찾을 때만(해외 종목,
// 토스 미연동 등) 쓰이는 폴백이다. 예전엔 반대로(CSV 값 우선, API는 값이 없을
// 때만) 짜여 있었는데, "평가금액이 항상 접근 가능한 API로 자동 계산돼야 한다"는
// 요청으로 뒤집었다. **profitLossAmount/profitLossRate는 폴백조차 없다** —
// marketValue-purchaseAmount의 순수 산술 결과라 항상 그 둘로부터 다시 계산한다
// (CSV/시트에 값이 있어도 무조건 무시). 이름 조회 실패는 행을 실패
// 처리하지만, 현재가 조회 실패는 그냥 0으로 남긴다 — 이름은 화면 표시에
// 필수지만 현재가는 부가 정보라 없다고 가져오기 자체를 막을 이유가 없다.
// 가져오기는 "덮어쓰기"다 — replaceHoldingsFromImport 참고: CSV에 등장한
// (broker,accountId)마다 기존 저장 행을 전부 지우고 이번 CSV로 교체한다.
// 같은 CSV를 여러 번 가져와도 계속 누적되지 않는다. 단 실패한 행의 종목은 기존
// 저장 행을 남긴다(failedKeys) — 이번에 못 읽은 종목이 교체에 휩쓸려 지워지지 않게.
// 단 같은 종목의 다른 행이 이번에 성공했으면 남기지 않는다(이중 집계 방지).
//
// google/sheetsSync.ts도 Sheets에서 읽은 행을 이 함수에 그대로 넘겨 재사용한다
// (검증/자동조회 로직을 두 곳에 중복시키지 않기 위해 라우트 핸들러에서 분리) —
// options.fullReplace가 true면(Sheets 가져오기 전용) 시트에 없는 다른 수동 계좌까지
// 포함해 시트 내용으로 통째로 교체한다(CSV 가져오기는 계속 기본 동작인 부분 병합 —
// false). 어느 쪽이든 API·동기화 계좌 행은 건너뛴다(src/rowOwnership.ts) —
// 이름/시세 조회 전에 걸러서 쓰지도 않을 행 때문에 API를 부르지 않는다.
export async function importHoldingsRecords(
  records: unknown[],
  options?: { fullReplace?: boolean }
): Promise<ImportResult> {
  const isSyncOwned = await loadSyncOwnership();
  const shapeResults = records.map((r, i) => ({ row: i + 1, ...parseImportRowShape(r) }));
  const shapedRows = shapeResults.filter((r): r is { row: number; input: ImportRowShape } => 'input' in r);
  const validRows = shapedRows.filter((r) => !isSyncOwned(r.input.broker, r.input.accountId));
  const skipped = shapedRows.length - validRows.length;
  const failed: Array<{ row: number; error: string }> = shapeResults
    .filter((r): r is { row: number; error: string } => 'error' in r)
    .map(({ row, error }) => ({ row, error }));
  // 실패한 행이 가리키는 종목 — CSV 부분 병합에서 그 종목의 기존 행을 지우지 않게 모은다.
  // 형식 오류 행도 broker·accountId·symbol 문자열만 읽히면 포함한다.
  const failedKeys: Array<{ broker: string; accountId: string; symbol: string }> = [];
  shapeResults.forEach((r, i) => {
    if (!('error' in r)) return;
    const { broker, accountId, symbol, market } = (records[i] ?? {}) as Record<string, unknown>;
    if (typeof broker === 'string' && typeof accountId === 'string' && typeof symbol === 'string' && symbol) {
      failedKeys.push({
        broker,
        accountId,
        symbol: normalizeSymbol(symbol, typeof market === 'string' ? market : null),
      });
    }
  });

  const uniqueSymbols = Array.from(new Set(validRows.map((r) => r.input.symbol)));
  const [{ namesBySymbol, unresolved }, { pricesBySymbol }] = await Promise.all([
    resolveStockNames(uniqueSymbols),
    resolveStockPrices(uniqueSymbols),
  ]);

  const toUpsert: UpsertHoldingInput[] = [];
  for (const { row, input } of validRows) {
    const key = input.symbol.toUpperCase();
    const name = namesBySymbol[key];
    if (!name) {
      failedKeys.push({ broker: input.broker, accountId: input.accountId, symbol: input.symbol });
      failed.push({
        row,
        error:
          unresolved.has(key) && !isTossConfigured()
            ? `종목명 자동조회 실패: 토스증권 연동이 필요합니다. ('${input.symbol}')`
            : `종목명 자동조회 실패: '${input.symbol}' 종목을 찾을 수 없습니다.`,
      });
      continue;
    }

    const purchaseAmount = input.purchaseAmount ?? input.averagePurchasePrice * input.quantity;
    const resolvedPrice = pricesBySymbol[key];
    // lastPrice/marketValue는 API(토스→KIS)로 시세를 조회할 수 있으면 그 값을
    // 항상 우선한다 — CSV/시트에 사용자가 다른 값을 적어놨어도 무시한다. 예전엔
    // 반대로(사용자 입력 우선, API는 값이 없을 때만 보충) 짜여 있었는데, "평가금액/
    // 손익금액/손익률은 항상 접근 가능한 API로 자동 계산돼야 한다"는 요청으로
    // 우선순위를 뒤집었다 — 사용자가 시트에 오래된/잘못된 값(placeholder 0 포함)을
    // 남겨둬도 API가 그 종목 시세를 조회할 수 있는 한 항상 최신값으로 덮어써야
    // 한다. API로 못 찾을 때만(해외 종목이라 KIS가 안 되는 경우, 토스 미연동 등)
    // 사용자가 적어둔 값으로 폴백하고, 그마저 없으면 0이다.
    const lastPrice = resolvedPrice ?? input.lastPrice ?? 0;
    const marketValue = resolvedPrice !== undefined ? input.quantity * resolvedPrice : (input.marketValue ?? 0);
    // profitLossAmount/profitLossRate는 marketValue-purchaseAmount로부터 100%
    // 계산되는 값이라 독립적인 override를 절대 허용하지 않는다 — 손익은 항상
    // 그 둘의 산술 결과여야 한다. CSV/Google Sheets에 값이 들어 있어도(과거엔
    // 여기도 override였음) 무시하고 항상 다시 계산한다 — 안 그러면 사용자가
    // 시트에 placeholder로 0을 적어 넣은 새 행이 실제 marketValue/purchaseAmount가
    // 채워진 뒤에도 영원히 0으로 고정되는 버그가 생긴다(실사용자 리포트로 발견,
    // 2026-09-18).
    const profitLossAmount = marketValue - purchaseAmount;
    const profitLossRate = purchaseAmount > 0 ? profitLossAmount / purchaseAmount : 0;

    toUpsert.push({ ...input, name, purchaseAmount, lastPrice, marketValue, profitLossAmount, profitLossRate });
  }

  failed.sort((a, b) => a.row - b.row);

  if (options?.fullReplace) {
    // 전체 교체라 한 행이라도 실패하면 아무것도 안 바꾼다 — 일부만 반영하면 실패한
    // 행(예: 일시적인 종목명 조회 실패)이 경고 없이 로컬에서 지워진다.
    if (failed.length > 0) return { added: 0, failed, skipped, aborted: true };
    // 시트의 행이 전부 API·동기화 계좌 것이라 옮길 수동 행이 하나도 없으면, 수동
    // 행을 "시트에서 다 지웠다"기보다 탭을 잘못 고른 경우가 많아 건드리지 않는다
    // (시트가 진짜로 비어 있으면 records.length가 0이라 이 조건에 안 걸림).
    if (toUpsert.length === 0 && records.length > 0) return { added: 0, failed, skipped };
    replaceAllHoldings(toUpsert, (h) => isSyncOwned(h.broker, h.accountId));
    return { added: toUpsert.length, failed, skipped };
  }

  // 이번 가져오기에서 성공한 행이 하나라도 있는 종목은 남기지 않는다 — 한 종목이 여러
  // 행(IRP 개인·회사 부담분 등)으로 나뉘어 일부만 실패하면, 기존 행을 남기고 새 행까지
  // 더해 같은 종목이 이중으로 잡힌다. 그 종목은 성공한 새 행으로 교체되고 실패 행은 failed로 알린다.
  const importedKeys = new Set(toUpsert.map((h) => `${h.broker}:${h.accountId}:${h.symbol.toUpperCase()}`));
  const keep = failedKeys.filter((k) => !importedKeys.has(`${k.broker}:${k.accountId}:${k.symbol.toUpperCase()}`));
  replaceHoldingsFromImport(toUpsert, keep);
  return { added: toUpsert.length, failed, skipped };
}

// Express 4는 async 핸들러의 예외를 잡지 않는다 — next(err)로 server.ts 전역 오류 처리기에 넘긴다.
holdingsStoreRouter.post('/import', async (req, res, next) => {
  const records = (req.body as { records?: unknown })?.records;
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ error: 'records(배열)가 필요합니다.' });
  }
  try {
    res.json(await importHoldingsRecords(records));
  } catch (err) {
    next(err);
  }
});
