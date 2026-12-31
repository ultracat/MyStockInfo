import { Router, type Request, type Response } from 'express';
import { asyncRoute } from './asyncRoute';
import { fetchDayQuotes, MAX_DAY_QUOTE_SYMBOLS } from '../dayQuotes';
import { fetchLastPrices } from '../lastPrices';

export const quotesRouter = Router();

/** `?symbols=A,B` — 비었거나 너무 많으면 400으로 답하고 null. */
function symbolsOf(req: Request, res: Response): string[] | null {
  const raw = typeof req.query.symbols === 'string' ? req.query.symbols : '';
  const symbols = raw.split(',').filter((s) => s.trim());
  if (symbols.length > 0 && symbols.length <= MAX_DAY_QUOTE_SYMBOLS) return symbols;
  res.status(400).json({ error: symbols.length === 0 ? 'symbols가 필요합니다.' : `종목은 한 번에 ${MAX_DAY_QUOTE_SYMBOLS}개까지입니다.` });
  return null;
}

// 대시보드 "오늘 손익"의 빈칸용 현재가·전일 종가(dayQuotes.ts). 받을 수 없는 종목은 조용히 빠진다 — 화면은 "—"로 둔다.
quotesRouter.get('/day', asyncRoute(async (req, res) => {
  const symbols = symbolsOf(req, res);
  if (symbols) res.json(await fetchDayQuotes(symbols));
}));

// 실현손익 "판 뒤 주가"용 마지막 가격(lastPrices.ts) — 전일 종가가 필요 없어 종목별 일봉을 부르지 않고, 거래가 멈춘 종목도 마지막 체결 시각과 함께 준다.
quotesRouter.get('/last', asyncRoute(async (req, res) => {
  const symbols = symbolsOf(req, res);
  if (symbols) res.json(await fetchLastPrices(symbols));
}));
