import type { StoredTrade } from '../types';

/**
 * 매매를 시간순으로 — 수량·원가를 차례로 쌓는 계산은 모두 이것을 쓴다(테스트 frontend/test/tradeOrder.test.ts).
 * 기록에는 날짜만 있어 같은 날의 순서는 저장된 순서를 따른다. 단 증권사에 따라 최근 것부터 저장돼(한국투자증권) 같은 날 산 것을 판 거래가
 * 매도, 매수 순으로 들어 있다 — 그대로 세면 손익이 사라지고 없는 주식이 남는다. 그래서 **가진 것보다 많이 파는 매도**를 만나면 그날의 같은
 * 종목 매수를 먼저 센다. 모자라지 않으면 순서를 바꾸지 않는다(다 팔고 그날 다시 산 거래의 평균단가를 지키려고).
 * 모자란지는 **계좌마다** 따로 센다 — 다른 계좌의 보유나 그날 매수가 이 계좌의 매도를 채우지 않게.
 * ⚠ 알 수 없는 경우: 산 기록이 빠진 종목을 다 팔고 그날 다시 산 거래는 매수가 먼저인 것으로 센다(그날 산 것을 판 거래와 구분되지 않는다).
 */
export function tradesInOrder<T extends Pick<StoredTrade, 'broker' | 'accountId' | 'symbol' | 'side' | 'quantity' | 'executedAt'>>(trades: T[]): T[] {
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
