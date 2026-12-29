import { findAccountLabel, formatAccountOption } from '@frontend/accountLabels';
import { BROKER_LABELS, BROKER_ORDER } from '@frontend/brokers';
import { formatKrwValue, formatMoneyIn, pcBasisText, qtyFmt } from '@frontend/format';
import type { AccountLabel, BrokerId, StoredTrade } from '@frontend/types';

// 모바일 매매내역 계산 — 거르기·달별 묶기·한 번에 그릴 만큼 자르기·카드 문구. 금액은 체결금액(수량 × 단가)이고 수수료·세금은 따로 적는다.
// 통화는 섞지 않는다(환율로 바꾸지 않는다). 실현손익은 내지 않는다 — PC가 조회한 연도의 매매만 있어 매수 기록이 빠지면 원가가 틀린다.

export interface TradeFilter {
  broker: BrokerId | null;
  accountId: string | null;
  side: 'BUY' | 'SELL' | null;
  query: string;
}

export const NO_TRADE_FILTER: TradeFilter = { broker: null, accountId: null, side: null, query: '' };

const searchKey = (s: string) => s.toUpperCase().replace(/\s+/g, '');

/** 거른 뒤 최근 체결부터. 같은 날은 받은 순서 그대로. 검색은 종목명·코드에 들어 있는 글자(대소문자·띄어쓰기 무시). */
export function filterTrades(trades: StoredTrade[], f: TradeFilter): StoredTrade[] {
  const q = searchKey(f.query);
  return trades
    .filter(
      (t) =>
        (f.broker === null || t.broker === f.broker) &&
        (f.accountId === null || t.accountId === f.accountId) &&
        (f.side === null || t.side === f.side) &&
        (q === '' || searchKey(t.symbol).includes(q) || searchKey(t.name ?? '').includes(q)),
    )
    .sort((a, b) => (a.executedAt < b.executedAt ? 1 : a.executedAt > b.executedAt ? -1 : 0));
}

export function tradeBrokers(trades: StoredTrade[]): BrokerId[] {
  const found = new Set(trades.map((t) => t.broker));
  return BROKER_ORDER.filter((b) => found.has(b));
}

/** 그 증권사의 계좌 선택지 — 매매에 나온 계좌만, 별칭이 있으면 "별칭 · 번호". */
export function tradeAccounts(trades: StoredTrade[], broker: BrokerId, labels: AccountLabel[]): { id: string; text: string }[] {
  const ids = [...new Set(trades.filter((t) => t.broker === broker).map((t) => t.accountId))];
  return ids
    .map((id) => ({ id, text: formatAccountOption({ id }, findAccountLabel(labels, broker, id)) }))
    .sort((a, b) => a.text.localeCompare(b.text, 'ko'));
}

/** 통화 → 합계. */
type Totals = Map<string, number>;

export interface TradeMonth {
  /** 'YYYY-MM' */
  month: string;
  buy: Totals;
  sell: Totals;
  trades: StoredTrade[];
}

/** 최근순 매매를 달로 묶는다 — 합계는 그 달 전체(화면에 다 그리지 않았어도)다. */
export function tradeMonths(sorted: StoredTrade[]): TradeMonth[] {
  const months: TradeMonth[] = [];
  for (const t of sorted) {
    const month = t.executedAt.slice(0, 7);
    let m = months[months.length - 1];
    if (!m || m.month !== month) months.push((m = { month, buy: new Map(), sell: new Map(), trades: [] }));
    const side = t.side === 'BUY' ? m.buy : m.sell;
    side.set(t.currency, (side.get(t.currency) ?? 0) + t.amount);
    m.trades.push(t);
  }
  return months;
}

/** 앞에서 `limit`건까지만 — 달이 잘려도 합계는 그대로 남는다. */
export function limitMonths(months: TradeMonth[], limit: number): TradeMonth[] {
  const out: TradeMonth[] = [];
  let left = limit;
  for (const m of months) {
    if (left <= 0) break;
    out.push(m.trades.length <= left ? m : { ...m, trades: m.trades.slice(0, left) });
    left -= m.trades.length;
  }
  return out;
}

export function monthTitle(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

const money = (v: number, currency: string) => (currency === 'KRW' ? formatKrwValue(v) : formatMoneyIn(v, currency));

const currencyOrder = (c: string) => (c === 'KRW' ? 0 : c === 'USD' ? 1 : 2);

function totalsText(totals: Totals): string {
  return [...totals]
    .sort(([a], [b]) => currencyOrder(a) - currencyOrder(b))
    .map(([currency, v]) => money(v, currency))
    .join(' + ');
}

/** 달 머리의 합계 줄 — 그 달에 없던 쪽은 줄을 만들지 않는다(0원으로 적지 않는다). */
export function monthTotalLines(m: TradeMonth): string[] {
  return [
    ...(m.buy.size > 0 ? [`매수 ${totalsText(m.buy)}`] : []),
    ...(m.sell.size > 0 ? [`매도 ${totalsText(m.sell)}`] : []),
  ];
}

export interface TradeCard {
  name: string;
  sideText: '매수' | '매도';
  amountText: string;
  detailText: string;
  priceText: string;
  /** 증권사·계좌 별칭 — 수수료·세금을 알면 뒤에 붙인다(둘 다 모르거나 0이면 없음). */
  accountText: string;
}

export function tradeCard(t: StoredTrade, labels: AccountLabel[]): TradeCard {
  const account = findAccountLabel(labels, t.broker, t.accountId)?.label;
  const fee = (t.commission ?? 0) + (t.tax ?? 0);
  return {
    name: t.name || t.symbol,
    sideText: t.side === 'BUY' ? '매수' : '매도',
    amountText: money(t.amount, t.currency),
    detailText: `${t.executedAt} · ${t.symbol}`,
    priceText: `${qtyFmt.format(t.quantity)}주 × ${formatMoneyIn(t.price, t.currency)}`,
    accountText: [BROKER_LABELS[t.broker], account, fee > 0 ? `수수료·세금 ${formatMoneyIn(fee, t.currency)}` : null].filter(Boolean).join(' · '),
  };
}

export const TRADES_REIMPORT_TEXT = '매매내역을 모두 보려면 설정에서 Google 시트나 파일을 다시 가져와 주세요.';
export const TRADES_NOTE_TEXT = 'API 증권사는 PC 앱의 매매내역 화면에서 조회한 연도만 있습니다. 합계는 체결금액이며 수수료·세금은 넣지 않습니다.';

/** 언제의 값인지 — 폰은 매매를 증권사에 직접 묻지 않는다. */
export function tradesBasisText(exportedAt: string, now: number = Date.now()): string {
  return pcBasisText(exportedAt, now);
}

export function droppedTradesText(dropped: number): string | null {
  return dropped > 0 ? `형식이 맞지 않는 매매 ${dropped}건은 뺐습니다.` : null;
}
