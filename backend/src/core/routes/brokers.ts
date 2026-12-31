import {
  fetchKbPortfolio,
  fetchKisEtfComponents,
  fetchKiwoomAccountNo,
  fetchKiwoomTransactions,
  invalidateBrokerTokens,
  isKbConfigured,
  isKisConfigured,
  isKiwoomConfigured,
  isNhConfigured,
  isTossConfigured,
  type HoldingPosition,
  summarizeKiwoomCashFlows,
  withCache,
} from '@ultracat/korea-broker-api';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { KNOWN_BROKERS } from '../../knownBrokers';
import { getBrokerAdapter, isApiBrokerId, type BrokerId } from '../../brokerIds';
import { clearBrokerRevokedNotice } from '../../brokerRevokedNotice';
import { trackAccountList } from '../../knownAccounts';
import { listHoldings, replaceSnapshot } from '../../db/holdingsStore';
import { listAccountLabels } from '../../db/accountLabels';
import { pruneCashBalances, recordCashBalance } from '../../db/cashBalances';
import { resolveStockNames } from '../../stockNameResolver';
import { getTossCashFlows } from '../../cashFlows/toss';
import { getNhCashFlows } from '../../cashFlows/nh';
import { fail, noContent, ok, type RouteDef } from '../http';
import { toErrorReply } from '../errors';
import { DOMESTIC_RE, num, resolveKbAccountId, settle } from '../brokerHelpers';

// 1단계 모바일 화면이 부르는 증권사 라우트 — 예전 routes/{accounts,holdings,tossReports}.ts 전부와 nhReports·kiwoomReports(cash-flows)·
// kisReports(etf-lookthrough)·kb(sync-holdings)의 핸들러를 그대로 옮겼다(응답 바이트 단위로 같게). 데스크톱은 server.ts가 storeRoutes 다음에 꽂는다.
// 오류: 예전에 잡아서 handleBrokerApiError 하던 핸들러는 `catch (err) { return toErrorReply(err); }`(밀려남 409 / 증권사 502 / 그 밖 500),
// try/catch 없이 던지던 핸들러(etf-lookthrough)는 그대로 던진다(데스크톱 = 전역 처리기 500).

// KB 잔고는 종목명(`is_nm`)이 빈 채로 올 수 있다 — 저장하기 전에 캐시·토스·KIS·KB 조회로 채우고, 그래도 없으면 이 계좌에 저장돼 있던
// 이름을 남긴다. 이름을 못 구해도 동기화는 실패시키지 않는다(빈 이름이면 화면이 코드를 보인다).
async function fillKbNames(accountId: string, positions: HoldingPosition[]): Promise<HoldingPosition[]> {
  const missing = [...new Set(positions.filter((p) => !p.name.trim() && p.symbol).map((p) => p.symbol))];
  if (missing.length === 0) return positions;
  let resolved: Record<string, string> = {};
  try {
    ({ namesBySymbol: resolved } = await resolveStockNames(missing));
  } catch (err) {
    console.error('[kb] 종목명 조회 실패:', (err as Error).message);
  }
  // 조회(await)가 끝난 뒤에 읽는다 — 그사이 저장소가 바뀌었을 수 있다.
  const previous = new Map(
    listHoldings({ broker: 'kb', accountId })
      .filter((h) => h.name.trim())
      .map((h) => [h.symbol.toUpperCase(), h.name])
  );
  return positions.map((p) => {
    if (p.name.trim()) return p;
    const key = p.symbol.toUpperCase();
    return { ...p, name: resolved[key]?.trim() || previous.get(key) || '' };
  });
}

export const brokerRoutes: RouteDef[] = [
  {
    method: 'GET',
    path: '/accounts',
    handler: async () => {
      // KNOWN_BROKERS(등록된 어댑터 유무와 무관하게 이 앱이 아는 브로커 전체)를 순회한다
      // — CSV 전용 브로커(hasApiIntegration: false)는 자격증명 개념이 없으므로 항상
      // configured: true(프론트가 바로 선택할 수 있게). API 브로커는 isConfigured()로
      // 판단하되, 개별 try/catch로 감싸서 브로커 하나의 자격증명 조회가 죽어도 나머지
      // 목록은 그대로 응답된다.
      const brokers = KNOWN_BROKERS.map((b) => {
        if (!b.hasApiIntegration) {
          return { id: b.id, displayName: b.displayName, configured: true };
        }
        let configured = false;
        try {
          configured = getBrokerAdapter(b.id).isConfigured();
        } catch (err) {
          console.error(`[${b.id}] isConfigured() threw:`, err);
        }
        return { id: b.id, displayName: b.displayName, configured };
      });
      return ok(brokers);
    },
  },
  {
    method: 'GET',
    path: '/accounts/:broker',
    handler: async (req) => {
      const broker = req.params.broker as BrokerId;
      const forceRefresh = req.query.refresh === 'true';
      // ?paper=true — 모의투자 계좌도(보유·매매 화면의 계좌 선택용). 합계를 내는 화면은 붙이지 않는다.
      const includePaper = req.query.paper === 'true';
      try {
        const adapter = getBrokerAdapter(broker);
        if (!adapter.isConfigured()) {
          return fail(409, `${adapter.displayName} API 키가 설정되지 않았습니다.`);
        }
        const remember = trackAccountList(broker);
        const accounts = await adapter.listAccounts({ forceRefresh, includePaper });
        remember(accounts.map((a) => a.id));
        try {
          pruneCashBalances(adapter.id, accounts.map((a) => a.id));
        } catch (storeErr) {
          console.error('[cash-balances] 정리 실패:', storeErr);
        }
        return ok(accounts);
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  // 다시 연결 — "다른 기기에 밀려남"(409 BROKER_TOKEN_REVOKED)을 푼다. 메모리 토큰·응답 캐시를 버리고 밀려남 상태도 풀어서
  // 다음 조회가 새로 발급한다(그러면 이번엔 다른 기기가 밀려난다 — 그래서 자동으로 부르지 않고 사용자가 누르거나 창이 포커스를 받을 때만).
  {
    method: 'POST',
    path: '/accounts/:broker/reconnect',
    handler: async (req) => {
      const { broker } = req.params;
      if (!isApiBrokerId(broker)) return fail(400, `API 연동이 없는 증권사입니다: ${broker}`);
      try {
        await invalidateBrokerTokens(broker);
        clearBrokerRevokedNotice(broker);
        return noContent();
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  {
    method: 'GET',
    path: '/holdings/:broker/:accountId',
    handler: async (req) => {
      const broker = req.params.broker as BrokerId;
      const { accountId } = req.params;
      const forceRefresh = req.query.refresh === 'true';
      try {
        const adapter = getBrokerAdapter(broker);
        if (!adapter.isConfigured()) {
          return fail(409, `${adapter.displayName} API 키가 설정되지 않았습니다.`);
        }
        const portfolio = await adapter.getPortfolio(accountId, { forceRefresh });
        // write-through: 실시간 조회가 성공할 때마다 로컬 저장소도 최신 스냅샷으로
        // 갱신해둔다(CSV 내보내기/가져오기, API 연동이 없는 브로커 대비용) — 저장
        // 실패가 실시간 응답 자체를 막으면 안 되므로 별도로 감싼다.
        // 모의투자 계좌는 저장하지 않는다 — 로컬 저장소는 다가오는 배당 예상·CSV 내보내기 등이 "실제 보유"로 읽는다.
        try {
          // 해외 잔고처럼 일부 시장만 실패한 부분 결과면(failedMarkets) 그 시장의 저장 행은 지우지 않는다 — types.ts 참고.
          if (!(await adapter.isPaperAccount?.(accountId))) {
            replaceSnapshot(broker, accountId, portfolio.positions, { keepMarkets: portfolio.failedMarkets });
            recordCashBalance(broker, accountId, portfolio);
          }
        } catch (storeErr) {
          console.error('[holdings-store] 로컬 저장 실패:', storeErr);
        }
        return ok(portfolio);
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  // 토스 계좌별 입출금 요약(실제 투자원금) — 보유 종목 화면의 "입금 기준 수익" 카드가 쓴다. 토스 키가 없으면 409.
  {
    method: 'GET',
    path: '/toss/cash-flows',
    handler: async (req) => {
      if (!isTossConfigured()) return fail(409, '토스증권 API 키가 설정되지 않았습니다.');
      try {
        return ok(await getTossCashFlows({ forceRefresh: req.query.refresh === 'true' }));
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  // NH 실전 계좌별 입출금 요약(입금 기준 투자원금) — 보유 종목 화면 카드. 토스 /api/toss/cash-flows와 같은 모양.
  {
    method: 'GET',
    path: '/nh/cash-flows',
    handler: async (req) => {
      if (!isNhConfigured()) return fail(409, 'NH투자증권 API 키가 설정되지 않았습니다.');
      try {
        return ok(await getNhCashFlows({ forceRefresh: req.query.refresh === 'true' }));
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  // 입금 기준 투자원금 — 위탁종합거래내역 입출금(tp 1) + 입출고(tp 2, 타사 입고 건수). 토스·NH와 같은 모양(계좌 하나).
  {
    method: 'GET',
    path: '/kiwoom/cash-flows',
    handler: async (req) => {
      if (!isKiwoomConfigured()) return fail(409, '키움증권 API 키가 설정되지 않았습니다.');
      const forceRefresh = req.query.refresh === 'true';
      try {
        const result = await withCache(
          'kiwoom:cash-flows',
          3600_000,
          async () => {
            const today = kstToday();
            const accountId = await fetchKiwoomAccountNo();
            const [flows, transfers] = await Promise.all([
              fetchKiwoomTransactions('2015-01-01', today, '1', '0'),
              fetchKiwoomTransactions('2015-01-01', today, '2', '0'),
            ]);
            const label = listAccountLabels('kiwoom').find((l) => l.accountId === accountId)?.label ?? null;
            return [{ accountSeq: accountId, accountNo: accountId, label, ...summarizeKiwoomCashFlows(flows, transfers) }];
          },
          { forceRefresh }
        );
        return ok(result);
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  // ETF 구성 종목(상위 30, `FHKST121600C0`) 여러 개 — 대시보드 "ETF 포함 실질 보유 비중" 카드가 보유 국내 ETF의 구성을 펼쳐 같은 종목을
  // 합친다(화면 calc/lookThrough.ts). 주식이면 구성이 비어 와서 그 종목은 응답에서 빠진다. 종목마다 따로 실패해도 나머지는 주고, 실패한 종목은 `failed`로 알린다.
  // 구성은 6시간 캐시(kisStockDetail.ts). 국내 6자리만, 한 번에 60종목까지.
  // ⚠ `?symbols=a&symbols=b`(반복 키)는 CoreRequest에서 undefined → 빈 목록. 예전 Express는 String(배열) = 'a,b'로 읽었다(화면은 한 키로만 보낸다).
  {
    method: 'GET',
    path: '/kis/etf-lookthrough',
    handler: async (req) => {
      if (!isKisConfigured()) return fail(409, '한국투자증권 API 키가 설정되지 않았습니다.');
      const symbols = [...new Set(String(req.query.symbols ?? '').split(',').map((s) => s.trim().toUpperCase()))]
        .filter((s) => DOMESTIC_RE.test(s))
        .slice(0, 60);
      const etfs: Record<string, Array<{ symbol: string; name: string; weight: number }>> = {};
      const failed: string[] = [];
      await Promise.all(
        symbols.map(async (symbol) => {
          const comp = await settle(fetchKisEtfComponents(symbol));
          if (!comp) return void failed.push(symbol); // "구성 없음(주식)"과 다르다
          const rows = (comp?.components ?? [])
            .map((c) => ({ symbol: (c.stck_shrn_iscd ?? '').trim(), name: (c.hts_kor_isnm ?? '').trim(), weight: num(c.etf_cnfg_issu_rlim) ?? 0 }))
            .filter((c) => c.symbol && c.weight > 0);
          if (rows.length) etfs[symbol] = rows;
        })
      );
      return ok({ etfs, failed: failed.sort() });
    },
  },
  {
    method: 'POST',
    path: '/kb/sync-holdings',
    handler: async (req) => {
      if (!isKbConfigured()) {
        return fail(409, 'KB증권 API 키가 설정되지 않았습니다.');
      }
      try {
        // resolveKbAccountId는 키체인의 자격증명을 읽는다(실패할 수 있음) — try 안에 둬야 오류가 502/500 응답으로 나간다.
        const resolved = await resolveKbAccountId(req.body);
        if ('error' in resolved) return fail(400, resolved.error);
        const positions = await fetchKbPortfolio();
        replaceSnapshot('kb', resolved.accountId, await fillKbNames(resolved.accountId, positions));
        return ok({ synced: positions.length, accountId: resolved.accountId });
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
];
