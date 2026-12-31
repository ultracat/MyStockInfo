/**
 * Identifier of a broker this package integrates with via its Open API: Toss Securities (`toss`), Korea Investment &
 * Securities (`kis`), NH Investment & Securities (`nh`), Kiwoom (`kiwoom`), LS (`ls`), DB (`db`) and KB (`kb`, sync only —
 * no `BrokerAdapter`). Brokers without an API are left to the consumer.
 *
 * 증권사 모듈이 아는 증권사 — API 연동(또는 API 동기화)이 있는 것만. API가 없는 증권사는 쓰는 쪽이 따로 관리한다.
 */
export type ApiBrokerId = 'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db' | 'kb';
/**
 * All `ApiBrokerId` values, as a runtime list (e.g. for validating input).
 *
 * `ApiBrokerId` 값 전체 목록(런타임 검사용).
 */
export const API_BROKER_IDS: readonly ApiBrokerId[] = ['toss', 'kis', 'nh', 'kiwoom', 'ls', 'db', 'kb'];

/**
 * Kind of a dividend candidate returned by the dividend sync functions: a regular stock dividend, an ETF distribution,
 * or a foreign tax refund — so the consumer can count and report them per kind.
 *
 * 배당 후보의 종류 — 쓰는 쪽이 종류별로 세어 안내할 수 있게.
 */
export type DividendSyncKind = 'dividend' | 'etfDistribution' | 'taxRefund';

/**
 * One brokerage account as returned by `BrokerAdapter.listAccounts`.
 *
 * `BrokerAdapter.listAccounts`가 돌려주는 계좌 하나.
 */
export interface BrokerAccount {
  /** Adapter-specific identifier to pass into getPortfolio(). / `getPortfolio()`에 넘길 어댑터별 계좌 id. */
  id: string;
  /** Account number for display, when the broker provides one. / 표시용 계좌번호(증권사가 줄 때). */
  accountNumber?: string;
  /** Broker-specific account type label, not normalized across brokers. / 증권사별 계좌 종류 문자열(통일하지 않음). */
  accountType?: string;
  /** Paper-trading account (NH acct_type 03) — not real assets; exclude it from totals. Only present with
   *  `listAccounts({ includePaper: true })`.
   *
   *  모의투자 계좌(NH 나무의 acct_type 03) — 실제 자산이 아니므로 쓰는 쪽은 합계·배당 집계·저장에서 빼는 게 맞다.
   *  `listAccounts({ includePaper: true })`일 때만 온다. */
  paper?: boolean;
}

/**
 * One holding in a portfolio. Monetary fields are in the position's `currency` (KRW for domestic, USD for US stocks).
 *
 * 보유 종목 하나 — 금액은 그 종목의 `currency`(국내 KRW, 미국 USD) 기준.
 */
export interface HoldingPosition {
  /** Ticker / stock code as the broker reports it (e.g. `005930`, `AAPL`). / 종목 코드. */
  symbol: string;
  /** Stock name as the broker reports it. / 종목명. */
  name: string;
  /** Raw string from the broker (e.g. "KR" / "US") — not enumerated, since brokers differ. */
  market: string | null;
  /** Raw currency code from the broker (e.g. "KRW" / "USD"). */
  currency: string | null;
  /** Shares held. / 보유 수량. */
  quantity: number;
  /** Current price per share. / 현재가. */
  lastPrice: number;
  /** Average purchase price per share. / 평균 매입가. */
  averagePurchasePrice: number;
  /** In position currency, after tax/fee deduction where the broker provides it. / 매입 금액. */
  purchaseAmount: number;
  /** Current market value. / 평가 금액. */
  marketValue: number;
  /** Unrealized profit or loss. / 평가 손익. */
  profitLossAmount: number;
  /** Decimal ratio, e.g. 0.1077 = 10.77%. / 수익률(소수 비율). */
  profitLossRate: number;
  /** Commission, or `null` when the broker doesn't report it. / 수수료 — 증권사가 안 주면 `null`. */
  commission: number | null;
  /** Tax, or `null` when the broker doesn't report it. / 세금 — 증권사가 안 주면 `null`. */
  tax: number | null;
  /** Previous trading day's close per share (actual traded price, in the position currency), taken from the broker's
   *  holdings response. Absent or `null` when that response has no such field (or its values don't agree with each other).
   *  Currently filled for KIS domestic holdings only (current price − day-over-day change).
   *
   *  전일 종가(주당, 실제 거래 가격, 종목 통화) — 증권사 잔고 응답에 있는 값만. 응답에 없거나 값이 서로 맞지 않으면 없음/`null`.
   *  지금은 KIS 국내 잔고(현재가 − 전일대비)만 채운다. */
  previousClose?: number | null;
  /** The position's profit or loss for the day as the broker itself reports it, in the position currency. Absent or
   *  `null` when the broker's holdings response has no such field. Currently filled for Toss only.
   *
   *  증권사가 직접 알려 주는 이 종목의 일간 손익(종목 통화) — 잔고 응답에 없으면 없음/`null`. 지금은 토스만 채운다. */
  dailyProfitLossAmount?: number | null;
}

/**
 * Account summary plus holdings, as returned by `BrokerAdapter.getPortfolio`. `*Krw` totals are the broker's KRW
 * figures; `*Usd` totals are USD figures (usually the sum of US positions) or `null` when there are none / not reported.
 *
 * `BrokerAdapter.getPortfolio`가 돌려주는 계좌 요약과 보유 종목. `*Krw`는 원화 합계, `*Usd`는 달러 합계(없으면 `null`).
 */
export interface PortfolioOverview {
  /** Broker this portfolio came from. / 증권사. */
  broker: ApiBrokerId;
  /** The account id passed to `getPortfolio`. / `getPortfolio`에 넘긴 계좌 id. */
  accountId: string;
  /** Total purchase amount in KRW. / 원화 매입 금액 합계. */
  totalPurchaseAmountKrw: number;
  /** Total purchase amount in USD, or `null`. / 달러 매입 금액 합계(없으면 `null`). */
  totalPurchaseAmountUsd: number | null;
  /** Total market value in KRW. / 원화 평가 금액 합계. */
  totalMarketValueKrw: number;
  /** Total market value in USD, or `null`. / 달러 평가 금액 합계(없으면 `null`). */
  totalMarketValueUsd: number | null;
  /** Total unrealized P/L in KRW. / 원화 평가 손익 합계. */
  totalProfitLossKrw: number;
  /** Total unrealized P/L in USD, or `null`. / 달러 평가 손익 합계(없으면 `null`). */
  totalProfitLossUsd: number | null;
  /** Overall return as a decimal ratio (0.1 = 10%), or `null` when it can't be computed (e.g. zero purchase amount).
   *  전체 수익률(소수 비율) — 계산할 수 없으면 `null`. */
  profitLossRate: number | null;
  /** Cash balance in KRW, or `null` when the broker's Open API doesn't provide it (or the lookup failed).
   *
   *  예수금(현금 보유분) — 브로커 Open API가 이 정보를 안 주면(또는 조회가
   *  실패하면) null. */
  cashBalanceKrw: number | null;
  /** Cash balance in USD, or `null` when not provided. / 달러 예수금 — 없으면 `null`. */
  cashBalanceUsd: number | null;
  /** Holdings. / 보유 종목. */
  positions: HoldingPosition[];
  /** Present only for a **partial result**: the markets (`HoldingPosition.market` values, currently `'US'`) whose lookup
   *  failed, so their positions are missing. Keep previously stored rows for these markets instead of treating them as
   *  sold. Omitted when everything succeeded.
   *
   *  일부 시장 조회만 실패한 **부분 결과**일 때 실패한 시장(`HoldingPosition.market` 값, 지금은 해외 잔고의 'US')
   *  — 국내만 성공하고 해외 잔고 조회가 실패하면 `positions`엔 그 시장 종목이 아예 없다. 이 표시가 없으면
   *  결과를 저장하는 쪽이 "미국 종목을 다 팔았다"로 읽어 저장된 미국 행을 지워 버린다 — 이 시장의 기존 저장 행은
   *  그대로 두라는 표시다. 전부 성공하면 필드 자체를 넣지 않는다. */
  failedMarkets?: string[];
}

/**
 * An exchange rate quoted by a broker (`BrokerAdapter.getExchangeRate`).
 *
 * 증권사가 알려주는 환율.
 */
export interface ExchangeRate {
  /** Base currency code (e.g. `USD`). / 기준 통화. */
  baseCurrency: string;
  /** Quote currency code (e.g. `KRW`). / 표시 통화. */
  quoteCurrency: string;
  /** 1 baseCurrency = ? quoteCurrency. */
  rate: number;
  /** Interbank mid rate, when the broker distinguishes it from the buy rate. */
  midRate: number | null;
  /** Timestamp/date string from the broker for when the rate applies, or `null`. / 환율 기준 시각(증권사 값 그대로) — 없으면 `null`. */
  asOf: string | null;
}

/**
 * One executed trade (fill) from `BrokerAdapter.getTradeHistory`.
 *
 * 체결된 매매 한 건.
 */
export interface TradeRecord {
  /** Identifier for the record, unique within the broker's results. / 매매 기록 id. */
  id: string;
  /** Ticker / stock code. / 종목 코드. */
  symbol: string;
  /** Display name, or null when the broker's execution-history API doesn't return one (Toss's doesn't) — consumers can fall back to `symbol`. / 종목명 — 체결내역 API가 주지 않으면(토스) null. */
  name: string | null;
  /** Buy or sell. / 매수·매도. */
  side: 'BUY' | 'SELL';
  /** Filled quantity. / 체결 수량. */
  quantity: number;
  /** Average fill price, in `currency`. */
  price: number;
  /** Total filled amount, in `currency` (broker-reported, not recomputed from quantity*price). */
  amount: number;
  /** Raw currency code from the broker (e.g. "KRW" / "USD"). */
  currency: string;
  /** Commission, or `null` when not reported. / 수수료 — 없으면 `null`. */
  commission: number | null;
  /** Tax, or `null` when not reported. / 세금 — 없으면 `null`. */
  tax: number | null;
  /** Execution date, YYYY-MM-DD (day granularity — good enough for monthly aggregation). */
  executedAt: string;
  /**
   * Settlement date (YYYY-MM-DD) exactly as the broker's trade response states it. Never estimated: null or absent when the broker doesn't report one.
   * Currently filled by Toss only (`execution.settlementDate`, Korean time; may still be an expected date).
   * / 결제일 — 증권사 매매내역 응답에 있는 값 그대로이며 추정하지 않는다. 없으면 null이거나 항목이 없다. 지금은 토스만 채운다(한국 날짜, 결제 전이면 예정일).
   */
  settlementDate?: string | null;
  /**
   * Time of the fill exactly as the broker's trade response states it: ISO 8601 with a UTC offset (for an order filled in parts, the last fill). Null or absent when not reported.
   * Currently filled by Toss only (`execution.filledAt`, `+09:00`). `executedAt` stays the calendar date in the broker's own time zone.
   * / 체결 시각 — 증권사 매매내역 응답에 있는 값 그대로(시차가 붙은 ISO 8601, 나눠 체결됐으면 마지막 체결). 없으면 null이거나 항목이 없다. 지금은 토스만 채운다.
   */
  filledAt?: string | null;
}

/**
 * Common fetch options for adapter methods.
 *
 * 어댑터 메서드 공통 옵션.
 */
export interface FetchOpts {
  /** Bypasses the response cache (see `withCache`) and re-fetches from the broker. / 응답 캐시를 건너뛰고 새로 받는다. */
  forceRefresh?: boolean;
}

/**
 * Options for `BrokerAdapter.getTradeHistory`: the common fetch options plus a partial-result callback.
 *
 * 매매내역 조회 옵션.
 */
export interface TradeHistoryOpts extends FetchOpts {
  /** Called when some markets could not be fetched, with their codes (e.g. `['US']`). / 일부 시장을 못 받았을 때 그 시장 코드로 부른다. */
  onFailedMarkets?: (markets: string[]) => void;
}

/**
 * Uniform interface every broker integration implements — get one with `getAdapter(broker)`. Optional methods are
 * absent when the broker's Open API doesn't offer that data. Methods throw `BrokerCredentialsMissingError` when no
 * credentials are stored, and broker API errors (see `isBrokerApiError`) on failed requests.
 *
 * 증권사 연동이 공통으로 구현하는 인터페이스 — `getAdapter(broker)`로 얻는다. 선택 메서드는 그 증권사 API가 주지 않으면 없다.
 */
export interface BrokerAdapter {
  /** Broker id. / 증권사 id. */
  id: ApiBrokerId;
  /** Broker name in Korean (e.g. '토스증권'). / 증권사 이름. */
  displayName: string;
  /** Whether credentials for this broker are stored (checks existence only). / 자격증명이 저장돼 있는지. */
  isConfigured(): boolean;
  /** Lists the accounts reachable with the stored credentials. `includePaper`: also include paper-trading accounts
   *  (NH only for now); real accounts only by default.
   *
   *  `includePaper`: 모의투자 계좌도 포함(지원하는 브로커만 — 지금은 NH). 기본은 실전 계좌만. */
  listAccounts(opts?: FetchOpts & { includePaper?: boolean }): Promise<BrokerAccount[]>;
  /** Whether this account is a paper-trading account; treat as real when the method is absent.
   *
   *  이 계좌가 모의투자인가 — 쓰는 쪽이 모의투자를 실전 집계·저장에서 뺄 때 쓴다. 없으면 실전으로 본다. */
  isPaperAccount?(accountId: string): Promise<boolean>;
  /** Holdings, totals and cash for one account (underlying requests cached up to 30 s unless `forceRefresh`). / 계좌 하나의 보유·합계·예수금. */
  getPortfolio(accountId: string, opts?: FetchOpts): Promise<PortfolioOverview>;
  /** Not every broker's Open API publishes this — omit when it doesn't. */
  getExchangeRate?(baseCurrency: string, quoteCurrency: string, opts?: FetchOpts): Promise<ExchangeRate>;
  /** Not every broker's Open API publishes this — omit when it doesn't. `from`/`to` are inclusive YYYY-MM-DD.
   *  `onFailedMarkets`: called at most once, before the promise resolves, when only some markets could be fetched
   *  (e.g. `['US']`) — the returned list is then missing those markets' trades. Never called for a complete result.
   *
   *  `onFailedMarkets`: 일부 시장만 실패해 그 시장의 체결이 빠진 부분 결과일 때, 결과를 돌려주기 전에 한 번 부른다(예: `['US']`).
   *  다 받았으면 부르지 않는다. */
  getTradeHistory?(
    accountId: string,
    range: { from: string; to: string },
    opts?: TradeHistoryOpts
  ): Promise<TradeRecord[]>;
}
