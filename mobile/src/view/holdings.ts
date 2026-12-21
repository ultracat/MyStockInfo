import { API_BROKER_IDS } from '@frontend/brokers';
import { formatKrwValue, formatMoneyIn, formatRatePct, formatSignedKrw, qtyFmt, usdFmt } from '@frontend/format';
import type { BrokerId, BrokerSummary, HoldingPosition, PortfolioOverview } from '@frontend/types';

// 모바일 보유 화면 계산 — 데스크톱 보유 표·타일(HoldingsTable·StatTiles)과 같은 규칙을 좁은 화면의 카드 문구로.
// 금액은 포지션 통화 그대로(달러는 환율이 있으면 원화 환산을 곁들임), 합계는 StatTiles처럼 원화 환산(환율이 없으면 통화별로 따로).

export type Tone = 'good' | 'critical' | 'flat';

export type HoldingCardInput = Pick<
  HoldingPosition,
  'symbol' | 'name' | 'currency' | 'quantity' | 'marketValue' | 'profitLossAmount' | 'profitLossRate'
>;

export interface HoldingCard {
  symbol: string;
  name: string;
  quantityText: string;
  valueText: string;
  plText: string;
  plRateText: string;
  tone: Tone;
}

function toneOf(v: number): Tone {
  return v > 0 ? 'good' : v < 0 ? 'critical' : 'flat';
}

/** 통화 그대로의 금액 — 원화는 원 단위 반올림("1,234원"), 달러는 "$1.23". `signed`면 0 이상에 "+". */
function money(v: number, currency: string | null, signed: boolean): string {
  if (currency === 'USD') return `${signed && v >= 0 ? '+' : ''}${usdFmt.format(v)}`;
  if (currency && currency !== 'KRW') return `${signed && v >= 0 ? '+' : ''}${formatMoneyIn(v, currency)}`;
  return signed ? formatSignedKrw(v) : formatKrwValue(v);
}

export function holdingCard(row: HoldingCardInput, fxRate: number | null): HoldingCard {
  const value = money(row.marketValue, row.currency, false);
  return {
    symbol: row.symbol,
    name: row.name,
    quantityText: `${qtyFmt.format(row.quantity)}주`,
    valueText: row.currency === 'USD' && fxRate ? `${value} (≈${formatKrwValue(row.marketValue * fxRate)})` : value,
    plText: money(row.profitLossAmount, row.currency, true),
    plRateText: formatRatePct(row.profitLossRate),
    tone: toneOf(row.profitLossAmount),
  };
}

export interface SummaryLine {
  valueText: string;
  plText: string;
  rateText: string;
  tone: Tone;
}

/**
 * 보유 요약 한 줄(평가액·손익·손익률). 원화만이면 증권사가 준 손익률 그대로(데스크톱 RateTile `fallbackRate`).
 * 달러가 섞이면(`totalPurchaseAmountUsd`가 있으면 — 손익이 우연히 0이어도 같은 모양) 환율로 원화 합계·합계 손익률을 낸다.
 * 환율이 없으면 원화·달러를 따로 적고(0인 통화는 뺌) 손익률은 "-".
 */
export function summaryLine(portfolio: PortfolioOverview, fxRate: number | null): SummaryLine {
  const p = portfolio;
  if (!p.totalPurchaseAmountUsd) {
    return {
      valueText: formatKrwValue(p.totalMarketValueKrw),
      plText: formatSignedKrw(p.totalProfitLossKrw),
      rateText: formatRatePct(p.profitLossRate),
      tone: toneOf(p.totalProfitLossKrw),
    };
  }
  const usdValue = p.totalMarketValueUsd ?? 0;
  const usdPl = p.totalProfitLossUsd ?? 0;
  if (!fxRate) {
    const parts = (krwV: number, usdV: number, signed: boolean) =>
      [krwV !== 0 ? money(krwV, 'KRW', signed) : null, usdV !== 0 ? money(usdV, 'USD', signed) : null]
        .filter((s): s is string => s !== null)
        .join(' · ') || money(0, 'KRW', signed);
    return {
      valueText: parts(p.totalMarketValueKrw, usdValue, false),
      plText: parts(p.totalProfitLossKrw, usdPl, true),
      rateText: '-',
      tone: 'flat',
    };
  }
  const value = p.totalMarketValueKrw + usdValue * fxRate;
  const pl = p.totalProfitLossKrw + usdPl * fxRate;
  const invested = p.totalPurchaseAmountKrw + p.totalPurchaseAmountUsd * fxRate;
  return {
    valueText: formatKrwValue(value),
    plText: formatSignedKrw(pl),
    rateText: formatRatePct(invested > 0 ? pl / invested : null),
    tone: toneOf(pl),
  };
}

/**
 * 키를 넣은 증권사 — `/accounts`는 CSV 전용(KB·삼성·미래에셋)을 늘 configured로 주는데, 모바일은 CSV 가져오기가 없어
 * 그 증권사들은 비어 있다. API 증권사는 configured 그대로, KB는 키가 있을 때만(KB 키는 API로 로컬 저장소를 채운다).
 */
export function keyedBrokers(brokers: BrokerSummary[], kbKey: boolean): BrokerId[] {
  const out = brokers.filter((b) => b.configured && API_BROKER_IDS.includes(b.id)).map((b) => b.id);
  if (kbKey && brokers.some((b) => b.id === 'kb')) out.push('kb');
  return out;
}

export type EmptyReason = 'noKeys' | 'loading' | 'error' | 'noHoldings';

/**
 * 종목 목록 자리에 무엇을 보일지. 보여 줄 종목이 있으면 null(1분 자동 새로고침 중에도 목록 유지).
 * `configuredBrokers`는 `keyedBrokers` 결과 — 받는 중(loading)이면 아직 모른다.
 */
export function emptyReason(
  configuredBrokers: BrokerId[],
  loading: boolean,
  error: string | null,
  rows: number,
): EmptyReason | null {
  if (rows > 0) return null;
  if (loading) return 'loading';
  if (error !== null) return 'error';
  if (configuredBrokers.length === 0) return 'noKeys';
  return 'noHoldings';
}
