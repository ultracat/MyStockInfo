import { listAccountLabels } from '../../db/accountLabels';
import { listCashBalances } from '../../db/cashBalances';
import { listDividends } from '../../db/dividends';
import { listHoldings } from '../../db/holdingsStore';
import { getPlanner } from '../../db/planner';
import { listSnapshots } from '../../db/portfolioSnapshots';
import { listStockLinks } from '../../db/stockLinks';
import { listTrades } from '../../db/tradesStore';
import { getUpcomingDividends, listCurrentHoldings } from '../../upcomingDividends';
import type { BrokerId } from '../../brokerIds';
import { ok, type CoreRequest, type RouteDef } from '../http';
import { toErrorReply } from '../errors';

// 1단계 모바일 화면이 부르는 "로컬 저장소만 읽는" GET들 — 예전 routes/*.ts의 같은 GET 핸들러를 그대로 옮겼다(응답 바이트 단위로 같게).
// 쓰기·가져오기·동기화는 각 routes/*.ts의 Express 라우터에 남아 있다. 데스크톱은 server.ts가 이 표를 '/api' 아래, 그 라우터들보다 먼저 꽂는다.
// 오류: 저장소 손상 등으로 던지면 그대로 던진다(데스크톱 = 전역 처리기 500, 예전과 같음). `/dividends/upcoming`만 예전처럼 잡아서 toErrorReply.

/** `?broker=&accountId=` — 문자열일 때만 거른다(배열 `?broker=a&broker=b`는 CoreRequest에서 이미 undefined → 걸러지지 않음, 예전 그대로). */
function brokerAccountFilter(req: CoreRequest): { broker?: BrokerId; accountId?: string } {
  return { broker: req.query.broker as BrokerId | undefined, accountId: req.query.accountId };
}

/**
 * `/dividends/upcoming` 쿼리 — `?months=12`(앞으로 12개월 예상 배당 카드용, 1~24 정수만, 그 밖·없음은 undefined = 이번 달 말까지),
 * `?refresh=true`(정확히 'true'일 때만). 예전 Express 핸들러의 `Number(req.query.months)` 파싱 그대로.
 */
export function parseUpcomingDividendsQuery(query: CoreRequest['query']): { refresh: boolean; horizonMonths: number | undefined } {
  const months = Number(query.months);
  const horizonMonths = Number.isInteger(months) && months >= 1 && months <= 24 ? months : undefined;
  return { refresh: query.refresh === 'true', horizonMonths };
}

export const storeRoutes: RouteDef[] = [
  { method: 'GET', path: '/account-labels', handler: async (req) => ok(listAccountLabels(req.query.broker as BrokerId | undefined)) },
  { method: 'GET', path: '/planner', handler: async () => ok(getPlanner()) },
  { method: 'GET', path: '/stock-links', handler: async () => ok(listStockLinks()) },
  { method: 'GET', path: '/portfolio-snapshots', handler: async () => ok(listSnapshots()) },
  // 계좌별 예수금의 마지막으로 받은 값 — 실시간 조회가 예수금을 못 줬을 때만 화면이 읽는다(frontend allHoldings.ts).
  { method: 'GET', path: '/cash-balances', handler: async () => ok(listCashBalances()) },
  { method: 'GET', path: '/holdings-store', handler: async (req) => ok(listHoldings(brokerAccountFilter(req))) },
  // 키를 지운 증권사·바꾸기 전 계좌의 옛 행을 뺀 "지금 보유" — 절세·ISA처럼 저장소 행으로 계산하는 화면용(대시보드와 같은 범위).
  { method: 'GET', path: '/holdings-store/current', handler: async () => ok(await listCurrentHoldings()) },
  { method: 'GET', path: '/trades-store', handler: async (req) => ok(listTrades(brokerAccountFilter(req))) },
  { method: 'GET', path: '/dividends', handler: async () => ok(listDividends()) },
  // 다가오는 배당(확정: KIS 계좌 지급 예정 / 예상: 국내 예탁원 일정·해외 권리 × 보유 수량) — src/upcomingDividends.ts.
  // 한국투자증권 키가 없으면 available:false. 일정은 저장해 두고 하루 한 번(또는 `?refresh=true`) 백그라운드로 다시 받는다 —
  // 그동안은 저장본을 `refreshing:true`와 함께 준다.
  {
    method: 'GET',
    path: '/dividends/upcoming',
    handler: async (req) => {
      try {
        return ok(await getUpcomingDividends(parseUpcomingDividendsQuery(req.query)));
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
];
