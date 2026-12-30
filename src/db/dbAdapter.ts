// DB증권 어댑터 — 앱키가 **계좌 하나에 묶이고** API가 계좌번호를 알려주지 않아(dbClient.ts) 계좌는 자격증명에 적은 번호 하나다.
// 해외 잔고·예수금은 국내와 독립(실패해도 국내는 보인다). ⚠ 실키 미검증 — dbClient.ts 머리 주석.
import type { BrokerAccount, BrokerAdapter, FetchOpts, HoldingPosition, PortfolioOverview, TradeHistoryOpts, TradeRecord } from '../types';
import { krSymbol, mapLedgerTrades, xNum, xStr, ymdDash } from '../xingFamily';
import {
  fetchDbDeposit,
  fetchDbDomesticBalance,
  fetchDbLedger,
  fetchDbOverseasBalance,
  fetchDbOverseasTrades,
  getDbAccountId,
  isDbConfigured,
} from './dbClient';
import type { DbResponses } from './dbSpec.gen';

type Elem<V> = V extends readonly (infer E)[] ? E : V;
type DomesticRow = Elem<NonNullable<DbResponses['CSPAQ03420']['Out1']>>;
type OverseasRow = Elem<NonNullable<DbResponses['CAZCQ00400']['Out2']>>;
type OverseasTradeRow = Elem<NonNullable<DbResponses['CAZCQ00200']['Out']>>;

/** 수익률은 평가손익 ÷ 매입금액으로 — DB는 API마다 비율/퍼센트 표기가 다르다(국내 잔고 Ernrat는 비율, 해외 EvalPnlRat는 퍼센트). */
const rate = (pnl: number, cost: number) => (cost > 0 ? pnl / cost : 0);

/** 국내(CSPAQ03420 Out1). 수량은 체결기준(`BalQty0`, 없으면 결제기준 `BalQty`). ⚠ 평균단가 필드가 명세에 없어 매입금액 ÷ 수량. */
export function mapDbDomesticPositions(rows: DomesticRow[]): HoldingPosition[] {
  return rows
    .map((r) => ({ r, qty: xNum(r.BalQty0) || xNum(r.BalQty) }))
    .filter(({ qty }) => qty > 0)
    .map(({ r, qty }) => {
      const purchaseAmount = xNum(r.PchsAmt);
      const profitLossAmount = xNum(r.EvalPnlAmt);
      return {
        symbol: krSymbol(r.IsuNo),
        name: xStr(r.IsuNm) || krSymbol(r.IsuNo),
        market: 'KR',
        currency: 'KRW',
        quantity: qty,
        lastPrice: xNum(r.NowPrc),
        averagePurchasePrice: purchaseAmount / qty,
        purchaseAmount,
        marketValue: xNum(r.EvalAmt),
        profitLossAmount,
        profitLossRate: rate(profitLossAmount, purchaseAmount),
        commission: null,
        tax: null,
      };
    });
}

/** 해외(CAZCQ00400 Out2, 외화 기준) — **미국(USD)만**. 종목은 심볼(`SymCode`, "T"; `AstkIsuNo`는 "T.US"). */
export function mapDbUsPositions(rows: OverseasRow[]): HoldingPosition[] {
  return rows
    .filter((r) => xStr(r.CrcyCode).toUpperCase() === 'USD' && xNum(r.AstkExecBaseQty) > 0)
    .map((r) => {
      const purchaseAmount = xNum(r.AstkBuyAmt);
      const profitLossAmount = xNum(r.AstkEvalPnlAmt);
      const symbol = xStr(r.SymCode) || xStr(r.AstkIsuNo).replace(/\.US$/i, '');
      return {
        symbol,
        name: xStr(r.AstkHanglIsuNm) || symbol,
        market: 'US',
        currency: 'USD',
        quantity: xNum(r.AstkExecBaseQty),
        lastPrice: xNum(r.AstkNowPrc),
        averagePurchasePrice: xNum(r.AstkAvrPchsPrc),
        purchaseAmount,
        marketValue: xNum(r.AstkEvalAmt),
        profitLossAmount,
        profitLossRate: rate(profitLossAmount, purchaseAmount),
        commission: null,
        tax: null,
      };
    });
}

/**
 * 해외 매매내역(CAZCQ00200 건별) → 체결. 방향은 `AstkBnsTpCode`(1 매도·2 매수, 공식 예제 주석), 없으면 `BnsTpNm` 낱말. USD만.
 * - id = `db-ovrs-<주문일>-<주문번호>-<결제일 SettDt>-q<체결수량>-p<체결단가>` — 체결 줄 **자신의 필드**로만 만든다(명세 Out에 체결 순번·체결일 필드가 없다).
 *   응답 속 순서에 기대지 않으므로 조회 기간이나 줄 순서가 달라도 같은 체결은 같은 id라, id로 덮어쓰는(upsert) 쪽에서 체결을 잃거나 겹치지 않는다.
 *   한 주문의 부분 체결은 수량·단가·결제일이 다르면 서로 다른 id. 그 필드까지 **모두 같은 줄**만 둘째부터 `-2`, `-3`…을 붙여 가른다
 *   (그런 줄이 조회 기간 경계에 걸쳐 일부만 오면 번호가 달라질 수 있다 — 명세로는 더 가를 필드가 없다).
 * - `executedAt`은 **주문일(`OrdDt`)** — 명세 Out에 체결일 필드가 없다(있는 날짜는 주문일·결제일 `SettDt` 등). 요청은 매매일 기준(BaseDdTpCode 1)
 *   이지만, 여러 날에 걸친 주문이면 실제 체결일과 다를 수 있다.
 */
export function mapDbOverseasTrades(rows: OverseasTradeRow[]): TradeRecord[] {
  const out: TradeRecord[] = [];
  const seen = new Map<string, number>();
  for (const r of rows) {
    const code = xStr(r.AstkBnsTpCode);
    const name = xStr(r.BnsTpNm);
    const side = code === '2' || name.includes('매수') ? 'BUY' : code === '1' || name.includes('매도') ? 'SELL' : null;
    const quantity = xNum(r.AstkExecQty);
    const date = ymdDash(r.OrdDt);
    if (!side || quantity <= 0 || !date || xStr(r.CrcyCode).toUpperCase() !== 'USD') continue;
    const fee = xNum(r.AstkExecCmsn);
    const price = xNum(r.AstkExecPrc);
    const fillKey = `${xStr(r.OrdDt)}-${xStr(r.OrdNo)}-${xStr(r.SettDt)}-q${quantity}-p${price}`;
    const dup = (seen.get(fillKey) ?? 0) + 1;
    seen.set(fillKey, dup);
    out.push({
      id: dup === 1 ? `db-ovrs-${fillKey}` : `db-ovrs-${fillKey}-${dup}`,
      symbol: xStr(r.SymCode) || xStr(r.AstkIsuNo).replace(/\.US$/i, ''),
      name: xStr(r.AstkHanglIsuNm) || null,
      side,
      quantity,
      price,
      amount: xNum(r.AstkExecAmt),
      currency: 'USD',
      commission: fee > 0 ? fee : null,
      tax: null,
      executedAt: date,
    });
  }
  return out;
}

export const dbAdapter: BrokerAdapter = {
  id: 'db',
  displayName: 'DB증권',
  isConfigured: () => isDbConfigured(),

  async listAccounts(): Promise<BrokerAccount[]> {
    const id = await getDbAccountId();
    return [{ id, accountNumber: id, accountType: '종합' }];
  },

  async getPortfolio(accountId: string, opts?: FetchOpts): Promise<PortfolioOverview> {
    const soft = <T>(p: Promise<T>, what: string) =>
      p.catch((err) => {
        console.warn(`[db] ${what} 조회 실패 — 그 부분만 비움:`, (err as Error).message);
        return null;
      });
    const [domestic, deposit, overseas] = await Promise.all([
      fetchDbDomesticBalance(opts),
      soft(fetchDbDeposit(opts), '예수금'),
      soft(fetchDbOverseasBalance(opts), '해외 잔고'),
    ]);
    const s = domestic.summary;
    const us = overseas ? mapDbUsPositions(overseas.items) : [];
    const sumUsd = (k: 'purchaseAmount' | 'marketValue' | 'profitLossAmount') => (us.length ? us.reduce((a, p) => a + p[k], 0) : null);
    const usd = overseas?.currencies.find((c) => xStr(c.CrcyCode).toUpperCase() === 'USD');
    const purchase = xNum(s?.TotBuyAmt);
    const pnl = xNum(s?.TotEvalPnlAmt);
    return {
      broker: 'db',
      accountId,
      totalPurchaseAmountKrw: purchase,
      totalPurchaseAmountUsd: sumUsd('purchaseAmount'),
      totalMarketValueKrw: xNum(s?.TotEvalAmt),
      totalMarketValueUsd: sumUsd('marketValue'),
      totalProfitLossKrw: pnl,
      totalProfitLossUsd: sumUsd('profitLossAmount'),
      profitLossRate: purchase > 0 ? pnl / purchase : null,
      cashBalanceKrw: deposit ? xNum(deposit.DpsBalAmt) : null,
      cashBalanceUsd: usd ? xNum(usd.FcurrDps) : null,
      positions: [...mapDbDomesticPositions(domestic.items), ...us],
      // 해외 잔고 조회 실패 = 미국 종목이 빠진 부분 결과 — 저장하는 쪽이 미국 행을 지우지 않게 failedMarkets로 알린다(types.ts).
      ...(overseas === null ? { failedMarkets: ['US'] } : {}),
    };
  },

  /** 국내는 계좌 거래내역 매매(QryTp 3), 미국은 해외 매매내역(CAZCQ00200) — 해외가 실패해도 국내는 보인다. */
  async getTradeHistory(_accountId: string, range: { from: string; to: string }, opts?: TradeHistoryOpts): Promise<TradeRecord[]> {
    const [domestic, overseas] = await Promise.all([
      fetchDbLedger(range.from, range.to, '3', opts),
      fetchDbOverseasTrades(range.from, range.to, opts).catch((err) => {
        console.warn('[db] 해외 매매내역 조회 실패 — 국내만:', (err as Error).message);
        opts?.onFailedMarkets?.(['US']);
        return [];
      }),
    ]);
    return [...mapLedgerTrades(domestic, 'db').filter((t) => t.currency === 'KRW'), ...mapDbOverseasTrades(overseas)];
  },
};
