import type { Transport, TransportResponse } from '@frontend/api';
import type { BrokerSummary, CredentialStatus, WatchlistEntry } from '@frontend/types';
import { DEMO_LIVE_BROKERS, DEMO_USD_KRW, demoAccounts, demoOverview, demoUpcoming, demoWatchPrices } from './demoData';

// 예시 모드의 전송 — 화면(frontend/src/api.ts)의 요청을 받아:
//  - **읽기(GET)가 아니면 아무것도 하지 않는다**: 안쪽(코어 라우트)으로 넘기지 않고 403으로 답한다 → 예시 중에는 저장·삭제·동기화·키 저장이 일어나지 않는다.
//    화면이 뒤에서 조용히 부르는 쓰기(대시보드의 순자산 자동 저장)만 204로 넘긴다(오류 문구가 뜨지 않게).
//  - 증권사에 물어야 하는 읽기는 **여기서 가짜 값으로 답한다**(토스·한국투자증권을 키 있는 증권사처럼 — 계좌·보유·환율·다가오는 배당).
//    안쪽 코어는 키가 하나도 없는 상태라 증권사 HTTP를 부를 일이 없고, 혹시 불러도 demoBoot.ts의 fetch가 막는다.
//  - 나머지 읽기(배당 기록·순자산·계좌 별칭·CSV 전용 증권사 보유 등)는 안쪽으로 — demoBoot.ts가 메모리 저장소에 넣어 둔 예시 데이터를 읽는다.
// 노트: mobile/notes/모바일-골격.md "예시 데이터로 둘러보기"

export const DEMO_READ_ONLY_MESSAGE = '예시 데이터에서는 바꿀 수 없습니다. 예시를 끝낸 뒤에 해 주세요.';

/** 화면이 뒤에서 조용히 부르는 쓰기 — 오류 대신 204(inAppTransport.ts MOBILE_SILENT_SKIPS와 같은 뜻). */
const SILENT_WRITES = new Set(['POST /portfolio-snapshots']);

const ok = (json: unknown): TransportResponse => ({ status: 200, json });

export function createDemoTransport(inner: Transport, now: () => Date = () => new Date()): Transport {
  return async (method, path, body) => {
    const hash = path.split('#', 1)[0];
    const q = hash.indexOf('?');
    const pathname = q === -1 ? hash : hash.slice(0, q);
    const query = new URLSearchParams(q === -1 ? '' : hash.slice(q + 1));

    if (method !== 'GET') {
      if (SILENT_WRITES.has(`${method} ${pathname}`)) return { status: 204, json: undefined };
      return { status: 403, json: { error: DEMO_READ_ONLY_MESSAGE } };
    }

    if (pathname === '/settings/credentials') {
      const res = await inner(method, path, body);
      if (res.status !== 200) return res;
      const status = { ...(res.json as CredentialStatus) };
      for (const b of DEMO_LIVE_BROKERS) status[b] = true;
      return ok(status);
    }
    if (pathname === '/accounts') {
      const res = await inner(method, path, body);
      if (res.status !== 200) return res;
      return ok((res.json as BrokerSummary[]).map((b) => (DEMO_LIVE_BROKERS.includes(b.id) ? { ...b, configured: true } : b)));
    }

    const account = /^\/accounts\/([^/]+)$/.exec(pathname);
    if (account && DEMO_LIVE_BROKERS.some((b) => b === account[1])) return ok(demoAccounts(account[1]));

    const holdings = /^\/holdings\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (holdings && DEMO_LIVE_BROKERS.some((b) => b === holdings[1])) {
      const overview = demoOverview(holdings[1], decodeURIComponent(holdings[2]), now());
      return overview ? ok(overview) : { status: 404, json: { error: '없는 계좌입니다.' } };
    }

    if (pathname === '/market-info/exchange-rate/usd-krw') return ok({ rate: DEMO_USD_KRW, midRate: DEMO_USD_KRW, asOf: now().toISOString(), source: 'toss' });
    if (pathname === '/market-info/exchange-rate/monthly-avg') {
      // 달마다 조금씩 다른 가짜 월평균 환율(달러 배당 환산용) — 달 문자열로 정해져 늘 같은 값.
      const months = (query.get('months') ?? '').split(',').filter((m) => /^\d{4}-\d{2}$/.test(m));
      return ok(Object.fromEntries(months.map((m) => [m, { rate: 1340 + ((Number(m.slice(0, 4)) * 12 + Number(m.slice(5))) % 9) * 6, sampleCount: 20 }])));
    }
    if (pathname === '/watchlist' && query.get('quotes') === '1') {
      const res = await inner(method, '/watchlist?prices=0', body);
      return res.status === 200 ? ok({ entries: demoWatchPrices(res.json as WatchlistEntry[]), tossError: null }) : res;
    }
    if (pathname === '/dividends/upcoming') return ok({ items: demoUpcoming(now()), available: true, builtAt: now().toISOString(), refreshing: false });

    return inner(method, path, body);
  };
}
