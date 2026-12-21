import { Router } from 'express';
import { fetchKbTradeHistory, isKbConfigured } from '@ultracat/korea-broker-api';
import { handleBrokerApiError } from './brokerApiError';
import { resolveKbAccountId } from '../core/routes/brokers';
import { upsertTrades } from '../db/tradesStore';
import { resolveStockNames } from '../stockNameResolver';
import { fetchKbTradesSplitByMonth, validateKbDateRange } from '../kbTradeHistory';

export const kbRouter = Router();

// 동기화 개념·계좌 결정(resolveKbAccountId)은 core/routes/brokers.ts 주석 참고. POST /sync-holdings는 코어로 옮겼다 — 여기는 매매내역 동기화만.

kbRouter.post('/sync-trades', async (req, res) => {
  if (!isKbConfigured()) {
    return res.status(409).json({ error: 'KB증권 API 키가 설정되지 않았습니다.' });
  }
  const { from, to } = req.body as { from?: unknown; to?: unknown };
  const invalid = validateKbDateRange(from, to);
  if (invalid || typeof from !== 'string' || typeof to !== 'string') {
    return res.status(400).json({ error: invalid ?? 'from/to(YYYY-MM-DD)가 필요합니다.' });
  }

  try {
    const resolved = await resolveKbAccountId(req.body);
    if ('error' in resolved) return res.status(400).json({ error: resolved.error });
    let trades = await fetchKbTradesSplitByMonth(from, to, fetchKbTradeHistory);

    // KB의 체결 내역(is_nm)이 어쩌다 비어 있는 행이 있으면(실측 미검증 — 연결된
    // 계좌가 비어 있어 non-zero 응답을 아직 못 봄, kbClient.ts 주석 참고) 토스→KIS→KB
    // 순서로 대체 조회한다 — routes/trades.ts와 같은 안전망.
    const missingNameSymbols = Array.from(new Set(trades.filter((t) => !t.name).map((t) => t.symbol)));
    if (missingNameSymbols.length > 0) {
      const { namesBySymbol } = await resolveStockNames(missingNameSymbols);
      trades = trades.map((t) => (t.name ? t : { ...t, name: namesBySymbol[t.symbol.toUpperCase()] ?? null }));
    }

    upsertTrades('kb', resolved.accountId, trades);
    res.json({ synced: trades.length, accountId: resolved.accountId });
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});
