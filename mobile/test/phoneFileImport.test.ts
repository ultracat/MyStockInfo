import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_LABELS_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  PHONE_HOLDINGS_SHEET_HEADER,
  SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  createMemoryPlatform,
  listAccountLabels,
  listDividends,
  listHoldings,
  listSnapshots,
  replaceAllDividends,
  replaceAllHoldings,
  sealPhoneFile,
  setPlatform,
  type PhoneFileContent,
  type SheetTab,
} from '@mystock/backend/core';
import { formatLocalDateTime } from '@frontend/format';
import { createFallbackProviders } from '../src/sheets/fallbackProvider';
import { createSheetMonthlyAvgRoute } from '../src/sheets/fxMonthlyRoute';
import {
  currentPcSource,
  isPcSourceValid,
  FILE_SOURCE_ID,
  importPhoneFile,
  META_INVALID_FILE_MESSAGE,
  phoneFileSizeOk,
  readPhoneFileState,
  type PhoneFilePersisted,
} from '../src/sheets/phoneFileImport';
import { applySheetSnapshot, readSheetFallback, readSheetFxMonthly } from '../src/sheets/sheetImport';
import { STORE_WRITE_MESSAGE } from '../src/sheets/sheetsSync';
import { phoneFileBasisText, phoneFileSupersededText } from '../src/view/phoneFile';
import { phoneFileAccept } from '../src/view/platform';

// 파일에서 가져오기 — PC가 만든 파일(실제 암호화)을 풀어 시트 가져오기와 같은 함수로 반영한다. 계좌·금액·종목은 가짜 값.

beforeEach(() => setPlatform(createMemoryPlatform()));

const PASS = 'fake-passphrase-1';
const EXPORTED_AT = '2026-12-24T03:05:00.000Z';
// 테스트가 느려지지 않게 받는 쪽 하한 값으로 만든다(형식·범위 검사는 backend/test/phoneFile.test.ts).
const seal = (content: PhoneFileContent, pass = PASS) => sealPhoneFile(content, pass, { iterations: 310_000 });

function tab(header: string[], rows: Array<Record<string, string>>): string[][] {
  return [header, ...rows.map((r) => header.map((h) => r[h] ?? ''))];
}

const holding = (broker: string, accountId: string, symbol: string, name: string) => ({
  broker,
  accountId,
  symbol,
  name,
  quantity: '2',
  averagePurchasePrice: '100',
  lastPrice: '150',
  purchaseAmount: '200',
  marketValue: '300',
  currency: 'KRW',
  market: 'KR',
});

function content(over: Partial<Record<SheetTab, string[][]>> = {}): PhoneFileContent {
  return {
    tabs: {
      meta: [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', EXPORTED_AT], ['usdKrwRate', '1400.5'], ['appVersion', '9.9.9']],
      holdings: tab(PHONE_HOLDINGS_SHEET_HEADER, [holding('kb', '123-45-678901', '000001', '가짜전자'), holding('toss', '111-22-333333', '000002', '가짜화학')]),
      trades: tab(TRADES_SHEET_HEADER, []),
      dividends: tab(DIVIDENDS_SHEET_HEADER, [{ broker: 'toss', accountId: '111-22-333333', symbol: '000002', currency: 'KRW', amount: '50', paidDate: '2026-03-02', tax: '7' }]),
      accountLabels: tab(ACCOUNT_LABELS_SHEET_HEADER, [{ broker: 'toss', accountId: '1', label: '토스 가짜', accountNumber: '111-22-333333' }]),
      snapshots: tab(SNAPSHOTS_SHEET_HEADER, [{ date: '2026-12-01', totalMarketValueKrw: '1000', totalPurchaseAmountKrw: '800', totalProfitLossKrw: '200' }]),
      fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, [{ month: '2026-03', usdKrwRate: '1450.25' }]),
      ...over,
    },
  };
}

function seedLocal() {
  replaceAllHoldings([{ broker: 'kb', accountId: 'OLD', symbol: '000009', name: '옛 종목', quantity: 1, averagePurchasePrice: 1 }], () => false);
  replaceAllDividends([{ broker: 'kb', symbol: '000009', name: '옛 종목', currency: 'KRW', amount: 1, paidDate: '2025-01-01' }]);
}

function deps() {
  const calls = { applied: 0 };
  return { calls, deps: { apply: applySheetSnapshot, onApplied: () => calls.applied++, now: () => Date.parse('2026-12-24T04:00:00.000Z') } };
}

const localSummary = () => ({
  holdings: listHoldings().map((h) => `${h.broker}:${h.accountId}:${h.symbol}`),
  dividends: listDividends().map((d) => `${d.broker}:${d.symbol}:${d.amount}`),
  labels: listAccountLabels().length,
  snapshots: listSnapshots().length,
  fallback: readSheetFallback(),
  fx: readSheetFxMonthly(),
  state: readPhoneFileState(),
});

test('맞는 암호: 시트 가져오기와 같은 규칙으로 반영하고(종목명·토스 계좌 되돌리기·PC 기준 대체), 파일 기준 시각을 남긴다', async () => {
  seedLocal();
  const { calls, deps: d } = deps();
  const r = await importPhoneFile(await seal(content()), PASS, d);
  assert.deepEqual(r, { ok: true, exportedAt: EXPORTED_AT, skipped: [] });
  assert.equal(calls.applied, 1);

  // CSV 전용 증권사 보유는 통째 교체, 이름은 파일 Holdings의 name
  const kb = listHoldings({ broker: 'kb' });
  assert.deepEqual(kb.map((h) => `${h.accountId}:${h.symbol}:${h.name}`), ['123-45-678901:000001:가짜전자']);
  // 배당: 통째 교체, 토스 표시 번호 → accountSeq, 이름은 보유 탭에서
  const divs = listDividends();
  assert.equal(divs.length, 1);
  assert.equal(divs[0].accountId, '1');
  assert.equal(divs[0].name, '가짜화학');
  // API 증권사 보유 → "PC 기준" 대체 저장소(출처 = 파일)
  const fb = readSheetFallback();
  assert.equal(fb?.spreadsheetId, FILE_SOURCE_ID);
  assert.deepEqual(fb?.holdings.map((h) => `${h.broker}:${h.accountId}`), ['toss:111-22-333333']);
  assert.equal(readSheetFxMonthly()?.spreadsheetId, FILE_SOURCE_ID);

  assert.deepEqual(readPhoneFileState(), { importedAt: '2026-12-24T04:00:00.000Z', exportedAt: EXPORTED_AT, usdKrwRate: 1400.5, skipped: [] });
});

test('틀린 암호: 분명한 문구, 아무것도 바뀌지 않는다', async () => {
  seedLocal();
  const before = localSummary();
  const { calls, deps: d } = deps();
  const r = await importPhoneFile(await seal(content()), 'wrong-passphrase', d);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /암호가 맞지 않거나 파일이 손상/);
  assert.match((r as { error: string }).error, /아무것도 바꾸지 않았습니다/);
  assert.equal(calls.applied, 0);
  assert.deepEqual(localSummary(), before);
});

test('바뀐 파일·우리 파일이 아닌 것·모르는 버전: 아무것도 바뀌지 않는다', async () => {
  seedLocal();
  const before = localSummary();
  const { calls, deps: d } = deps();
  const file = await seal(content());
  const envelope = JSON.parse(file) as { data: string; v: number; iter: number };
  const tampered = JSON.stringify({ ...envelope, data: `${envelope.data[0] === 'A' ? 'B' : 'A'}${envelope.data.slice(1)}` });
  for (const [text, pattern] of [
    [tampered, /암호가 맞지 않거나 파일이 손상/],
    ['broker,accountId,symbol\nkb,1,000001\n', /휴대폰용 파일이 아닙니다/],
    ['', /휴대폰용 파일이 아닙니다/],
    [JSON.stringify({ ...envelope, v: 2 }), /업데이트/],
    [JSON.stringify({ ...envelope, iter: 1000 }), /허용 범위/],
  ] as Array<[string, RegExp]>) {
    const r = await importPhoneFile(text, PASS, d);
    assert.equal(r.ok, false);
    assert.match((r as { error: string }).error, pattern);
  }
  assert.equal(calls.applied, 0);
  assert.deepEqual(localSummary(), before);
});

test('풀렸지만 Meta가 맞지 않으면(내보낸 시각 없음) 아무것도 바꾸지 않는다', async () => {
  seedLocal();
  const before = localSummary();
  const { calls, deps: d } = deps();
  const r = await importPhoneFile(await seal(content({ meta: [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', '']] })), PASS, d);
  assert.deepEqual(r, { ok: false, error: META_INVALID_FILE_MESSAGE });
  assert.equal(calls.applied, 0);
  assert.deepEqual(localSummary(), before);
});

test('틀린 행이 있는 탭만 건너뛰고(시트와 같은 규칙) 상태에 남긴다', async () => {
  seedLocal();
  const bad = tab(DIVIDENDS_SHEET_HEADER, [{ broker: 'toss', accountId: '111-22-333333', symbol: '000002', currency: 'KRW', amount: 'abc', paidDate: '2026-03-02' }]);
  const r = await importPhoneFile(await seal(content({ dividends: bad })), PASS, deps().deps);
  assert.equal(r.ok, true);
  assert.deepEqual(readPhoneFileState()?.skipped, [{ tab: 'dividends', reason: 'rows', rows: [1] }]);
  assert.deepEqual(listDividends().map((d) => d.symbol), ['000009']); // 배당은 이전 그대로
  assert.equal(listHoldings({ broker: 'kb' })[0].symbol, '000001'); // 나머지는 반영
});

test('오류 문구에 내부 오류 내용을 싣지 않는다 — 저장 실패·알 수 없는 오류', async () => {
  const text = await seal(content());
  const thrown = await importPhoneFile(text, PASS, {
    apply: () => {
      throw new Error('secret detail 123-45-678901');
    },
    onApplied: () => assert.fail('반영 안 됨'),
  });
  assert.deepEqual(thrown, { ok: false, error: STORE_WRITE_MESSAGE });
  const unknown = await importPhoneFile(text, PASS, {
    open: () => Promise.reject(new Error('secret detail 123-45-678901')),
    apply: applySheetSnapshot,
    onApplied: () => assert.fail('반영 안 됨'),
  });
  assert.equal(unknown.ok, false);
  assert.doesNotMatch((unknown as { error: string }).error, /secret|123-45/);
});

test('상태 파일을 못 써도 화면 갱신·시트 표시 지우기(onApplied)는 한다 — 저장소는 이미 바뀌었다', async () => {
  const base = createMemoryPlatform();
  setPlatform({
    ...base,
    store: ((name: string, ...rest: unknown[]) => {
      const s = (base.store as (...a: unknown[]) => { write: (v: unknown) => void })(name, ...rest);
      if (name !== 'phoneFile.json') return s;
      return Object.assign(Object.create(s), {
        write: () => {
          throw new Error('disk full');
        },
      });
    }) as typeof base.store,
  });
  const { calls, deps: d } = deps();
  const r = await importPhoneFile(await seal(content()), PASS, d);
  assert.deepEqual(r, { ok: false, error: STORE_WRITE_MESSAGE });
  assert.equal(calls.applied, 1);
  assert.equal(listHoldings({ broker: 'kb' })[0].symbol, '000001');
});

test('자동 시트 가져오기는 더 새 파일 값을 더 옛 시트 내보내기로 덮지 않는다 — 수동은 반영, 더 새 시트는 반영', async () => {
  const { createSheetsSync } = await import('../src/sheets/sheetsSync');
  let t = Date.parse('2026-12-24T04:00:00.000Z');
  const d = { ...deps().deps, now: () => t };
  const sheetMeta = (at: string) => [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', at], ['usdKrwRate', '1300']];
  const sheetTabs = (at: string) => ({
    tabs: { ...content().tabs, meta: sheetMeta(at), holdings: tab(PHONE_HOLDINGS_SHEET_HEADER, [holding('kb', '123-45-678901', '000007', '시트가짜')]) },
  });
  let sheetAt = '2026-12-24T00:00:00.000Z'; // 파일(03:05)보다 옛 내보내기
  let applied = 0;
  const sync = createSheetsSync({
    read: () => Promise.resolve(sheetTabs(sheetAt)),
    apply: applySheetSnapshot,
    fileImport: readPhoneFileState,
    signOut: () => Promise.resolve(),
    onApplied: () => applied++,
    now: () => t,
  });
  sync.setSpreadsheet('FAKE_sheet-id_0123456789abcdefABCDEF');
  assert.equal((await importPhoneFile(await seal(content()), PASS, d)).ok, true);
  const kbSymbol = () => listHoldings({ broker: 'kb' })[0].symbol;

  t += 10 * 60_000;
  await sync.syncAuto();
  assert.equal(kbSymbol(), '000001', '파일 값 그대로');
  assert.equal(applied, 0);
  assert.equal(sync.getState().lastImportAt, null, '가져온 것으로 치지 않는다');
  assert.equal(sync.getState().error, null);
  assert.equal(currentPcSource(sync.getState(), readPhoneFileState()).spreadsheetId, FILE_SOURCE_ID);

  // 더 새 시트 내보내기는 자동으로도 반영한다
  sheetAt = '2026-12-24T03:30:00.000Z';
  t += 10 * 60_000;
  await sync.syncAuto();
  assert.equal(kbSymbol(), '000007');
  assert.equal(applied, 1);

  // 다시 파일을 가져온 뒤 — 사용자가 누른 [지금 가져오기]는 옛 시트여도 반영한다
  assert.equal((await importPhoneFile(await seal(content()), PASS, d)).ok, true);
  assert.equal(kbSymbol(), '000001');
  sheetAt = '2026-12-24T00:00:00.000Z';
  t += 60_000;
  await sync.syncNow({ interactive: true });
  assert.equal(kbSymbol(), '000007');
  // 그 뒤 자동 가져오기 — 지금 출처가 시트라 파일과 견주지 않는다(같은 내보내기라 그대로)
  t += 10 * 60_000;
  await sync.syncAuto();
  assert.equal(kbSymbol(), '000007');
  assert.ok(sync.getState().lastImportAt);
});

test('가져온 파일의 PC 행·환율·월평균이 "PC 기준" 공급자에 쓰인다(시트 연결 없이)', async () => {
  await importPhoneFile(await seal(content()), PASS, deps().deps);
  const noSheet = { spreadsheetId: null, lastImportAt: null, exportedAt: null, usdKrwRate: null };
  const source = () => currentPcSource(noSheet, readPhoneFileState());
  const p = createFallbackProviders({ readFallback: readSheetFallback, readState: source, isValidSource: (id) => isPcSourceValid(id, noSheet, readPhoneFileState()), readLabels: listAccountLabels });
  const toss = p.holdings('toss', 'no-key');
  assert.equal(toss?.exportedAt, EXPORTED_AT);
  assert.deepEqual(toss?.rows.map((r) => r.accountId), ['1']); // 별칭으로 내부 계좌 id(시트와 같은 규칙)
  assert.deepEqual(p.usdKrwRate(), { rate: 1400.5, exportedAt: EXPORTED_AT });

  const route = createSheetMonthlyAvgRoute({ read: readSheetFxMonthly, isValidSource: (id) => isPcSourceValid(id, noSheet, readPhoneFileState()) });
  const res = await route.handler({ method: 'GET', path: route.path, params: {}, query: { months: '2026-03,2026-04' }, body: undefined } as never);
  assert.deepEqual(res.json, { '2026-03': { rate: 1450.25, sampleCount: 0 }, '2026-04': null });
});

test('KB 계좌번호 표기를 이 기기 키에 맞춘다(시트 가져오기와 같은 옵션)', async () => {
  const d = deps().deps;
  const r = await importPhoneFile(await seal(content()), PASS, { ...d, kbAccountId: () => Promise.resolve('12345678901') });
  assert.equal(r.ok, true);
  assert.deepEqual(listHoldings({ broker: 'kb' }).map((h) => h.accountId), ['12345678901']);
});

test('currentPcSource: 시트와 파일 중 나중에 반영한 쪽', () => {
  const file: PhoneFilePersisted = { importedAt: '2026-12-24T04:00:00.000Z', exportedAt: EXPORTED_AT, usdKrwRate: 1400.5, skipped: [] };
  const sheet = (lastImportAt: string | null, spreadsheetId: string | null = 'fake-sheet-id-0123456789') => ({
    spreadsheetId,
    lastImportAt,
    exportedAt: lastImportAt,
    usdKrwRate: 1300,
  });
  const none = { spreadsheetId: null, exportedAt: null, usdKrwRate: null };
  assert.deepEqual(currentPcSource(sheet(null, null), null), none);
  assert.equal(currentPcSource(sheet(null, null), file).spreadsheetId, FILE_SOURCE_ID);
  assert.equal(currentPcSource(sheet('2026-12-23T00:00:00.000Z'), null).spreadsheetId, 'fake-sheet-id-0123456789');
  // 시트를 연결만 하고 아직 못 가져옴(권한 만료 등) → 파일
  assert.equal(currentPcSource(sheet(null), file).spreadsheetId, FILE_SOURCE_ID);
  // 파일이 더 나중 → 파일, 시트가 더 나중 → 시트
  assert.deepEqual(currentPcSource(sheet('2026-12-24T03:00:00.000Z'), file), { spreadsheetId: FILE_SOURCE_ID, exportedAt: EXPORTED_AT, usdKrwRate: 1400.5 });
  assert.equal(currentPcSource(sheet('2026-12-24T05:00:00.000Z'), file).spreadsheetId, 'fake-sheet-id-0123456789');
  // 파일보다 나중에 시트를 가져온 뒤 연결을 해제 — 저장소는 시트 값이라 옛 파일로 돌아가지 않는다(출처 없음)
  assert.deepEqual(currentPcSource(sheet('2026-12-24T05:00:00.000Z', null), file), none);
  // 파일이 나중이면 해제한 시트와 상관없이 파일
  assert.equal(currentPcSource(sheet('2026-12-24T03:00:00.000Z', null), file).spreadsheetId, FILE_SOURCE_ID);
});

test('화면 문구: "파일 기준 YYYY-MM-DD HH:mm", 시트가 나중이면 안내', () => {
  assert.equal(phoneFileBasisText(EXPORTED_AT), `파일 기준 ${formatLocalDateTime(EXPORTED_AT)}`);
  assert.match(phoneFileBasisText(EXPORTED_AT), /^파일 기준 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(phoneFileBasisText('nope'), '파일 기준 · 시각 모름');
  const file = { importedAt: '2026-12-24T04:00:00.000Z' };
  assert.equal(phoneFileSupersededText(null, { spreadsheetId: 'x', lastImportAt: '2026-12-25T00:00:00.000Z' }), null);
  assert.match(phoneFileSupersededText(file, { spreadsheetId: null, lastImportAt: '2026-12-25T00:00:00.000Z' }) ?? '', /시트 기준/);
  assert.equal(phoneFileSupersededText(file, { spreadsheetId: 'x', lastImportAt: '2026-12-24T03:00:00.000Z' }), null);
  assert.match(phoneFileSupersededText(file, { spreadsheetId: 'x', lastImportAt: '2026-12-25T00:00:00.000Z' }) ?? '', /시트 기준/);
});

test('파일 크기·파일 입력칸 형식', () => {
  assert.equal(phoneFileSizeOk(0), false);
  assert.equal(phoneFileSizeOk(1024), true);
  assert.equal(phoneFileSizeOk(16 * 1024 * 1024), true);
  assert.equal(phoneFileSizeOk(16 * 1024 * 1024 + 1), false);
  // iOS: 이미지·동영상 형식이 없어야 카메라 메뉴가 나오지 않는다. Android: 걸러내지 않는다.
  assert.doesNotMatch(phoneFileAccept('ios') ?? '', /image|video|\*\/\*/);
  assert.ok(phoneFileAccept('ios'));
  assert.equal(phoneFileAccept('android'), undefined);
});

// ---- 출처가 바뀐 회차에 보유·월평균 환율 탭을 건너뛰었을 때 — "이 탭은 이전 데이터를 그대로 둡니다"가 PC 기준 값에도 맞아야 한다
const SHEET_A = 'FAKE_sheet-id_A_0123456789';
const SHEET_B = 'FAKE_sheet-id_B_0123456789';
const SHEET_AT = '2026-12-24T05:00:00.000Z';
const BAD_HOLDINGS = tab(PHONE_HOLDINGS_SHEET_HEADER, [{ ...holding('toss', '111-22-333333', '000002', '가짜화학'), quantity: 'abc' }]);
const metaAt = (at: string) => [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', at], ['usdKrwRate', '1300']];
type SheetState = { spreadsheetId: string | null; lastImportAt: string | null; exportedAt: string | null; usdKrwRate: number | null };
const NO_SHEET: SheetState = { spreadsheetId: null, lastImportAt: null, exportedAt: null, usdKrwRate: null };

/** boot.ts처럼 엮은 공급자·월평균 라우트 — 시트 상태는 부를 때마다 본다. */
function pcReaders(sheet: () => SheetState) {
  const isValidSource = (id: string | undefined) => isPcSourceValid(id, sheet(), readPhoneFileState());
  const p = createFallbackProviders({ readFallback: readSheetFallback, readState: () => currentPcSource(sheet(), readPhoneFileState()), isValidSource, readLabels: listAccountLabels });
  const route = createSheetMonthlyAvgRoute({ read: readSheetFxMonthly, isValidSource });
  return {
    toss: () => p.holdings('toss', 'no-key')?.exportedAt ?? null,
    rate: () => p.usdKrwRate(),
    monthly: async () => {
      const res = await route.handler({ params: {}, query: { months: '2026-03' }, body: undefined });
      return (res.json as Record<string, { rate: number } | null>)['2026-03']?.rate ?? null;
    },
  };
}

test('파일 → 시트로 출처가 바뀐 회차에 보유·월평균 탭을 건너뛰면 파일의 PC 값이 남는다 — 시트를 해제해도(파일 값이므로)', async () => {
  let sheet = NO_SHEET;
  const pc = pcReaders(() => sheet);
  await importPhoneFile(await seal(content()), PASS, deps().deps);
  const r = applySheetSnapshot({ tabs: content({ meta: metaAt(SHEET_AT), holdings: BAD_HOLDINGS, fxMonthly: undefined }).tabs }, SHEET_A);
  assert.ok(r.ok && r.skipped.map((s) => s.tab).sort().join() === 'fxMonthly,holdings');
  sheet = { spreadsheetId: SHEET_A, lastImportAt: '2026-12-24T05:01:00.000Z', exportedAt: SHEET_AT, usdKrwRate: 1300 };
  assert.equal(pc.toss(), EXPORTED_AT, '값의 시각은 그 값을 내보낸 시각(파일) 그대로');
  assert.equal(await pc.monthly(), 1450.25);
  assert.deepEqual(pc.rate(), { rate: 1300, exportedAt: SHEET_AT }, '환율은 Meta 값이라 지금 출처의 것');
  sheet = { ...sheet, spreadsheetId: null };
  assert.equal(pc.toss(), EXPORTED_AT);
  // 다음 가져오기에서 보유 탭이 온전하면 시트 값으로
  sheet = { ...sheet, spreadsheetId: SHEET_A };
  applySheetSnapshot({ tabs: content({ meta: metaAt(SHEET_AT) }).tabs }, SHEET_A);
  assert.equal(pc.toss(), SHEET_AT);
});

test('시트 → 파일로 바뀐 회차에 건너뛰면 시트 값이 남되, 그 시트를 해제하거나 다른 시트로 바꾸면 쓰지 않는다', async () => {
  let sheet: SheetState = { spreadsheetId: SHEET_A, lastImportAt: '2026-12-24T03:00:00.000Z', exportedAt: '2026-12-24T02:00:00.000Z', usdKrwRate: 1300 };
  const pc = pcReaders(() => sheet);
  applySheetSnapshot({ tabs: content({ meta: metaAt('2026-12-24T02:00:00.000Z') }).tabs }, SHEET_A);
  const r = await importPhoneFile(await seal(content({ holdings: BAD_HOLDINGS, fxMonthly: undefined })), PASS, deps().deps);
  assert.ok(r.ok && r.skipped.length === 2);
  assert.equal(pc.toss(), '2026-12-24T02:00:00.000Z');
  assert.equal(await pc.monthly(), 1450.25);
  for (const spreadsheetId of [null, SHEET_B]) {
    sheet = { ...sheet, spreadsheetId };
    assert.equal(pc.toss(), null);
    assert.equal(await pc.monthly(), null);
  }
});

test('isPcSourceValid: 연결된 시트 자신, 또는 가져온 파일이 있을 때의 파일 — 출처를 모르는 옛 값은 아니다', () => {
  const file: PhoneFilePersisted = { importedAt: '2026-12-24T04:00:00.000Z', exportedAt: EXPORTED_AT, usdKrwRate: null, skipped: [] };
  assert.equal(isPcSourceValid(SHEET_A, { spreadsheetId: SHEET_A }, null), true);
  assert.equal(isPcSourceValid(SHEET_A, { spreadsheetId: SHEET_B }, file), false);
  assert.equal(isPcSourceValid(SHEET_A, { spreadsheetId: null }, file), false);
  assert.equal(isPcSourceValid(FILE_SOURCE_ID, { spreadsheetId: SHEET_A }, file), true);
  assert.equal(isPcSourceValid(FILE_SOURCE_ID, { spreadsheetId: SHEET_A }, null), false);
  assert.equal(isPcSourceValid(undefined, { spreadsheetId: null }, file), false);
});
