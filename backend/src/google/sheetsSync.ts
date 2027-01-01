import { holdingFetchTimes, listHoldings, type StoredHolding } from '../db/holdingsStore';
import { listTrades } from '../db/tradesStore';
import { listDividends } from '../db/dividends';
import { importHoldingsRecords } from '../routes/holdingsStore';
import { importTradesRecords } from '../routes/tradesStore';
import { importDividendsRecords } from '../routes/dividends';
import type { ImportResult } from '../routes/importResult';
import { getAdapter, getKisAccountId, isKisConfigured } from '@ultracat/korea-broker-api';
import { getBrokerAdapter, type BrokerId } from '../brokerIds';
import { credentialsResetNotice } from '../credentials';
import { knownAccountIds } from '../knownAccounts';
import { KNOWN_BROKERS } from '../knownBrokers';
import { upcomingHoldings } from '../upcomingDividends';
import { listAccountLabels } from '../db/accountLabels';
import { listAccountTaxTypes } from '../db/accountTaxTypes';
import { listSnapshots } from '../db/portfolioSnapshots';
import { getPlanner } from '../db/planner';
import { listWatchlist } from '../db/watchlist';
import { notifyIfTokenRevoked } from '../core/errors';
import { getSettings } from '../db/settings';
import { resolveUsdKrwRate } from '../exchangeRateResolver';
import { fetchEximbankMonthlyAvgUsdKrwRate } from '../fx/eximbankClient';
import { APP_VERSION } from '../generated/appInfo';
import * as store from './store';
import * as sheetsApi from './sheetsApi';
import { runNonInteractive, setAfterConnect } from './oauth';
import {
  PHONE_ACCOUNT_LABELS_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  PHONE_HOLDINGS_SHEET_HEADER,
  META_HOLDINGS_FETCHED_PREFIX,
  META_SHEET_HEADER,
  SHEET_DATA_TYPES,
  SHEET_SCHEMA_VERSION,
  SHEET_TAB_TITLES,
  PHONE_SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  WATCHLIST_SHEET_HEADER,
  type SheetDataType,
  type SheetTab,
} from './sheetSchemas';
import { cellsToRecords, dividendsRowToInput, holdingsRowToInput, tradesRowToInput } from '../sheetRows';

/** 토스증권만 내부 accountId(Toss Open API가 요구하는 accountSeq, 예: "1")와
 *  사람이 알아보는 실제 계좌번호(accountNo, 예: "12345678901")가 다르다 — KIS/KB/
 *  삼성은 accountId 자체가 이미 실제 계좌번호다. Toss Open API 호출(getPortfolio/
 *  getTradeHistory)이 accountSeq를 그대로 요구하므로 Local DB의 accountId는
 *  건드리지 않고, 구글시트에 내보낼 때만 표시용으로 accountNo로 바꿔치기한다. */
async function fetchTossApiAccountNumbers(): Promise<{ map: Map<string, string>; complete: boolean }> {
  const map = new Map<string, string>();
  try {
    const adapter = getAdapter('toss');
    if (!adapter.isConfigured()) return { map, complete: true };
    const accounts = await adapter.listAccounts();
    for (const a of accounts) {
      if (a.accountNumber) map.set(a.id, a.accountNumber);
    }
  } catch (err) {
    notifyIfTokenRevoked(err); // 자동 내보내기는 창 없이도 돈다 — 밀려남을 조용히 삼키지 않게
    // 조회 실패해도 수동 내보내기는 막지 않는다 — accountSeq를 그대로 보여준다. 자동 내보내기는 complete를 보고 건너뛴다.
    return { map, complete: false };
  }
  return { map, complete: true };
}

/** 설정 화면 "계좌 별칭"에서 사용자가 직접 입력한 표시용 계좌번호 — API의
 *  accountNo보다 우선한다(화면 표시와 같은 규칙, frontend `accountLabels.ts`). */
function tossAccountNumberOverrides(): Map<string, string> {
  const map = new Map<string, string>();
  for (const l of listAccountLabels('toss')) {
    if (l.accountNumber) map.set(l.accountId, l.accountNumber);
  }
  return map;
}

async function buildTossAccountNumbers(): Promise<{ map: Map<string, string>; complete: boolean }> {
  const { map, complete } = await fetchTossApiAccountNumbers();
  return { map: new Map([...map, ...tossAccountNumberOverrides()]), complete };
}

/** 가져오기용 역방향 맵 — API accountNo와 사용자 입력 번호 둘 다 accountSeq로
 *  되돌린다(표시용 번호를 나중에 입력/변경해도 그 전에 내보낸 시트를 그대로
 *  다시 가져올 수 있게). */
async function buildTossReverseMap(): Promise<Map<string, string>> {
  const r = new Map<string, string>();
  for (const m of [(await fetchTossApiAccountNumbers()).map, tossAccountNumberOverrides()]) {
    for (const [k, v] of m) r.set(v, k);
  }
  return r;
}

/** 사용자가 직접 고치기도 하는 기본 시트(KB처럼 API가 없는 계좌의 행 등) — 화면별 내보내기·가져오기만 쓴다. */
const SPREADSHEET_TITLE = 'MyStock';
/** 휴대폰 앱이 읽는 시트 — 자동(전체) 내보내기만 쓰고, 매번 통째로 덮어쓴다. */
export const MOBILE_SPREADSHEET_TITLE = 'MyStock (휴대폰용)';

/** 기본 시트에는 데이터 탭 세 개만 둔다 — AccountLabels·Snapshots·Meta는 휴대폰용 시트에만 만든다. */
const MAIN_TAB_TITLES = SHEET_DATA_TYPES.map((t) => SHEET_TAB_TITLES[t]);
const MOBILE_TAB_TITLES = Object.values(SHEET_TAB_TITLES);

interface SheetTarget {
  title: string;
  tabTitles: string[];
  stored: (state: store.GoogleAccountState) => { id: string | null; url: string | null; unconfirmed: boolean };
  save: (spreadsheetId: string, spreadsheetUrl: string) => Promise<void>;
  clear: () => Promise<void>;
}

const MAIN_SHEET: SheetTarget = {
  title: SPREADSHEET_TITLE,
  tabTitles: MAIN_TAB_TITLES,
  stored: (s) => ({ id: s.spreadsheetId, url: s.spreadsheetUrl, unconfirmed: Boolean(s.spreadsheetUnconfirmed) }),
  save: store.setSpreadsheetInfo,
  clear: store.clearSpreadsheetInfo,
};

const MOBILE_SHEET: SheetTarget = {
  title: MOBILE_SPREADSHEET_TITLE,
  tabTitles: MOBILE_TAB_TITLES,
  stored: (s) => ({
    id: s.mobileSpreadsheetId ?? null,
    url: s.mobileSpreadsheetUrl ?? null,
    unconfirmed: Boolean(s.mobileSpreadsheetUnconfirmed),
  }),
  save: store.setMobileSpreadsheetInfo,
  clear: store.clearMobileSpreadsheetInfo,
};

async function ensureTabsExist(spreadsheetId: string, tabTitles: string[]): Promise<void> {
  // 기존 스프레드시트를 재사용하는데 탭이 하나라도 빠져 있으면(과거 버전이
  // 만든 파일, 사용자가 실수로 탭을 지운 경우 등) 채워 넣는다. 그 시트에 원래 없던 탭은 만들지 않는다.
  await Promise.all(tabTitles.map((title) => sheetsApi.ensureTab(spreadsheetId, title)));
}

async function ensureSpreadsheet(target: SheetTarget): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const state = await store.getState();
  const { id, url, unconfirmed } = target.stored(state);
  // 휴대폰용 시트는 절대 기본 시트와 같은 파일이 아니어야 한다(덮어쓰면 사용자가 고친 내용이 사라진다) — 같은 ID면 "없음"으로 본다.
  const forbidden = target === MOBILE_SHEET ? state.spreadsheetId : null;
  if (id && url && id !== forbidden) {
    const exists = await sheetsApi.spreadsheetExists(id, { maybeOtherAccount: unconfirmed });
    if (exists) {
      if (unconfirmed) await target.save(id, url);
      await ensureTabsExist(id, target.tabTitles);
      return { spreadsheetId: id, spreadsheetUrl: url };
    }
  }

  // 저장된 spreadsheetId가 없거나 더는 유효하지 않다 — 새로 만들기 전에 이름이
  // 정확히 일치하는 기존 파일이 Drive에 있는지 먼저 찾는다(Drive 범위가
  // 없는 옛 refresh_token이면 조용히 null이 와서 아래 createSpreadsheet로
  // 자연스럽게 넘어간다, sheetsApi.findSpreadsheetByName 주석 참고). 이름은 정확히 일치해야 하므로
  // "MyStock"과 "MyStock (휴대폰용)"이 서로를 찾지 않는다.
  const found = await sheetsApi.findSpreadsheetByName(target.title);
  if (found && found.spreadsheetId !== forbidden) {
    await ensureTabsExist(found.spreadsheetId, target.tabTitles);
    await target.save(found.spreadsheetId, found.spreadsheetUrl);
    return found;
  }

  const created = await sheetsApi.createSpreadsheet(target.title, target.tabTitles);
  await target.save(created.spreadsheetId, created.spreadsheetUrl);
  return created;
}

// 다시 연결한 뒤 저장해 둔 스프레드시트(기본·휴대폰용)가 이 계정 것인지 확인 — 연결마다(앱을 다시 켜면 또) 한 번. 잠금은 잡지 않는다:
// 내보내기 도중의 재로그인에서도 불리므로 잠그면 서로 기다린다. 대신 그사이 바뀐 것이 있으면 결과를 버린다.
let confirmation: Promise<void> | null = null;
let accountGeneration = 0;
store.onAccountChanged(() => {
  accountGeneration++;
  confirmation = null;
});

export async function confirmStoredSpreadsheet(): Promise<void> {
  const state = await store.getState().catch(() => null);
  if (!state?.refreshToken) return;
  const pending = [MAIN_SHEET, MOBILE_SHEET].filter((t) => {
    const { id, unconfirmed } = t.stored(state);
    return id && unconfirmed;
  });
  if (pending.length === 0) return;
  // 하나씩 — 저장소 쓰기는 store.ts가 줄 세우지만, 확인 자체도 겹칠 이유가 없다.
  confirmation ??= (async () => {
    for (const t of pending) await checkSpreadsheet(t, t.stored(state).id!);
  })();
  return confirmation;
}

async function checkSpreadsheet(target: SheetTarget, spreadsheetId: string): Promise<void> {
  const generation = accountGeneration;
  try {
    const accessible = await runNonInteractive(() => sheetsApi.canAccessSpreadsheet(spreadsheetId));
    const { id, url, unconfirmed } = target.stored(await store.getState());
    if (generation !== accountGeneration || id !== spreadsheetId || !unconfirmed) return;
    if (accessible && url) await target.save(spreadsheetId, url);
    else await target.clear(); // 다음 내보내기가 이 계정의 시트를 찾거나 만든다
  } catch {
    // 오프라인 등 — 미확인으로 두고 다음 실행에서 다시
  }
}
setAfterConnect(confirmStoredSpreadsheet);

const numStr = (n: number): string => String(n);
const numOrEmpty = (n: number | null): string => (n === null ? '' : String(n));

function displayAccountId(broker: string, accountId: string, tossMap: Map<string, string>): string {
  return broker === 'toss' ? (tossMap.get(accountId) ?? accountId) : accountId;
}

/** 내보낼 보유 — 수량 0 이하(예전 버전이 저장한, 당일 전량 매도한 종목)는 보유가 아니다. 가져오기가 틀린 행으로 보므로 쓰지 않는다. */
function exportableHoldings(): StoredHolding[] {
  return listHoldings().filter((h) => h.quantity > 0);
}

function holdingsToRows(tossMap: Map<string, string>, holdings: StoredHolding[] = exportableHoldings()): string[][] {
  return holdings.map((h) => [
    h.broker,
    displayAccountId(h.broker, h.accountId, tossMap),
    h.symbol,
    numStr(h.quantity),
    numStr(h.averagePurchasePrice),
    numStr(h.lastPrice),
    numStr(h.purchaseAmount),
    numStr(h.marketValue),
    numStr(h.profitLossAmount),
    numStr(h.profitLossRate),
    numOrEmpty(h.commission),
    numOrEmpty(h.tax),
    h.currency ?? '',
    h.market ?? '',
    h.memo ?? '',
  ]);
}

function tradesToRows(tossMap: Map<string, string>): string[][] {
  return listTrades().map((t) => [
    t.broker,
    displayAccountId(t.broker, t.accountId, tossMap),
    t.symbol,
    t.name ?? '',
    t.side,
    numStr(t.quantity),
    numStr(t.price),
    numStr(t.amount),
    t.currency,
    t.executedAt,
    numOrEmpty(t.commission),
    numOrEmpty(t.tax),
    t.id,
  ]);
}

function dividendsToRows(tossMap: Map<string, string>): string[][] {
  return listDividends().map((d) => [
    d.broker,
    d.accountId ? displayAccountId(d.broker, d.accountId, tossMap) : '',
    d.symbol,
    d.currency,
    numStr(d.amount),
    d.paidDate,
    d.memo ?? '',
    d.tax === null ? '' : numStr(d.tax),
  ]);
}

const HEADERS: Record<SheetDataType, string[]> = {
  holdings: HOLDINGS_SHEET_HEADER,
  trades: TRADES_SHEET_HEADER,
  dividends: DIVIDENDS_SHEET_HEADER,
};

const ROW_BUILDERS: Record<SheetDataType, (tossMap: Map<string, string>) => string[][]> = {
  holdings: holdingsToRows,
  trades: tradesToRows,
  dividends: dividendsToRows,
};

// 내보내기·가져오기는 한 번에 하나만 — 겹치면 탭을 비운 순간이 "다 쓴" Meta와 함께 보이거나, 비운 탭을 가져온다.
let sheetsQueue: Promise<unknown> = Promise.resolve();

function withSheetsLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = sheetsQueue.then(fn);
  sheetsQueue = next.catch(() => {});
  return next;
}

export function exportDataType(dataType: SheetDataType): Promise<{ spreadsheetUrl: string; rowCount: number }> {
  return withSheetsLock(() => exportDataTypeUnlocked(dataType));
}

async function exportDataTypeUnlocked(dataType: SheetDataType): Promise<{ spreadsheetUrl: string; rowCount: number }> {
  const { spreadsheetId, spreadsheetUrl } = await ensureSpreadsheet(MAIN_SHEET);
  const values = tabValues(dataType, (await buildTossAccountNumbers()).map);
  // 범위를 탭 이름만으로 주면 Sheets API가 "그 탭 전체"로 해석해 A1부터 쓴다.
  await sheetsApi.writeValues(spreadsheetId, SHEET_TAB_TITLES[dataType], values);
  return { spreadsheetUrl, rowCount: values.length - 1 };
}

/** 한 탭에 쓰는 값(헤더 + 행) — 탭별 내보내기와 전체 내보내기가 같이 쓴다. */
function tabValues(dataType: SheetDataType, tossMap: Map<string, string>): string[][] {
  return [HEADERS[dataType], ...ROW_BUILDERS[dataType](tossMap)];
}

/** 별칭은 저장된 accountId(토스는 accountSeq)를 그대로 쓰고 표시 번호를 accountNumber에 둔다 — 폰이 시트 행의
 *  표시 번호로 별칭을 찾을 수 있게 두 값이 다 있어야 한다. 토스에서 번호를 직접 넣지 않은 별칭은 데이터 탭에
 *  쓴 것과 같은 번호(API accountNo)로 채운다. 별칭이 없는 토스 계좌도 행을 만든다(label 빈칸) — 폰이 데이터 탭의
 *  표시 번호를 accountSeq로 되돌리는 역맵이 이 탭뿐이라서(mobile/src/sheets/sheetImport.ts). 다른 증권사는 별칭 있는 계좌만. */
function accountLabelsToRows(tossMap: Map<string, string>): string[][] {
  const labels = listAccountLabels();
  const taxTypes = new Map(listAccountTaxTypes().map((t) => [`${t.broker}|${t.accountId}`, t.taxType === 'GENERAL' ? '' : t.taxType]));
  const taxOf = (broker: string, accountId: string) => taxTypes.get(`${broker}|${accountId}`) ?? '';
  const rows = labels.map((l) => [
    l.broker,
    l.accountId,
    l.label ?? '',
    l.accountNumber || (l.broker === 'toss' ? (tossMap.get(l.accountId) ?? '') : ''),
    taxOf(l.broker, l.accountId),
  ]);
  const labelledToss = new Set(labels.filter((l) => l.broker === 'toss').map((l) => l.accountId));
  for (const [accountId, accountNumber] of tossMap) {
    if (!labelledToss.has(accountId) && accountNumber) rows.push(['toss', accountId, '', accountNumber, taxOf('toss', accountId)]);
  }
  // 별칭 없이 세금 유형만 정한 계좌도 한 줄 — 폰은 별칭·번호가 빈 줄을 별칭으로 저장하지 않는다(replaceAllAccountLabels).
  const written = new Set(rows.map((r) => `${r[0]}|${r[1]}`));
  for (const t of listAccountTaxTypes()) {
    const taxType = taxOf(t.broker, t.accountId);
    if (taxType && !written.has(`${t.broker}|${t.accountId}`)) rows.push([t.broker, t.accountId, '', '', taxType]);
  }
  return rows;
}

function snapshotsToRows(): string[][] {
  return listSnapshots().map((s) => [
    s.date,
    numStr(s.totalMarketValueKrw),
    numStr(s.totalPurchaseAmountKrw),
    numStr(s.totalProfitLossKrw),
    s.totalAssetsKrw === undefined ? '' : numStr(s.totalAssetsKrw),
  ]);
}

/** 관심종목 — 등록 순서대로, 목표가는 계획(planner.json)에서 붙인다. */
function watchlistToRows(): string[][] {
  const targets = new Map(getPlanner().watchTargets.map((t) => [t.symbol.toUpperCase(), t]));
  return listWatchlist().map((w, i) => {
    const target = targets.get(w.symbol.toUpperCase());
    return [
      numStr(i + 1),
      w.symbol,
      w.name,
      w.market ?? '',
      w.currency ?? '',
      w.addedAt,
      numOrEmpty(target?.above ?? null),
      numOrEmpty(target?.below ?? null),
    ];
  });
}

/** PC 화면이 쓰는 환율과 같은 순서(설정의 수동 환율 → 실시간 중간값). 알 수 없으면 빈칸 — 내보내기는 막지 않는다. */
async function exportUsdKrwRate(): Promise<string> {
  const manual = getSettings().usdKrwRate;
  if (manual && manual > 0) return numStr(manual);
  try {
    const live = await resolveUsdKrwRate();
    const rate = live ? (live.midRate ?? live.rate) : null;
    return rate && rate > 0 ? numStr(rate) : '';
  } catch {
    return '';
  }
}

type MonthlyAvgRateSource = (month: string) => Promise<{ rate: number; sampleCount: number } | null>;
let monthlyAvgRateSource: MonthlyAvgRateSource = fetchEximbankMonthlyAvgUsdKrwRate;

/** 테스트 전용 — 월평균 환율 조회를 가짜로 바꾼다(null이면 원래대로). */
export function _setMonthlyAvgRateSourceForTest(fn: MonthlyAvgRateSource | null): void {
  monthlyAvgRateSource = fn ?? fetchEximbankMonthlyAvgUsdKrwRate;
}

/**
 * FxMonthly 탭 행 — 달러 배당이 있는 달마다 PC 화면이 배당 환산에 쓰는 월평균 환율(대시보드 overviewStore가 묻는 달 목록과 같다).
 * 폰에는 한국수출입은행 키가 없어 이 값으로 PC와 같은 금액을 낸다. 못 구한 달(키 없음·조회 실패)은 행을 만들지 않는다 —
 * 폰은 그 달만 현재 환율로 바꾸고 그렇다고 표시한다. 지난 달 값은 캐시로 고정이라 자동 내보내기의 내용 비교를 흔들지 않는다
 * (이번 달은 날마다 바뀌어 하루 한 번쯤 다시 내보낼 수 있다).
 */
async function fxMonthlyToRows(): Promise<string[][]> {
  const months = [...new Set(listDividends().filter((d) => d.currency === 'USD').map((d) => d.paidDate.slice(0, 7)))].sort();
  const rates = await Promise.all(months.map((m) => monthlyAvgRateSource(m).catch(() => null)));
  return months.flatMap((m, i) => {
    const rate = rates[i]?.rate;
    return rate && Number.isFinite(rate) && rate > 0 ? [[m, numStr(rate)]] : [];
  });
}

/**
 * 휴대폰용에 넣는 보유 — 키를 지운 API 증권사가 남긴 옛 행만 뺀다(넣으면 폰 합계가 PC보다 커진다). CSV 전용·KB증권은 그대로. 기본 "MyStock"
 * 시트는 그 행도 내보낸다(수량 0 이하만 뺀다). `upcomingHoldings`를 쓰지만 **계좌 목록은 주지 않으므로** 다가오는 배당과 규칙이 같지는 않다 —
 * 키를 다른 계좌로 바꾼 뒤 남은 옛 계좌 행은 여기서는 그대로 나간다.
 * ⚠ 키 저장 파일을 **못 읽었거나 손상돼 비워진** 것은 "키 없음"이 아니다 — 행이 폰에서 사라지지 않게 그때는 전부 둔다
 * (손상된 경우는 키를 하나라도 다시 넣기 전까지 — 그 뒤로는 키가 없는 증권사의 행이 빠진다).
 */
function phoneHoldings(): StoredHolding[] {
  const holdings = exportableHoldings();
  const configured = (broker: BrokerId): boolean => {
    try {
      return getBrokerAdapter(broker).isConfigured();
    } catch {
      return true;
    }
  };
  // 앞의 isConfigured가 손상된 파일을 격리할 수 있어 거른 **뒤에** 손상 여부를 본다.
  const current = upcomingHoldings(holdings, configured, null);
  if (current.length === holdings.length) return holdings;
  try {
    return credentialsResetNotice() === null ? current : holdings;
  } catch {
    return holdings;
  }
}

/** 휴대폰용 Holdings 탭 — `holdingsToRows`와 같은 행에 종목명을 붙인다. */
function phoneHoldingsValues(tossMap: Map<string, string>, holdings: StoredHolding[]): string[][] {
  return [PHONE_HOLDINGS_SHEET_HEADER, ...holdingsToRows(tossMap, holdings).map((row, i) => [...row, holdings[i].name ?? ''])];
}

/** 한국투자증권은 키에 계좌번호가 들어 있다. 키가 없거나 키 저장 파일을 못 읽으면 null(모름) — 내보내기를 막지 않는다. */
async function currentKisAccountId(): Promise<string | null> {
  try {
    return isKisConfigured() ? await getKisAccountId() : null;
  } catch {
    return null;
  }
}

/**
 * Meta의 `holdingsFetchedAt.<증권사>` 줄 — 내보내는 API 증권사 행을 증권사에서 마지막으로 받은 시각(가장 오래된 행). 폰은 이 시각으로 자기가 받아 둔
 * 값과 견주고 "PC 기준" 옆에 적는다(`exportedAt`은 다른 데이터만 바뀌어도 새로워진다). CSV 전용·KB증권은 폰이 견주지 않으므로 적지 않는다.
 * - 지금 계좌 목록을 알면 거기 없는 옛 계좌의 행은 보지 않는다 — 다시는 받지 않는 행이라 증권사 전체가 늘 오래된 것으로 보인다.
 * - 시각을 모르는 행이 있으면 그 증권사는 적지 않는다(폰이 내보낸 시각으로 본다).
 * Meta라서 자동 내보내기의 내용 비교에 들어가지 않는다: 값이 그대로인 조회만으로는 다시 내보내지 않고, 시트의 시각은 실제보다 이를 수만 있다.
 */
function holdingsFetchedRows(holdings: StoredHolding[], kisAccountId: string | null): string[][] {
  const fetchedAt = holdingFetchTimes();
  return KNOWN_BROKERS.filter((b) => b.hasApiIntegration).flatMap((b) => {
    const rows = holdings.filter((h) => h.broker === b.id);
    const known = b.id === 'kis' && kisAccountId ? new Set([kisAccountId]) : knownAccountIds(b.id);
    const current = known ? rows.filter((h) => known.has(h.accountId)) : rows;
    const times = (current.length > 0 ? current : rows).map(fetchedAt);
    if (times.length === 0 || times.includes(null)) return [];
    return [[`${META_HOLDINGS_FETCHED_PREFIX}${b.id}`, new Date(Math.min(...(times as number[]))).toISOString()]];
  });
}

/** 전체 내보내기의 탭별 값(헤더 포함). Meta의 `exportedAt`은 넣지 않는다 — 쓸 때 붙이므로 내용끼리 비교할 수 있다. */
export async function buildExportPayload(): Promise<Record<SheetTab, string[][]>> {
  return (await buildPayload()).payload;
}

/** `tossMapComplete`: 토스가 설정돼 있는데 계좌 목록을 못 받았으면 false — 토스 행의 accountId가 accountSeq로 남는다. */
async function buildPayload(): Promise<{ payload: Record<SheetTab, string[][]>; tossMapComplete: boolean }> {
  const { map: tossMap, complete: tossMapComplete } = await buildTossAccountNumbers();
  const kisAccountId = await currentKisAccountId();
  // 보유 행과 그 조회 시각은 사이에 await 없이 함께 읽는다 — 그사이 조회가 끝나면 옛 행에 새 시각이 붙는다.
  const phoneRows = phoneHoldings();
  const fetchedRows = holdingsFetchedRows(phoneRows, kisAccountId);
  const payload: Record<SheetTab, string[][]> = {
    holdings: phoneHoldingsValues(tossMap, phoneRows),
    trades: tabValues('trades', tossMap),
    dividends: tabValues('dividends', tossMap),
    accountLabels: [PHONE_ACCOUNT_LABELS_SHEET_HEADER, ...accountLabelsToRows(tossMap)],
    snapshots: [PHONE_SNAPSHOTS_SHEET_HEADER, ...snapshotsToRows()],
    fxMonthly: [FX_MONTHLY_SHEET_HEADER, ...(await fxMonthlyToRows())],
    watchlist: [WATCHLIST_SHEET_HEADER, ...watchlistToRows()],
    meta: [
      META_SHEET_HEADER,
      ['schemaVersion', String(SHEET_SCHEMA_VERSION)],
      ['usdKrwRate', await exportUsdKrwRate()],
      ['appVersion', APP_VERSION],
      ...fetchedRows,
    ],
  };
  return { payload, tossMapComplete };
}

/**
 * 휴대폰용 파일(src/phoneFile.ts)에 넣을 내용 — 휴대폰용 시트에 쓰는 것과 같은 탭별 값에, 시트처럼 Meta `exportedAt`을 붙인다.
 * 로컬 저장소만 읽는다(Google 연결이 없어도 된다 — 시트를 만들거나 쓰지 않는다).
 */
export async function buildPhoneFileTabs(now: () => Date = () => new Date()): Promise<{ tabs: Record<SheetTab, string[][]>; exportedAt: string }> {
  const payload = await buildExportPayload();
  const [header, schemaVersion, ...rest] = payload.meta;
  const exportedAt = now().toISOString();
  return { tabs: { ...payload, meta: [header, schemaVersion, ['exportedAt', exportedAt], ...rest] }, exportedAt };
}

export interface ExportAllResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  exportedAt: string;
}

/** 전체 내보내기 — 8개 탭을 통째로 덮어쓴다. 대상을 주지 않으면 휴대폰용 시트(없으면 찾거나 만든다).
 *  사용자가 직접 고치는 기본 "MyStock" 시트에는 쓰지 않는다. */
export function exportAll(target?: { spreadsheetId: string; spreadsheetUrl: string }): Promise<ExportAllResult> {
  return withSheetsLock(async () => {
    const spreadsheet = target ?? (await ensureSpreadsheet(MOBILE_SHEET));
    return writeAll(spreadsheet, await buildExportPayload());
  });
}

/** 자동 내보내기용 — 내용을 먼저 만들어 `shouldExport`가 참일 때만 휴대폰용 시트에 쓴다. 안 썼으면 null. */
export function exportAllIfChanged(
  shouldExport: (payload: Record<SheetTab, string[][]>, info: { tossMapComplete: boolean }) => Promise<boolean>
): Promise<ExportAllResult | null> {
  return withSheetsLock(async () => {
    const { payload, tossMapComplete } = await buildPayload();
    if (!(await shouldExport(payload, { tossMapComplete }))) return null;
    return writeAll(await ensureSpreadsheet(MOBILE_SHEET), payload);
  });
}

async function writeAll(
  { spreadsheetId, spreadsheetUrl }: { spreadsheetId: string; spreadsheetUrl: string },
  payload: Record<SheetTab, string[][]>
): Promise<ExportAllResult> {
  const [header, schemaVersion, ...rest] = payload.meta;
  const writeMeta = (exportedAt: string) =>
    sheetsApi.writeValues(spreadsheetId, SHEET_TAB_TITLES.meta, [header, schemaVersion, ['exportedAt', exportedAt], ...rest]);
  // Meta를 먼저 exportedAt 빈칸("내보내는 중")으로 덮고, 데이터 탭을 다 쓴 뒤에만 시각을 채운다 — 중간에 실패하거나
  // 쓰는 도중에 폰이 읽어도 옛 시각의 Meta와 새/빈 탭이 섞여 "다 쓴 내보내기"로 보이지 않는다.
  await writeMeta('');
  for (const tab of [...SHEET_DATA_TYPES, 'accountLabels', 'snapshots', 'fxMonthly', 'watchlist'] as const) {
    await sheetsApi.writeValues(spreadsheetId, SHEET_TAB_TITLES[tab], payload[tab]);
  }
  const exportedAt = new Date().toISOString();
  await writeMeta(exportedAt);
  return { spreadsheetId, spreadsheetUrl, exportedAt };
}

const ROW_MAPPERS: Record<
  SheetDataType,
  (rec: Record<string, string>, tossReverseMap: Map<string, string>) => Record<string, unknown>
> = {
  holdings: holdingsRowToInput,
  trades: tradesRowToInput,
  dividends: dividendsRowToInput,
};

const IMPORTERS: Record<
  SheetDataType,
  (records: unknown[], options?: { fullReplace?: boolean }) => Promise<ImportResult>
> = {
  holdings: importHoldingsRecords,
  trades: importTradesRecords,
  dividends: importDividendsRecords,
};

// 시트 내용을 수동 행의 유일한 진실로 취급한다(부분 병합/누적이 아니라 전체
// 교체) — export가 매번 로컬 전체를 시트에 덮어쓰는 것과 대칭을 이루도록,
// import도 시트에 없는 기존 수동 행을 지운다(fullReplace: true, 각 db 함수의
// replaceAllXxx 참고). CSV 가져오기의 기존 부분 병합/추가 동작과는 의도적으로
// 다르다 — 사용자가 명시적으로 요청한 동작. 단 두 가지는 지킨다:
// - export는 API·동기화 계좌까지 **전부** 쓰지만, import는 그 행을 건너뛰고 기존
//   로컬 행을 그대로 둔다(src/rowOwnership.ts) — 실시간 조회·동기화가 주인이다.
// - 한 행이라도 실패하면 전부 취소한다(`aborted`, routes/importResult.ts).
export function importDataType(dataType: SheetDataType): Promise<ImportResult> {
  return withSheetsLock(() => importDataTypeUnlocked(dataType));
}

async function importDataTypeUnlocked(dataType: SheetDataType): Promise<ImportResult> {
  const { spreadsheetId } = await ensureSpreadsheet(MAIN_SHEET);
  const [rawRows, tossReverseMap] = await Promise.all([
    sheetsApi.readValues(spreadsheetId, SHEET_TAB_TITLES[dataType]),
    buildTossReverseMap(),
  ]);
  const records = cellsToRecords(HEADERS[dataType], rawRows).map((rec) => ROW_MAPPERS[dataType](rec, tossReverseMap));
  // 시트가 비어 있으면(헤더도 없는 완전히 빈 탭 — 아직 한 번도 내보내지 않은
  // 경우 등) 실수로 로컬 데이터를 전부 지우지 않도록 건드리지 않는다.
  if (records.length === 0) return { added: 0, failed: [], skipped: 0 };
  return IMPORTERS[dataType](records, { fullReplace: true });
}
