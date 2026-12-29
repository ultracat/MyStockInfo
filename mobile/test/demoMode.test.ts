import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { isPlatformConfigured, platform, setPlatform } from '@mystock/backend/core';
import { api, type Transport } from '@frontend/api';
import { loadAllHoldings, resetAllHoldingsCache } from '@frontend/allHoldings';
import type { BrokerId } from '@frontend/types';
import { boot, bootStores, realWiring, type BootDeps } from '../src/boot';
import { bootOrDemo, demoBlockedFetchCalls, demoBoot, demoDeps } from '../src/demo/demoBoot';
import { DEMO_LIVE_BROKERS, demoSnapshot, demoUpcoming } from '../src/demo/demoData';
import { createDemoSession, isDemoRun } from '../src/demo/demoSession';
import { createDemoTransport, DEMO_READ_ONLY_MESSAGE } from '../src/demo/demoTransport';
import type { FileBackend } from '../src/platform/fileStore';
import type { SecureStorage } from '../src/platform/secureCredentials';
import { readPcTrades } from '../src/sheets/pcTrades';
import { readSheetWatchlist } from '../src/sheets/sheetImport';
import { setSheetReadOverride, sheetsSync } from '../src/sheets/useSheetsSync';
import { fetchKeyInfo } from '../src/useKeyedBrokers';
import { mergeQuotes, watchCard } from '../src/view/watchlist';

// "예시 데이터로 둘러보기" — 실제 boot()와 같은 순서로 예시를 시작해 화면이 부르는 요청을 그대로 보낸다.
// 고정하는 것: 화면이 쓰는 요청이 모두 답을 받는다 · 네트워크(증권사 HTTP·전역 fetch)를 부르지 않는다 · 기기 저장소(파일·보안 저장소)를 건드리지 않는다 ·
// 끝낸 뒤 실제 시작에 예시의 흔적이 없다. 키·계좌는 가짜 값.

const KIS = { appKey: 'FAKE-APP-KEY', appSecret: 'FAKE-SECRET', accountNumber: '12345678', productCode: '01' };
const REAL_HOLDING = { broker: 'samsung', accountId: '123-45-678901', symbol: '005930', quantity: 3 };

const previous = isPlatformConfigured() ? platform() : null;
const realFetch = globalThis.fetch;
let globalFetches = 0;
globalThis.fetch = (async () => {
  globalFetches += 1;
  throw new TypeError('no network in tests');
}) as typeof fetch;

after(() => {
  globalThis.fetch = realFetch;
  setSheetReadOverride(null);
  if (previous) setPlatform(previous);
});
beforeEach(() => resetAllHoldingsCache());

/** 기기 저장소를 흉내 낸 가짜 — 부른 횟수(읽기 포함)와 내용을 본다. */
function device(fileSeed: Record<string, string>, secureSeed: Record<string, string>) {
  const files = new Map(Object.entries(fileSeed));
  const secure = new Map(Object.entries(secureSeed));
  const calls = { file: 0, secure: 0, fetch: 0 };
  const fileBackend: FileBackend = {
    list: async () => (calls.file++, [...files.keys()]),
    read: async (name) => (calls.file++, files.get(name) ?? null),
    write: async (name, data) => void (calls.file++, files.set(name, data)),
    rename: async (from, to) => {
      calls.file++;
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    clear: async () => void (calls.file++, files.clear()),
  };
  const secureStorage: SecureStorage = {
    get: async (k) => (calls.secure++, secure.get(k) ?? null),
    set: async (k, v) => void (calls.secure++, secure.set(k, v)),
    remove: async (k) => void (calls.secure++, secure.delete(k)),
    keys: async () => (calls.secure++, [...secure.keys()]),
  };
  const deps: BootDeps = {
    files: fileBackend,
    secureStorage,
    brokerFetch: async () => {
      calls.fetch++;
      throw new TypeError('offline');
    },
  };
  return { deps, files, secure, calls };
}

const year = new Date().getFullYear();

/** 테스트에는 Capacitor App 플러그인이 없다 — pause 리스너만 뺀 실제 연결. */
const wiring = { ...realWiring, onPause: async () => {} };
const startDemo = () => demoBoot(demoDeps(), wiring);

test('예시 모드: 화면이 부르는 요청이 모두 채워진 답을 받는다 — 네트워크 호출 없이', async () => {
  const fetchesBefore = demoBlockedFetchCalls();
  await startDemo();

  // 첫 탭·바깥 층(App.tsx, useKeyedBrokers) — 토스·한국투자증권은 키 있는 증권사로, CSV 전용은 보유가 있어 보인다
  const status = await api.getCredentialStatus();
  for (const b of DEMO_LIVE_BROKERS) assert.equal(status[b], true, b);
  const keyInfo = await fetchKeyInfo();
  assert.deepEqual([...keyInfo.keyed].sort(), ['kb', 'kis', 'samsung', 'toss']);
  assert.equal(keyInfo.kbKey, false);

  // 대시보드·보유 — 화면과 같은 공용 로더로(계좌 목록 → 계좌별 보유 → 환율)
  const all = await loadAllHoldings();
  assert.deepEqual(all.failedBrokers, []);
  assert.deepEqual(all.fallbackBrokers, {}); // "PC 기준" 표시 없이 실시간처럼
  const brokers = new Set(all.lines.map((l) => l.broker));
  assert.deepEqual([...brokers].sort(), ['kb', 'kis', 'samsung', 'toss']);
  assert.equal(all.lines.length, 12);

  for (const b of DEMO_LIVE_BROKERS) {
    const accounts = await api.listAccounts(b);
    assert.equal(accounts.length, 1, b);
    assert.deepEqual(await api.listAccounts(b, { includePaper: true }), accounts);
    const overview = await api.getPortfolio(b, accounts[0].id);
    assert.ok(overview.positions.length >= 3, b);
    assert.ok(overview.totalMarketValueKrw > 0);
    assert.ok((overview.totalMarketValueUsd ?? 0) > 0, `${b} 달러 종목`);
    // "오늘 손익(전일 대비)"이 채워지게 실시간 보유에는 전일 종가가 있다
    assert.ok(overview.positions.every((p) => typeof p.previousClose === 'number' && p.previousClose > 0), `${b} 전일 종가`);
    assert.deepEqual(await api.getPortfolio(b, accounts[0].id, { forceRefresh: true }), overview);
  }
  for (const b of ['kb', 'samsung'] as BrokerId[]) assert.ok((await api.listHoldingsStore({ broker: b })).length > 0, b);

  const fx = await api.getUsdKrwRate();
  assert.ok(fx.rate !== null && fx.rate > 1000);
  assert.deepEqual(await api.getFxRate(), { usdKrwRate: null });
  const months = [`${year}-03`, `${year - 1}-12`];
  const avg = await api.getMonthlyAvgUsdKrwRates(months);
  for (const m of months) assert.ok((avg[m]?.rate ?? 0) > 1000, m);

  // 배당 — 받은 배당(올해·지난해, 오늘 뒤 날짜 없음), 다가오는 배당
  const dividends = await api.listDividends();
  assert.ok(dividends.some((d) => d.paidDate.startsWith(`${year}-`)));
  assert.ok(dividends.some((d) => d.paidDate.startsWith(`${year - 1}-`)));
  assert.ok(dividends.some((d) => d.currency === 'USD'));
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  assert.deepEqual(dividends.filter((d) => d.paidDate > ymd), []);
  // 토스 배당은 실시간 보유와 같은 내부 계좌 id에 붙는다("배당 포함 수익"에서 빠지지 않게)
  const tossAccount = (await api.listAccounts('toss'))[0].id;
  assert.ok(dividends.some((d) => d.broker === 'toss' && d.accountId === tossAccount));
  const upcoming = await api.getUpcomingDividends(false, 12);
  assert.equal(upcoming.available, true);
  assert.ok(upcoming.items.length > 0);
  assert.ok(upcoming.items.every((i) => i.payDate !== null && i.payDate > ymd));
  assert.equal((await api.getUpcomingDividends(true, 12)).available, true);

  // 대시보드의 나머지 — 순자산 흐름, 계좌 별칭, 매매 기록, 장 상태·월말 종가(빈 값이어도 오류가 아니어야 한다)
  assert.ok((await api.listPortfolioSnapshots()).length > 300);
  assert.equal((await api.listAccountLabels()).length, 4);
  assert.ok((await api.listTradesStore()).length > 0);
  assert.deepEqual(await api.getMarketStatus(), { kr: null, us: null });
  await api.getMonthlyClosePrices(['069500', 'AAPL'], 12);
  await api.getIndexMonthly(13);
  // 설정 화면이 쓰는 읽기(예시에선 그리지 않지만 오류는 아니어야 한다)
  await api.getCredentialFields();
  assert.deepEqual(await api.getCredentialInfo(), {});

  // 시작·재개 자동 시트 읽기 — 연결된 시트가 없어 아무것도 하지 않는다
  await sheetsSync().syncAuto();
  assert.equal(sheetsSync().getState().spreadsheetId, null);
  assert.equal(sheetsSync().getState().error, null);

  assert.equal(demoBlockedFetchCalls(), fetchesBefore, '증권사 HTTP를 불렀다');
  assert.equal(globalFetches, 0, '전역 fetch를 불렀다');
});

test('예시 모드: 쓰기는 모두 거부된다(키 저장 포함) — 뒤에서 부르는 순자산 자동 저장만 조용히 넘어간다', async () => {
  await startDemo();
  const rejectsReadOnly = (p: Promise<unknown>) => assert.rejects(p, (err: Error) => err.message === DEMO_READ_ONLY_MESSAGE);

  const before = { dividends: await api.listDividends(), holdings: await api.listHoldingsStore(), status: await api.getCredentialStatus() };
  await rejectsReadOnly(api.setCredential('kis', KIS));
  await rejectsReadOnly(api.clearCredential('toss'));
  await rejectsReadOnly(api.addDividend({ broker: 'kb', accountId: '234-56-789012', symbol: '069500', name: 'KODEX 200', currency: 'KRW', amount: 1, paidDate: `${year}-01-02`, memo: null, tax: null }));
  await rejectsReadOnly(api.deleteDividend(before.dividends[0].id));
  await rejectsReadOnly(api.setFxRate(1500));
  await rejectsReadOnly(api.reconnectBroker('toss'));
  await rejectsReadOnly(api.syncDividends());
  await api.capturePortfolioSnapshot({ date: `${year}-01-02`, totalMarketValueKrw: 1, totalPurchaseAmountKrw: 1, totalProfitLossKrw: 0 });

  assert.deepEqual(await api.listDividends(), before.dividends);
  assert.deepEqual(await api.listHoldingsStore(), before.holdings);
  assert.deepEqual(await api.getCredentialStatus(), before.status);
  assert.deepEqual(await api.getFxRate(), { usdKrwRate: null });
  assert.equal((await api.listPortfolioSnapshots()).some((s) => s.totalMarketValueKrw === 1), false);
  assert.equal(globalFetches, 0);
});

test('예시 전송: 읽기가 아닌 요청은 안쪽(코어 라우트)에 닿지 않는다', async () => {
  const seen: string[] = [];
  const inner: Transport = async (method, path) => {
    seen.push(`${method} ${path}`);
    return { status: 200, json: path === '/accounts' ? [{ id: 'toss', displayName: '토스증권', configured: false }] : {} };
  };
  const demo = createDemoTransport(inner);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    assert.deepEqual(await demo(method, '/settings/credentials/kis', { appKey: 'x' }), { status: 403, json: { error: DEMO_READ_ONLY_MESSAGE } });
  }
  assert.deepEqual(await demo('POST', '/portfolio-snapshots', {}), { status: 204, json: undefined });
  assert.deepEqual(seen, []);
  // 증권사 조회는 가짜 값으로 여기서 답한다(안쪽에 닿지 않음), 없는 계좌는 404
  assert.equal((await demo('GET', '/accounts/toss?paper=true', undefined)).status, 200);
  assert.equal((await demo('GET', '/holdings/kis/123-45-678901?refresh=true', undefined)).status, 200);
  assert.equal((await demo('GET', '/holdings/toss/999', undefined)).status, 404);
  assert.deepEqual(seen, []);
  // 그 밖의 읽기와 예시 증권사가 아닌 조회는 안쪽으로
  assert.deepEqual((await demo('GET', '/accounts', undefined)).json, [{ id: 'toss', displayName: '토스증권', configured: true }]);
  await demo('GET', '/dividends', undefined);
  await demo('GET', '/accounts/nh', undefined);
  assert.deepEqual(seen, ['GET /accounts', 'GET /dividends', 'GET /accounts/nh']);
});

test('예시를 켜고 끄는 동안 기기 저장소(파일·보안 저장소)는 한 번도 불리지 않고, 끝낸 뒤 실제 시작에 예시의 흔적이 없다', async () => {
  const dev = device({ 'holdings.json': JSON.stringify([REAL_HOLDING]) }, { 'cred:kis': JSON.stringify(KIS) });
  const filesBefore = JSON.stringify([...dev.files]);
  const secureBefore = JSON.stringify([...dev.secure]);

  // 예시 실행(표시가 켜진 채 시작) — 실제 시작 함수는 불리지 않는다
  const flags = new Map<string, string>();
  const storage = { getItem: (k: string) => flags.get(k) ?? null, setItem: (k: string, v: string) => void flags.set(k, v), removeItem: (k: string) => void flags.delete(k) };
  let reloads = 0;
  const session = createDemoSession({ session: () => storage, local: () => storage, reload: () => void reloads++ });
  session.enter();
  let realBoots = 0;
  const realBoot = async () => {
    realBoots++;
    await boot(dev.deps, wiring);
  };
  await bootOrDemo(session, realBoot, startDemo);
  assert.equal(realBoots, 0);
  assert.equal(isDemoRun(), true);
  // 끝내기를 눌러 표시가 지워져도, 다시 불러오기 전까지 화면이 보는 값은 그대로다(전송도 아직 예시 전송)
  session.clear();
  assert.equal(isDemoRun(), true);
  session.enter();

  assert.ok((await api.listDividends()).length > 0);
  await loadAllHoldings();
  await assert.rejects(api.setCredential('kis', KIS));
  await assert.rejects(api.syncKbHoldings());
  await api.capturePortfolioSnapshot({ date: `${year}-01-02`, totalMarketValueKrw: 1, totalPurchaseAmountKrw: 1, totalProfitLossKrw: 0 });
  await bootStores()!.flush();

  assert.deepEqual(dev.calls, { file: 0, secure: 0, fetch: 0 });
  assert.equal(JSON.stringify([...dev.files]), filesBefore);
  assert.equal(JSON.stringify([...dev.secure]), secureBefore);

  // 끝내기 → 다시 불러와 실제 시작
  session.exit();
  assert.equal(reloads, 3);
  resetAllHoldingsCache();
  await bootOrDemo(session, realBoot, startDemo);
  assert.equal(realBoots, 1);
  assert.equal(isDemoRun(), false);
  await bootStores()!.flush();

  assert.deepEqual(await api.listHoldingsStore(), [REAL_HOLDING]);
  assert.deepEqual(await api.listDividends(), []);
  assert.deepEqual(await api.listPortfolioSnapshots(), []);
  assert.deepEqual(await api.listAccountLabels(), []);
  const status = await api.getCredentialStatus();
  assert.equal(status.kis, true);
  assert.equal(status.toss, false);
  assert.equal(sheetsSync().getState().spreadsheetId, null);
  // 기기에 남은 것: 원래 있던 것뿐(예시 파일·키 없음)
  assert.equal(JSON.stringify([...dev.files]), filesBefore);
  assert.equal(JSON.stringify([...dev.secure]), secureBefore);
  assert.deepEqual([...flags.keys()], ['mystock.onboardingSeen']);
  assert.equal(globalFetches, 0);
});

test('예시 시작이 실패하면 표시를 지우고 실제로 시작한다(예시 때문에 앱이 막히지 않는다)', async () => {
  const flags = new Map<string, string>([['mystock.demo', '1']]);
  const storage = { getItem: (k: string) => flags.get(k) ?? null, setItem: (k: string, v: string) => void flags.set(k, v), removeItem: (k: string) => void flags.delete(k) };
  const session = createDemoSession({ session: () => storage, local: () => storage, reload: () => {} });
  const order: string[] = [];
  const original = console.error;
  console.error = () => {};
  try {
    await bootOrDemo(
      session,
      async () => void order.push('real'),
      async () => {
        order.push('demo');
        throw new Error('seed failed');
      },
    );
  } finally {
    console.error = original;
  }
  assert.deepEqual(order, ['demo', 'real']);
  assert.equal(session.isDemo(), false);
  assert.equal(isDemoRun(), false);
});

test('예시가 아니면 실제 시작만 부른다', async () => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const session = createDemoSession({ session: () => storage, local: () => storage, reload: () => {} });
  const order: string[] = [];
  await bootOrDemo(session, async () => void order.push('real'), async () => void order.push('demo'));
  assert.deepEqual(order, ['real']);
  assert.equal(isDemoRun(), false);
});

test('예시 데이터: 계좌번호는 가짜 꼴이고 시트 스냅숏이 실제 가져오기 규칙을 통과한다', async () => {
  const snap = demoSnapshot(new Date(2026, 5, 15, 12));
  const accounts = new Set(snap.tabs.holdings!.slice(1).map((r) => r[1]));
  for (const a of accounts) assert.match(a, /^\d{3}-\d{2}-\d{6}$/);
  // 실제 가져오기 경로로 넣었을 때 건너뛴 탭이 없다(demoBoot가 같은 함수를 쓴다)
  await startDemo();
  assert.equal(bootStores()!.recovered().length, 0);
});

/** 스냅숏의 받은 배당 지급일 목록. */
function paidDates(now: Date): string[] {
  const rows = demoSnapshot(now).tabs.dividends!;
  const col = rows[0].indexOf('paidDate');
  return rows.slice(1).map((r) => r[col]);
}

for (const [label, now, minThisYear] of [
  ['1월 1일', new Date(2027, 0, 1, 9), 1],
  ['1월 15일', new Date(2027, 0, 15, 9), 2],
  ['2월 10일', new Date(2027, 1, 10, 9), 4],
] as const) {
  test(`예시 데이터: 연초(${label})에 열어도 배당 화면이 비지 않는다 — 올해 기록이 있고 지난해는 달마다 채워져 있다`, () => {
    const dates = paidDates(now);
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.deepEqual(dates.filter((d) => d > today), [], '오늘 뒤 날짜');
    assert.ok(dates.filter((d) => d.startsWith('2027-')).length >= minThisYear, `올해 ${dates.filter((d) => d.startsWith('2027-')).length}건`);
    const lastYear = dates.filter((d) => d.startsWith('2026-'));
    assert.ok(lastYear.length >= 25, `지난해 ${lastYear.length}건`);
    for (let m = 1; m <= 12; m++) assert.ok(lastYear.some((d) => d.startsWith(`2026-${String(m).padStart(2, '0')}-`)), `지난해 ${m}월`);
    // 다가오는 배당도 채워져 있다(대시보드·배당 탭의 나머지 절반)
    assert.ok(demoUpcoming(now).length >= 5);
  });
}

test('예시 데이터: 한 해의 어느 날에 열어도 올해 받은 배당이 한 건 이상이다', () => {
  for (let day = 0; day < 366; day++) {
    const now = new Date(2027, 0, 1 + day, 9);
    assert.ok(paidDates(now).some((d) => d.startsWith(`${now.getFullYear()}-`)), now.toDateString());
  }
});

test('예시 모드: 매매내역은 여러 달의 매수·매도가, 관심종목은 지어낸 현재가와 목표가가 있다', async () => {
  const fetchesBefore = demoBlockedFetchCalls();
  await startDemo();
  const { trades, exportedAt, dropped } = readPcTrades();
  assert.ok(exportedAt);
  assert.equal(dropped, 0);
  assert.ok(new Set(trades.map((t) => t.executedAt.slice(0, 7))).size >= 12);
  assert.ok(trades.some((t) => t.side === 'SELL') && trades.some((t) => t.currency === 'USD'));
  assert.ok(new Set(trades.map((t) => t.broker)).size >= 3);

  assert.ok((await api.listWatchlistEntries()).every((e) => e.lastPrice === undefined));
  const { entries: watch } = await api.listWatchlistQuotes();
  assert.ok(watch.length >= 3 && watch.every((e) => e.lastPrice !== null && e.changeRate !== null));
  const targets = new Map(readSheetWatchlist()!.targets.map((t) => [t.symbol, t]));
  const cards = mergeQuotes(watch, [], new Date().toISOString()).map((e) => watchCard(e, targets.get(e.symbol)));
  assert.ok(cards.some((c) => c.reached) && cards.some((c) => c.targetText && !c.reached) && cards.some((c) => !c.targetText));
  assert.equal(demoBlockedFetchCalls(), fetchesBefore);
});
