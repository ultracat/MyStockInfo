import { Router } from 'express';
import { asyncRoute } from './asyncRoute';
import { fetchEximbankUsdKrwRatesOnDates } from '../fx/eximbankClient';
import { isTossConfigured } from '@ultracat/korea-broker-api';
import { getActiveWarningsDetailed, getIndexMonthlyCloses, getSectorsFor } from '../marketInsights';

export const marketInfoRouter = Router();

// 1단계 4개(exchange-rate/usd-krw·exchange-rate/monthly-avg·monthly-close-prices·market-status)는 코어로 옮겼다 — core/routes/marketSettings.ts.

// ---- 토스 시장 정보로 만드는 보조 기능(src/marketInsights.ts) — 전부 토스 키만 있으면 되고 실패해도 예외 대신
//      빈 결과를 준다(화면은 이 정보 없이도 동작해야 한다).
function symbolsQuery(q: unknown): string[] {
  return typeof q === 'string' ? q.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 300) : [];
}

// 보유·관심 종목의 활성 매수 유의사항(정리매매·투자경고·VI 등) — 경고가 있는 종목만 키로 온다.
// `checked`(확인한 종목 수)로 "유의사항 없음"과 "확인하지 못함"(토스 미연동이면 0, 조회 실패)을 가르고, `tossKey`로 그 까닭이 키인지 조회 실패인지 가른다.
marketInfoRouter.get('/warnings', asyncRoute(async (req, res) => {
  const { active, checked } = await getActiveWarningsDetailed(symbolsQuery(req.query.symbols));
  res.json({ bySymbol: active, checked, tossKey: isTossConfigured() });
}));

// 코스피·코스닥 월말 종가(대시보드의 "지수와 비교" 표).
marketInfoRouter.get('/index-monthly', asyncRoute(async (req, res) => {
  const months = Math.min(60, Math.max(1, Number(req.query.months) || 12));
  res.json(await getIndexMonthlyCloses(months));
}));

// 날짜별 원/달러 매매기준율(그날 고시가 없으면 직전 영업일) — 분석 화면의 시간가중 수익률, 양도세 신고 자료. 한 번에 100일까지(나머지는 화면이 나눠 부른다).
marketInfoRouter.get('/exchange-rate/usd-krw-on', asyncRoute(async (req, res) => {
  const dates = [...new Set(symbolsQuery(req.query.dates))].filter((d) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d)).slice(0, 100);
  res.json(await fetchEximbankUsdKrwRatesOnDates(dates));
}));

// 종목 → 토스 대분류 섹터(대시보드의 "섹터 비중"). 하루 한 번 전체 표를 만들어 디스크에 둔다(첫 호출은 수십 초).
marketInfoRouter.get('/sectors', asyncRoute(async (req, res) => {
  res.json(await getSectorsFor(symbolsQuery(req.query.symbols)));
}));
