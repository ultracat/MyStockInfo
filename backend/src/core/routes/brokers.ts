import {
  fetchKbPortfolio,
  fetchKisEtfComponents,
  fetchKiwoomAccountNo,
  fetchKiwoomTransactions,
  getKbLinkedAccountId,
  invalidateBrokerTokens,
  isKbConfigured,
  isKisConfigured,
  isKiwoomConfigured,
  isNhConfigured,
  isTossConfigured,
  summarizeKiwoomCashFlows,
  withCache,
} from '@ultracat/korea-broker-api';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { KNOWN_BROKERS } from '../../knownBrokers';
import { getBrokerAdapter, isApiBrokerId, type BrokerId } from '../../brokerIds';
import { clearBrokerRevokedNotice } from '../../brokerRevokedNotice';
import { replaceSnapshot } from '../../db/holdingsStore';
import { listAccountLabels } from '../../db/accountLabels';
import { getTossCashFlows } from '../../cashFlows/toss';
import { getNhCashFlows } from '../../cashFlows/nh';
import { fail, noContent, ok, type RouteDef } from '../http';
import { toErrorReply } from '../errors';

// 1단계 모바일 화면이 부르는 증권사 라우트 — 예전 routes/{accounts,holdings,tossReports}.ts 전부와 nhReports·kiwoomReports(cash-flows)·
// kisReports(etf-lookthrough)·kb(sync-holdings)의 핸들러를 그대로 옮겼다(응답 바이트 단위로 같게). 데스크톱은 server.ts가 storeRoutes 다음에 꽂는다.
// 오류: 예전에 잡아서 handleBrokerApiError 하던 핸들러는 `catch (err) { return toErrorReply(err); }`(밀려남 409 / 증권사 502 / 그 밖 500),
// try/catch 없이 던지던 핸들러(etf-lookthrough)는 그대로 던진다(데스크톱 = 전역 처리기 500).

// kisReports.ts(stock-detail)도 쓴다.
export const DOMESTIC_RE = /^[0-9A-Z]{6}$/;
export const num = (v: string | undefined) => (v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
export const settle = async <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

// KB증권 Open API는 appKey/appSecret 자체가 계좌 하나에 이미 묶여 있고(계좌 목록
// 조회 API가 없음 — kbClient.ts 상단 주석 참고), 사용자는 KB 계좌를 실제로 여러
// 개(종합위탁/연금저축/IRP 등) 갖고 있을 수 있다. 그래서 다른 브로커처럼
// "실시간 조회 = 항상 최신"인 별도 화면 경로를 두지 않고, CSV 가져오기와 똑같이
// "지금 연결된 계좌의 최신 스냅샷을 로컬 저장소(holdings.json/trades.json)에
// 채워 넣는" 동기화 액션으로만 노출한다 — 그 로컬 저장소 위의 화면(보유종목/
// 매매내역)은 이미 CSV 전용 브로커를 그대로 지원하므로 추가 프론트 분기가
// 필요 없다. accountId는 API가 알려주지 않으므로(계좌번호를 안 돌려줌) Settings의
// KB 자격증명 세 번째 필드(credentialFields.ts)로 미리 등록해둔 값을 기본으로
// 쓰고, 요청 본문에 accountId가 오면 그걸 우선한다(다른 계좌로 한 번만 동기화하고
// 싶은 경우를 위한 탈출구). routes/kb.ts(sync-trades)도 쓴다.
export async function resolveKbAccountId(body: unknown): Promise<{ accountId: string } | { error: string }> {
  const bodyAccountId = (body as { accountId?: unknown })?.accountId;
  if (typeof bodyAccountId === 'string' && bodyAccountId.trim()) {
    return { accountId: bodyAccountId.trim() };
  }
  const configured = await getKbLinkedAccountId();
  if (configured) return { accountId: configured };
  return {
    error: 'accountId가 필요합니다 — 설정 화면의 KB증권 자격증명에 계좌번호를 입력하거나 요청에 accountId를 실어 보내주세요.',
  };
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
        return ok(await adapter.listAccounts({ forceRefresh, includePaper }));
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
  // 합친다(화면 calc/lookThrough.ts). 주식이면 구성이 비어 와서 그 종목은 응답에서 빠진다. 종목마다 따로 실패해도 나머지는 준다.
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
      await Promise.all(
        symbols.map(async (symbol) => {
          const comp = await settle(fetchKisEtfComponents(symbol));
          const rows = (comp?.components ?? [])
            .map((c) => ({ symbol: (c.stck_shrn_iscd ?? '').trim(), name: (c.hts_kor_isnm ?? '').trim(), weight: num(c.etf_cnfg_issu_rlim) ?? 0 }))
            .filter((c) => c.symbol && c.weight > 0);
          if (rows.length) etfs[symbol] = rows;
        })
      );
      return ok({ etfs });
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
        replaceSnapshot('kb', resolved.accountId, positions);
        return ok({ synced: positions.length, accountId: resolved.accountId });
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
];
