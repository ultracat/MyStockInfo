import { createHash } from 'node:crypto';
import { redactText } from '@ultracat/korea-broker-api/util';
import { JsonStore, onJsonStoreWrite } from '../jsonStore';
import { getDataDir } from '../paths';
import { runNonInteractive } from './oauth';
import { SHEET_SCHEMA_VERSION, type SheetTab } from './sheetSchemas';
import { exportAllIfChanged } from './sheetsSync';
import * as store from './store';
import { AUTO_EXPORT_STATE_FILE } from './store';

// PC → Google Sheets 자동 내보내기(폰이 그 시트를 읽는다). 쓰는 곳은 휴대폰용 시트("MyStock (휴대폰용)")뿐 —
// 사용자가 직접 고치고 화면별로 가져오는 기본 "MyStock" 시트는 읽지도 쓰지도 않는다(sheetsSync.ts).
// 데이터 저장 파일이 바뀌면 30초 뒤 전체 내보내기를 한 번 한다.
// - 트리거는 저장소 쓰기 한 곳(jsonStore.ts의 onJsonStoreWrite) — 라우트·동기화마다 따로 걸지 않는다.
// - 내용이 지난 성공 때와 같으면 Sheets를 부르지 않는다(실시간 조회 write-through가 같은 값을 계속 다시 쓴다).
// - 사용자가 모르는 사이 브라우저가 뜨면 안 된다 — runNonInteractive: 재로그인이 필요하면 lastError만 남긴다.
// - 앱 종료는 막지 않는다. 대기 중이던 것은 상태 파일의 `dirty`를 보고 다음 실행에서 내보낸다.

/** 내보내는 내용을 바꾸는 저장 파일 — db 모듈의 파일 이름과 같아야 한다. */
const WATCHED_FILES = new Set([
  'holdings.json',
  'trades.json',
  'dividends.json',
  'accountLabels.json',
  'account-tax-types.json',
  'portfolio-snapshots.json',
  'watchlist.json',
  'planner.json', // 관심종목 목표가 — 다른 계획만 바뀌면 내용이 같아 내보내지 않는다
  // 'holdings-fetched.json'(값이 그대로인 조회의 시각, db/holdingsStore.ts)은 넣지 않는다 — 시각만 바뀌었다고 다시 내보내지 않는다.
  // 키를 지운 증권사의 보유 행은 휴대폰용에서 빠진다(sheetsSync.ts phoneHoldings) — 지운 것만으로도 다시 내보내게.
  'credentials.json',
]);

const DEBOUNCE_MS = 30_000;
const RETRY_MS = 5 * 60_000;

interface AutoExportState {
  /** 이 PC에서 사용자가 켰는가 — 기본 꺼짐(일부 데이터만 있는 PC가 시트를 덮지 않게). */
  enabled: boolean;
  /** 마지막으로 **성공한** 내보내기 내용의 해시 — 내보내기를 시작하면 지운다(중간에 실패한 시트를 "같다"고 건너뛰지 않게). */
  hash: string | null;
  /** 그 내보내기를 쓴 휴대폰용 시트 ID. */
  spreadsheetId: string | null;
  /** 아직 반영하지 못한 쓰기가 있다. */
  dirty: boolean;
  lastAt: string | null;
  lastError: string | null;
}

const EMPTY: AutoExportState = { enabled: false, hash: null, spreadsheetId: null, dirty: false, lastAt: null, lastError: null };

function stateStore() {
  return new JsonStore<AutoExportState>(AUTO_EXPORT_STATE_FILE, getDataDir(), EMPTY, { onCorrupt: 'reset' });
}

function patchState(patch: Partial<AutoExportState>): void {
  stateStore().update((s) => ({ ...s, ...patch }));
}

let timer: NodeJS.Timeout | null = null;
let retryTimer: NodeJS.Timeout | null = null;
/** 계정이 바뀔 때마다 늘어난다 — 도는 중이던 내보내기가 옛 계정의 결과를 저장하지 않게. */
let accountGeneration = 0;
let running: Promise<void> = Promise.resolve();
let unsubscribe: (() => void) | null = null;
/** 시작할 때 "휴대폰용 시트가 아직 없나" 확인 — 테스트가 기다릴 수 있게 둔다. */
let startupCheck: Promise<void> = Promise.resolve();

/** 30초 뒤 한 번 — 이미 예약돼 있으면 그대로 둔다(쓰기가 계속 와도 미뤄지지 않게). 꺼져 있으면 아무것도 안 하고,
 *  연결 여부는 실행할 때 본다. */
export function scheduleAutoExport(): void {
  const state = stateStore().read();
  if (!state.enabled) return;
  if (!state.dirty) patchState({ dirty: true });
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    enqueue(false);
  }, DEBOUNCE_MS);
  timer.unref?.();
}

function enqueue(isRetry: boolean): void {
  running = running
    .then(() => runOnce(isRetry))
    .catch((err) => {
      console.warn('[auto-export] 실패:', redactText(err instanceof Error ? err.message : String(err)));
    });
}

/** 실패 뒤 5분 뒤 한 번 — 다시 시도가 또 실패하면 다음 쓰기를 기다린다. */
function scheduleRetry(): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    enqueue(true);
  }, RETRY_MS);
  retryTimer.unref?.();
}

function cancelRetry(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

store.onAccountChanged((connected) => {
  accountGeneration++;
  cancelRetry();
  const { hash, lastError } = stateStore().read();
  // 오류는 이전 연결의 것이다 — 남겨 두면 다시 연결해도 "다시 연결해 주세요"가 그대로 보인다(2027-01-01 사용자 제보).
  if (hash !== null || lastError !== null) patchState({ hash: null, lastError: null });
  // 위에서 재시도를 취소했으니, 다시 연결했으면 다음 데이터 쓰기를 기다리지 않고 한 번 예약한다.
  if (connected) scheduleAutoExport();
});

/** 실제 앱 실행에서만 부른다(index.ts의 startServer — 테스트의 createApp에는 걸리지 않는다). */
export function startAutoExport(): void {
  if (unsubscribe) return;
  unsubscribe = onJsonStoreWrite((fileName) => {
    if (WATCHED_FILES.has(fileName)) scheduleAutoExport();
  });
  if (stateStore().read().dirty) {
    scheduleAutoExport();
    return;
  }
  // 켜져 있는데 휴대폰용 시트가 아직 없다(이 기능 이전 버전에서 켜 둔 경우 등) — 데이터 쓰기를 기다리지 않고 한 번 내보내 시트를 만든다.
  if (stateStore().read().enabled) {
    startupCheck = store
      .getState()
      .then((account) => {
        if (account.refreshToken && !account.mobileSpreadsheetId && unsubscribe) scheduleAutoExport();
      })
      .catch(() => {});
  }
}

export function stopAutoExport(): void {
  unsubscribe?.();
  unsubscribe = null;
  if (timer) clearTimeout(timer);
  timer = null;
  cancelRetry();
}

/** 켜면 곧바로 한 번 예약한다(지난번과 내용이 같아도 — 그 사이 시트가 바뀌었을 수 있다). 끄면 대기 중인 것을 취소한다. */
export function setAutoExportEnabled(enabled: boolean): void {
  if (enabled) {
    patchState({ enabled: true, hash: null, lastError: null });
    scheduleAutoExport();
  } else {
    patchState({ enabled: false, dirty: false, lastError: null });
    if (timer) clearTimeout(timer);
    timer = null;
    cancelRetry();
  }
}

export function getAutoExportStatus(): { enabled: boolean; lastAt: string | null; lastError: string | null; pending: boolean } {
  const { enabled, lastAt, lastError } = stateStore().read();
  return { enabled, lastAt, lastError, pending: timer !== null };
}

/** 테스트용 — 이미 시작한 내보내기가 끝날 때까지 기다린다. */
export async function _startupCheckForTest(): Promise<void> {
  await startupCheck;
}

export function _flushForTest(): Promise<void> {
  return running;
}

const isConnected = async (): Promise<boolean> => {
  const account = await store.getState().catch(() => null);
  return Boolean(account?.refreshToken);
};

/** 데이터 탭과 스키마 버전만 — Meta의 환율은 계속 흔들린다. 행 순서는 계좌를 조회한 순서에 따라 바뀌므로 정렬해서 본다. */
function contentHash(payload: Record<SheetTab, string[][]>): string {
  const tabs = dataTabs(payload).map(([tab, [header, ...rows]]) => [tab, header, rows.map((r) => JSON.stringify(r)).sort()]);
  return createHash('sha256').update(JSON.stringify([SHEET_SCHEMA_VERSION, tabs])).digest('hex');
}

function dataTabs(payload: Record<SheetTab, string[][]>): [string, string[][]][] {
  return Object.entries(payload).filter(([tab]) => tab !== 'meta');
}

async function runOnce(isRetry: boolean): Promise<void> {
  const generation = accountGeneration;
  if (!stateStore().read().enabled) return;
  // 연결 안 됨(해제·클라이언트 변경 포함) — 조용히 건너뛴다. dirty는 남아 연결한 뒤 다음 실행·쓰기에서 내보낸다.
  if (!(await isConnected())) return;
  let hash = '';
  try {
    const result = await runNonInteractive(() =>
      exportAllIfChanged(async (payload, { tossMapComplete }) => {
        // 잠금을 기다리는 사이 껐을 수 있다.
        if (!stateStore().read().enabled) return false;
        // 계좌번호 대신 accountSeq가 시트에 나가면 폰에서 다른 계좌로 보인다.
        if (!tossMapComplete) throw new Error('토스 계좌 목록을 못 받아 이번 자동 내보내기를 건너뜀');
        // 데이터가 하나도 없으면 쓰지 않는다 — 새로 설치한 PC를 연결하자마자 시트를 비워 버리지 않게.
        // 관심종목만 있는 PC도 같다 — 보유·매매·배당이 든 시트를 빈 탭으로 덮는다.
        if (dataTabs(payload).every(([tab, rows]) => tab === 'watchlist' || rows.length <= 1)) return false;
        hash = contentHash(payload);
        const saved = stateStore().read();
        const { mobileSpreadsheetId } = await store.getState();
        if (saved.hash === hash && saved.spreadsheetId === mobileSpreadsheetId) return false;
        patchState({ hash: null });
        return true;
      })
    );
    // 도는 사이 쓰기가 있었으면 타이머가 새로 걸려 있다 — 그땐 dirty를 남긴다.
    const dirty = timer !== null;
    cancelRetry();
    if (result) {
      const sameAccount = generation === accountGeneration;
      patchState({ hash: sameAccount ? hash : null, spreadsheetId: result.spreadsheetId, dirty, lastAt: result.exportedAt, lastError: null });
    } else {
      patchState({ dirty, lastError: null });
    }
  } catch (err) {
    if (!(await isConnected())) return; // 도는 중에 연결 해제 — 오류가 아니다
    if (!stateStore().read().enabled) return;
    if (generation !== accountGeneration) return; // 도는 중에 다시 연결 — 옛 연결의 오류다. 새 연결의 내보내기가 예약돼 있다
    patchState({ lastError: redactText(err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.') });
    if (!isRetry) scheduleRetry();
  }
}
