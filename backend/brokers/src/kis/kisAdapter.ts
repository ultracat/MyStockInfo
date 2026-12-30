import type {
  BrokerAccount,
  BrokerAdapter,
  FetchOpts,
  TradeHistoryOpts,
  HoldingPosition,
  PortfolioOverview,
  TradeRecord,
} from '../types';
import { brokerDeps } from '../config';
import { shapeForLog } from '../util/logRedact';
import {
  fetchKisBalance,
  fetchKisOverseasBalance,
  fetchKisOverseasTrades,
  fetchKisTradeHistory,
  isKisConfigured,
  type KisDailyCcldItem,
  type KisOverseasPosition,
} from './kisClient';

// 해외주식(미국)은 국내 조회와 독립이다 — 해외 조회가 실패해도 국내 보유·매매내역은 그대로 보여준다(경고 로그만).
// ⚠ 해외 필드는 실제 해외 보유·거래 응답으로 아직 검증하지 못했다(kisClient.ts의 "해외주식" 절).
function mapOverseasPosition(p: KisOverseasPosition): HoldingPosition {
  return {
    symbol: p.symbol,
    name: p.name,
    market: 'US',
    currency: 'USD',
    quantity: p.quantity,
    lastPrice: p.lastPrice,
    averagePurchasePrice: p.averagePurchasePrice,
    purchaseAmount: p.purchaseAmount,
    marketValue: p.marketValue,
    profitLossAmount: p.profitLossAmount,
    profitLossRate: p.profitLossRate,
    commission: null,
    tax: null,
  };
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isZeroQuantity(value: unknown): boolean {
  const s = String(value ?? '').trim();
  return s !== '' && Number(s) === 0;
}

/** 국내 체결의 저장 id — `주문일자-주문번호`. KIS 주문번호(odno)는 **영업일마다 새로 매겨져** 날짜가 다른 체결끼리
 *  같은 번호가 나온다 — 예전처럼 odno만 쓰면 (broker, accountId, id)로 저장하는 쪽에서 다른 날 체결이
 *  서로를 덮어썼다. 해외 체결은 처음부터 `ovrs-주문일자-주문번호`(kisOverseas.ts)라 같은 꼴로 맞춘다. 예전(odno만) id로
 *  저장해 둔 쓰는 쪽은 한 번 옮겨야 한다(0.1.0 이전 이야기). */
export function kisDomesticTradeId(orderDate: string, odno: string): string {
  return `${orderDate}-${odno}`;
}

function mapTrade(item: KisDailyCcldItem): TradeRecord {
  const orderDate = String(item.ord_dt);
  return {
    id: kisDomesticTradeId(orderDate, String(item.odno)),
    symbol: String(item.pdno),
    name: String(item.prdt_name),
    // sll_buy_dvsn_cd: 01 매도(SELL) / 02 매수(BUY), per the API's SLL_BUY_DVSN_CD param docs.
    side: item.sll_buy_dvsn_cd === '02' ? 'BUY' : 'SELL',
    quantity: num(item.tot_ccld_qty),
    price: num(item.avg_prvs),
    amount: num(item.tot_ccld_amt),
    currency: 'KRW',
    commission: null,
    tax: null,
    executedAt: `${orderDate.slice(0, 4)}-${orderDate.slice(4, 6)}-${orderDate.slice(6, 8)}`,
  };
}

/**
 * Returns the previous close implied by a KIS domestic balance row: current price (`prpr`) minus the day-over-day change
 * (`bfdy_cprs_icdc`), or `null` when either is missing or the result disagrees with the row's own change rate (`fltt_rt`).
 *
 * KIS 국내 잔고 한 줄의 전일 종가 — 현재가(`prpr`) − 전일대비증감(`bfdy_cprs_icdc`). 값이 비었거나, 그렇게 구한 등락률이
 * 같은 줄의 등락율(`fltt_rt`, 퍼센트)과 맞지 않으면(부호 표기가 예상과 다른 경우 등) 추정하지 않고 `null`.
 */
export function kisPreviousClose(item: { prpr?: unknown; bfdy_cprs_icdc?: unknown; fltt_rt?: unknown }): number | null {
  const parse = (v: unknown): number | null => {
    const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
  const price = parse(item.prpr);
  const change = parse(item.bfdy_cprs_icdc);
  const ratePct = parse(item.fltt_rt);
  if (price === null || change === null || ratePct === null || price <= 0) return null;
  const prev = price - change;
  if (prev <= 0) return null;
  // fltt_rt는 소수 둘째 자리까지 — 반올림 오차보다 넉넉한 0.05%p 안에서 맞아야 한다.
  return Math.abs((change / prev) * 100 - ratePct) <= 0.05 ? prev : null;
}

function mapPosition(item: Awaited<ReturnType<typeof fetchKisBalance>>['items'][number]): HoldingPosition {
  return {
    symbol: String(item.pdno),
    name: String(item.prdt_name),
    market: 'KR',
    currency: 'KRW',
    quantity: num(item.hldg_qty),
    lastPrice: num(item.prpr),
    averagePurchasePrice: num(item.pchs_avg_pric),
    purchaseAmount: num(item.pchs_amt),
    marketValue: num(item.evlu_amt),
    profitLossAmount: num(item.evlu_pfls_amt),
    // KIS reports this as a percentage number (e.g. "15.23" meaning
    // 15.23%) — the common `HoldingPosition` shape uses a decimal ratio (0.1523,
    // Toss's convention), so the adapter normalizes it here.
    profitLossRate: num(item.evlu_pfls_rt) / 100,
    commission: null,
    tax: null,
    previousClose: kisPreviousClose(item),
  };
}

export const kisAdapter: BrokerAdapter = {
  id: 'kis',
  displayName: '한국투자증권',

  isConfigured(): boolean {
    return isKisConfigured();
  },

  async listAccounts(): Promise<BrokerAccount[]> {
    // KIS's Open API has no "list my accounts" endpoint (confirmed against
    // koreainvestment/open-trading-api) — the account number comes in with the
    // credentials, so we echo it back as a single account to keep the same
    // shape as the other adapters.
    const creds = await brokerDeps().credentials.get('kis');
    if (!creds) return [];
    return [
      {
        id: `${creds.accountNumber}-${creds.accountProductCode}`,
        accountNumber: creds.accountNumber,
        accountType: `상품코드 ${creds.accountProductCode}`,
      },
    ];
  },

  async getPortfolio(accountId: string, opts?: FetchOpts): Promise<PortfolioOverview> {
    const [{ items, summary }, overseasResult] = await Promise.all([
      fetchKisBalance(opts),
      fetchKisOverseasBalance(opts).then(
        (v) => v,
        (err) => {
          console.warn('[kis] 해외 잔고 조회 실패 — 국내만 표시:', (err as Error).message);
          return null;
        }
      ),
    ]);
    const overseas = overseasResult?.positions ?? [];
    // 해외 잔고 조회가 실패하면 positions에 미국 종목이 없다 — "다 팔았다"와 구분하려고 부분 결과로 표시한다(types.ts).
    const failedMarkets = overseasResult === null ? ['US'] : undefined;
    const sumUsd = (k: 'purchaseAmount' | 'marketValue' | 'profitLossAmount') =>
      overseas.length > 0 ? overseas.reduce((s, p) => s + p[k], 0) : null;

    try {
      const totalPurchaseAmountKrw = num(summary.pchs_amt_smtl_amt);
      const totalMarketValueKrw = num(summary.evlu_amt_smtl_amt);
      const totalProfitLossKrw = num(summary.evlu_pfls_smtl_amt);

      return {
        broker: 'kis',
        accountId,
        totalPurchaseAmountKrw,
        totalPurchaseAmountUsd: sumUsd('purchaseAmount'),
        totalMarketValueKrw,
        totalMarketValueUsd: sumUsd('marketValue'),
        totalProfitLossKrw,
        totalProfitLossUsd: sumUsd('profitLossAmount'),
        // KIS's output2 doesn't publish an aggregate P/L rate field (only
        // asst_icdc_erng_rt, a broader day-over-day asset-change metric) —
        // derived here instead of guessing a field that isn't there.
        profitLossRate: totalPurchaseAmountKrw > 0 ? totalProfitLossKrw / totalPurchaseAmountKrw : null,
        // dnca_tot_amt(예수금총금액) — KIS 공식 필드명이 곧 "예수금"이라 별도 API
        // 호출 없이 이미 받아온 summary에서 그대로 뽑는다. 달러 예수금은 해외 체결기준현재잔고의 외화예수금액.
        cashBalanceKrw: num(summary.dnca_tot_amt),
        cashBalanceUsd: overseasResult?.cashUsd ?? null,
        // 당일 전량 매도한 종목은 보유수량(hldg_qty) 0으로 남아 온다 — 보유가 아니므로 뺀다(합계·예수금은 output2 값이라 그대로).
        // 값이 있고 정말 0일 때만 — 필드가 없거나 숫자가 아니면 줄을 남긴다.
        positions: [...items.filter((i) => !isZeroQuantity(i.hldg_qty)).map(mapPosition), ...overseas.map(mapOverseasPosition)],
        ...(failedMarkets ? { failedMarkets } : {}),
      };
    } catch (err) {
      // 원본 응답엔 계좌 보유 수량·금액이 들어 있다 — 값은 버리고 모양만 남긴다(logRedact.ts, 프로젝트 규칙).
      console.error('[kis] Failed to map inquire-balance response (shape):', shapeForLog({ items, summary }));
      throw new Error(
        `한국투자증권 보유 종목 응답을 처리하는 중 오류가 발생했습니다 (${(err as Error).message}). ` +
          '응답 모양(값 제외)을 콘솔 로그에 남겼습니다.'
      );
    }
  },

  async getTradeHistory(
    _accountId: string,
    range: { from: string; to: string },
    opts?: TradeHistoryOpts
  ): Promise<TradeRecord[]> {
    const [items, overseas] = await Promise.all([
      fetchKisTradeHistory(range.from, range.to, opts),
      fetchKisOverseasTrades(range.from, range.to, opts).catch((err) => {
        console.warn('[kis] 해외 체결내역 조회 실패 — 국내만 표시:', (err as Error).message);
        opts?.onFailedMarkets?.(['US']);
        return [];
      }),
    ]);
    // CCLD_DVSN='01' already asks for filled-only, but a cancelled order can
    // still surface with 0 filled quantity — drop those defensively.
    const domestic = items.filter((item) => num(item.tot_ccld_qty) > 0).map(mapTrade);
    return [
      ...domestic,
      ...overseas.map(
        (t): TradeRecord => ({
          id: t.id,
          symbol: t.symbol,
          name: t.name,
          side: t.side,
          quantity: t.quantity,
          price: t.price,
          amount: t.amount,
          currency: 'USD',
          commission: null,
          tax: null,
          executedAt: t.date,
        })
      ),
    ];
  },
};
