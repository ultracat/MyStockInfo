// 이동평균 실현손익 계산 — 화면(frontend `calc/tradeOrder.ts`·`calc/realizedGains.ts`가 다시 내보냄)과 AI 연결(`aiConnection/tools.ts`)이 **같은 코드**를 쓴다.
// ⚠ 순수 함수만 — 아무것도 import하지 않는다(타입도, netWorth.ts와 같은 규칙. test/aiConnection.test.ts가 막는다).

export interface OrderedTrade {
  broker: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  executedAt: string;
}

export interface RealizableTrade extends OrderedTrade {
  name: string | null;
  amount: number;
  currency: string;
  commission: number | null;
  tax: number | null;
}

export interface RealizedSale<B extends string = string> {
  date: string;
  broker: B;
  accountId: string;
  symbol: string;
  name: string | null;
  quantity: number;
  /** 거래 통화 — 해외주식 양도소득세(22%)는 해외 상장 종목에만 해당해서, 국내
   *  상장(KRW) 매도와 가르는 기준으로 쓴다. */
  currency: string;
  proceedsKrw: number;
  costKrw: number;
  gainKrw: number;
}

/**
 * 매매를 시간순으로 — 수량·원가를 차례로 쌓는 계산은 모두 이것을 쓴다(테스트 frontend/test/tradeOrder.test.ts).
 * 기록에는 날짜만 있어 같은 날의 순서는 저장된 순서를 따른다. 단 증권사에 따라 최근 것부터 저장돼(한국투자증권) 같은 날 산 것을 판 거래가
 * 매도, 매수 순으로 들어 있다 — 그대로 세면 손익이 사라지고 없는 주식이 남는다. 그래서 **가진 것보다 많이 파는 매도**를 만나면 그날의 같은
 * 종목 매수를 먼저 센다. 모자라지 않으면 순서를 바꾸지 않는다(다 팔고 그날 다시 산 거래의 평균단가를 지키려고).
 * 모자란지는 **계좌마다** 따로 센다 — 다른 계좌의 보유나 그날 매수가 이 계좌의 매도를 채우지 않게.
 * ⚠ 알 수 없는 경우: 산 기록이 빠진 종목을 다 팔고 그날 다시 산 거래는 매수가 먼저인 것으로 센다(그날 산 것을 판 거래와 구분되지 않는다).
 */
export function tradesInOrder<T extends OrderedTrade>(trades: T[]): T[] {
  const byDay = new Map<string, T[]>();
  for (const t of trades) {
    const day = t.executedAt.slice(0, 10);
    const list = byDay.get(day);
    if (list) list.push(t);
    else byDay.set(day, [t]);
  }
  const held = new Map<string, number>();
  const keyOf = (t: T) => `${t.broker}|${t.accountId}|${t.symbol}`;
  const out: T[] = [];
  const take = (t: T) => {
    const q = held.get(keyOf(t)) ?? 0;
    held.set(keyOf(t), t.side === 'BUY' ? q + t.quantity : Math.max(0, q - t.quantity));
    out.push(t);
  };
  for (const day of [...byDay.keys()].sort()) {
    const rest = byDay.get(day)!.sort((a, b) => (a.executedAt < b.executedAt ? -1 : a.executedAt > b.executedAt ? 1 : 0));
    const done = new Set<T>();
    rest.forEach((t, i) => {
      if (done.has(t)) return;
      // 소수 수량을 더하고 빼며 생긴 오차는 모자란 것으로 보지 않는다
      if (t.side === 'SELL' && t.quantity > (held.get(keyOf(t)) ?? 0) + 1e-6)
        for (const b of rest.slice(i + 1))
          if (b.side === 'BUY' && keyOf(b) === keyOf(t) && !done.has(b)) {
            done.add(b);
            take(b);
          }
      take(t);
    });
  }
  return out;
}

/**
 * 매도 건별 실현손익 — 이동평균법(종목별로 원가를 누적하다 매도마다 평균단가 × 매도수량만큼 덜어냄).
 * - 매수 부대비용은 취득원가에 더하고, 매도 부대비용은 양도가액에서 뺀다.
 * - 달러 거래는 `rateFor("YYYY-MM")`(그 달 평균, 없으면 대체 환율)로 원화 환산한다. 한 종목의 달러 거래 중 **하나라도**
 *   환율이 없으면 그 종목 전체를 계산에서 빼고 `excludedSymbols`에 넣는다(일부만 반영하면 원가 추적이 깨진다).
 * - 매수 기록보다 많이 판 경우(로컬 매매내역이 덜 모인 경우) 있는 수량만큼만 반영한다.
 * - 결과는 최근 매도부터.
 */
export function computeRealizedSales<B extends string>(
  trades: (RealizableTrade & { broker: B })[],
  rateFor: (month: string) => number | null
): { sales: RealizedSale<B>[]; excludedSymbols: string[] } {
  const bySymbol = new Map<string, (RealizableTrade & { broker: B })[]>();
  for (const t of trades) {
    if (!bySymbol.has(t.symbol)) bySymbol.set(t.symbol, []);
    bySymbol.get(t.symbol)!.push(t);
  }

  const results: RealizedSale<B>[] = [];
  const excluded: string[] = [];

  for (const [symbol, symTrades] of bySymbol) {
    const sorted = tradesInOrder(symTrades);

    // 이 종목의 모든 달러 거래가 환산 가능한지 먼저 확인한다 — 하나라도
    // 못 구하면(월평균도 없고 effectiveFxRate도 없음) 이 종목 전체를 계산에서
    // 뺀다(일부 거래만 반영하면 원가 추적 자체가 깨져서 숫자가 틀어짐).
    // 원화·달러가 아닌 매매(CSV로 넣은 엔화 등)도 환산할 수 없어 뺀다 — 1:1 원화로 세면 손익과 세금이 틀린다.
    const canCompute = sorted.every(
      (t) => t.currency === 'KRW' || (t.currency === 'USD' && rateFor(t.executedAt.slice(0, 7)) !== null)
    );
    if (!canCompute) {
      excluded.push(symbol);
      continue;
    }

    let qty = 0;
    let totalCostKrw = 0;

    for (const t of sorted) {
      const rate = t.currency === 'USD' ? rateFor(t.executedAt.slice(0, 7))! : 1;
      const grossKrw = t.amount * rate;
      const feeKrw = ((t.commission ?? 0) + (t.tax ?? 0)) * rate;

      if (t.side === 'BUY') {
        qty += t.quantity;
        totalCostKrw += grossKrw + feeKrw; // 매수 부대비용은 취득원가에 가산
        continue;
      }

      // SELL — 매수 기록 없이(또는 수량이 모자라게) 매도만 있으면 그만큼은
      // 원가를 알 수 없다. 로컬 매매내역이 다 안 모여있을 수 있다는, 이 앱
      // 여러 화면에 이미 있는 한계와 같은 이유 — 있는 수량만큼만 반영한다.
      if (qty <= 0) continue;
      const soldQty = Math.min(t.quantity, qty);
      const soldFraction = soldQty / t.quantity;
      const avgCost = totalCostKrw / qty;
      const costKrw = avgCost * soldQty;
      const proceedsKrw = grossKrw * soldFraction - feeKrw * soldFraction; // 매도 부대비용은 양도가액에서 차감
      results.push({
        date: t.executedAt,
        broker: t.broker,
        accountId: t.accountId,
        symbol,
        name: t.name,
        quantity: soldQty,
        currency: t.currency,
        proceedsKrw,
        costKrw,
        gainKrw: proceedsKrw - costKrw,
      });
      qty -= soldQty;
      totalCostKrw -= costKrw;
    }
  }

  results.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { sales: results, excludedSymbols: excluded.sort() };
}
