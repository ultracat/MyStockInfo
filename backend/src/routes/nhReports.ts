import { Router } from 'express';
import { fetchNhAccounts, fetchNhDomesticTradingPnl, fetchNhOverseasTradingPnl, isNhConfigured, nhDomesticSymbol, nhNum, withCache } from '@ultracat/korea-broker-api';
import { handleBrokerApiError } from './brokerApiError';
import { getNhCashFlows } from '../cashFlows/nh';

export const nhReportsRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_CONFIGURED = 'NH투자증권 API 키가 설정되지 않았습니다.';

// NH가 직접 계산한 국내 실현손익(국내·해외 통합 종목별실현손익현황 `/common/inquiry/v1/tradingPnl`의 국내분, HTS 8229) —
// 실현손익 화면의 "공식 실현손익과 비교" 카드가 쓴다. KIS(`/api/kis/realized`)와 같은 행 모양이지만 **기간 합계가 종목별 한 줄**이다
// (매도 건별이 아님 — 카드도 종목별로 합쳐 보여줘서 그대로 맞는다). 실전 계좌 전부(모의투자 제외), 계좌별로 한 줄씩.
// 해외(미국)는 같은 통합 API의 해외분(`fetchNhOverseasTradingPnl`, 원화 환산·종목별 기간 합계) — 실패하면 overseasRows만 null이고 국내는 보여준다.
// ⚠ 실데이터 미검증(연동 계좌 매도 0건). `rzt_pls_amt`(실현손익)를 비용 차감 손익으로 본다. NH 문서: 수수료율을 가정한 계산값.
// 카드는 종목·수량·실현손익만 쓴다 — 새 API엔 매도분 장부금액·세금 단독 필드가 없어 buyAmount는 그 기간 매수금액(`byn_dcp_cns_amt`),
// 비용은 매도비용 합계(`sll_xns_amt`, 수수료+세금)를 fee에 넣고 tax는 0.
nhReportsRouter.get('/realized', async (req, res) => {
  if (!isNhConfigured()) return res.status(409).json({ error: NOT_CONFIGURED });
  const { from, to } = req.query;
  if (typeof from !== 'string' || !DATE_RE.test(from) || typeof to !== 'string' || !DATE_RE.test(to)) {
    return res.status(400).json({ error: 'from/to(YYYY-MM-DD)가 필요합니다.' });
  }
  try {
    const result = await withCache(`nh:realized:${from}:${to}`, 600_000, async () => {
      const accounts = await fetchNhAccounts();
      const rows = [];
      for (const a of accounts) {
        for (const r of await fetchNhDomesticTradingPnl(a.accountNo, from, to)) {
          if (nhNum(r.sll_dcp_cns_qty) <= 0) continue;
          rows.push({
            accountId: a.accountNo,
            date: to,
            symbol: nhDomesticSymbol(r.iem_cd),
            name: String(r.iem_nm ?? r.iem_cd ?? '').trim(),
            quantity: nhNum(r.sll_dcp_cns_qty),
            sellAmount: nhNum(r.sll_dcp_cns_amt),
            buyAmount: nhNum(r.byn_dcp_cns_amt),
            realized: nhNum(r.rzt_pls_amt),
            fee: nhNum(r.sll_xns_amt),
            tax: 0,
          });
        }
      }
      // 해외는 계좌 하나라도 실패하면 전체 null — 일부 계좌만 담아 "정상"처럼 보이면 비교가 틀어진다.
      let overseasRows: typeof rows | null = [];
      try {
        for (const a of accounts) {
          for (const r of await fetchNhOverseasTradingPnl(a.accountNo, from, to)) {
            if (nhNum(r.sll_dcp_cns_qty) <= 0) continue;
            const symbol = String(r.iem_cd ?? '').trim().toUpperCase();
            overseasRows.push({
              accountId: a.accountNo,
              date: to,
              symbol,
              name: String(r.iem_nm ?? '').trim() || symbol,
              quantity: nhNum(r.sll_dcp_cns_qty),
              sellAmount: nhNum(r.sll_dcp_cns_amt),
              buyAmount: nhNum(r.byn_dcp_cns_amt),
              realized: nhNum(r.rzt_pls_amt),
              fee: nhNum(r.sll_xns_amt),
              tax: 0,
            });
          }
        }
      } catch (err) {
        console.warn('[nh] 해외 실현손익 조회 실패:', (err as Error).message);
        overseasRows = null;
      }
      return { accountIds: accounts.map((a) => a.accountNo), rows, overseasRows };
    });
    res.json(result);
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});

// NH 실전 계좌별 입출금 요약(입금 기준 투자원금) — 보유 종목 화면 카드. 토스 /api/toss/cash-flows와 같은 모양.
nhReportsRouter.get('/cash-flows', async (req, res) => {
  if (!isNhConfigured()) return res.status(409).json({ error: NOT_CONFIGURED });
  try {
    res.json(await getNhCashFlows({ forceRefresh: req.query.refresh === 'true' }));
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});
