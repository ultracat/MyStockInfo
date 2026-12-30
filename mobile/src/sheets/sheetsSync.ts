import { appStore } from '@mystock/backend/core';
import { GoogleAuthCanceledError, GoogleAuthError, GoogleAuthRequiredError } from '../platform/googleAuth';
import type { ApplyOptions, ApplyResult, TabSkip } from './sheetImport';
import { parseSpreadsheetId, SheetsReadError, type SheetSnapshot } from './sheetsClient';

// 시트 가져오기 상태와 시점 — 앱 시작·재개 때 자동(5분에 한 번까지, 권한 창 없음), 설정의 [지금 가져오기]·[Google 다시 연결]은 사용자가 누를 때(권한 창 가능).
// 시트 ID와 마지막 결과는 일반 파일 `googleSheets.json`(비밀 아님). 연결 해제 = ID를 지우고 토큰을 버린다(iOS는 키체인의 리프레시 토큰 삭제) — 가져온 데이터는 그대로 둔다
// (지우려면 설정의 "이 기기 데이터 초기화" — platform/deviceReset.ts).
// 자동 가져오기는 지난번에 **다 반영한** 내보내기(같은 시트·같은 Meta 시각·같은 KB 계좌 표기, 건너뛴 탭 없음)를 다시 받으면 저장소를 쓰지 않는다
// (`appliedKey` — 예전엔 5분마다 파일 6개를 다시 쓰고 배당 id를 새로 만들고 화면이 증권사를 다시 조회했다). 사용자가 누른 가져오기는 늘 반영한다.
// 단, 읽지 못해 비운 저장소가 있으면(fileStore `recovered()` — `recoveredCount`) 같은 내보내기여도 다시 반영해 시트에서 채운다.
// 화면은 React 훅(useSheetsSync.ts)으로 구독한다. 노트: mobile/notes/모바일-골격.md "Sheets 가져오기"

export const SHEETS_STATE_FILE = 'googleSheets.json';
export const AUTO_SYNC_MIN_INTERVAL_MS = 5 * 60_000;
/**
 * 시트 반영 규칙(sheetImport.ts — 무엇을 어떻게 저장하는가)의 버전. `appliedKey`에 들어가므로, 올리면 앱 업데이트 뒤 첫 자동 가져오기가
 * PC가 새로 내보내지 않았어도 한 번 다시 반영한다. **반영 결과가 달라지는 변경을 하면 올린다.**
 */
export const IMPORT_RULES_VERSION = 4; // 2: Meta의 PC 조회 시각(holdingsFetchedAt.*)을 함께 저장, 3: Snapshots의 총자산(totalAssetsKrw) + API 증권사 매매내역·관심종목, 4: 보유의 수량 0·틀린 API 행은 그 행만 뺌

export const META_INVALID_MESSAGE = 'PC에서 내보내는 중이거나 시트 형식이 맞지 않습니다. 이전 데이터를 그대로 둡니다.';
export const INVALID_ID_MESSAGE = 'Google 시트 주소나 ID를 알아볼 수 없습니다. 주소 전체를 붙여 넣어 보세요.';
const REQUIRED_MESSAGE = 'Google 권한이 필요합니다. [Google 다시 연결]을 눌러 주세요.';
const CANCELED_MESSAGE = 'Google 권한 요청을 취소했습니다.';
const UNKNOWN_MESSAGE = '시트를 읽지 못했습니다.';
export const STORE_WRITE_MESSAGE = '기기 저장소에 쓰지 못했습니다. 앱을 다시 켜 보세요. 계속되면 설정의 [이 기기 데이터 초기화(키 유지)]를 눌러 주세요.';

export interface SheetsPersisted {
  spreadsheetId: string | null;
  /** 마지막으로 시트를 반영한 시각(ISO). */
  lastImportAt: string | null;
  /**
   * 마지막으로 반영한 시트의 ID — 아래 시각·환율은 **이 시트의** 것이다. 연결만 바꾸고 아직 못 가져왔으면 `spreadsheetId`와 다르다
   * (화면은 "이전 시트"로 적는다). 없으면(이 칸이 생기기 전 파일) `spreadsheetId`로 본다. 해제한 옛 파일이라 알 수 없으면 `UNKNOWN_SHEET`.
   */
  importedFrom?: string | null;
  /** 그때 시트 Meta의 PC 내보낸 시각. */
  exportedAt: string | null;
  usdKrwRate: number | null;
  skipped: TabSkip[];
  /** 마지막으로 **건너뛴 탭 없이** 반영한 것의 표시(`규칙 버전|시트 ID|KB 계좌 표기`) — `exportedAt`과 함께 "이미 반영한 내보내기"를 가린다. 없으면 늘 반영. */
  appliedKey?: string | null;
}

export interface SheetsSyncState extends SheetsPersisted {
  busy: boolean;
  error: string | null;
  /** 비대화형으로는 권한을 못 받는다 — [Google 다시 연결]을 보인다. */
  needsReconnect: boolean;
}

/** 이미 해제한 옛 상태 파일이라 어느 시트에서 가져왔는지 모른다(실제 시트 ID는 20자 이상이라 겹치지 않는다). */
export const UNKNOWN_SHEET = 'unknown';

/** 가져온 적이 있으면 그 시트의 ID, 없으면 null. */
function importedSheet(p: SheetsPersisted): string | null {
  return p.lastImportAt ? (p.importedFrom ?? p.spreadsheetId ?? UNKNOWN_SHEET) : null;
}

const EMPTY: SheetsPersisted = { spreadsheetId: null, lastImportAt: null, exportedAt: null, usdKrwRate: null, skipped: [], appliedKey: null, importedFrom: null };

export interface SheetsSyncDeps {
  read(id: string, opts: { interactive: boolean }): Promise<SheetSnapshot>;
  /** `spreadsheetId` = 지금 연결된 시트(대체 보유 파일에 적어 둔다 — 다른 시트로 바꾸면 화면이 그 PC 행을 쓰지 않게). */
  apply(snap: SheetSnapshot, spreadsheetId: string, opts?: ApplyOptions): ApplyResult;
  /** 이 기기 KB 키에 적어 둔 계좌번호(없으면 null) — 시트의 KB 계좌번호 표기를 여기에 맞춘다(sheetImport.ts). 못 읽으면 없는 것으로. */
  kbAccountId?(): Promise<string | null>;
  /**
   * 이번 실행에서 읽지 못해 비운 저장소 파일 수(fileStore `recovered().length`). 지난번 다 반영한 뒤로 늘었으면 같은 내보내기여도 다시 반영한다 —
   * 비워진 저장소(배당·보유 등)를 시트에서 다시 채우게. 없으면 0.
   */
  recoveredCount?(): number;
  /**
   * 파일에서 가져오기의 상태(phoneFileImport.ts — 없으면 null). 파일이 지금 값의 출처이고(시트보다 나중에 반영) 시트의 내보낸 시각이 파일보다 이르면
   * **자동** 가져오기는 반영하지 않는다 — PC의 자동 내보내기가 멈춘 옛 시트가, 사용자가 방금 넣은 더 새 파일 값을 덮지 않게. [지금 가져오기]는 그대로 반영한다.
   */
  fileImport?(): { importedAt: string; exportedAt: string } | null;
  /** 연결 해제 때 — Google 토큰을 버린다(`googleAuth.ts` `disconnectGoogle`). */
  signOut(): Promise<void>;
  /** 반영한 뒤 — 화면이 다시 읽게(markDataChanged). */
  onApplied(): void;
  now?: () => number;
}

export interface SheetsSync {
  getState(): SheetsSyncState;
  subscribe(fn: () => void): () => void;
  /** 시작·재개 — ID가 있고 지난 시도에서 5분이 지났을 때만, 권한 창 없이. */
  syncAuto(): Promise<void>;
  /** 사용자가 누름 — 간격 무시. `interactive`면 권한 창이 뜰 수 있다. */
  syncNow(opts: { interactive: boolean }): Promise<void>;
  /** 주소 또는 ID 저장. 알아볼 수 없으면 오류 문구를 돌려주고 아무것도 안 바꾼다. */
  setSpreadsheet(input: string): { ok: true } | { ok: false; error: string };
  /** 다른 길(파일에서 가져오기 — phoneFileImport.ts)이 저장소를 통째로 바꿨다 — 다음 자동 가져오기가 "이미 반영한 내보내기"로 건너뛰지 않게 표시를 지운다. */
  forgetApplied(): void;
  /** ID를 지우고 토큰을 버린다 — 가져온 데이터는 지우지 않는다. 기기의 Google 권한을 못 지우면 던진다(ID는 이미 지워짐). */
  disconnect(): Promise<void>;
}

function errorState(err: unknown): { error: string | null; needsReconnect: boolean } {
  // 요청 도중 연결 해제(iOS `SIGNED_OUT`) — 사용자가 한 일이라 아무것도 알리지 않는다.
  if (err instanceof GoogleAuthError && err.code === 'SIGNED_OUT') return { error: null, needsReconnect: false };
  if (err instanceof GoogleAuthRequiredError) return { error: REQUIRED_MESSAGE, needsReconnect: true };
  if (err instanceof SheetsReadError && err.kind === 'auth') return { error: err.message, needsReconnect: true };
  if (err instanceof GoogleAuthCanceledError) return { error: CANCELED_MESSAGE, needsReconnect: false };
  // 우리 오류 문구는 토큰·내용을 담지 않는다. 그 밖의 오류 문구는 보이지 않는다(무엇이 들었는지 모른다).
  if (err instanceof SheetsReadError || err instanceof GoogleAuthError) return { error: err.message, needsReconnect: false };
  return { error: UNKNOWN_MESSAGE, needsReconnect: false };
}

export function createSheetsSync(deps: SheetsSyncDeps): SheetsSync {
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  // 깨지면 연결이 사라진다 — 다시 채울 길이 사용자뿐이라 'reset'(말없이 비움)이 아니다(알림: view/recovery.ts).
  const file = () => appStore<SheetsPersisted>(SHEETS_STATE_FILE, EMPTY);
  let runtime = { busy: false, error: null as string | null, needsReconnect: false };
  let snapshot: SheetsSyncState | null = null;
  let lastAttempt = Number.NEGATIVE_INFINITY;
  // 비워진 저장소를 시트에서 다시 채운 데까지의 `recoveredCount` — 이보다 늘었으면 `appliedKey`를 무시한다.
  let refilledUpTo = 0;
  let inflight: { promise: Promise<void>; id: string; interactive: boolean; job: { auto: boolean } } | null = null;

  function persisted(): SheetsPersisted {
    return { ...EMPTY, ...file().read() };
  }

  function emit(): void {
    snapshot = null;
    for (const l of listeners) l();
  }

  function setRuntime(patch: Partial<typeof runtime>): void {
    runtime = { ...runtime, ...patch };
    emit();
  }

  /** `auto`: 시작·재개의 자동 가져오기 — 이미 다 반영한 내보내기면 저장소를 쓰지 않는다. 사용자가 누른 것은 늘 반영한다. */
  function run(interactive: boolean, auto = false): Promise<void> {
    const id = persisted().spreadsheetId;
    if (inflight) {
      // 진행 중인 것으로 충분하면 합친다. 조용한 읽기 중에 사용자가 눌렀거나(권한 창이 필요할 수 있다) ID가 바뀌었으면 끝난 뒤 다시.
      if (inflight.id === id && (inflight.interactive || !interactive)) {
        if (!auto) inflight.job.auto = false; // 사용자가 누른 것이 합쳐졌다 — 같은 내보내기여도 반영한다
        return inflight.promise;
      }
      return inflight.promise.then(() => run(interactive, auto));
    }
    if (!id) return Promise.resolve();
    lastAttempt = now();
    const job = { auto };
    setRuntime({ busy: true });
    const promise = (async () => {
      try {
        const snap = await deps.read(id, { interactive });
        const kbAccountId = (await deps.kbAccountId?.().catch(() => null)) ?? null;
        const before = persisted();
        if (before.spreadsheetId !== id) return; // 읽는 사이 해제·변경 — 버린다
        const appliedKey = `${IMPORT_RULES_VERSION}|${id}|${kbAccountId ?? ''}`;
        const recoveredNow = deps.recoveredCount?.() ?? 0;
        const needsRefill = recoveredNow > refilledUpTo;
        const unchangedIf = job.auto && !needsRefill && before.appliedKey === appliedKey && before.skipped.length === 0 ? before.exportedAt : null;
        let result: ApplyResult;
        try {
          const fileState = job.auto ? (deps.fileImport?.() ?? null) : null;
          const fileIsCurrent = fileState !== null && !(Date.parse(before.lastImportAt ?? '') > Date.parse(fileState.importedAt));
          result = deps.apply(snap, id, { kbAccountId, unchangedIf, skipIfOlderThan: fileIsCurrent ? fileState.exportedAt : null });
        } catch {
          setRuntime({ error: STORE_WRITE_MESSAGE, needsReconnect: false });
          return;
        }
        if (!result.ok) {
          setRuntime({ error: META_INVALID_MESSAGE, needsReconnect: false });
          return;
        }
        if (result.older) {
          // 파일 값이 더 새것이다 — 가져온 것으로 치지 않는다(시각·출처 그대로). 오류도 아니다.
          setRuntime({ error: null, needsReconnect: false });
          return;
        }
        file().update((p) => ({
          ...EMPTY,
          ...p,
          lastImportAt: new Date(now()).toISOString(),
          importedFrom: id,
          exportedAt: result.exportedAt,
          usdKrwRate: result.usdKrwRate,
          skipped: result.skipped,
          appliedKey: result.skipped.length === 0 ? appliedKey : null,
        }));
        if (!result.unchanged && result.skipped.length === 0) refilledUpTo = recoveredNow;
        setRuntime({ error: null, needsReconnect: false });
        if (!result.unchanged) deps.onApplied(); // 같은 내보내기면 저장소가 그대로다 — 화면을 다시 읽히지 않는다
      } catch (err) {
        setRuntime(errorState(err));
      } finally {
        inflight = null;
        setRuntime({ busy: false });
      }
    })();
    inflight = { promise, id, interactive, job };
    return promise;
  }

  return {
    getState() {
      snapshot ??= { ...persisted(), ...runtime };
      return snapshot;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    syncAuto() {
      if (!persisted().spreadsheetId || now() - lastAttempt < AUTO_SYNC_MIN_INTERVAL_MS) return Promise.resolve();
      return run(false, true);
    },
    syncNow({ interactive }) {
      return run(interactive);
    },
    setSpreadsheet(input) {
      const id = parseSpreadsheetId(input);
      if (!id) return { ok: false, error: INVALID_ID_MESSAGE };
      // 가져온 데이터는 새 시트를 반영할 때까지 이전 시트 것이다 — 그 시각·환율은 지우지 않고 어느 시트 것인지(`importedFrom`) 적어 둔다.
      file().update((p) => (p.spreadsheetId === id ? { ...EMPTY, ...p } : { ...EMPTY, ...p, spreadsheetId: id, importedFrom: importedSheet(p), skipped: [], appliedKey: null }));
      runtime = { ...runtime, error: null, needsReconnect: false };
      emit();
      return { ok: true };
    },
    forgetApplied() {
      if (persisted().appliedKey == null) return;
      file().update((p) => ({ ...EMPTY, ...p, appliedKey: null }));
      emit();
    },
    async disconnect() {
      file().update((p) => ({ ...EMPTY, ...p, spreadsheetId: null, importedFrom: importedSheet(p) }));
      runtime = { ...runtime, error: null, needsReconnect: false };
      emit();
      await deps.signOut();
    },
  };
}
