import {
  fetchKisDomesticBasePrice,
  fetchTossPreviousClose,
  fetchTossPrices,
  isKisConfigured,
  isTossConfigured,
} from '@ultracat/korea-broker-api';
import { listWatchlist } from '../../db/watchlist';
import { resolveStockPrices } from '../../stockNameResolver';
import { ok, type RouteDef } from '../http';

// 관심종목 목록 읽기 — 예전 routes/watchlist.ts의 GET /를 그대로 옮겼다(응답 그대로). 휴대폰도 자기 키로 현재가를 받는다.
// 추가·삭제·메모·상세(일봉·배당)는 routes/watchlist.ts의 Express 라우터에 남아 있다 — 휴대폰은 보기만 한다.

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
      if (entries.length === 0 || req.query.prices === '0') return ok(entries);

      const { pricesBySymbol } = await resolveStockPrices(entries.map((e) => e.symbol)).catch(() => ({
        pricesBySymbol: {} as Record<string, number>,
      }));

      // 등락률(직전 거래일 대비, 2026-11-18) — 토스가 있을 때만. 현재가 API엔 전일 종가가 없어 일봉(4시간 캐시)으로 구한다(`previousCloseFrom`).
      // 관심종목은 몇 개뿐이라 종목마다 부른다. 실패한 종목은 null(화면은 "-").
      const changeRateBySymbol: Record<string, number | null> = {};
      if (isTossConfigured()) {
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
      }

      return ok(
        entries.map((e) => ({
          ...e,
          lastPrice: pricesBySymbol[e.symbol.toUpperCase()] ?? null,
          changeRate: changeRateBySymbol[e.symbol.toUpperCase()] ?? null,
        })),
      );
    },
  },
];
