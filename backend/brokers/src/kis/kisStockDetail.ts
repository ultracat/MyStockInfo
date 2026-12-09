// 한국투자증권 종목 상세(국내, 계좌 무관 시세 참조) — 재무비율·투자의견·뉴스·ETF 시세·구성종목. 공통부는 kisCore.ts.
import { withCache } from '../responseCache';
import { KisRow, kisGet } from './kisCore';
// ---------------------------------------------------------------- 종목 상세(국내, 계좌 무관 시세 참조)
// 종목 상세 정보 — 전부 공식 예제 examples_llm/domestic_stock/{finance_financial_ratio,invest_opinion,news_title},
// examples_llm/etfetn/{inquire_price,inquire_component_stock_price} 기준(2026-11-09 확인). 국내 6자리 코드만.
// 자주 안 바뀌는 값이라 길게 캐시한다(재무 1일, 투자의견·ETF 구성 6시간, 뉴스 10분).

/** 블록 → 줄 배열. KIS는 같은 블록을 객체(한 줄)로도 배열로도 준다. 타입은 그 TR 블록의 줄 타입(kisSpec.gen.ts)을 그대로 따른다. */
export function asRows<R>(v: R | readonly R[] | null | undefined): R[] {
  if (Array.isArray(v)) return (v as R[]).filter((r) => !!r && typeof r === 'object');
  return v && typeof v === 'object' ? [v as R] : [];
}

/**
 * Returns current valuation fields for a Korean stock from the price TR `FHKST01010100` (PER, PBR, EPS, BPS, market cap `hts_avls` in
 * 100-million KRW, 52-week range, foreign ownership exhaustion rate), or null. Cached for 1 minute.
 *
 * 현재 투자지표 — 주식현재가 시세(`FHKST01010100`)의 PER·PBR·EPS·BPS·시가총액(`hts_avls`, 억원)·52주 고저·외국인 소진율.
 *  재무 API(`/finance/*`)가 2026-11-17부터 전부 막혀(404·OPSQ0001, 같은 키로 시세는 정상) 투자지표가 필요하면 이 함수를 쓴다.
 */
export async function fetchKisStockValuation(symbol: string): Promise<KisRow<'FHKST01010100', 'output'> | null> {
  return withCache(`kis:valuation:${symbol}`, 60_000, async () => {
    const res = await kisGet('/uapi/domestic-stock/v1/quotations/inquire-price', 'FHKST01010100', {
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: symbol,
    });
    return asRows<KisRow<'FHKST01010100', 'output'>>(res.output)[0] ?? null;
  });
}

/**
 * Returns annual financial ratios for a Korean stock (`FHKST66430300`: fiscal year-month, sales/operating/net income growth, ROE, EPS, BPS,
 * debt ratio), newest first. Cached for 1 day. Note: KIS `/finance/*` endpoints were failing as of 2026-11-17, in which case this throws
 * `KisApiError`.
 *
 * 재무비율(연간, `FHKST66430300`) — 결산년월·매출/영업이익/순이익 증가율·ROE·EPS·BPS·부채비율. 최신순.
 *  ⚠ 2026-11-17 실측: 이 TR과 같은 `/finance/*` 7개가 전부 실패(financial·growth·profit·stability·other-major는 HTTP 404, balance-sheet·
 *  income-statement는 OPSQ0001) — 공식 예제는 그대로라 KIS 쪽 변경·장애로 보인다. 되살아나면 그대로 다시 보인다(칸별 실패는 null).
 */
export async function fetchKisFinancialRatio(symbol: string): Promise<KisRow<'FHKST66430300', 'output'>[]> {
  return withCache(`kis:fin-ratio:${symbol}`, 24 * 3600_000, async () => {
    const res = await kisGet('/uapi/domestic-stock/v1/finance/financial-ratio', 'FHKST66430300', {
      FID_DIV_CLS_CODE: '0',
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: symbol,
    });
    return asRows(res.output);
  });
}

/**
 * Returns brokerage analyst opinions for a Korean stock between `from` and `to` (YYYY-MM-DD) via `FHKST663300C0`: date, opinion, previous
 * opinion, target price and firm (`mbcr_name`). Cached for 6 hours.
 *
 * 증권사 투자의견(`FHKST663300C0`, 기간 YYYY-MM-DD) — 날짜·의견·직전 의견·목표가·증권사(`mbcr_name`).
 */
export async function fetchKisInvestOpinion(symbol: string, from: string, to: string): Promise<KisRow<'FHKST663300C0', 'output'>[]> {
  return withCache(`kis:opinion:${symbol}:${from}:${to}`, 6 * 3600_000, async () => {
    const res = await kisGet('/uapi/domestic-stock/v1/quotations/invest-opinion', 'FHKST663300C0', {
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_COND_SCR_DIV_CODE: '16633',
      FID_INPUT_ISCD: symbol,
      FID_INPUT_DATE_1: `00${from.replace(/-/g, '')}`,
      FID_INPUT_DATE_2: `00${to.replace(/-/g, '')}`,
    });
    return asRows(res.output);
  });
}

/**
 * Returns the latest news and disclosure titles tagged with a Korean stock (`FHKST01011800`, first page only). Cached for 10 minutes.
 *
 * 시황·공시 제목(`FHKST01011800`) — 그 종목이 등록된 최신 뉴스/공시 제목(첫 페이지만).
 */
export async function fetchKisNewsTitles(symbol: string): Promise<KisRow<'FHKST01011800', 'output'>[]> {
  return withCache(`kis:news:${symbol}`, 10 * 60_000, async () => {
    const res = await kisGet('/uapi/domestic-stock/v1/quotations/news-title', 'FHKST01011800', {
      FID_NEWS_OFER_ENTP_CODE: '',
      FID_COND_MRKT_CLS_CODE: '',
      FID_INPUT_ISCD: symbol,
      FID_TITL_CNTT: '',
      FID_INPUT_DATE_1: '',
      FID_INPUT_HOUR_1: '',
      FID_RANK_SORT_CLS_CODE: '',
      FID_INPUT_SRNO: '',
    });
    return asRows(res.output);
  });
}

/**
 * Returns the ETF/ETN quote for a Korean code (`FHPST02400000`: NAV, tracking error, net assets, component count, distribution cycle), or
 * null. Non-ETF codes yield empty values. Cached for 1 minute.
 *
 * ETF/ETN 현재가(`FHPST02400000`) — NAV·추적오차율·순자산·구성 종목 수·배당 주기. ETF가 아니면 빈 값이 온다.
 */
export async function fetchKisEtfPrice(symbol: string): Promise<KisRow<'FHPST02400000', 'output'> | null> {
  return withCache(`kis:etf-price:${symbol}`, 60_000, async () => {
    const res = await kisGet('/uapi/etfetn/v1/quotations/inquire-price', 'FHPST02400000', {
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: symbol,
    });
    return asRows(res.output)[0] ?? null;
  });
}

/**
 * Returns a Korean ETF's summary (`output1`, NAV etc.) and its component stocks (`output2`: code, name, weight, valuation) via
 * `FHKST121600C0`. Cached for 6 hours.
 *
 * ETF 구성종목시세(`FHKST121600C0`) — output1 = ETF 요약(NAV 등), output2 = 구성 종목(코드·이름·비중·평가금액).
 */
export async function fetchKisEtfComponents(
  symbol: string
): Promise<{ summary: KisRow<'FHKST121600C0', 'output1'> | null; components: KisRow<'FHKST121600C0', 'output2'>[] }> {
  return withCache(`kis:etf-components:${symbol}`, 6 * 3600_000, async () => {
    const res = await kisGet('/uapi/etfetn/v1/quotations/inquire-component-stock-price', 'FHKST121600C0', {
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: symbol,
      FID_COND_SCR_DIV_CODE: '11216',
    });
    return { summary: asRows(res.output1)[0] ?? null, components: asRows(res.output2) };
  });
}
