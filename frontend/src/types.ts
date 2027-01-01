export type BrokerId = 'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db' | 'kb' | 'samsung' | 'mirae';

export interface BrokerSummary {
  id: BrokerId;
  displayName: string;
  configured: boolean;
}

export interface BrokerAccount {
  id: string;
  accountNumber?: string;
  accountType?: string;
  /** 모의투자 계좌(NH) — `listAccounts(..., { includePaper: true })`일 때만 온다. */
  paper?: boolean;
}

/** `(broker, accountId)` → 사람이 읽을 수 있는 별칭. Settings.tsx에서만 관리하고
 *  Dashboard.tsx/Trades.tsx/Dividends.tsx는 표시할 때 읽기만 한다. */
/** 종목별 외부 링크(사용자 입력분만 — 자동 링크는 `stockLinks.ts`가 계산). `url`이
 *  빈 문자열이면 "링크 없음"을 명시적으로 고른 것. */
export interface StockLinkEntry {
  symbol: string;
  url: string;
  updatedAt: string;
}

export interface AccountLabel {
  broker: BrokerId;
  accountId: string;
  label?: string;
  /** 표시용 계좌번호 — accountId가 사람이 읽는 번호가 아닌 토스증권(accountSeq)용. */
  accountNumber?: string;
}

export interface HoldingPosition {
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  averagePurchasePrice: number;
  purchaseAmount: number;
  marketValue: number;
  profitLossAmount: number;
  profitLossRate: number;
  commission: number | null;
  tax: number | null;
  /** 전일 종가(주당, 종목 통화) — 증권사 잔고 응답에 있을 때만(KIS 국내). 실시간 조회 응답에만 있고 저장하지 않는다(다음 날엔 틀린 값). */
  previousClose?: number | null;
  /** 증권사가 알려 준 일간 손익(종목 통화) — 토스만. 저장하지 않는다. "오늘 손익" 계산은 calc/todayPnl.ts. */
  dailyProfitLossAmount?: number | null;
  /** CSV 가져오기에서만 채워진다(예: IRP 계좌의 "개인납입액"/"회사납입액") — 같은
   *  심볼이 한 계좌에 여러 행으로 있을 때 구분하는 자유 텍스트. */
  memo?: string | null;
  /** Dashboard.tsx의 "전체 계좌" 모드에서만 채워진다 — 여러 계좌의 포지션을 한 화면에
   *  합칠 때, 이 포지션이 어느 계좌 것인지 표시하기 위한 필드(서버 응답엔 없음). */
  accountId?: string;
}

export interface PortfolioOverview {
  broker: BrokerId;
  accountId: string;
  totalPurchaseAmountKrw: number;
  totalPurchaseAmountUsd: number | null;
  totalMarketValueKrw: number;
  totalMarketValueUsd: number | null;
  totalProfitLossKrw: number;
  totalProfitLossUsd: number | null;
  profitLossRate: number | null;
  /** 예수금(현금 보유분) — API 연동 브로커(토스/KIS)만 채워진다. 브로커 API가
   *  못 주거나 조회가 실패하면 null(Dashboard.tsx가 "정보 없음"으로 표시).
   *  CSV/Sheets 전용 브로커(KB/삼성/미래에셋)는 값을 알 방법이 없어 이 필드
   *  자체를 안 쓰고 화면에 "미지원"으로 고정 표시한다. */
  cashBalanceKrw: number | null;
  cashBalanceUsd: number | null;
  positions: HoldingPosition[];
  /** 이번 조회에서 못 받은 시장(지금은 해외 잔고만 실패하면 `['US']` — 백엔드 brokers/types.ts와 같음). 이 시장의 종목은 응답에서
   *  빠져 있고(합계도), 로컬 저장소의 지난 기록은 백엔드가 그대로 둔다. 화면은 안내하고 대시보드는 그날 순자산을 기록하지 않는다. */
  failedMarkets?: string[];
}

/** 로컬 저장소(backend/src/db/holdingsStore.ts)에 저장된 보유종목 스냅샷 한 줄 —
 *  실시간 조회(`GET /api/holdings/:broker/:accountId`) 성공 시 write-through로
 *  갱신되거나, CSV 가져오기로 채워진다. */
export interface StoredHolding {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  averagePurchasePrice: number;
  purchaseAmount: number;
  marketValue: number;
  profitLossAmount: number;
  profitLossRate: number;
  commission: number | null;
  tax: number | null;
  memo: string | null;
  updatedAt: string;
}

/** 로컬 저장소(backend/src/db/tradesStore.ts)에 저장된 매매내역 한 줄. */
/** CSV/Sheets 가져오기 응답 — backend `routes/importResult.ts`와 같은 모양. */
export interface ImportResult {
  added: number;
  failed: { row: number; error: string }[];
  /** API·동기화 계좌 행이라 건너뛴 수(실패 아님). */
  skipped: number;
  /** Sheets 가져오기에서 실패 행이 있어 아무것도 바꾸지 않았음. */
  aborted?: boolean;
  /** CSV 전용 — 이미 있는 배당 기록, 또는 파일 안에서 통째로 겹친 매매 행이라 넣지 않은 수. */
  duplicates?: number;
  /** 매매내역 전용 — 다른 행과 `id`가 겹쳐(행 복사) 다른 id로 저장한 수. */
  newIds?: number;
}

export interface StoredTrade {
  broker: BrokerId;
  accountId: string;
  id: string;
  symbol: string;
  /** KIS/KB는 체결 내역 API가 종목명을 같이 내려줘서 자동으로 채워진다. 토스는
   *  체결 API에 종목명이 없어 백엔드가 stockNameResolver로 별도 조회해 채운다.
   *  CSV 가져오기는 name 컬럼이 있으면 그 값을, 없으면 같은 조회로 채운다. */
  name: string | null;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  amount: number;
  currency: string;
  commission: number | null;
  tax: number | null;
  executedAt: string;
  /** 증권사가 알려 준 결제일(지금은 토스만) — 없으면 추정한다(calc/taxFiling.ts). */
  settlementDate?: string | null;
  /** 증권사가 준 체결 시각(지금은 토스만) — null은 물었는데 없음, 항목이 없으면 이 칸이 생기기 전에 받은 행. */
  filledAt?: string | null;
}

export type DividendCurrency = 'KRW' | 'USD';

export interface DividendRecord {
  id: string;
  broker: BrokerId;
  /** 브로커 안에서 계좌를 구분하기 위한 선택 필드(예: KB증권 한 곳에 여러 계좌가
   *  있는 경우) — 없으면 null. holdings-store/trades-store의 accountId와 같은
   *  문자열을 쓰면 그 화면들과도 같은 계좌로 매칭된다. */
  accountId: string | null;
  symbol: string;
  name: string;
  currency: DividendCurrency;
  /** Amount in `currency` — not converted (frontend converts USD rows to KRW for combined totals). */
  amount: number;
  paidDate: string;
  memo: string | null;
  /** 원천징수 세금(`currency` 기준, 모르면 null). `amount`는 세후 실수령액, 세전 = amount + tax. */
  tax: number | null;
}

/** POST /api/dividends/sync 응답의 증권사 하나 — backend/src/dividendSyncTypes.ts와 같은 모양.
 *  그 증권사 API 계좌의 배당 기록은 API 내용으로 통째로 교체된다. */
export interface DividendSyncResult {
  broker: BrokerId;
  added: number;
  removed: number;
  unchanged: number;
  total: number;
  byKind: { dividend: number; etfDistribution: number; taxRefund: number };
  skipped: number;
}

/** 토스 시장 정보 보조 기능(백엔드 src/marketInsights.ts) 응답들. */
export type MarketSession = 'day' | 'pre' | 'regular' | 'after' | 'closed';
export interface MarketStatus {
  session: MarketSession;
  holidayToday: boolean;
  nextBusinessDay: string | null;
}
export interface ActiveWarning {
  type: string;
  label: string;
  startDate: string | null;
  endDate: string | null;
}

/** 다가오는 배당(백엔드 upcomingDividends.ts) — 확정은 한국투자증권 계좌 권리, 예상은 예탁원 일정(국내) 또는
 *  ICE 일정 + 해외 기간별권리(미국, `currency: 'USD'`, 금액은 달러) × 보유 수량. */
export interface UpcomingDividend {
  /** confirmed = 한투 계좌 확정, estimated = 예탁원·해외권리의 주당 금액, projected = 지난 일정으로 추정(주당 = 최근 3회 중간값). */
  status: 'confirmed' | 'estimated' | 'projected';
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  payDate: string | null;
  recordDate: string | null;
  quantity: number;
  perShare: number | null;
  /** 세전. */
  grossAmount: number;
  tax: number | null;
  source: 'kis-account' | 'ksd-schedule' | 'kis-overseas' | 'history';
  /** 이 배당을 받으려면 사야 하는 마지막 날 — 기준일이 발표된 건만 있다. */
  lastBuyDate?: string;
  /** false면 하루 이틀 다를 수 있다(휴장일·배당락일 확인 못 함). */
  lastBuyCertain?: boolean;
}

/** 보유 종목의 여러 해 주당 배당(`GET /dividends/history`, 백엔드 `dividendHistory.ts`). */
export interface HeldStockRef {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
}
export interface DividendHistoryEvent {
  recordDate: string;
  /** 주당 세전 금액(그 종목 통화) — 미정이면 null. */
  perShare: number | null;
  special?: true;
  /** 같은 기준일에 다른 금액이 또 있다. */
  conflict?: true;
}
export interface StockDividendHistory extends HeldStockRef {
  events: DividendHistoryEvent[];
  /** 주식 수가 바뀐 날(분할·병합·무상증자). */
  splits: string[];
  fetchedOn: string;
  from: string;
}
export interface DividendHistoryResult {
  available: boolean;
  stocks: StockDividendHistory[];
  failed: HeldStockRef[];
  unsupported: HeldStockRef[];
}

/** 보유 종목의 발표된 배당 중 아직 살 수 있는 것 — 지급이 몇 달 뒤인 것까지(백엔드 `AnnouncedDividend`). */
export interface BuyableDividend {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  recordDate: string;
  payDate: string | null;
  lastBuyDate: string;
  lastBuyCertain: boolean;
  /** 주당 금액(세전) — 국내는 미정이면, 미국은 확인하지 못했으면 null. */
  perShare: number | null;
}

/** 보유 종목의 발표된 배당 중 아직 지급 전인 것 — 다가오는 배당 목록에 없는 것까지(백엔드 `unpaidAnnounced`, 캘린더 파일용). */
export type UnpaidDividend = Pick<BuyableDividend, 'symbol' | 'name' | 'currency' | 'recordDate' | 'payDate'>;

/** 내 종목의 공시 한 건(OpenDART, 백엔드 dart/dartFilings.ts). */
export interface DartFiling {
  receiptNo: string;
  symbol: string;
  corpName: string;
  reportName: string;
  receivedOn: string;
  /** 중요 공시의 종류, 아니면 null. */
  category: string | null;
}
export interface DartFilingsStatus {
  configured: boolean;
  enabled: boolean;
  filings: DartFiling[];
  lastCheckedAt: string | null;
  error: string | null;
}

/** 한국투자증권 기간별매매손익(TTTC8715R) 매도 한 줄 — 원. */
export interface KisRealizedRow {
  date: string;
  symbol: string;
  name: string;
  quantity: number;
  sellAmount: number;
  buyAmount: number;
  realized: number;
  fee: number;
  tax: number;
}

export interface MonthlySummaryRow {
  month: string;
  totalKrw: number;
  totalUsd: number;
  count: number;
}

// CSV 전용 브로커(KB/삼성/미래에셋)는 자격증명이 없어 이 응답에 값이 없을 수
// 있다 — Partial. 고정 필드 대신 BrokerId로 인덱싱할 수 있어야 해서 Record로 바꿈.
export type CredentialStatus = Partial<Record<BrokerId, boolean>>;

/** `GET /settings/secure-storage` — backend `secureStorage.ts`. `available`이 false면
 *  (키링 없는 Linux 등) 자격증명 저장과 Google 연결을 서버가 409로 거부한다. */
export interface SecureStorageStatus {
  available: boolean;
  message: string | null;
  linuxBackend: string | null;
  /** 평문이거나 약한 키로 저장돼 있을 수 있는 자격증명 — 해제 후 다시 입력해야 안전. */
  insecureBrokers: BrokerId[];
  insecureGoogle: boolean;
  /** API 키 파일이 손상돼 격리됐고 지금 저장된 키가 없으면 다시 입력하라는 안내(backend credentials.ts). 아니면 null. */
  credentialsResetNotice: string | null;
}

export interface ExchangeRate {
  baseCurrency: string;
  quoteCurrency: string;
  rate: number;
  midRate: number | null;
  asOf: string | null;
}

export interface CredentialFieldSpec {
  key: string;
  label: string;
  secret: boolean;
  placeholder?: string;
  /** "이 필드가 계좌 정보다" 표시 — Settings.tsx의 "증권사 연동 상태" 표가
   *  API 키 문자열까지 노출하지 않고 계좌번호류만 골라 보여주는 데 쓴다. */
  kind?: 'account';
}

export interface TradeRecord {
  id: string;
  symbol: string;
  /** Not every broker's execution-history API returns a display name (Toss's doesn't) — falls back to symbol in the UI. */
  name: string | null;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  amount: number;
  currency: string;
  commission: number | null;
  tax: number | null;
  executedAt: string;
  settlementDate?: string | null;
  /** 증권사가 준 체결 시각(지금은 토스만) — null은 물었는데 없음, 항목이 없으면 이 칸이 생기기 전에 받은 행. */
  filledAt?: string | null;
}

export interface StockInfo {
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
}

/** ISA/연금저축/IRP처럼 매매차익에 일반 해외주식 양도소득세(22%)가 아니라
 *  완전히 다른 과세 체계가 적용되는 계좌 분류 — 저장 안 돼 있으면
 *  'GENERAL'(일반계좌)로 취급한다. `RealizedGains.tsx`에서만 쓴다. */
export type AccountTaxType = 'GENERAL' | 'ISA' | 'PENSION_SAVINGS' | 'IRP';

export interface AccountTaxTypeEntry {
  broker: BrokerId;
  accountId: string;
  taxType: AccountTaxType;
}

/** 보유하지 않은 종목을 가격만 추적하려고 등록해두는 목록 — `lastPrice`는
 *  저장되지 않고 조회할 때마다 서버가 라이브로 채워서 내려준다. */
/** 국내 종목 상세(한국투자증권, `GET /kis/stock-detail/:symbol`) — 실패한 칸은 null. */
export interface StockNewsItem { date: string; time: string; title: string; source: string }
export type KisStockDetail =
  | {
      kind: 'etf';
      etf: {
        price: number | null;
        nav: number | null;
        premiumRate: number | null;
        trackingErrorRate: number | null;
        netAssetsEok: number | null;
        componentCount: number | null;
        dividendCycle: string | null;
        manager: string | null;
        benchmark: string | null;
        components: Array<{ symbol: string; name: string; weight: number | null; changeRate: number | null }> | null;
      };
      news: StockNewsItem[] | null;
    }
  | {
      kind: 'stock';
      /** 현재가 기준 투자지표(주식현재가 시세) — 재무 API가 막혀도 나온다. 0인 값은 null. */
      valuation: {
        price: number | null;
        per: number | null;
        pbr: number | null;
        eps: number | null;
        bps: number | null;
        marketCapEok: number | null;
        high52w: number | null;
        low52w: number | null;
        foreignHoldingRate: number | null;
      } | null;
      financials: Array<{
        period: string;
        revenueGrowth: number | null;
        operatingIncomeGrowth: number | null;
        netIncomeGrowth: number | null;
        roe: number | null;
        eps: number | null;
        bps: number | null;
        debtRatio: number | null;
      }> | null;
      opinions: Array<{ date: string; firm: string; opinion: string; previousOpinion: string | null; targetPrice: number | null }> | null;
      news: StockNewsItem[] | null;
    };

/** 토스 계좌 입출금 요약(백엔드 tossCashFlows.ts) — 은행과 오간 현금만. */
export interface TossAccountCashFlows {
  accountSeq: string;
  accountNo: string | null;
  label: string | null;
  firstDate: string | null;
  depositKrw: number;
  withdrawalKrw: number;
  depositUsd: number;
  withdrawalUsd: number;
  netPrincipalKrw: number | null;
  byYear: Array<{ year: string; depositKrw: number; withdrawalKrw: number; depositUsd: number; withdrawalUsd: number }>;
  /** 월별 순입금(원화 환산, 입금 +) — 연환산 수익률(XIRR)용. 예전 백엔드 응답엔 없을 수 있다. */
  byMonth?: Array<{ month: string; netKrw: number }>;
  transferIn: number;
  transferOut: number;
}

export interface WatchlistEntry {
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
  addedAt: string;
  lastPrice: number | null;
  /** 직전 거래일 종가 대비 등락률(0.012 = +1.2%) — 토스 미연동·조회 실패면 null(백엔드 routes/watchlist.ts). */
  changeRate?: number | null;
  /** 추가할 때의 현재가(2026-11-19부터 저장 — 그 전에 넣은 종목은 없음). */
  addedPrice?: number | null;
  memo?: string | null;
}

/** 휴대폰 관심종목의 시세(`GET /watchlist?quotes=1`) — 토스 조회가 실패했으면 그 오류 본문을 함께 준다. */
export interface WatchlistQuotes {
  entries: WatchlistEntry[];
  tossError: { error?: string; detail?: string; code?: string } | null;
}

/** 현재가와 전일 종가를 한 출처에서 함께 받은 시세(`GET /quotes/day`) — "오늘 손익"의 빈칸용. */
export interface DayQuote {
  symbol: string;
  price: number;
  previousClose: number;
  currency: 'KRW' | 'USD';
  source: 'toss' | 'kis';
}

/** 마지막 가격 하나(`GET /quotes/last`) — `tradedAt`은 마지막 체결 시각(한국투자증권은 주지 않아 null). */
export interface LastPrice {
  symbol: string;
  price: number;
  currency: 'KRW' | 'USD';
  tradedAt: string | null;
  source: 'toss' | 'kis';
}

/** `hasToss`·`hasKis`는 키 등록 여부, `incomplete`는 이번에 끝까지 묻지 못한 종목(시세가 없는 종목과 다르다), `tossError`는 관심종목 시세와 같은 모양. */
export interface LastPrices {
  quotes: LastPrice[];
  hasToss: boolean;
  hasKis: boolean;
  incomplete: string[];
  tossError: WatchlistQuotes['tossError'];
  kisError: { error: string } | null;
}

/** 일봉 한 줄(관심종목 상세, `GET /watchlist/candles/:symbol`). */
export interface DailyCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  currency: string;
}

export interface SymbolDividendEvent {
  recordDate: string;
  payDate: string | null;
  perShare: number;
}

/** 종목 하나의 배당 이력·앞으로 12개월(`GET /watchlist/:symbol/dividends`). 금액은 주당 세전. */
export interface SymbolDividends {
  currency: 'KRW' | 'USD';
  history: SymbolDividendEvent[];
  upcoming: Array<SymbolDividendEvent & { status: 'estimated' | 'projected' }>;
}

/** 미국 종목 정보(한국투자증권 해외주식 현재가상세). 값이 없으면 null. */
export interface OverseasStockDetail {
  per: number | null;
  pbr: number | null;
  eps: number | null;
  bps: number | null;
  marketCap: number | null;
  shares: number | null;
  high52: number | null;
  high52Date: string | null;
  low52: number | null;
  low52Date: string | null;
  sector: string | null;
  etpType: string | null;
}

/** 하루 한 번(앱 진입 시) 기록되는 전체 브로커/계좌 합산 KRW 환산 총액 — 이
 *  기능을 쓰기 시작한 날부터만 쌓이는 실제 기록(과거 소급 불가). */
export interface SnapshotRecord {
  date: string;
  totalMarketValueKrw: number;
  totalPurchaseAmountKrw: number;
  totalProfitLossKrw: number;
  /** 총자산(주식 + 예수금 + 직접 입력 자산 − 대출) — 온전히 아는 날만 있다(calc/totalAssets.ts snapshotTotal). */
  totalAssetsKrw?: number;
}

export interface OssPackageInfo {
  name: string;
  version: string;
  license: string;
  homepage: string | null;
}

/** 앱 동작 설정(백엔드 routes/desktopSettings.ts). `available`이 false면 Electron 밖(브라우저로 연 dev 화면 등)이라 바꿀 수 없다. */
export interface DesktopSettings {
  available: boolean;
  platform: string;
  closeToTray: boolean;
  /** 로그인 항목을 앱이 바꿀 수 있는가 — 설치본의 macOS·Windows만. */
  autoStartAvailable: boolean;
  openAtLogin: boolean;
  /** 백엔드가 마지막으로 들은 금액 가리기 상태 — OS 알림용(App.tsx가 알린다). 화면은 localStorage가 기준이라 이 값을 읽지 않는다. */
  hideAmounts: boolean;
}

/** AI 연결(읽기 전용 MCP 서버)의 상태 — backend/src/aiConnection/index.ts. 토큰은 들어 있지 않다. */
export interface AiConnectionStatus {
  enabled: boolean;
  state: 'off' | 'starting' | 'on' | 'error';
  error: string | null;
  weightsOnly: boolean;
  /** 금액 가리기가 켜져 있어 설정과 상관없이 비중만 나간다. */
  hideAmounts: boolean;
  port: number;
  url: string;
  readCount: number;
  lastAccessAt: string | null;
}

export interface AppInfo {
  name: string;
  version: string;
  author: string | null;
  copyright: string | null;
  nodeVersion: string;
  electronVersion: string | null;
  chromeVersion: string | null;
  packages: OssPackageInfo[];
}

/** POST /api/backup/restore 응답 — secrets는 API 키·Google 연결을 어떻게 했는지
 *  (backend/src/backup.ts의 RestoreResult), restarting은 앱이 곧 스스로 다시 시작하는지. */
export interface RestoreBackupResult {
  restored: string[];
  skipped: string[];
  secrets: 'restored' | 'not-in-backup' | 'keyring-unavailable';
  restarting: boolean;
}

/** 계획·목표 값(백엔드 db/planner.ts) — 월 배당 목표, ISA·연금 설정과 한도, 목표 비중, 알림 설정·관심종목 목표가. */
export interface TaxLimits {
  isaGeneral: number;
  isaSeomin: number;
  isaAnnualContribution: number;
  isaTotalContribution: number;
  productiveAnnualContribution: number;
  productiveTotalContribution: number;
  pensionSavings: number;
  pensionTotal: number;
}
/** PRODUCTIVE = 생산적금융 ISA(이자·배당 전액 비과세, 2027년부터 가입). */
export type IsaType = 'GENERAL' | 'SEOMIN' | 'PRODUCTIVE';
/** 고배당기업으로 표시한 종목(배당 받은 연도별). */
export interface HighDividendMark {
  year: string;
  symbol: string;
  name: string;
}
export interface TaxAccountPlan {
  broker: BrokerId;
  accountId: string;
  isaType?: IsaType;
  openedOn?: string;
  contributions: Record<string, number>;
}
export interface TargetWeight {
  symbol: string;
  name: string;
  weight: number;
}
export interface AlertSettings {
  targetPrice: boolean;
  dividendReceived: boolean;
  warnings: boolean;
  weeklySummary: boolean;
  dividendRecordDate: boolean;
  dividendChange: boolean;
  disclosures: boolean;
  hideDetails: boolean;
}
export interface SimulationPlan {
  startKrw: number | null;
  monthlyKrw: number;
  annualReturnPct: number;
  dividendYieldPct: number;
  reinvest: boolean;
  contributionGrowthPct: number;
  inflationPct: number;
  years: number;
  targetAssetsKrw: number | null;
  targetMonthlyDividendKrw: number | null;
}
export interface SavingsPlan {
  symbol: string;
  name: string;
  monthlyKrw: number;
  startMonth: string;
}
export interface WatchTarget {
  symbol: string;
  above: number | null;
  below: number | null;
}
export type ManualAssetKind = 'DEPOSIT' | 'CASH' | 'REAL_ESTATE' | 'OTHER' | 'LOAN';

/** 직접 입력 자산·대출(총자산용) — 대출도 금액은 0 이상이고 합계에서 뺀다. */
export interface ManualAsset {
  id: string;
  name: string;
  kind: ManualAssetKind;
  amountKrw: number;
  updatedOn: string;
}

/** 계좌별 예수금의 마지막으로 받은 값(백엔드 db/cashBalances.ts). */
export interface CashBalanceRecord {
  broker: BrokerId;
  accountId: string;
  krw: { amount: number; fetchedAt: string } | null;
  usd: { amount: number; fetchedAt: string } | null;
}

/** 포트폴리오 점검 기준(%) — null은 기준 없음. 뜻은 calc/portfolioCheck.ts. */
export interface CheckLimits {
  top1: number | null;
  top3: number | null;
  top5: number | null;
  sector: number | null;
  currency: number | null;
  broker: number | null;
  /** 이것만 "이상", 나머지는 "이하". */
  cash: number | null;
  lookThrough: number | null;
  warning: number | null;
  unclassified: number | null;
}

export interface PlannerState {
  dividendGoalMonthlyKrw: number | null;
  taxLimits: TaxLimits;
  taxAccounts: TaxAccountPlan[];
  highDividendMarks: HighDividendMark[];
  /** 연도별 다른 종합소득 과세표준(이자·배당 제외) — 적지 않은 해는 키가 없다. */
  otherTaxBaseKrw: Record<string, number>;
  targets: TargetWeight[];
  alerts: AlertSettings;
  watchTargets: WatchTarget[];
  simulation: SimulationPlan | null;
  savingsPlans: SavingsPlan[];
  manualAssets: ManualAsset[];
  checkLimits: CheckLimits;
}

/** 계획 저장 요청 — 보낸 필드만 바뀐다. `checkLimits: null`은 기본값으로 되돌리기. */
export type PlannerFields = Partial<Omit<PlannerState, 'checkLimits'>> & { checkLimits?: CheckLimits | null };

/** Google Sheets 자동 내보내기 결과(backend google/autoExport.ts). `lastAt`은 마지막 성공 시각(ISO). */
export interface GoogleAutoExportStatus {
  enabled: boolean;
  lastAt: string | null;
  lastError: string | null;
}
