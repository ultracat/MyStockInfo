import { API_BROKER_IDS } from '@frontend/brokers';
import { ipNotAllowedHint, isIpNotAllowed } from '@frontend/brokerErrors';
import { hasUsdHoldings } from '@frontend/calc/portfolio';
import { formatKrwValue, formatMoneyIn, formatMonthDayTime, formatRatePct, formatSignedKrw, qtyFmt, usdFmt } from '@frontend/format';
import type { BrokerId, BrokerSummary, HoldingPosition, PortfolioOverview } from '@frontend/types';

// 모바일 보유 화면 계산 — 데스크톱 보유 표·타일(HoldingsTable·StatTiles)과 같은 규칙을 좁은 화면의 카드 문구로.
// 금액은 포지션 통화 그대로(달러는 환율이 있으면 원화 환산을 곁들임), 합계는 StatTiles처럼 원화 환산(환율이 없으면 값 칸은 "-", 화면에 "환율 미적용" 한 줄).

export type Tone = 'good' | 'critical' | 'flat';

export type HoldingCardInput = Pick<
  HoldingPosition,
  'symbol' | 'name' | 'currency' | 'quantity' | 'marketValue' | 'profitLossAmount' | 'profitLossRate'
>;

export interface HoldingCard {
  symbol: string;
  name: string;
  quantityText: string;
  /** 한 줄 표시 — 달러면 "$100.00 (≈140,000원)". */
  valueText: string;
  /** 휴대폰 두 줄 카드용으로 나눈 값 — 통화 그대로 금액과(달러 + 환율이 있으면) 원화 환산. */
  amountText: string;
  approxKrwText: string | null;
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
  const approx = row.currency === 'USD' && fxRate ? `≈${formatKrwValue(row.marketValue * fxRate)}` : null;
  return {
    symbol: row.symbol,
    name: row.name,
    quantityText: `${qtyFmt.format(row.quantity)}주`,
    valueText: approx ? `${value} (${approx})` : value,
    amountText: value,
    approxKrwText: approx,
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
  /** 달러가 섞였는데 환율이 없어 합계를 내지 않았다 — 화면이 "환율 미적용" 안내 한 줄을 보인다. */
  fxMissing: boolean;
}

/**
 * 보유 요약 한 줄(평가액·손익·손익률). 원화만이면 증권사가 준 손익률 그대로(데스크톱 RateTile `fallbackRate`).
 * 달러가 섞이면(`hasUsdHoldings` — 매입가 0인 무상 주식만 있어도, 손익이 우연히 0이어도 같은 모양) 환율로 원화 합계·합계 손익률을 낸다.
 * 환율이 없으면 합계를 내지 않고 값 칸은 모두 "-" + `fxMissing`(안내 문구는 화면에 한 번만).
 */
export function summaryLine(portfolio: PortfolioOverview, fxRate: number | null): SummaryLine {
  const p = portfolio;
  if (!hasUsdHoldings(p)) {
    return {
      valueText: formatKrwValue(p.totalMarketValueKrw),
      plText: formatSignedKrw(p.totalProfitLossKrw),
      rateText: formatRatePct(p.profitLossRate),
      tone: toneOf(p.totalProfitLossKrw),
      fxMissing: false,
    };
  }
  const usdValue = p.totalMarketValueUsd ?? 0;
  const usdPl = p.totalProfitLossUsd ?? 0;
  // 환율이 없으면 합계를 내지 않는다(frontend/CLAUDE.md 환율 규칙 — 데스크톱 StatTiles와 같은 "환율 미적용").
  if (!fxRate) return { valueText: '-', plText: '-', rateText: '-', tone: 'flat', fxMissing: true };
  const value = p.totalMarketValueKrw + usdValue * fxRate;
  const pl = p.totalProfitLossKrw + usdPl * fxRate;
  const invested = p.totalPurchaseAmountKrw + (p.totalPurchaseAmountUsd ?? 0) * fxRate;
  return {
    valueText: formatKrwValue(value),
    plText: formatSignedKrw(pl),
    rateText: formatRatePct(invested > 0 ? pl / invested : null),
    tone: toneOf(pl),
    fxMissing: false,
  };
}

/**
 * 보여 줄 증권사 — `/accounts`는 CSV 전용(KB·삼성·미래에셋)을 늘 configured로 주는데, 모바일은 CSV 가져오기가 없어
 * 그 증권사들은 시트를 가져오기 전엔 비어 있다. API 증권사는 configured 그대로, KB는 키가 있을 때, 그리고 `sheetBrokers`
 * (시트에서 받은 증권사 — `sheetBrokerIds`)를 `brokers` 순서대로 더한다(중복 없음).
 */
export function keyedBrokers(brokers: BrokerSummary[], kbKey: boolean, sheetBrokers: BrokerId[] = []): BrokerId[] {
  return brokers
    .filter(
      (b) =>
        (b.configured && API_BROKER_IDS.includes(b.id)) || (b.id === 'kb' && kbKey) || sheetBrokers.includes(b.id),
    )
    .map((b) => b.id);
}

/**
 * 시트에서 받아 이 휴대폰에서 볼 수 있는 증권사(4단계 작업 5) — 키 없는 API 증권사 중 PC 행(대체 보유)이 있는 것,
 * 그리고 로컬 저장소에 행이 있는 CSV 전용 증권사(시트 가져오기가 채운다 — KB를 시트로 고쳐 쓰는 경우 포함).
 */
export function sheetBrokerIds(
  brokers: BrokerSummary[],
  storedBrokers: BrokerId[],
  hasFallback: (broker: BrokerId) => boolean,
): BrokerId[] {
  return brokers
    .filter((b) =>
      API_BROKER_IDS.includes(b.id) ? !b.configured && hasFallback(b.id) : storedBrokers.includes(b.id),
    )
    .map((b) => b.id);
}

/** 보유 화면 증권사 선택지 — `/accounts` 순서 그대로, `keyed`(바깥 useKeyedBrokers 결과 — 시트 증권사 포함)에 든 것만. */
export function brokerOptions(brokers: BrokerSummary[], keyed: BrokerId[]): BrokerSummary[] {
  return brokers.filter((b) => keyed.includes(b.id));
}

/** 지금 선택이 `keyed` 밖이면(또는 아직 없으면) 옮겨 갈 증권사, 그대로 두면 null. */
export function brokerToSelect(keyed: BrokerId[], selected: BrokerId | null): BrokerId | null {
  if (keyed.length === 0) return null;
  return selected === null || !keyed.includes(selected) ? keyed[0] : null;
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

/**
 * 지금 `portfolio`가 지금 선택(증권사·계좌)에서 받은 것인지. `useHoldings`는 계좌만 바꾸면 portfolio를 비우지 않아, 새 계좌를 받기 전이나
 * 못 받았을 때 옛 계좌의 행이 남는다 — 휴대폰은 그 행을 새 계좌 것처럼 보이지 않는다. 아직 받은 적이 없으면(`fetchedFor` null) 맞는 것으로 본다(행도 없다).
 */
export function rowsMatchSelection(
  fetchedFor: { broker: BrokerId; accountId: string } | null,
  broker: BrokerId | null,
  accountId: string | null,
): boolean {
  return fetchedFor === null || (fetchedFor.broker === broker && fetchedFor.accountId === accountId);
}

export interface StaleRefreshLines {
  /** 짧은 안내 — 허용 IP 밖이면 그 안내 문구, 아니면 "새로고침 실패 — 마지막 값" 한 줄. */
  message: string;
  /** 증권사가 준 원래 오류(JSON이 섞일 수 있다) — 화면은 "자세히"를 눌러야 보인다. */
  detail: string;
  /** 요약 카드의 "마지막 실시간 조회 · 12월 22일 오후 3:05". 시각을 읽을 수 없으면 null. */
  fetchedText: string | null;
}

/**
 * 실시간 증권사를 보던 중 새로고침(수동·1분 자동·다시 보기)이 통째로 실패해 **옛 실시간 행을 그대로 보이는 중**인지와 그 문구.
 * 옛 행이 PC 값보다 새로워 그대로 두되(PC 기준 대체는 첫 조회 실패일 때만), 원문 오류 대신 짧은 안내와 언제 받은 값인지를 보인다.
 * 오류가 없거나·보일 행이 없거나·CSV 전용(로컬 저장소)이거나·이미 PC 기준 대체 중이거나·받은 적이 없거나·
 * 보이는 값이 지금 선택한 계좌에서 받은 것이 아니면(`rowsMatchSelection`) null.
 */
export function staleRefreshLines(input: {
  broker: BrokerId | null;
  accountId: string | null;
  fetchedFor: { broker: BrokerId; accountId: string } | null;
  error: string | null;
  rows: number;
  isApiBroker: boolean;
  fallback: boolean;
  lastFetchedAt: number | null;
}): StaleRefreshLines | null {
  const { broker, accountId, fetchedFor, error, rows, isApiBroker, fallback, lastFetchedAt } = input;
  if (!broker || !error || rows === 0 || !isApiBroker || fallback || lastFetchedAt === null) return null;
  if (fetchedFor === null || !rowsMatchSelection(fetchedFor, broker, accountId)) return null;
  const when = formatMonthDayTime(new Date(lastFetchedAt).toISOString());
  return {
    message: isIpNotAllowed(error) ? ipNotAllowedHint(broker) : '새로고침하지 못해 마지막으로 받은 값을 보여 줍니다.',
    detail: error,
    fetchedText: when === null ? null : `마지막 실시간 조회 · ${when}`,
  };
}
