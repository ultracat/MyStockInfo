// 국내 ETF 구성 종목의 모양과 상태 — 계산(calc/portfolioCheck.ts)과 받기(etfComponents.ts)가 같이 쓴다. API를 부르지 않는다.
export type EtfComponents = Record<string, Array<{ symbol: string; name: string; weight: number }>>;

/** 점검이 쓰는 상태 — not-loaded = 카드를 아직 펼치지 않음(또는 어제 받은 것), failed = 받기 실패. */
export type EtfState = { kind: 'loaded'; etfs: EtfComponents; failed: string[] } | { kind: 'not-loaded' } | { kind: 'failed' };

/** ETF일 수 있는 국내 종목코드인가. */
export const isDomesticCode = (symbol: string, currency: string | null) => currency === 'KRW' && /^[0-9A-Z]{6}$/.test(symbol);
export const domesticSymbols = (holdings: Array<{ symbol: string; currency: string | null }>): string[] =>
  [...new Set(holdings.filter((h) => isDomesticCode(h.symbol, h.currency)).map((h) => h.symbol))].sort();
