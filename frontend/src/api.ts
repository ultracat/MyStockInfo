import { credentialsChanged, markRevoked, parseRevoked, revocationClock } from './brokerSession';
import { markDataChanged } from './pageActivity';
import { clearPreviousYearLog } from './pages/trades/previousYear';
import type { SectorWeights } from './calc/overview';
import type {
  AccountLabel,
  AccountTaxType,
  AccountTaxTypeEntry,
  AppInfo,
  AiConnectionStatus,
  DesktopSettings,
  BrokerAccount,
  BrokerId,
  BrokerSummary,
  CredentialFieldSpec,
  CredentialStatus,
  DividendRecord,
  ImportResult,
  RestoreBackupResult,
  SecureStorageStatus,
  PortfolioOverview,
  StockInfo,
  StockLinkEntry,
  SnapshotRecord,
  CashBalanceRecord,
  StoredHolding,
  StoredTrade,
  DividendSyncResult,
  MarketStatus,
  ActiveWarning,
  KisRealizedRow,
  KisStockDetail,
  TossAccountCashFlows,
  BuyableDividend,
  UnpaidDividend,
  UpcomingDividend,
  DividendHistoryResult,
  DartFilingsStatus,
  PlannerFields,
  PlannerState,
  TradeRecord,
  DayQuote,
  LastPrices,
  WatchlistEntry,
  WatchlistQuotes,
  DailyCandle,
  SymbolDividends,
  OverseasStockDetail,
  GoogleAutoExportStatus,
} from './types';

// 백엔드가 `/api/*` 요청마다 요구하는 실행별 토큰과, 백엔드가 실제로 뜬 포트 —
// Electron 메인이 창을 열 때 URL 해시(`#token=...&port=...`)로 넘긴다
// (electron/src/main.ts). 새로고침(⌘R)해도 해시가 그대로 남아서 다시 읽힌다.
// 포트는 4317이 기본이지만 다른 프로그램이 쓰고 있으면 메인이 빈 포트로 옮기므로
// 여기 하드코딩하지 않는다(해시에 없으면 — 브라우저로 직접 연 dev 화면 등 — 4317).
// 모듈을 불러올 때가 아니라 처음 요청할 때 읽는다 — 모바일 앱은 window.location.hash가 없는 전송으로 바꿔 끼운다.
// 토큰이 든 해시를 처음 읽으면 그 값을 기억한다 — 화면 코드가 나중에 해시를 바꿔도(앵커 등) 연결 정보는 그대로.
let connection: { baseUrl: string; token: string } | null = null;
function httpConnection() {
  if (connection) return connection;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const port = Number(params.get('port')) || 4317;
  const token = params.get('token') ?? '';
  const read = { baseUrl: `http://127.0.0.1:${port}/api`, token };
  if (token) connection = read;
  return read;
}

// 요청을 실제로 보내는 부분만 바꿔 끼울 수 있는 이음매. 모바일 앱은 앱 안 코어를 직접 부르는 전송을 꽂는다.
// json: 본문이 없으면(204) undefined.
export interface TransportResponse {
  status: number;
  json: unknown;
}
export type Transport = (method: string, path: string, body: unknown) => Promise<TransportResponse>;

const httpTransport: Transport = async (method, path, body) => {
  const { baseUrl, token } = httpConnection();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.status === 204) return { status: 204, json: undefined };
  if (!res.ok) return { status: res.status, json: await res.json().catch(() => ({})) };
  return { status: res.status, json: await res.json() };
};

let transport: Transport = httpTransport;
export function setTransport(t: Transport): void {
  transport = t;
}

// 화면이 들어올 때 저절로 부르는 쓰기 요청 — 사용자가 데이터를 바꾼 게 아니라서 다른 화면의 "다시 보일 때 갱신"을 앞당기지 않는다
// (pageActivity.tsx의 markDataChanged). 배당 동기화는 바뀐 게 있을 때만 Dividends.tsx가 직접 알린다.
const BACKGROUND_WRITES = [
  /^\/dividends\/sync$/,
  /^\/portfolio-snapshots$/,
  /^\/kb\/sync-/,
  /^\/settings\/credentials\/[^/]+\/verify$/, // 저장한 키로 연결 확인 — 읽기만 한다
  /^\/google\/(connect|sync\/[a-z]+\/export)$/,
  // 화면 데이터와 무관한 쓰기(오류 기록·새 버전 알림 설정·로그 폴더 열기) — 다른 화면을 다시 불러오게 하지 않는다.
  /^\/about\/(client-error|update-check|open-logs)$/,
  /^\/backup\/auto$/,
  /^\/watchlist\/[^/]+\/memo$/, // 관심종목 메모 — 다른 화면 데이터와 무관
  /^\/report\/pdf$/, // 보고서 PDF 저장 — 데이터를 바꾸지 않는다
  // 계획·목표 값(알림 설정·목표 비중·납입액 등) — 보유·배당 데이터와 무관해서, "데이터 변경"으로 잡으면 숨긴 화면이 다음에 보일 때
  // 간격 제한을 건너뛰고 무거운 배당 동기화까지 다시 돌았다(2026-11-17 UI 점검). 화면끼리는 usePlanner 공유 저장소로 맞춘다.
  /^\/planner$/,
  /^\/dart\/key$/, // OpenDART 인증키 — 보유·배당 데이터와 무관
  // 앱 동작 설정(트레이 상주·자동 실행)·첫 실행 안내 닫기 — 화면 데이터와 무관하다.
  /^\/desktop-settings(\/welcome\/dismiss)?$/,
  /^\/ai-connection(\/token\/(reveal|regenerate))?$/, // AI 연결 설정·토큰 — 화면 데이터와 무관
  // "다른 기기에서 사용 중" 다시 연결 — 창 포커스마다 다시 시도하므로 실패해도 데이터 변경으로 치지 않는다(성공하면 brokerReconnect.ts가 직접 알린다).
  /^\/accounts\/[^/]+\/reconnect$/,
];

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // 다시 연결 전에 보낸 요청이 그 뒤에 409로 돌아와도 배너를 다시 띄우지 않게 보낸 때를 적어 둔다(brokerSession.ts).
  const sentAt = revocationClock();
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
  const res = await transport(method, path, body);
  if (method !== 'GET' && !BACKGROUND_WRITES.some((re) => re.test(path.split('?')[0]))) markDataChanged();
  if (res.status < 200 || res.status >= 300) {
    const errBody = (res.json ?? {}) as { error?: string; detail?: string };
    // "다른 기기에서 사용 중"(409 BROKER_TOKEN_REVOKED) — 배너에 표시만 하고 오류는 그대로 던진다(호출부 동작은 그대로).
    const revokedBroker = parseRevoked(res.status, errBody);
    if (revokedBroker) markRevoked(revokedBroker, sentAt);
    const message = errBody.error ?? `요청 실패: ${res.status}`;
    throw new Error(errBody.detail ? `${message}\n\n[상세] ${errBody.detail}` : message);
  }
  return res.json as T;
}

export const api = {
  listBrokers: () => request<BrokerSummary[]>('/accounts'),
  // includePaper: 모의투자 계좌도(NH) — 보유·매매 화면의 계좌 선택에만. 합계를 내는 화면(대시보드·종목별 수익·배당)은
  // 실전 계좌만 받는다.
  listAccounts: (broker: BrokerId, opts?: { forceRefresh?: boolean; includePaper?: boolean }) => {
    const q = new URLSearchParams();
    if (opts?.forceRefresh) q.set('refresh', 'true');
    if (opts?.includePaper) q.set('paper', 'true');
    const qs = q.toString();
    return request<BrokerAccount[]>(`/accounts/${broker}${qs ? `?${qs}` : ''}`);
  },
  // Backend caches broker API responses for 5s (see backend's
  // brokers/responseCache.ts) — forceRefresh bypasses that, for the
  // Dashboard's refresh button.
  getPortfolio: (broker: BrokerId, accountId: string, opts?: { forceRefresh?: boolean }) =>
    request<PortfolioOverview>(`/holdings/${broker}/${accountId}${opts?.forceRefresh ? '?refresh=true' : ''}`),

  getCredentialStatus: () => request<CredentialStatus>('/settings/credentials'),
  getSecureStorageStatus: () => request<SecureStorageStatus>('/settings/secure-storage'),
  // 한국수출입은행 환율 인증키(사용자 입력 — 키 값은 서버가 절대 돌려주지 않고 있는지만 알려 준다).
  getEximbankKeyStatus: () => request<{ configured: boolean }>('/settings/eximbank-key'),
  saveEximbankKey: (authKey: string) =>
    request<{ configured: boolean; verified: boolean; warning: string | null }>('/settings/eximbank-key', {
      method: 'POST',
      body: JSON.stringify({ authKey }),
    }),
  deleteEximbankKey: () => request<{ configured: boolean }>('/settings/eximbank-key', { method: 'DELETE' }),
  // OpenDART(전자공시) — 인증키(값은 돌려주지 않는다)와 내 종목의 최근 공시.
  getDartFilings: () => request<DartFilingsStatus>('/dart/filings'),
  getDartKeyStatus: () => request<{ configured: boolean }>('/dart/key'),
  saveDartKey: (authKey: string) =>
    request<{ configured: boolean; verified: boolean; warning: string | null }>('/dart/key', {
      method: 'POST',
      body: JSON.stringify({ authKey }),
    }),
  deleteDartKey: () => request<{ configured: boolean }>('/dart/key', { method: 'DELETE' }),
  getCredentialFields: () => request<Record<BrokerId, CredentialFieldSpec[]>>('/settings/credential-fields'),
  // "증권사 연동 상태" 표에 계좌번호 같은 비밀 아닌 입력값을 보여주기 위한 조회 —
  // secret:true인 필드(appSecret 등)는 서버가 애초에 응답에서 뺀다.
  getCredentialInfo: () => request<Partial<Record<BrokerId, Record<string, string>>>>('/settings/credential-info'),
  // 키를 저장·삭제하면 백엔드가 "밀려남"도 푼다(invalidateBrokerTokens) — 배너도 같이 지운다.
  setCredential: (broker: BrokerId, fields: Record<string, string>) =>
    request<void>(`/settings/credentials/${broker}`, {
      method: 'POST',
      body: JSON.stringify({ fields }),
    }).then(() => credentialsChanged({ broker, configured: true })),
  /** 저장한 키로 증권사에 한 번 조회해 본다 — 실패하면 이유를 담아 던진다. 키는 그대로 둔다(pages/settings/credentialCheck.ts). */
  verifyCredential: (broker: BrokerId) => request<{ accounts: number }>(`/settings/credentials/${broker}/verify`, { method: 'POST' }),
  clearCredential: (broker: BrokerId) =>
    request<void>(`/settings/credentials/${broker}`, { method: 'DELETE' }).then(() => credentialsChanged({ broker, configured: false })),
  // "다른 기기에서 사용 중"을 풀고 다음 조회가 새로 발급하게 한다 — 버튼·창 포커스 때만(brokerReconnect.ts).
  reconnectBroker: (broker: BrokerId) => request<void>(`/accounts/${broker}/reconnect`, { method: 'POST' }),

  getFxRate: () => request<{ usdKrwRate: number | null }>('/settings/fx-rate'),
  setFxRate: (usdKrwRate: number | null) =>
    request<{ usdKrwRate: number | null }>('/settings/fx-rate', {
      method: 'POST',
      body: JSON.stringify({ usdKrwRate }),
    }),
  // 브로커 무관 USD/KRW 환율 — 백엔드가 토스→한국수출입은행 순으로 시도한다
  // (backend/notes/환율.md의 "환율 조회" 절 참고). 실패해도 예외를 안 던지고
  // `{rate: null}`을 응답하므로 호출부는 .catch() 없이 `live?.rate`만 확인하면 된다.
  getUsdKrwRate: (opts?: { forceRefresh?: boolean }) =>
    request<{ rate: number | null; midRate?: number | null; asOf?: string | null; source?: 'toss' | 'eximbank' }>(
      `/market-info/exchange-rate/usd-krw${opts?.forceRefresh ? '?refresh=true' : ''}`
    ),
  // 종목별 월별 종가(토스 일봉 기반) — 토스 미연동이거나 그 종목/달을 못 찾으면
  // 그 심볼의 배열이 비어있거나 일부 달만 채워진다(backend/notes/시장정보-부가기능.md의
  // "월별 종가 조회" 절 참고). 호출부가 오늘 현재가로 대체하는 fallback을 갖고
  // 있어서 이 호출 자체는 절대 던지지 않는다.
  // months: 'all'이면 상장 초기까지(백엔드 최대 50년) — 관심종목 "전체 기간" 보기.
  getMonthlyClosePrices: (symbols: string[], months: number | 'all' = 12) =>
    request<Record<string, { month: string; closePrice: number; currency: string }[]>>(
      `/market-info/monthly-close-prices?symbols=${encodeURIComponent(symbols.join(','))}&months=${months}`
    ),
  // 월별 USD/KRW 평균 환율(한국수출입은행 영업일 매매기준율 평균) — 토스는
  // 과거 환율을 지원하지 않아 이 조회의 유일한 소스다. 배당금처럼 특정 날짜에
  // 귀속되는 달러 금액을 "오늘 환율"이 아니라 "그 달 평균 환율"로 환산하는 데
  // 쓴다(backend/notes/시장정보-부가기능.md의 "월별 종가 조회" 절 인근 참고). 그 달을 못 구했으면
  // 해당 키가 null이고, 호출부가 effectiveFxRate(오늘/수동 환율)로 대체한다.
  getMonthlyAvgUsdKrwRates: (months: string[]) =>
    request<Record<string, { rate: number; sampleCount: number } | null>>(
      `/market-info/exchange-rate/monthly-avg?months=${encodeURIComponent(months.join(','))}`
    ),

  // 날짜별 원/달러 매매기준율(고시가 없는 날은 직전 영업일) — 시간가중 수익률의 월말 평가·매매일 환산. 한 번에 100일까지.
  getUsdKrwRatesOn: (dates: string[]) =>
    request<Record<string, { rate: number; asOf: string } | null>>(
      `/market-info/exchange-rate/usd-krw-on?dates=${encodeURIComponent(dates.join(','))}`
    ),

  listDividends: () => request<DividendRecord[]>('/dividends'),
  addDividend: (input: Omit<DividendRecord, 'id'>) =>
    request<DividendRecord>('/dividends', { method: 'POST', body: JSON.stringify(input) }),
  updateDividend: (id: string, input: Omit<DividendRecord, 'id'>) =>
    request<DividendRecord>(`/dividends/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteDividend: (id: string) => request<void>(`/dividends/${id}`, { method: 'DELETE' }),
  refreshDividendNames: () =>
    request<{ updated: number; resolved: number; failed: string[] }>('/dividends/refresh-names', {
      method: 'POST',
    }),
  // 배당 동기화 — 토스·한국투자증권(키가 있을 때)의 계좌 배당 기록을 API 내용으로 통째로 교체한다.
  syncDividends: () =>
    request<{ results: DividendSyncResult[]; errors: Array<{ broker: BrokerId; error: string }> }>('/dividends/sync', {
      method: 'POST',
    }),
  importDividends: (records: Omit<DividendRecord, 'id' | 'name'>[]) =>
    request<ImportResult>('/dividends/import', {
      method: 'POST',
      body: JSON.stringify({ records }),
    }),

  getTradeHistory: (broker: BrokerId, accountId: string, from: string, to: string, opts?: { forceRefresh?: boolean }) =>
    // failedMarkets: 이번 조회에서 못 받은 시장(예: ['US']) — 그 시장 체결이 trades에서 빠져 있다. stored: false — 받았지만 이 PC에 저장하지 못했다.
    request<{ trades: TradeRecord[]; failedMarkets?: string[]; stored?: false }>(
      `/trades/${broker}/${accountId}?from=${from}&to=${to}${opts?.forceRefresh ? '&refresh=true' : ''}`
    ),

  getStockInfo: (symbol: string) => request<StockInfo>(`/stock-info/${encodeURIComponent(symbol)}`),

  // 로컬 저장소(write-through로 실시간 조회 성공 시마다 갱신되거나, CSV 가져오기로
  // 채워짐) — CSV 내보내기, API 연동이 없는 브로커(KB증권 등)의 데이터 확인용.
  listHoldingsStore: (filter?: { broker?: BrokerId; accountId?: string }) =>
    request<StoredHolding[]>(
      `/holdings-store${
        filter?.broker || filter?.accountId
          ? `?${new URLSearchParams({ ...(filter.broker ? { broker: filter.broker } : {}), ...(filter.accountId ? { accountId: filter.accountId } : {}) })}`
          : ''
      }`
    ),
  /** 저장소 행 중 지금 보유만(키를 지운 증권사·옛 계좌 행 제외) — 계산하는 화면은 이걸 쓴다. */
  listCurrentHoldings: () => request<StoredHolding[]>('/holdings-store/current'),
  /** 이 PC에 저장된 지금 보유(증권사를 부르지 않는다) — 데스크톱 대시보드의 첫 화면. 휴대폰에는 없는 경로다. */
  getStoredHoldings: () => request<{ rows: StoredHolding[]; fetchedAt: string | null }>('/stored-holdings'),
  importHoldingsStore: (
    records: {
      broker: BrokerId;
      accountId: string;
      symbol: string;
      currency: 'KRW' | 'USD';
      quantity: number;
      averagePurchasePrice: number;
      lastPrice?: number;
      purchaseAmount?: number;
      marketValue?: number;
      profitLossAmount?: number;
      profitLossRate?: number;
      commission?: number | null;
      tax?: number | null;
      market?: string | null;
      memo?: string | null;
    }[]
  ) =>
    request<ImportResult>('/holdings-store/import', {
      method: 'POST',
      body: JSON.stringify({ records }),
    }),

  listTradesStore: (filter?: { broker?: BrokerId; accountId?: string }) =>
    request<StoredTrade[]>(
      `/trades-store${
        filter?.broker || filter?.accountId
          ? `?${new URLSearchParams({ ...(filter.broker ? { broker: filter.broker } : {}), ...(filter.accountId ? { accountId: filter.accountId } : {}) })}`
          : ''
      }`
    ),
  importTradesStore: (
    records: {
      broker: BrokerId;
      accountId: string;
      id?: string;
      symbol: string;
      name?: string | null;
      side: 'BUY' | 'SELL';
      quantity: number;
      price: number;
      amount: number;
      currency: string;
      commission?: number | null;
      tax?: number | null;
      executedAt: string;
    }[],
    /** `update`: 화면의 인라인 수정 — 적힌 id의 행을 그대로 바꾼다. */
    options?: { update?: boolean }
  ) =>
    request<ImportResult>('/trades-store/import', {
      method: 'POST',
      body: JSON.stringify({ records, ...options }),
    }),
  deleteTradeStore: (broker: BrokerId, accountId: string, id: string) =>
    request<void>(`/trades-store/${broker}/${encodeURIComponent(accountId)}/${id}`, { method: 'DELETE' }),
  refreshTradeNames: () =>
    request<{ updated: number; resolved: number; failed: string[] }>('/trades-store/refresh-names', {
      method: 'POST',
    }),

  // (broker, accountId) → 사람이 읽을 수 있는 별칭. 관리는 Settings.tsx에서만
  // 하고, Dashboard.tsx/Trades.tsx/Dividends.tsx는 읽기만 한다.
  listAccountLabels: (broker?: BrokerId) =>
    request<AccountLabel[]>(`/account-labels${broker ? `?broker=${broker}` : ''}`),
  upsertAccountLabel: (broker: BrokerId, accountId: string, fields: { label?: string; accountNumber?: string }) =>
    request<AccountLabel>(`/account-labels/${broker}/${encodeURIComponent(accountId)}`, {
      method: 'PUT',
      body: JSON.stringify(fields),
    }),
  deleteAccountLabel: (broker: BrokerId, accountId: string) =>
    request<void>(`/account-labels/${broker}/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),

  // KB증권 Open API는 appKey/appSecret 자체가 계좌 하나에 이미 묶여 있어(계좌
  // 목록 조회 API가 없음, backend/notes/KB증권.md 참고) 다른 브로커처럼 별도 실시간
  // 조회 화면 경로가 없다 — "지금 연결된 계좌"를 로컬 저장소(holdings-store/
  // trades-store)로 동기화하는 액션만 제공한다. accountId는 보통 안 넘긴다 —
  // Settings의 KB 자격증명 세 번째 필드(계좌번호)로 미리 등록해둔 값을 백엔드가
  // 기본으로 쓴다(routes/kb.ts). 다른 계좌로 한 번만 동기화하고 싶을 때만 넘긴다.
  // 토스 시장 정보 보조 기능 — 토스 미연동이면 빈 결과(화면은 이 정보 없이 동작).
  getMarketStatus: () => request<{ kr: MarketStatus | null; us: MarketStatus | null }>('/market-info/market-status'),
  getStockWarnings: (symbols: string[]) =>
    request<{ bySymbol: Record<string, ActiveWarning[]>; checked: number; tossKey: boolean }>(
      `/market-info/warnings?symbols=${encodeURIComponent(symbols.join(','))}`
    ),
  getIndexMonthly: (months: number) =>
    request<Record<string, Array<{ month: string; close: number }>>>(`/market-info/index-monthly?months=${months}`),
  getSectors: (symbols: string[]) =>
    request<{
      bySymbol: Record<string, string[]>;
      /** 종목별 섹터 배분(합 1, sector null = 분류 못 한 몫) — ETF는 구성종목·토스 ETF 분류로 채운다. */
      weights: SectorWeights;
      sources: Record<string, 'stock' | 'preferred' | 'etf-components' | 'etf-sector'>;
      /** 물은 국내 ETF의 구성 종목 중 주식으로 확인된 코드. */
      stockComponents: string[];
      date: string | null;
      /** 토스 ETF 분류표를 백그라운드로 만드는 중(약 2분) — 잠시 뒤 다시 부르면 채워진다. */
      etfPending: boolean;
      tossKey: boolean;
      kisKey: boolean;
    }>(
      `/market-info/sectors?symbols=${encodeURIComponent(symbols.join(','))}`
    ),
  // 한국투자증권 키가 있어야 한다 — 없으면 upcoming은 available:false, realized는 409.
  // 일정은 백엔드에 저장돼 하루 한 번 다시 받는다 — `refreshing`이면 뒤에서 받는 중(잠시 뒤 다시 부른다), `refresh`는 지금 다시 받기.
  // `months`를 주면 예상·추정을 이번 달 말이 아니라 그만큼 뒤까지(앞으로 12개월 예상 배당 카드).
  getUpcomingDividends: (refresh = false, months?: number) =>
    request<{ items: UpcomingDividend[]; buyable?: BuyableDividend[]; available: boolean; builtAt: string | null; failed?: { symbol: string; name: string }[]; missing?: { symbol: string; name: string }[]; unpaid?: UnpaidDividend[]; refreshing: boolean }>(
      `/dividends/upcoming?${new URLSearchParams({ ...(refresh ? { refresh: 'true' } : {}), ...(months ? { months: String(months) } : {}) })}`
    ),
  // 보유 종목의 여러 해 주당 배당 — 백엔드가 저장해 두고 종목마다 7일에 한 번만 다시 받는다. `retry`는 실패한 종목을 바로 다시.
  getDividendHistory: (retry = false) => request<DividendHistoryResult>(`/dividends/history${retry ? '?retry=true' : ''}`),
  // 계획·목표 값 — 보낸 필드만 바뀐다(db/planner.ts).
  getPlanner: () => request<PlannerState>('/planner'),
  // 지금 화면(보고서)을 PDF로 — 메인 프로세스가 저장 대화상자를 띄운다. 취소하면 saved: null.
  saveReportPdf: (fileName: string) => request<{ saved: string | null }>('/report/pdf', { method: 'POST', body: JSON.stringify({ fileName }) }),
  updatePlanner: (patch: PlannerFields) =>
    request<PlannerState>('/planner', { method: 'PUT', body: JSON.stringify(patch) }),
  getKisRealized: (from: string, to: string) =>
    request<{ accountId: string; rows: KisRealizedRow[]; overseasRows: KisRealizedRow[] | null }>(`/kis/realized?from=${from}&to=${to}`),
  // 보유 국내 ETF의 구성 종목(상위 30) — 주식은 응답에서 빠지고, 받지 못한 종목은 `failed`. KIS 키 없으면 409.
  getEtfLookThrough: (symbols: string[]) =>
    request<{ etfs: Record<string, Array<{ symbol: string; name: string; weight: number }>>; failed: string[] }>(
      `/kis/etf-lookthrough?symbols=${encodeURIComponent(symbols.join(','))}`
    ),
  getKisStockDetail: (symbol: string) => request<KisStockDetail>(`/kis/stock-detail/${encodeURIComponent(symbol)}`),
  getTossCashFlows: (opts?: { forceRefresh?: boolean }) =>
    request<TossAccountCashFlows[]>(`/toss/cash-flows${opts?.forceRefresh ? '?refresh=true' : ''}`),
  // NH투자증권 — 공식 국내 실현손익(종목별 기간 합계, 실전 계좌 전부)과 입금 기준 원금(토스와 같은 모양).
  getNhRealized: (from: string, to: string) =>
    request<{ accountIds: string[]; rows: KisRealizedRow[]; overseasRows: KisRealizedRow[] | null }>(`/nh/realized?from=${from}&to=${to}`),
  getNhCashFlows: (opts?: { forceRefresh?: boolean }) =>
    request<TossAccountCashFlows[]>(`/nh/cash-flows${opts?.forceRefresh ? '?refresh=true' : ''}`),
  // 키움증권 — 공식 실현손익(국내 매도 건별 + 미국 원화 기준)과 입금 기준 원금. 실키 미검증.
  getKiwoomRealized: (from: string, to: string) =>
    request<{ accountIds: string[]; rows: KisRealizedRow[]; overseasRows: KisRealizedRow[] | null }>(`/kiwoom/realized?from=${from}&to=${to}`),
  getKiwoomCashFlows: (opts?: { forceRefresh?: boolean }) =>
    request<TossAccountCashFlows[]>(`/kiwoom/cash-flows${opts?.forceRefresh ? '?refresh=true' : ''}`),
  syncKbHoldings: (accountId?: string) =>
    request<{ synced: number; accountId: string }>('/kb/sync-holdings', {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),
  syncKbTrades: (from: string, to: string, accountId?: string) =>
    request<{ synced: number; accountId: string }>('/kb/sync-trades', {
      method: 'POST',
      body: JSON.stringify({ accountId, from, to }),
    }),

  // Google Sheets 연동 — Client ID/Secret은 앱 빌드에 미리 박혀 있어(백엔드
  // google/clientConfig.ts, 일반 사용자는 입력 UI 자체가 없음) Settings.tsx는
  // 계정 연결/해제 상태만 관리하고, Dashboard.tsx/Trades.tsx/Dividends.tsx가
  // 각자의 데이터 종류로 export/import 버튼을 낸다. `connect()`는 시스템
  // 브라우저에서 로그인 플로우를 시작만 시키고 즉시 응답하므로, 완료 여부는
  // `getGoogleStatus()`를 폴링해서 확인한다(connectStatus:
  // 'idle'|'waiting'|'connected'|'error').
  getGoogleStatus: () =>
    request<{
      hasClientCredentials: boolean;
      clientId: string | null;
      connected: boolean;
      email: string | null;
      spreadsheetUrl: string | null;
      spreadsheetId: string | null;
      /** 자동 내보내기가 쓰는 휴대폰용 시트("MyStock (휴대폰용)") — 아직 없거나 확인 전이면 null. */
      mobileSpreadsheet: { id: string; url: string } | null;
      autoExport: GoogleAutoExportStatus;
      connectStatus: 'idle' | 'waiting' | 'connected' | 'error';
      connectError: string | null;
    }>('/google/status'),
  setGoogleAutoExport: (enabled: boolean) =>
    request<{ enabled: boolean }>('/google/auto-export', { method: 'POST', body: JSON.stringify({ enabled }) }),
  connectGoogle: () => request<{ started: boolean }>('/google/connect', { method: 'POST' }),
  disconnectGoogle: () => request<void>('/google/disconnect', { method: 'POST' }),
  // 사용자 자신의 Google OAuth 클라이언트(Client ID/Secret) — Secret은 서버가 다시 돌려주지 않는다.
  saveGoogleClient: (clientId: string, clientSecret: string) =>
    request<{ configured: boolean; clientId: string; disconnected: boolean }>('/google/client', {
      method: 'POST',
      body: JSON.stringify({ clientId, clientSecret }),
    }),
  deleteGoogleClient: () => request<{ configured: boolean }>('/google/client', { method: 'DELETE' }),
  exportToGoogleSheet: (dataType: 'holdings' | 'trades' | 'dividends') =>
    request<{ spreadsheetUrl: string; rowCount: number }>(`/google/sync/${dataType}/export`, { method: 'POST' }),
  importFromGoogleSheet: (dataType: 'holdings' | 'trades' | 'dividends') =>
    request<ImportResult>(`/google/sync/${dataType}/import`, {
      method: 'POST',
    }),

  // 앱 동작(트레이 상주·로그인할 때 자동 실행)과 첫 실행 안내 — 백엔드 routes/desktopSettings.ts.
  getDesktopSettings: () => request<DesktopSettings>('/desktop-settings'),
  updateDesktopSettings: (patch: { closeToTray?: boolean; openAtLogin?: boolean; hideAmounts?: boolean }) =>
    request<DesktopSettings>('/desktop-settings', { method: 'PUT', body: JSON.stringify(patch) }),
  getWelcomeStatus: () => request<{ show: boolean }>('/desktop-settings/welcome'),
  dismissWelcome: () => request<{ show: boolean }>('/desktop-settings/welcome/dismiss', { method: 'POST' }),

  getAppInfo: () => request<AppInfo>('/about'),
  // 새 버전 알림(백엔드 updateCheck.ts) — 실패해도 latest: null로 온다.
  getUpdateStatus: (refresh = false) =>
    request<{ enabled: boolean; current: string; latest: string | null; newer: boolean; url: string | null; checkedAt: string | null }>(
      `/about/update${refresh ? '?refresh=true' : ''}`
    ),
  setUpdateCheck: (enabled: boolean) =>
    request<{ enabled: boolean; current: string; latest: string | null; newer: boolean; url: string | null; checkedAt: string | null }>(
      '/about/update-check',
      { method: 'POST', body: JSON.stringify({ enabled }) }
    ),
  reportClientError: (body: { page: string; message: string; stack: string }) =>
    request<void>('/about/client-error', { method: 'POST', body: JSON.stringify(body) }),
  openLogsFolder: () => request<void>('/about/open-logs', { method: 'POST' }),

  // 보유하지 않은 종목을 가격만 추적하는 관심종목 — lastPrice는 조회할 때마다
  // 서버가 라이브로 채워서 내려준다(저장 안 함).
  // 종목별 외부 링크 — 사용자가 직접 입력한 값만 서버에 있다(자동 링크는
  // stockLinks.ts가 계산). url ''은 "링크 없음", 삭제하면 자동 링크로 돌아간다.
  listStockLinks: () => request<StockLinkEntry[]>('/stock-links'),
  saveStockLink: (symbol: string, url: string) =>
    request<StockLinkEntry>(`/stock-links/${encodeURIComponent(symbol)}`, {
      method: 'PUT',
      body: JSON.stringify({ url }),
    }),
  deleteStockLink: (symbol: string) =>
    request<void>(`/stock-links/${encodeURIComponent(symbol)}`, { method: 'DELETE' }),

  listWatchlist: () => request<WatchlistEntry[]>('/watchlist'),
  /** 저장된 관심종목만(시세·등락률 없이 — 코드·이름만 쓰는 곳). */
  listWatchlistEntries: () => request<WatchlistEntry[]>('/watchlist?prices=0'),
  /** 휴대폰 전용 — 토스가 다른 기기에 밀려났으면(시세는 200으로 온다) 다른 화면의 409처럼 배너에 표시한다. */
  listWatchlistQuotes: async () => {
    const sentAt = revocationClock();
    const res = await request<WatchlistQuotes>('/watchlist?quotes=1');
    const revokedBroker = parseRevoked(409, res.tossError);
    if (revokedBroker) markRevoked(revokedBroker, sentAt);
    return res;
  },
  /** 현재가·전일 종가(오늘 손익의 빈칸용). 못 받은 종목은 빠진다. 토스가 밀려났으면 관심종목처럼 배너에만 표시하고 다시 연결하지 않는다. */
  getDayQuotes: async (symbols: string[]) => {
    const sentAt = revocationClock();
    const res = await request<{ quotes: DayQuote[]; untraded: string[]; tossError: WatchlistQuotes['tossError'] }>(`/quotes/day?symbols=${encodeURIComponent(symbols.join(','))}`);
    const revokedBroker = parseRevoked(409, res.tossError);
    if (revokedBroker) markRevoked(revokedBroker, sentAt);
    return { quotes: res.quotes, untraded: res.untraded };
  },
  /** 마지막 가격(실현손익 "판 뒤 주가"용). 토스가 밀려났으면 위와 같이 배너에만 표시한다. */
  getLastPrices: async (symbols: string[]) => {
    const sentAt = revocationClock();
    const res = await request<LastPrices>(`/quotes/last?symbols=${encodeURIComponent(symbols.join(','))}`);
    const revokedBroker = parseRevoked(409, res.tossError);
    if (revokedBroker) markRevoked(revokedBroker, sentAt);
    return res;
  },
  addWatchlist: (symbol: string) =>
    request<WatchlistEntry>('/watchlist', { method: 'POST', body: JSON.stringify({ symbol }) }),
  removeWatchlist: (symbol: string) =>
    request<void>(`/watchlist/${encodeURIComponent(symbol)}`, { method: 'DELETE' }),
  getDailyCandles: (symbol: string, days = 400) =>
    request<{ candles: DailyCandle[] }>(`/watchlist/candles/${encodeURIComponent(symbol)}?days=${days}`),
  getSymbolDividends: (symbol: string, currency: 'KRW' | 'USD') =>
    request<SymbolDividends>(`/watchlist/${encodeURIComponent(symbol)}/dividends?currency=${currency}`),
  getOverseasStockDetail: (symbol: string) =>
    request<OverseasStockDetail>(`/watchlist/${encodeURIComponent(symbol)}/overseas-detail`),
  setWatchlistMemo: (symbol: string, memo: string | null) =>
    request<WatchlistEntry>(`/watchlist/${encodeURIComponent(symbol)}/memo`, { method: 'PUT', body: JSON.stringify({ memo }) }),

  // 하루 한 번(Overview.tsx 진입 시) 이미 계산된 합산 총액을 그대로 저장 —
  // 서버는 집계를 다시 하지 않고 upsert만 한다(backend/notes/시장정보-부가기능.md의
  // "일별 자산 스냅샷" 절 참고). 실패해도 화면에 영향 없게 호출부가 await 없이 부른다.
  // 총자산은 없으면 모름(주식 평가금액이 그대로면 같은 날 앞서 남긴 값 유지), null이면 지움.
  capturePortfolioSnapshot: (record: Omit<SnapshotRecord, 'totalAssetsKrw'> & { totalAssetsKrw?: number | null }) =>
    request<SnapshotRecord>('/portfolio-snapshots', { method: 'POST', body: JSON.stringify(record) }),
  listCashBalances: () => request<CashBalanceRecord[]>('/cash-balances'),
  listPortfolioSnapshots: () => request<SnapshotRecord[]>('/portfolio-snapshots'),

  // 데이터 폴더를 묶은 zip — 응답이 JSON이 아니라 바이너리라 request<T>
  // 헬퍼(항상 .json()을 기대)를 거치지 않고 직접 fetch해서 Blob으로 받는다.
  // password를 주면 API 키·Google 연결을 그 비밀번호로 암호화해 함께 넣는다
  // (backend/notes/백업.md의 "백업/복원" 절). URL에 남지 않게 body로 보낸다.
  downloadBackup: async (password?: string): Promise<Blob> => {
    if (transport !== httpTransport) throw new Error('모바일에서는 지원하지 않는 기능입니다.');
    const { baseUrl, token } = httpConnection();
    const res = await fetch(`${baseUrl}/backup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password ?? '' }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `백업 다운로드 실패: ${res.status}`);
    }
    return res.blob();
  },
  // AI 연결(설정 화면, 데스크톱만) — 토큰은 누를 때만 따로 받는다.
  getAiConnection: () => request<AiConnectionStatus>('/ai-connection'),
  updateAiConnection: (patch: { enabled?: boolean; weightsOnly?: boolean; port?: number }) =>
    request<AiConnectionStatus>('/ai-connection', { method: 'PUT', body: JSON.stringify(patch) }),
  revealAiToken: () => request<{ token: string }>('/ai-connection/token/reveal', { method: 'POST' }),
  regenerateAiToken: () => request<AiConnectionStatus>('/ai-connection/token/regenerate', { method: 'POST' }),
  downloadClaudeDesktopBundle: async (): Promise<Blob> => {
    if (transport !== httpTransport) throw new Error('모바일에서는 지원하지 않는 기능입니다.');
    const { baseUrl, token } = httpConnection();
    const res = await fetch(`${baseUrl}/ai-connection/claude-desktop`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`확장 파일 만들기 실패: ${res.status}`);
    return res.blob();
  },
  // 휴대폰용 파일(Google 없이 폰으로 보내기) — 휴대폰용 시트와 같은 내용을 암호로 잠근 파일. 암호는 body로만 보낸다(backend routes/phoneFile.ts).
  downloadPhoneFile: async (passphrase: string): Promise<Blob> => {
    if (transport !== httpTransport) throw new Error('모바일에서는 지원하지 않는 기능입니다.');
    const { baseUrl, token } = httpConnection();
    const res = await fetch(`${baseUrl}/phone-file`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `휴대폰용 파일 만들기 실패: ${res.status}`);
    }
    return res.blob();
  },
  // zip을 base64로 감싸 보통 JSON body로 보낸다(이 앱이 전부 JSON body만 쓰는
  // 관례 유지 — backend/notes/백업.md의 "백업/복원" 절 참고).
  // 자동 로컬 백업(백엔드 autoBackup.ts) — 비밀 정보 없는 하루 한 벌 + 복원 직전 한 벌, 최근 7개.
  listAutoBackups: () =>
    request<{ name: string; createdAt: string; size: number; beforeRestore: boolean }[]>('/backup/auto'),
  createAutoBackup: () =>
    request<{ name: string; createdAt: string; size: number; beforeRestore: boolean }>('/backup/auto', { method: 'POST' }),
  restoreAutoBackup: (name: string) =>
    request<RestoreBackupResult>(`/backup/auto/${encodeURIComponent(name)}/restore`, { method: 'POST' }).finally(clearPreviousYearLog),
  restoreBackup: (zipBase64: string, password?: string) =>
    request<RestoreBackupResult>('/backup/restore', {
      method: 'POST',
      body: JSON.stringify({ zipBase64, password: password ?? '' }),
    }).then((r) => {
      credentialsChanged({ broker: null, configured: true });
      return r;
    }).finally(clearPreviousYearLog),

  // ISA/연금저축/IRP 계좌 분류 — RealizedGains.tsx 전용(backend/notes/계좌-별칭-세금유형.md의
  // "계좌별 세금 유형" 절 참고).
  listAccountTaxTypes: () => request<AccountTaxTypeEntry[]>('/account-tax-types'),
  upsertAccountTaxType: (broker: BrokerId, accountId: string, taxType: AccountTaxType) =>
    request<AccountTaxTypeEntry>(`/account-tax-types/${broker}/${encodeURIComponent(accountId)}`, {
      method: 'PUT',
      body: JSON.stringify({ taxType }),
    }),
  deleteAccountTaxType: (broker: BrokerId, accountId: string) =>
    request<void>(`/account-tax-types/${broker}/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),
};
