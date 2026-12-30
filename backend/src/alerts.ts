// OS 알림(2026-11-17) — 관심종목 목표가 도달, 배당 입금(동기화로 새 배당 기록이 생김), 보유 종목에 새 매수 유의사항.
//
// - 알림은 **Electron 메인 프로세스의 `Notification`**으로 띄운다(이 백엔드가 메인 프로세스 안에서 돈다). 렌더러는 보안 하드닝으로 브라우저
//   권한(알림 포함)을 전부 거절하므로(electron/notes/보안-하드닝.md) 화면에서 띄우지 않는다. Electron 밖(테스트·단독 실행)이면 콘솔에만 찍는다.
// - 켜기/끄기와 목표가는 planner.json(db/planner.ts). 같은 알림을 반복하지 않게 `alert-state.json`에 적는다:
//   목표가는 조건마다 **하루 한 번**, 유의사항은 처음 보는 유형만(없어졌다 다시 붙으면 다시 알림), 첫 실행은 지금 붙어 있는 것을 기록만 한다.
// - 배당 입금: 화면의 배당 동기화든 백그라운드 동기화든 새 기록이 생기면 알린다(dividendSyncAll.ts의 onDividendsAdded). 앱이 켜져 있으면
//   한국 시간 9~21시에 4시간마다 백그라운드로 동기화한다 — KIS 권리현황·토스 거래내역 전체를 받는 무거운 작업이라 자주 하지 않는다.
//   지급일이 7일보다 오래된 기록(처음 동기화·과거 보정)은 알리지 않는다.
// - 주간 요약: 금요일(KST) 18시 이후 한 번 — 이번 주 자산 변화(순자산 기록), 받은 배당, 다음 주 배당 예정, 이번 달 적립이 남은 계획.
// - 배당 마지막 매수일(2026-12-30): 발표된 기준일만, 마지막 매수일 2거래일 전부터 그날까지 배당마다 한 번(보유·관심종목, 한국투자증권 키 필요).
// - 배당 변화(2026-12-30): 새 배당 기록의 주당 금액(발표된 일정)이 예전보다 20% 이상 달라지면(dividendChange.ts). 조회에 실패하면 7일 안에서 다시 해 본다.
// - 공시(2026-12-30): 내 종목의 중요한 공시(dart/dartFilings.ts — 사용자의 OpenDART 인증키 필요, 평일 7~20시 10분마다).
// - 토스가 다른 기기에 밀려나면(창 없이 트레이에만 있을 때도) 확인하던 쪽이 "연결 끊김"을 한 번 알린다(core/errors.ts notifyIfTokenRevoked).
//   그동안 토스 배당·매수 유의사항·해외 목표가는 멈추고 국내 목표가만 KIS 키가 있으면 이어진다. 토큰을 저절로 다시 받지 않는다.
// - 개인 정보: 알림은 이 PC의 OS 알림 센터에만 뜬다(종목·금액 포함). 외부로 보내지 않는다.
//   "알림에 종목·금액 숨기기"면 종류만, 화면의 금액 가리기가 켜져 있으면(desktop-settings.json의 마지막 상태) 종류·종목만 — 아래 `notify`.
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { getPlanner } from './db/planner';
import { resolveStockPrices } from './stockNameResolver';
import { getActiveWarningsDetailed } from './marketInsights';
import { isKisConfigured, isTossConfigured } from '@ultracat/korea-broker-api';
import { addDays, kstHour, kstMinuteOfDay, kstToday, kstWeekday } from '@ultracat/korea-broker-api/util';
import { onDividendsAdded, syncAllDividends } from './dividendSyncAll';
import { listDividends, type DividendRecord } from './db/dividends';
import { listSnapshots, type SnapshotRecord } from './db/portfolioSnapshots';
import { listTrades } from './db/tradesStore';
import { listWatchlist } from './db/watchlist';
import { resolveUsdKrwRate } from './exchangeRateResolver';
import { getAnnouncedDividends, getDividendHistoryRows, getUpcomingDividends, listCurrentHoldings, type AnnouncedDividend, type BusinessDays, type ScheduleRow } from './upcomingDividends';
import { canStillBuy, inLastBuyNoticeWindow } from './lastBuyDay';
import { findDividendChange, type DividendChange } from './dividendChange';
import { checkDartFilings, type DartFiling } from './dart/dartFilings';
import type { SavingsPlan } from './db/planner';
import { getHideAmounts } from './desktopSettings';

interface AlertState {
  /** `${symbol}:above|below` → 마지막으로 알린 장의 날짜(`sessionDate`). */
  priceNotified: Record<string, string>;
  /** 종목 → 지금 붙어 있다고 본 유의사항 유형. */
  warningsSeen: Record<string, string[]>;
  warningsInitialized: boolean;
  lastBackgroundDividendSync: string | null;
  /** 마지막으로 주간 요약을 보낸 날(KST, 금요일). */
  lastWeeklySummary?: string | null;
  /** 이미 알린 배당 `broker|account|symbol|paidDate` → 알린 날. 증권사가 세금·금액을 고치면 기록 id가 바뀌어 "새 기록"이 되므로
   *  id가 아니라 이 키로 한 번만 알린다(2026-11-17 점검). 30일 지난 키는 지운다. */
  dividendNotified?: Record<string, string>;
  /** 마지막 매수일을 알린 배당 `symbol|기준일` → 기준일. 기준일이 30일 지난 키는 지운다. */
  recordDateNotified?: Record<string, string>;
  /** 주당 금액을 비교해 볼 새 배당 — 조회에 실패하면 남겨 두고 다음에 다시 한다(지급일 7일 뒤까지). */
  dividendChangePending?: ChangeCandidate[];
  /** 종목 → 마지막으로 알린 배당 변화. 분기 배당이 한 번 오르면 작년 같은 때와 비교해 네 번 다 달라 보이므로, 같은 수준이면 다시 알리지 않는다. */
  dividendChangeNotified?: Record<string, { perShare: number; paidDate: string }>;
}

interface ChangeCandidate {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
  paidDate: string;
  /** 조회에 실패했거나 맞는 일정이 아직 없어 다시 찾아볼 때(ISO). */
  retryAt?: string;
}

function stateStore() {
  return new JsonStore<AlertState>('alert-state.json', getDataDir(), {
    priceNotified: {},
    warningsSeen: {},
    warningsInitialized: false,
    lastBackgroundDividendSync: null,
  }, { onCorrupt: 'reset' }); // 알림 상태 — 손상되면 비운 채로(처음 켠 것처럼 다시 초기화, jsonStore.ts)
}

type Notify = (title: string, body: string) => void;

let showWindowOnClick: (() => void) | null = null;

/** 알림을 눌렀을 때 창을 여는 방법 — Electron 메인이 넘긴다(index.ts `startServer`의 `desktop.showWindow`). */
export function setNotificationClickHandler(fn: (() => void) | null): void {
  showWindowOnClick = fn;
}

function electronNotify(): Notify | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as typeof import('electron');
    if (!electron?.Notification?.isSupported?.()) return null;
    return (title, body) => {
      const n = new electron.Notification({ title, body });
      // 알림을 누르면 앱 창을 앞으로.
      n.on('click', () => {
        // 창을 닫고 트레이·Dock에만 남아 있을 수 있다 — 메인이 넘긴 손잡이가 있으면 그쪽이 새 창까지 열어 준다.
        if (showWindowOnClick) return showWindowOnClick();
        const w = electron.BrowserWindow.getAllWindows()[0];
        if (w) {
          if (w.isMinimized()) w.restore();
          w.show();
          w.focus();
        }
      });
      n.show();
    };
  } catch {
    return null;
  }
}

/** OS 알림이 없을 때(테스트·단독 실행, 알림 데몬 없는 Linux 등)는 콘솔에 **종류만** 남긴다 — 콘솔은 로그 파일(main.log, 문의 때 첨부)로
 *  복사되는데 로그 가리기(logRedact)가 종목 이름·작은 금액·달러 금액은 못 가린다(2026-11-17 보안 점검). */
let notifyImpl: Notify = (title) => console.log(`[alerts] 알림: ${categoryOf(title)}`);

/** "배당 입금 — 종목" → "배당 입금". */
function categoryOf(title: string): string {
  return title.split(' — ')[0];
}

/** 테스트가 알림을 가로챌 때 쓴다. */
export function setNotifier(fn: Notify): void {
  notifyImpl = fn;
}

/** 지금 알림 출구로 그대로 보낸다(가리기 없음) — 데스크톱 Platform의 `notify`(desktopPlatform.ts). 테스트가 setNotifier로 바꾼 것도 따른다. */
export function sendNotification(title: string, body: string): void {
  notifyImpl(title, body);
}

const OPEN_APP_BODY = 'MyStock에서 확인하세요.';

/**
 * 모든 알림의 출구 — 잠금 화면·화면 공유에 보유가 드러나지 않게 두 단계로 가린다.
 * - "알림에 종목·금액 숨기기"(planner.alerts.hideDetails): 종류만.
 * - 화면의 금액 가리기가 켜져 있음(desktopSettings의 마지막 상태 — 창이 닫혀 있어도 따른다): 제목(종류·종목)은 그대로, 본문은 금액·수량·가격이
 *   없는 `bodyWithoutAmounts`로. 부르는 쪽이 안 주면 "MyStock에서 확인하세요." — **새 알림을 만들 때 본문에 숫자가 있으면 그대로 두면 된다**(기본이 가림).
 *   제목에는 금액·수량을 넣지 않는다(건수는 괜찮다).
 */
function notify(title: string, body: string, bodyWithoutAmounts: string = OPEN_APP_BODY): void {
  if (getPlanner().alerts.hideDetails) notifyImpl(categoryOf(title).replace(/ \d+건$/, ''), OPEN_APP_BODY);
  else if (getHideAmounts()) notifyImpl(title, bodyWithoutAmounts);
  else notifyImpl(title, body);
}

const won = (v: number) => `${Math.round(v).toLocaleString('ko-KR')}원`;
const money = (v: number, currency: string) => (currency === 'USD' ? `$${v.toFixed(2)}` : won(v));

const KR_SYMBOL = /^[0-9][0-9A-Z]{5}$/;

/** 한 번에 확인하는 목표가 종목 수 — 토스 없이 KIS로만 시세를 받으면 종목마다 한 건씩이라 화면과 같은 리미터를 오래 붙잡는다. */
const MAX_PRICE_CHECKS = 40;

/**
 * 그 시장이 열려 있을 만한 시간인가(KST, 휴장일은 모름 — 넉넉하게 잡는다). 장이 닫히면 가격이 안 바뀌어 확인할 필요가 없다
 * (예전엔 밤·주말에도 5분마다 시세를 불렀다 — 2026-11-17 보안·안정성 점검).
 * 국내(6자리 코드): 평일 8:50~15:40. 미국: 평일 밤 21:00~ 다음 날 아침 7:00(서머타임 차이를 덮게 넉넉히).
 */
export function marketMaybeOpen(symbol: string, now = Date.now()): boolean {
  const day = kstWeekday(now);
  const min = kstMinuteOfDay(now);
  if (KR_SYMBOL.test(symbol)) return day >= 1 && day <= 5 && min >= 8 * 60 + 50 && min <= 15 * 60 + 40;
  return (day >= 1 && day <= 5 && min >= 21 * 60) || (day >= 2 && day <= 6 && min <= 7 * 60);
}

/** 목표가 알림을 "하루 한 번"으로 세는 날 — 국내는 KST 오늘. 미국은 장이 KST 21시~다음 날 7시라 8시간을 당겨 한 장이 한 날이 되게 한다(자정에 같은 장에서 또 알리지 않게). */
function sessionDate(symbol: string, now: number): string {
  return kstToday(KR_SYMBOL.test(symbol) ? now : now - 8 * 3600_000);
}

/** 관심종목 목표가 — 장이 열려 있을 만한 종목만, 조건마다 장 하루에 한 번. 돌려준 값은 알린 건수. */
export async function checkTargetPrices(now = Date.now()): Promise<number> {
  const { alerts, watchTargets: all } = getPlanner();
  if (!alerts.targetPrice) return 0;
  // 관심종목에서 지운 종목은 알리지 않는다 — 목표가는 계획에 남지만 화면에서 고치거나 끌 곳이 없다(다시 추가하면 되살아난다).
  const watched = new Set(listWatchlist().map((e) => e.symbol.toUpperCase()));
  const watchTargets = all.filter((w) => watched.has(w.symbol.toUpperCase()) && marketMaybeOpen(w.symbol, now)).slice(0, MAX_PRICE_CHECKS);
  if (watchTargets.length === 0) return 0;
  const { pricesBySymbol } = await resolveStockPrices(watchTargets.map((w) => w.symbol), { kisWhenTossRevoked: true });
  const store = stateStore();
  const state = store.read();
  const notified = { ...state.priceNotified };
  let count = 0;
  for (const w of watchTargets) {
    const price = pricesBySymbol[w.symbol];
    if (!(price > 0)) continue;
    const hits: Array<['above' | 'below', number]> = [];
    if (w.above !== null && price >= w.above) hits.push(['above', w.above]);
    if (w.below !== null && price <= w.below) hits.push(['below', w.below]);
    const session = sessionDate(w.symbol, now);
    for (const [dir, target] of hits) {
      const key = `${w.symbol}:${dir}`;
      if (notified[key] === session) continue;
      notified[key] = session;
      count++;
      notify(
        `목표가 도달 — ${w.symbol}`,
        `현재가 ${price.toLocaleString('ko-KR')}이(가) ${dir === 'above' ? '목표 이상' : '목표 이하'}(${target.toLocaleString('ko-KR')})입니다.`,
        `현재가가 ${dir === 'above' ? '목표 이상' : '목표 이하'}입니다.`
      );
    }
  }
  if (count) store.write({ ...state, priceNotified: notified });
  return count;
}

/** 보유 종목의 새 매수 유의사항(토스) — 처음 실행은 기록만. */
export async function checkNewWarnings(): Promise<number> {
  if (!getPlanner().alerts.warnings) return 0;
  const holdings = await listCurrentHoldings();
  const symbols = [...new Set(holdings.filter((h) => h.quantity > 0).map((h) => h.symbol))];
  // 토스 키가 없으면 아무것도 적지 않는다 — 적으면 "첫 실행은 기록만" 표시가 먼저 서서, 나중에 키를 넣을 때 기존 경고를 전부 알린다.
  if (symbols.length === 0 || !isTossConfigured()) return 0;
  const { active, failed, checked } = await getActiveWarningsDetailed(symbols);
  const store = stateStore();
  const state = store.read();
  const names = new Map(holdings.map((h) => [h.symbol, h.name]));
  let count = 0;
  // 조회에 실패한 종목은 이전에 본 경고를 그대로 둔다(실패를 "경고 없음"으로 적으면 다음 확인 때 같은 경고를 다시 알린다)
  const seen: Record<string, string[]> = {};
  for (const s of failed) if (state.warningsSeen[s]) seen[s] = state.warningsSeen[s];
  for (const [symbol, list] of Object.entries(active)) {
    const types = list.map((w) => w.type);
    seen[symbol] = types;
    if (!state.warningsInitialized) continue;
    const before = new Set(state.warningsSeen[symbol] ?? []);
    for (const w of list) {
      if (before.has(w.type)) continue;
      count++;
      // 본문에 금액·수량이 없다 — 금액 가리기 중에도 그대로.
      const body = `${w.label}이(가) 새로 붙었습니다(보유 종목 ${symbol}).`;
      notify(`매수 유의사항 — ${names.get(symbol) ?? symbol}`, body, body);
    }
  }
  // 하나도 못 받았으면(토스가 밀려남 등) 첫 확인으로 치지 않는다 — 쳐 버리면 다음에 원래 붙어 있던 경고를 전부 새것으로 알린다.
  store.write({ ...state, warningsSeen: seen, warningsInitialized: state.warningsInitialized || checked > 0 });
  return count;
}

/** 새 배당 기록 → 알림(최근 7일 지급분만, 많으면 한 번에 묶어서). */
export function notifyDividends(added: DividendRecord[], today = kstToday()): number {
  if (!getPlanner().alerts.dividendReceived) return 0;
  const weekAgo = addDays(today, -7);
  const store = stateStore();
  const state = store.read();
  const seen = { ...(state.dividendNotified ?? {}) };
  const key = (d: DividendRecord) => `${d.broker}|${d.accountId ?? ''}|${d.symbol}|${d.paidDate}`;
  const recent = added.filter((d) => d.paidDate >= weekAgo && d.paidDate <= today && !seen[key(d)]);
  const monthAgo = addDays(today, -30);
  for (const k of Object.keys(seen)) if (seen[k] < monthAgo) delete seen[k];
  for (const d of recent) seen[key(d)] = today;
  store.write({ ...state, dividendNotified: seen });
  if (recent.length === 0) return 0;
  if (recent.length <= 3) {
    for (const d of recent) notify(`배당 입금 — ${d.name || d.symbol}`, `${money(d.amount, d.currency)} (세후, ${d.paidDate})`);
  } else {
    const krw = recent.filter((d) => d.currency !== 'USD').reduce((s, d) => s + d.amount, 0);
    const usd = recent.filter((d) => d.currency === 'USD').reduce((s, d) => s + d.amount, 0);
    notify(`배당 입금 ${recent.length}건`, [krw ? won(krw) : null, usd ? `$${usd.toFixed(2)}` : null].filter(Boolean).join(' · ') + ' (세후)');
  }
  return recent.length;
}

/** 발표된 배당의 마지막 매수일 — 2거래일 전부터 그날까지, 배당마다 한 번. 금액은 넣지 않는다. */
export function notifyRecordDates(items: AnnouncedDividend[], today = kstToday(), krCalendar: BusinessDays = {}): number {
  if (!getPlanner().alerts.dividendRecordDate) return 0;
  const store = stateStore();
  const seen = { ...(store.read().recordDateNotified ?? {}) };
  const key = (d: AnnouncedDividend) => `${d.symbol}|${d.recordDate}`;
  const due = items.filter((d) => !seen[key(d)] && inLastBuyNoticeWindow(d.lastBuyDate, today, d.currency, krCalendar));
  if (due.length === 0) return 0;
  const monthAgo = addDays(today, -30);
  for (const k of Object.keys(seen)) if (seen[k] < monthAgo) delete seen[k];
  for (const d of due) seen[key(d)] = d.recordDate;
  store.update((s) => ({ ...s, recordDateNotified: seen }));
  const when = (d: AnnouncedDividend) => `${d.lastBuyDate.slice(5)}${d.lastBuyCertain ? '' : ' 무렵'}${d.currency === 'USD' ? '(미국 날짜)' : ''}`;
  if (due.length <= 3) {
    for (const d of due) {
      const body = `${when(d)}까지 사야 이번 배당을 받습니다(기준일 ${d.recordDate.slice(5)}${d.perShare === null ? (d.currency === 'USD' ? ', 금액 확인 안 됨' : ', 금액 미정') : ''}).${d.lastBuyCertain ? '' : ' 날짜는 증권사에서 확인하세요.'}`;
      notify(`배당 마지막 매수일 — ${d.name || d.symbol}`, body, body);
    }
  } else {
    const body = `${due.slice(0, 4).map((d) => `${d.name || d.symbol} ${when(d)}`).join(', ')}${due.length > 4 ? ` 외 ${due.length - 4}` : ''}`;
    notify(`배당 마지막 매수일 ${due.length}건`, body, body);
  }
  return due.length;
}

/** 한국 시간 8~22시에만 — 밤중에 울리지 않게. */
export async function checkRecordDates(now = Date.now()): Promise<number> {
  if (!getPlanner().alerts.dividendRecordDate) return 0;
  const hour = kstHour(now);
  if (hour < 8 || hour >= 22) return 0;
  const { items, krCalendar } = await getAnnouncedDividends();
  return notifyRecordDates(items.filter((d) => canStillBuy(d, now)), kstToday(now), krCalendar);
}

/** 새 배당 기록 중 주당 금액을 비교해 볼 것을 적어 둔다 — 최근 7일 지급분만, 처음 동기화한 증권사(예전 기록이 없음)는 뺀다. */
export function queueDividendChanges(added: DividendRecord[], today = kstToday()): number {
  if (!getPlanner().alerts.dividendChange) return 0;
  const addedIds = new Set(added.map((d) => d.id));
  const known = new Set(listDividends().filter((d) => !addedIds.has(d.id)).map((d) => d.broker));
  const store = stateStore();
  const state = store.read();
  const pending = [...(state.dividendChangePending ?? [])];
  // 여러 계좌·증권사에 들어온 같은 배당은 한 번만 — 지급일이 하루 이틀 달라도 같은 배당은 아래 "알린 수준"이 거른다.
  const has = new Set(pending.map((p) => `${p.symbol}|${p.paidDate}`));
  let count = 0;
  for (const d of added) {
    const k = `${d.symbol}|${d.paidDate}`;
    if (!known.has(d.broker) || d.paidDate < addDays(today, -7) || d.paidDate > today || has.has(k)) continue;
    has.add(k);
    pending.push({ symbol: d.symbol, name: d.name, currency: d.currency, paidDate: d.paidDate });
    count++;
  }
  if (count) store.update((s) => ({ ...s, dividendChangePending: pending }));
  return count;
}

const BASIS_TEXT: Record<DividendChange['basis'], string> = { lastYear: '작년 같은 때', previous: '지난번', recent: '최근 분배금' };
const perShareText = (v: number, currency: string) =>
  currency === 'USD' ? `$${v.toFixed(4).replace(/0{1,2}$/, '')}` : `${v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원`;

let changeJob: Promise<number> | null = null;

/** 적어 둔 새 배당의 주당 금액을 비교해 알린다. 조회에 실패했거나 맞는 일정이 아직 없는 것만 남긴다. `fetchRows`는 테스트가 바꾼다. */
export function checkDividendChanges(
  now = Date.now(),
  fetchRows: (symbol: string, currency: 'KRW' | 'USD') => Promise<ScheduleRow[] | null> = getDividendHistoryRows
): Promise<number> {
  changeJob ??= runDividendChanges(now, fetchRows).finally(() => {
    changeJob = null;
  });
  return changeJob;
}

/** 일정에 지급일·금액이 늦게 올라오는 배당을 다시 찾는 간격 — 종목마다 KIS를 부르므로 30분마다 하지 않는다. */
const CHANGE_RETRY_MS = 6 * 3600_000;
/** 조회에 실패했을 때. */
const CHANGE_ERROR_RETRY_MS = 2 * 3600_000;

async function runDividendChanges(
  now: number,
  fetchRows: (symbol: string, currency: 'KRW' | 'USD') => Promise<ScheduleRow[] | null>
): Promise<number> {
  const today = kstToday(now);
  const store = stateStore();
  const pending = store.read().dividendChangePending ?? [];
  if (pending.length === 0) return 0;
  const id = (p: ChangeCandidate) => `${p.symbol}|${p.paidDate}`;
  const done = new Set<string>();
  const later = new Map<string, number>();
  let count = 0;
  for (const p of pending) {
    if (p.paidDate < addDays(today, -7) || !getPlanner().alerts.dividendChange) {
      done.add(id(p));
      continue;
    }
    if (p.retryAt && now < Date.parse(p.retryAt)) continue;
    let rows: ScheduleRow[] | null;
    try {
      rows = await fetchRows(p.symbol, p.currency);
    } catch {
      later.set(id(p), CHANGE_ERROR_RETRY_MS);
      continue;
    }
    const change = rows && findDividendChange(rows, p.paidDate);
    if (change === 'unmatched') {
      later.set(id(p), CHANGE_RETRY_MS);
      continue;
    }
    done.add(id(p));
    if (!change) continue;
    const last = store.read().dividendChangeNotified?.[p.symbol];
    if (last && Math.abs(change.current / last.perShare - 1) < 0.05) continue;
    store.update((s) => {
      const kept = Object.entries(s.dividendChangeNotified ?? {}).filter(([, v]) => v.paidDate >= addDays(today, -400));
      return { ...s, dividendChangeNotified: { ...Object.fromEntries(kept), [p.symbol]: { perShare: change.current, paidDate: p.paidDate } } };
    });
    count++;
    const up = change.rate > 0;
    notify(
      `배당 변화 — ${p.name || p.symbol}`,
      `주당 배당(세전)이 ${BASIS_TEXT[change.basis]}보다 ${Math.round(Math.abs(change.rate) * 100)}% ${up ? '늘었습니다' : '줄었습니다'}(${perShareText(change.base, p.currency)} → ${perShareText(change.current, p.currency)}). 주식 분할이나 특별배당 때문일 수도 있습니다.`,
      `주당 배당이 ${BASIS_TEXT[change.basis]}보다 ${up ? '늘었습니다' : '줄었습니다'}.`
    );
  }
  store.update((s) => ({
    ...s,
    dividendChangePending: (s.dividendChangePending ?? []).filter((p) => !done.has(id(p))).map((p) => {
      const wait = later.get(id(p));
      return wait ? { ...p, retryAt: new Date(now + wait).toISOString() } : p;
    }),
  }));
  return count;
}

/** 내 종목의 새 중요 공시 — 많으면 묶는다. 제목에는 회사 이름만, 금액은 없다. */
export function notifyDisclosures(filings: DartFiling[]): number {
  if (filings.length === 0) return 0;
  if (filings.length <= 3) {
    for (const f of filings) {
      const body = `${f.category}: ${f.reportName}`;
      notify(`공시 — ${f.corpName || f.symbol}`, body, body);
    }
  } else {
    const names = [...new Set(filings.map((f) => f.corpName || f.symbol))];
    const body = `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` 외 ${names.length - 4}곳` : ''} — 대시보드의 "내 종목 공시"에서 볼 수 있습니다.`;
    notify(`공시 ${filings.length}건`, body, body);
  }
  return filings.length;
}

export async function checkDisclosures(now = Date.now()): Promise<number> {
  if (!getPlanner().alerts.disclosures) return 0;
  return notifyDisclosures(await checkDartFilings(now));
}

const BACKGROUND_DIVIDEND_INTERVAL_MS = 4 * 3600_000;
const BACKGROUND_DIVIDEND_RETRY_MS = 30 * 60_000;

/** 한국 시간 9~21시, 마지막 백그라운드 동기화에서 4시간이 지났으면 배당 동기화(새 기록은 위 리스너가 알린다). */
export async function maybeBackgroundDividendSync(now = Date.now()): Promise<boolean> {
  const { dividendReceived, dividendChange } = getPlanner().alerts;
  if (!dividendReceived && !(dividendChange && isKisConfigured())) return false; // 배당 변화는 KIS 일정 없이는 비교하지 못한다
  const hourKst = kstHour(now);
  if (hourKst < 9 || hourKst >= 21) return false;
  const store = stateStore();
  const last = store.read().lastBackgroundDividendSync;
  if (last && now - Date.parse(last) < BACKGROUND_DIVIDEND_INTERVAL_MS) return false;
  // 도는 동안 다시 시작하지 않게 먼저 적는다. 하나도 성공하지 못하면(잠자기에서 막 깨어나 네트워크가 없을 때 등) 4시간을 기다리지 않고
  // 30분 뒤 다시 하도록 당겨 적는다. 일부만 실패하면 그대로 둔다 — 키 하나가 틀렸다고 나머지 증권사의 무거운 조회를 되풀이하지 않게.
  const record = (at: number) => store.update((s) => ({ ...s, lastBackgroundDividendSync: new Date(at).toISOString() }));
  const retrySoon = () => record(now - BACKGROUND_DIVIDEND_INTERVAL_MS + BACKGROUND_DIVIDEND_RETRY_MS);
  record(now);
  try {
    const { results, errors } = await syncAllDividends();
    if (results.length === 0 && errors.length > 0) retrySoon();
  } catch (err) {
    retrySoon();
    throw err;
  }
  return true;
}

// ---- 주간 요약(금요일 18시 이후 한 번) -----------------------------------------------------------------------------------------

const signedWon = (v: number) => `${v >= 0 ? '+' : '-'}${Math.abs(Math.round(v)).toLocaleString('ko-KR')}원`;
const sumBy = <T,>(xs: T[], pick: (x: T) => number) => xs.reduce((s, x) => s + pick(x), 0);

export interface WeeklySummaryInput {
  today: string;
  snapshots: SnapshotRecord[];
  dividends: DividendRecord[];
  upcoming: Array<{ payDate: string | null; grossAmount: number; currency: string }>;
  savingsPlans: SavingsPlan[];
  /** 이번 달 종목별 매수 금액(원화 환산). */
  boughtThisMonthKrw: Record<string, number>;
}

/** 주간 요약 문구(순수 함수) — 이번 주 자산 변화(기록 기준), 받은 배당, 다음 주 배당 예정, 이번 달 적립이 남은 계획. */
export function weeklySummaryText(i: WeeklySummaryInput): string {
  const parts: string[] = [];
  const amounts = (krwSum: number, usdSum: number) => [krwSum ? won(krwSum) : null, usdSum ? `$${usdSum.toFixed(2)}` : null].filter(Boolean).join('·');
  const snaps = [...i.snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
  const latest = snaps[snaps.length - 1];
  const weekAgoDate = addDays(i.today, -7);
  // 비교 기록은 7~14일 전 것만 — 더 오래된 것과의 차이는 이번 주 변화가 아니다.
  const weekAgo = [...snaps].reverse().find((s) => s.date <= weekAgoDate && s.date >= addDays(i.today, -14));
  // 최근 7일 안의 기록이 있어야 "이번 주 변화"다 — 기록은 창이 열려 있을 때만 쌓여, 트레이에만 있던 주에는 같은 옛 기록끼리 비교해 +0원이 됐다.
  if (latest && weekAgo && latest.date > weekAgoDate) {
    parts.push(`자산 ${signedWon(latest.totalMarketValueKrw - weekAgo.totalMarketValueKrw)}(${weekAgo.date.slice(5)}→${latest.date.slice(5)})`);
  }
  const from = addDays(i.today, -6);
  const got = i.dividends.filter((d) => d.paidDate >= from && d.paidDate <= i.today);
  if (got.length) {
    const krwSum = sumBy(got.filter((d) => d.currency !== 'USD'), (d) => d.amount);
    const usdSum = sumBy(got.filter((d) => d.currency === 'USD'), (d) => d.amount);
    parts.push(`배당 ${got.length}건 ${amounts(krwSum, usdSum)}`);
  }
  const until = addDays(i.today, 7);
  const next = i.upcoming.filter((u) => u.payDate !== null && u.payDate > i.today && u.payDate <= until);
  if (next.length) {
    const krwSum = sumBy(next.filter((u) => u.currency !== 'USD'), (u) => u.grossAmount);
    const usdSum = sumBy(next.filter((u) => u.currency === 'USD'), (u) => u.grossAmount);
    parts.push(`다음 주 배당 예정 ${next.length}건 ${amounts(krwSum, usdSum)}(세전)`);
  }
  const month = i.today.slice(0, 7);
  const short = i.savingsPlans.filter((p) => p.startMonth <= month && (i.boughtThisMonthKrw[p.symbol] ?? 0) < p.monthlyKrw * 0.95);
  if (short.length) {
    const names = short.slice(0, 3).map((p) => p.name || p.symbol).join(', ');
    parts.push(`이번 달 적립 남음: ${names}${short.length > 3 ? ` 외 ${short.length - 3}` : ''}`);
  }
  return parts.length ? parts.join(' · ') : '이번 주는 기록된 변화가 없습니다.';
}

/** 금요일(KST) 18시 이후, 그날 아직 안 보냈으면 주간 요약을 보낸다. */
export async function maybeWeeklySummary(now = Date.now()): Promise<boolean> {
  const planner = getPlanner();
  if (!planner.alerts.weeklySummary) return false;
  if (kstWeekday(now) !== 5 || kstHour(now) < 18) return false;
  const today = kstToday(now);
  const store = stateStore();
  if (store.read().lastWeeklySummary === today) return false;
  store.update((s) => ({ ...s, lastWeeklySummary: today }));
  // 월말이면 다음 7일이 다음 달로 넘어간다 — 예상·추정을 한 달 더 받아야 다음 달 초 배당이 빠지지 않는다
  const upcoming = await getUpcomingDividends({ horizonMonths: 1 })
    .then((r) => r.items)
    .catch(() => []);
  const rate = planner.savingsPlans.length ? ((await resolveUsdKrwRate().catch(() => null))?.rate ?? null) : null;
  const thisMonth = today.slice(0, 7);
  const bought: Record<string, number> = {};
  for (const t of listTrades()) {
    if (t.side !== 'BUY' || !t.executedAt.startsWith(thisMonth)) continue;
    const r = t.currency === 'USD' ? rate : 1;
    if (r) bought[t.symbol] = (bought[t.symbol] ?? 0) + t.amount * r;
  }
  notify(
    '이번 주 요약',
    weeklySummaryText({ today, snapshots: listSnapshots(), dividends: listDividends(), upcoming, savingsPlans: planner.savingsPlans, boughtThisMonthKrw: bought })
  );
  return true;
}

let started = false;

/** startServer가 부른다 — Electron 안에서만 OS 알림, 밖이면 콘솔. 목표가 5분, 유의사항·마지막 매수일 2시간, 배당 30분, 공시 10분마다 확인(첫 확인은 2분 뒤). */
export function startAlertSchedule(): void {
  if (started) return;
  started = true;
  const native = electronNotify();
  if (native) notifyImpl = native;
  onDividendsAdded((added) => {
    try {
      notifyDividends(added);
    } catch (e) {
      console.warn(`[alerts] 배당 알림 실패: ${(e as Error).message}`);
    }
    try {
      if (queueDividendChanges(added)) changes();
    } catch (e) {
      console.warn(`[alerts] 배당 변화 알림 실패: ${(e as Error).message}`);
    }
  });
  const safe = (name: string, fn: () => Promise<unknown>) => () =>
    void fn().catch((e) => console.warn(`[alerts] ${name} 확인 실패: ${(e as Error).message}`));
  const prices = safe('목표가', () => checkTargetPrices());
  const warnings = safe('매수 유의사항', () => checkNewWarnings());
  const dividends = safe('배당 동기화', () => maybeBackgroundDividendSync());
  const weekly = safe('주간 요약', () => maybeWeeklySummary());
  const changes = safe('배당 변화', () => checkDividendChanges());
  const recordDates = safe('배당 마지막 매수일', () => checkRecordDates());
  const disclosures = safe('공시', () => checkDisclosures());
  setTimeout(() => {
    changes();
    recordDates();
    disclosures();
    setInterval(changes, 30 * 60_000).unref();
    setInterval(recordDates, 2 * 3600_000).unref();
    setInterval(disclosures, 10 * 60_000).unref();
    prices();
    warnings();
    dividends();
    weekly();
    setInterval(prices, 5 * 60_000).unref();
    setInterval(weekly, 30 * 60_000).unref();
    setInterval(warnings, 2 * 3600_000).unref();
    setInterval(dividends, 30 * 60_000).unref();
  }, 2 * 60_000).unref();
}
