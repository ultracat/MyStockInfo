import {
  fetchKisDomesticBasePrice,
  fetchTossPreviousClose,
  fetchTossPrices,
  isKisConfigured,
  isTossConfigured,
} from '@ultracat/korea-broker-api';
import { listWatchlist, type WatchlistEntry } from '../../db/watchlist';
import { resolveStockPrices } from '../../stockNameResolver';
import { toErrorReply } from '../errors';
import { ok, type RouteDef } from '../http';

// 관심종목 목록 읽기 — 예전 routes/watchlist.ts의 GET /를 그대로 옮겼다(응답 그대로). 휴대폰도 자기 키로 현재가를 받는다.
// 추가·삭제·메모·상세(일봉·배당)는 routes/watchlist.ts의 Express 라우터에 남아 있다 — 휴대폰은 보기만 한다.

/**
 * 등락률(직전 거래일 대비, 2026-11-18) — 토스가 있을 때만. 현재가 API엔 전일 종가가 없어 일봉(4시간 캐시)으로 구한다(`previousCloseFrom`).
 * 관심종목은 몇 개뿐이라 종목마다 부른다. 실패한 종목은 null(화면은 "-").
 */
async function tossChangeRates(entries: WatchlistEntry[], pricesBySymbol: Record<string, number>): Promise<Record<string, number | null>> {
  const changeRateBySymbol: Record<string, number | null> = {};
  const times = new Map<string, string | null>();
  try {
    for (const p of await fetchTossPrices(entries.map((e) => e.symbol.toUpperCase()))) times.set(p.symbol.toUpperCase(), p.timestamp);
  } catch {
    // 시각을 모르면 지금 시각 기준
  }
  await Promise.all(
    entries.map(async (e) => {
      const sym = e.symbol.toUpperCase();
      const last = pricesBySymbol[sym];
      if (!last) return void (changeRateBySymbol[sym] = null);
      // 국내 6자리는 KIS 기준가가 있으면 그것 — 토스 일봉 종가는 NXT 시간외 마지막 가격이라 KRX 기준가와 다르다(2026-11-18 대조).
      const kisBase = /^\d{6}$/.test(sym) && isKisConfigured() ? await fetchKisDomesticBasePrice(sym).catch(() => null) : null;
      const prev = kisBase ?? (await fetchTossPreviousClose(sym, times.get(sym) ?? null));
      changeRateBySymbol[sym] = prev ? last / prev - 1 : null;
    }),
  );
  return changeRateBySymbol;
}

function withQuotes(entries: WatchlistEntry[], prices: Record<string, number>, changeRates: Record<string, number | null>) {
  return entries.map((e) => ({
    ...e,
    lastPrice: prices[e.symbol.toUpperCase()] ?? null,
    changeRate: changeRates[e.symbol.toUpperCase()] ?? null,
  }));
}

/**
 * 휴대폰 관심종목(`?quotes=1`)의 응답 — 데스크톱 응답(배열)은 그대로 두고, 휴대폰만 토스가 왜 실패했는지 함께 받는다.
 * `tossError`는 다른 라우트의 오류 본문과 같은 모양(밀려남이면 code `BROKER_TOKEN_REVOKED`). 시세가 일부라도 있으면 보여야 해서 409가 아니라 200에 싣는다.
 */
async function phoneQuotes(entries: WatchlistEntry[]) {
  const { pricesBySymbol, tossError } = await resolveStockPrices(entries.map((e) => e.symbol), { kisWhenTossFailed: true });
  const tossOk = isTossConfigured() && tossError === undefined;
  const changeRates = await domesticAndTossRates(entries, pricesBySymbol, tossOk);
  return {
    // 0원은 시세가 아니다(거래 없는 종목 등) — 휴대폰은 모르는 값으로 둔다.
    entries: withQuotes(entries, pricesBySymbol, changeRates).map((e) => (e.lastPrice ? e : { ...e, lastPrice: null, changeRate: null })),
    tossError: tossError === undefined ? null : toErrorReply(tossError).json,
  };
}

/** 휴대폰용 등락률 — 국내는 KIS 기준가 먼저(토스가 안 되거나 없어도), 나머지는 토스가 될 때만. 토스가 실패한 회차에는 토스를 더 부르지 않는다. */
async function domesticAndTossRates(entries: WatchlistEntry[], prices: Record<string, number>, tossOk: boolean): Promise<Record<string, number | null>> {
  if (tossOk) return tossChangeRates(entries, prices);
  const rates: Record<string, number | null> = {};
  if (!isKisConfigured()) return rates;
  await Promise.all(
    entries.map(async (e) => {
      const sym = e.symbol.toUpperCase();
      if (!prices[sym] || !/^\d{6}$/.test(sym)) return;
      const base = await fetchKisDomesticBasePrice(sym).catch(() => null);
      rates[sym] = base ? prices[sym] / base - 1 : null;
    }),
  );
  return rates;
}

export const watchlistRoutes: RouteDef[] = [
  // 등록된 종목 전체의 현재가를 매 조회마다 라이브로 채운다 — 보유종목 CSV의
  // lastPrice 자동조회(stockNameResolver.ts)와 같은 원칙으로, 가격은 저장소에
  // 저장하지 않는다(시시각각 바뀌는 값이라 저장해두면 바로 stale해짐).
  {
    method: 'GET',
    path: '/watchlist',
    handler: async (req) => {
      const entries = listWatchlist();
      // `?prices=0` — 저장된 목록만(종목 검색 창·종목 링크 화면처럼 코드·이름만 쓰는 곳, 2026-11-19 성능 리뷰: 열 때마다 시세·등락률 호출이 나갔다)
      if (entries.length === 0 && req.query.quotes === '1') return ok({ entries: [], tossError: null });
      if (entries.length === 0 || req.query.prices === '0') return ok(entries);
      if (req.query.quotes === '1') return ok(await phoneQuotes(entries));

      const { pricesBySymbol } = await resolveStockPrices(entries.map((e) => e.symbol)).catch(() => ({
        pricesBySymbol: {} as Record<string, number>,
      }));

      const changeRates = isTossConfigured() ? await tossChangeRates(entries, pricesBySymbol) : {};
      return ok(withQuotes(entries, pricesBySymbol, changeRates));
    },
  },
];
