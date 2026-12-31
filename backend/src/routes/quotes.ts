import { Router } from 'express';
import { asyncRoute } from './asyncRoute';
import { fetchDayQuotes, MAX_DAY_QUOTE_SYMBOLS } from '../dayQuotes';

export const quotesRouter = Router();

// 대시보드 "오늘 손익"의 빈칸용 현재가·전일 종가(dayQuotes.ts). 받을 수 없는 종목은 조용히 빠진다 — 화면은 "—"로 둔다.
quotesRouter.get('/day', asyncRoute(async (req, res) => {
  const raw = typeof req.query.symbols === 'string' ? req.query.symbols : '';
  const symbols = raw.split(',').filter((s) => s.trim());
  if (symbols.length === 0) return res.status(400).json({ error: 'symbols가 필요합니다.' });
  if (symbols.length > MAX_DAY_QUOTE_SYMBOLS) return res.status(400).json({ error: `종목은 한 번에 ${MAX_DAY_QUOTE_SYMBOLS}개까지입니다.` });
  res.json(await fetchDayQuotes(symbols));
}));
