import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { appStore, createMemoryPlatform, setPlatform } from '@mystock/backend/core';
import { GoogleAuthError, GoogleAuthRequiredError } from '../src/platform/googleAuth';
import { currentPcSource } from '../src/sheets/phoneFileImport';
import { applySheetSnapshot, type ApplyOptions, type ApplyResult, type TabSkip } from '../src/sheets/sheetImport';
import { SheetsReadError, type SheetSnapshot } from '../src/sheets/sheetsClient';
import { AUTO_SYNC_MIN_INTERVAL_MS, createSheetsSync, IMPORT_RULES_VERSION, INVALID_ID_MESSAGE, META_INVALID_MESSAGE, SHEETS_STATE_FILE, STORE_WRITE_MESSAGE, UNKNOWN_SHEET, type SheetsPersisted, type SheetsSyncDeps } from '../src/sheets/sheetsSync';
import { isFromPreviousSheet } from '../src/view/sheets';

// 가져오기 시점·상태 — 읽기·반영은 가짜. ID는 가짜 값.

beforeEach(() => setPlatform(createMemoryPlatform()));

const ID = 'FAKE_sheet-id_0123456789abcdefABCDEF';
const OK: ApplyResult = { ok: true, exportedAt: '2026-12-22T06:00:00.000Z', usdKrwRate: 1400, skipped: [] };

function setup(opts: { read?: SheetsSyncDeps['read']; apply?: SheetsSyncDeps['apply'] } = {}) {
  let t = 1_000_000_000_000;
  const calls = { read: [] as boolean[], applied: 0, signedOut: 0 };
  const sync = createSheetsSync({
    read: opts.read ?? ((_id, o) => (calls.read.push(o.interactive), Promise.resolve<SheetSnapshot>({ tabs: {} }))),
    apply: opts.apply ?? (() => OK),
    signOut: () => (calls.signedOut++, Promise.resolve()),
    onApplied: () => calls.applied++,
    now: () => t,
  });
  return { sync, calls, advance: (ms: number) => (t += ms) };
}

test('ID가 없으면 자동 가져오기는 아무것도 안 한다', async () => {
  const { sync, calls } = setup();
  await sync.syncAuto();
  assert.deepEqual(calls.read, []);
});

test('잘못된 주소는 저장하지 않는다', () => {
  const { sync } = setup();
  assert.deepEqual(sync.setSpreadsheet('not a sheet'), { ok: false, error: INVALID_ID_MESSAGE });
  assert.equal(sync.getState().spreadsheetId, null);
});

test('자동 가져오기: 비대화형, 5분에 한 번까지 — 수동은 간격 무시', async () => {
  const { sync, calls, advance } = setup();
  assert.deepEqual(sync.setSpreadsheet(`https://docs.google.com/spreadsheets/d/${ID}/edit`), { ok: true });
  await sync.syncAuto();
  await sync.syncAuto();
  assert.deepEqual(calls.read, [false]);
  await sync.syncNow({ interactive: true });
  assert.deepEqual(calls.read, [false, true]);
  advance(AUTO_SYNC_MIN_INTERVAL_MS - 1);
  await sync.syncAuto();
  assert.equal(calls.read.length, 2);
  advance(1);
  await sync.syncAuto();
  assert.equal(calls.read.length, 3);

  const s = sync.getState();
  assert.equal(s.exportedAt, OK.exportedAt);
  assert.equal(s.usdKrwRate, 1400);
  assert.ok(s.lastImportAt);
  assert.equal(s.error, null);
  assert.equal(calls.applied, 3); // 이 가짜 반영은 늘 반영한다 — 같은 내보내기를 건너뛰는 것은 아래 테스트
});

test('자동 가져오기: 이미 다 반영한 내보내기(같은 시트·같은 Meta 시각)는 다시 쓰지 않는다 — 수동·새 내보내기·건너뛴 탭이 있던 회차·KB 계좌가 바뀐 뒤엔 반영', async () => {
  let exportedAt = OK.exportedAt;
  let skipped: TabSkip[] = [];
  let kb: string | null = null;
  const seen: Array<ApplyOptions | undefined> = [];
  let t = 1_000_000_000_000;
  let applied = 0;
  const sync = createSheetsSync({
    read: () => Promise.resolve<SheetSnapshot>({ tabs: {} }),
    // 진짜 applySheetSnapshot과 같은 규칙: unchangedIf가 Meta 시각과 같으면 쓰지 않는다
    apply: (_snap, _id, opts) => {
      seen.push(opts);
      return opts?.unchangedIf === exportedAt ? { ...OK, exportedAt, unchanged: true } : { ...OK, exportedAt, skipped };
    },
    kbAccountId: () => Promise.resolve(kb),
    signOut: () => Promise.resolve(),
    onApplied: () => applied++,
    now: () => t,
  });
  const auto = async () => {
    t += AUTO_SYNC_MIN_INTERVAL_MS;
    await sync.syncAuto();
  };
  sync.setSpreadsheet(ID);

  await auto(); // 처음 — 반영
  assert.equal(applied, 1);
  assert.equal(seen[0]?.unchangedIf, null);
  const firstImportAt = sync.getState().lastImportAt;

  await auto(); // 같은 내보내기 — 쓰지 않고 화면도 다시 읽히지 않는다. 확인한 시각만 갱신
  assert.equal(applied, 1);
  assert.equal(seen[1]?.unchangedIf, exportedAt);
  assert.notEqual(sync.getState().lastImportAt, firstImportAt);
  assert.equal(sync.getState().error, null);

  await sync.syncNow({ interactive: false }); // 사용자가 누르면 늘 반영
  assert.equal(applied, 2);
  assert.equal(seen[2]?.unchangedIf, null);

  exportedAt = '2026-12-23T06:00:00.000Z'; // PC가 새로 내보냄
  await auto();
  assert.equal(applied, 3);
  assert.equal(sync.getState().exportedAt, exportedAt);

  skipped = [{ tab: 'dividends', reason: 'rows', rows: [2] }]; // 건너뛴 탭이 있던 회차 뒤엔 같은 시각이어도 다시 반영(탭이 고쳐졌을 수 있다)
  await sync.syncNow({ interactive: false });
  assert.equal(applied, 4);
  await auto();
  assert.equal(applied, 5);
  assert.equal(seen[5]?.unchangedIf, null);
  skipped = [];
  await auto();
  assert.equal(applied, 6);
  await auto();
  assert.equal(applied, 6);

  kb = '12345678901'; // 이 기기에 KB 키를 넣었다 — 계좌번호 표기를 맞추러 다시 반영
  await auto();
  assert.equal(applied, 7);
  assert.equal(seen.at(-1)?.kbAccountId, '12345678901');
  await auto();
  assert.equal(applied, 7);

  sync.setSpreadsheet('OTHER_sheet-id_0123456789abcdefABCDEF'); // 다른 시트 — 시각이 우연히 같아도 반영
  await auto();
  assert.equal(applied, 8);

  // 반영 규칙이 바뀐 앱으로 업데이트(저장된 표시가 옛 규칙 버전) — PC가 새로 내보내지 않았어도 한 번 다시 반영
  await auto();
  assert.equal(applied, 8);
  const file = appStore<SheetsPersisted>(SHEETS_STATE_FILE, {} as SheetsPersisted);
  assert.ok(file.read().appliedKey?.startsWith(`${IMPORT_RULES_VERSION}|`));
  file.update((p) => ({ ...p, appliedKey: p.appliedKey!.replace(/^\d+\|/, `${IMPORT_RULES_VERSION - 1}|`) }));
  await auto();
  assert.equal(applied, 9);
  await auto();
  assert.equal(applied, 9);
});

test('Meta가 맞지 않으면 오류 문구, 마지막 가져오기 시각은 그대로', async () => {
  const { sync, calls } = setup({ apply: () => ({ ok: false, reason: 'meta' }) });
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: false });
  assert.equal(sync.getState().error, META_INVALID_MESSAGE);
  assert.equal(sync.getState().lastImportAt, null);
  assert.equal(calls.applied, 0);
});

test('권한 창이 필요하면 "다시 연결" 상태(창을 띄우지 않음)', async () => {
  for (const err of [new GoogleAuthRequiredError(), new SheetsReadError('auth', 401)]) {
    const { sync } = setup({ read: () => Promise.reject(err) });
    sync.setSpreadsheet(ID);
    await sync.syncAuto();
    assert.equal(sync.getState().needsReconnect, true);
    assert.equal(sync.getState().busy, false);
  }
});

test('모르는 오류의 문구는 보이지 않는다', async () => {
  const { sync } = setup({ read: () => Promise.reject(new Error('secret-ish detail')) });
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: false });
  assert.equal(sync.getState().error, '시트를 읽지 못했습니다.');
});

test('연결 해제: ID를 지우고 토큰을 버린다 — 가져온 결과 기록은 남는다', async () => {
  const { sync, calls } = setup();
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: false });
  await sync.disconnect();
  const s = sync.getState();
  assert.equal(s.spreadsheetId, null);
  assert.equal(calls.signedOut, 1);
  assert.equal(s.exportedAt, OK.exportedAt);
});

test('읽는 사이 해제하면 결과를 반영하지 않는다', async () => {
  let release!: () => void;
  const { sync, calls } = setup({ read: () => new Promise<SheetSnapshot>((r) => (release = () => r({ tabs: {} }))) });
  sync.setSpreadsheet(ID);
  const p = sync.syncNow({ interactive: false });
  assert.equal(sync.getState().busy, true);
  await sync.disconnect();
  release();
  await p;
  assert.equal(calls.applied, 0);
});

test('조용한 읽기 중에 사용자가 누르면 끝난 뒤 대화형으로 한 번 더 — 같은 종류면 합친다', async () => {
  const pending: Array<() => void> = [];
  const reads: boolean[] = [];
  const { sync } = setup({
    read: (_id, o) => {
      reads.push(o.interactive);
      return new Promise<SheetSnapshot>((r) => pending.push(() => r({ tabs: {} })));
    },
  });
  sync.setSpreadsheet(ID);
  const quiet = sync.syncAuto();
  const quiet2 = sync.syncNow({ interactive: false });
  const loud = sync.syncNow({ interactive: true });
  assert.deepEqual(reads, [false]);
  pending.shift()!();
  await quiet;
  await quiet2;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(reads, [false, true]);
  pending.shift()!();
  await loud;
  assert.equal(sync.getState().busy, false);
});

test('반영 중 저장소 쓰기가 실패하면 저장소 오류 문구', async () => {
  const { sync } = setup({
    apply: () => {
      throw new Error('disk');
    },
  });
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: false });
  assert.equal(sync.getState().error, STORE_WRITE_MESSAGE);
});

test('반영할 때 지금 연결된 시트 ID를 함께 넘긴다(sheetFallback.json에 적힌다)', async () => {
  const ids: (string | undefined)[] = [];
  const { sync } = setup({ apply: (_snap, id) => (ids.push(id), OK) });
  assert.deepEqual(sync.setSpreadsheet('fake-sheet-id-0123456789'), { ok: true });
  await sync.syncNow({ interactive: true });
  assert.deepEqual(ids, ['fake-sheet-id-0123456789']);
});

test('요청 도중 연결 해제(SIGNED_OUT)는 아무것도 알리지 않는다', async () => {
  const { sync } = setup({ read: () => Promise.reject(new GoogleAuthError('x', 'SIGNED_OUT')) });
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: true });
  assert.equal(sync.getState().error, null);
  assert.equal(sync.getState().needsReconnect, false);
});

test('자동 가져오기: 읽지 못해 비운 저장소가 생기면 같은 내보내기여도 다시 반영해 채운다 — 채운 뒤엔 다시 건너뛴다', async () => {
  let recovered = 0;
  let applied = 0;
  let t = 1_000_000_000_000;
  const seen: Array<string | null | undefined> = [];
  const sync = createSheetsSync({
    read: () => Promise.resolve<SheetSnapshot>({ tabs: {} }),
    apply: (_snap, _id, opts) => {
      seen.push(opts?.unchangedIf);
      return opts?.unchangedIf === OK.exportedAt ? { ...OK, unchanged: true } : OK;
    },
    recoveredCount: () => recovered,
    signOut: () => Promise.resolve(),
    onApplied: () => applied++,
    now: () => t,
  });
  const auto = async () => {
    t += AUTO_SYNC_MIN_INTERVAL_MS;
    await sync.syncAuto();
  };
  sync.setSpreadsheet(ID);
  await auto();
  await auto();
  assert.equal(applied, 1); // 두 번째는 같은 내보내기 — 건너뜀

  recovered = 1; // 예: dividends.json을 읽지 못해 격리하고 비웠다
  await auto();
  assert.equal(applied, 2);
  assert.equal(seen.at(-1), null);
  await auto(); // 채웠으니 다시 건너뛴다(같은 실행에서 recovered()는 줄지 않는다)
  assert.equal(applied, 2);

  recovered = 2; // 다른 파일이 또 비워졌다
  await auto();
  assert.equal(applied, 3);
});

test('forgetApplied: 다른 길(파일)이 저장소를 바꾼 뒤에는 같은 내보내기여도 자동 가져오기가 다시 반영한다', async () => {
  const opts: Array<string | null | undefined> = [];
  const { sync, calls, advance } = setup({ apply: (_snap, _id, o) => (opts.push(o?.unchangedIf), OK) });
  sync.setSpreadsheet(ID);
  await sync.syncNow({ interactive: true });
  advance(AUTO_SYNC_MIN_INTERVAL_MS);
  await sync.syncAuto();
  assert.equal(opts[1], OK.exportedAt, '같은 내보내기 — 건너뛸 수 있다고 알린다');
  sync.forgetApplied();
  advance(AUTO_SYNC_MIN_INTERVAL_MS);
  await sync.syncAuto();
  assert.equal(opts[2], null, '표시를 지웠으니 다시 반영한다');
  assert.ok(calls.applied >= 2);
});

const OTHER = 'OTHER_sheet-id_0123456789abcdefABCDEF';

test('시트를 바꾸면 이전 시트의 시각·환율은 이전 시트의 것으로 남고, 새 시트를 반영해야 새 시트의 것이 된다', async () => {
  let fail = false;
  const { sync } = setup({ read: () => (fail ? Promise.reject(new SheetsReadError('forbidden', 403)) : Promise.resolve<SheetSnapshot>({ tabs: {} })) });
  sync.setSpreadsheet(ID);
  assert.equal(isFromPreviousSheet(sync.getState()), false, '가져온 적이 없으면 이전 시트도 없다');
  await sync.syncNow({ interactive: true });
  assert.equal(isFromPreviousSheet(sync.getState()), false);

  fail = true;
  for (const viaDisconnect of [false, true]) {
    if (viaDisconnect) await sync.disconnect();
    sync.setSpreadsheet(OTHER);
    await sync.syncNow({ interactive: true });
    const s = sync.getState();
    assert.equal(s.importedFrom, ID);
    assert.equal(isFromPreviousSheet(s), true);
    // 환율은 이미 가져온 데이터(이전 시트)의 것 — 새 시트의 것이라고 하지 않는다
    assert.deepEqual(currentPcSource(s, null), { spreadsheetId: ID, exportedAt: OK.exportedAt, usdKrwRate: 1400 });
  }

  fail = false;
  await sync.syncNow({ interactive: true });
  assert.equal(sync.getState().importedFrom, OTHER);
  assert.equal(isFromPreviousSheet(sync.getState()), false);
  assert.equal(currentPcSource(sync.getState(), null).spreadsheetId, OTHER);
});

test('출처를 적지 않던 옛 상태 파일: 연결된 시트의 것으로 보고, 이미 해제한 뒤 다른 시트를 연결하면 모르는 이전 시트로', () => {
  const file = appStore<SheetsPersisted>(SHEETS_STATE_FILE, {} as SheetsPersisted);
  const old = { lastImportAt: '2026-12-22T06:10:00.000Z', exportedAt: OK.exportedAt, usdKrwRate: 1400, skipped: [] };
  file.write({ ...old, spreadsheetId: ID });
  const { sync } = setup();
  assert.equal(isFromPreviousSheet(sync.getState()), false);
  sync.setSpreadsheet(OTHER);
  assert.equal(sync.getState().importedFrom, ID);

  file.write({ ...old, spreadsheetId: null });
  const second = setup().sync;
  second.setSpreadsheet(OTHER);
  assert.equal(second.getState().importedFrom, UNKNOWN_SHEET);
  assert.equal(isFromPreviousSheet(second.getState()), true);
});

test('옛 PC 앱의 내보내기에 수량 0 보유가 있어도 다 반영한 것으로 친다 — 5분마다 다시 반영하지 않는다', async () => {
  const header = ['broker', 'accountId', 'symbol', 'quantity', 'averagePurchasePrice', 'lastPrice', 'purchaseAmount', 'marketValue', 'profitLossAmount', 'profitLossRate', 'commission', 'tax', 'currency', 'market', 'memo'];
  const row = (symbol: string, q: string) => ['kis', '12345678-01', symbol, q, '0', '0', '0', '0', '0', '0', '', '', 'KRW', 'KR', ''];
  const tabs = {
    meta: [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', OK.exportedAt]],
    holdings: [header, row('000001', '10'), row('000002', '0')],
    trades: [['broker', 'accountId', 'symbol', 'name', 'side', 'quantity', 'price', 'amount', 'currency', 'executedAt', 'commission', 'tax', 'id']],
    dividends: [['broker', 'accountId', 'symbol', 'currency', 'amount', 'paidDate', 'memo', 'tax']],
    accountLabels: [['broker', 'accountId', 'label', 'accountNumber']],
    snapshots: [['date', 'totalMarketValueKrw', 'totalPurchaseAmountKrw', 'totalProfitLossKrw']],
    fxMonthly: [['month', 'usdKrwRate']],
  };
  const { sync, calls, advance } = setup({ read: () => Promise.resolve<SheetSnapshot>({ tabs }), apply: applySheetSnapshot });
  sync.setSpreadsheet(ID);
  await sync.syncAuto();
  assert.deepEqual(sync.getState().skipped, []);
  advance(AUTO_SYNC_MIN_INTERVAL_MS);
  await sync.syncAuto();
  assert.equal(calls.applied, 1);
});
