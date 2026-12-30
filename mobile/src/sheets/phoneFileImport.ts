import { appStore, openPhoneFile, PHONE_FILE_MAX_LENGTH, PhoneFileError, type PhoneFileContent } from '@mystock/backend/core';
import type { ApplyOptions, ApplyResult, TabSkip } from './sheetImport';
import type { SheetSnapshot } from './sheetsClient';
import { STORE_WRITE_MESSAGE } from './sheetsSync';

// 파일에서 가져오기 — PC 설정의 [휴대폰용 파일로 내보내기]로 만든 파일(암호로 잠김, 형식은 코어 phoneFile.ts)을 풀어
// **시트 가져오기와 같은 함수**(sheetImport.ts applySheetSnapshot)로 반영한다. 그래서 검증·통째 교체·종목명 찾기·"PC 기준" 대체가 시트와 똑같다.
// 다른 점: 한 번 가져온 값 그대로다(자동 갱신 없음), Google 권한·네트워크를 쓰지 않는다, 암호는 어디에도 저장하지 않는다.
// 틀린 암호·깨진 파일·맞지 않는 형식이면 **아무것도 바꾸지 않는다**(복호화와 Meta 검사가 쓰기보다 먼저다).
// 상태(가져온 시각·파일을 내보낸 시각)는 일반 파일 `phoneFile.json` — "이 기기 데이터 초기화"가 같이 지운다.
// 노트: mobile/notes/모바일-골격.md "파일에서 가져오기"

export const PHONE_FILE_STATE_FILE = 'phoneFile.json';

/** 파일에서 받은 "PC 기준" 값의 출처 표시 — 대체 보유·월평균 환율 파일의 `spreadsheetId` 칸에 적는다(시트 ID는 20자 이상이라 겹치지 않는다). */
export const FILE_SOURCE_ID = 'file';

export interface PhoneFilePersisted {
  /** 이 휴대폰이 파일을 반영한 시각(ISO). */
  importedAt: string;
  /** PC가 파일을 내보낸 시각(파일 Meta). */
  exportedAt: string;
  usdKrwRate: number | null;
  skipped: TabSkip[];
}

function stateFile() {
  // 깨지면 "PC 기준" 값의 출처가 사라진다 — 다시 채울 길이 사용자뿐이라 'reset'(말없이 비움)이 아니다(알림: view/recovery.ts).
  return appStore<PhoneFilePersisted | null>(PHONE_FILE_STATE_FILE, null);
}

export function readPhoneFileState(): PhoneFilePersisted | null {
  const s = stateFile().read();
  return s && typeof s.importedAt === 'string' && typeof s.exportedAt === 'string' ? { ...s, skipped: Array.isArray(s.skipped) ? s.skipped : [] } : null;
}

export interface PcSource {
  /** 시트 ID 또는 `FILE_SOURCE_ID` — 없으면 null("PC 기준" 값을 쓰지 않는다). */
  spreadsheetId: string | null;
  exportedAt: string | null;
  usdKrwRate: number | null;
}

/**
 * 지금 "PC 기준" 값의 출처 — 연결된 시트와 가져온 파일 중 **나중에 반영한 쪽**(둘 다 같은 저장소를 통째로 바꾸므로 마지막에 쓴 쪽이 지금 값이다).
 * Meta의 PC 환율에 쓴다. 대체 보유·월평균 환율은 파일마다 적힌 **자기 출처**로 따로 본다(아래 `isPcSourceValid`).
 * 다른 시트로 바꾸고 아직 못 가져왔으면 시각·환율은 이전 시트의 것이라 출처도 이전 시트로 돌려준다(`importedFrom`).
 * 시트를 연결만 하고 아직 못 가져왔으면(7일 만료 등) 파일이 그대로 쓰인다. 파일보다 나중에 시트를 가져온 뒤 연결을 해제하면 출처가 없다
 * (저장소는 시트 값이라 옛 파일로 돌아가지 않는다 — 파일을 다시 가져오면 된다).
 */
export function currentPcSource(
  sheet: { spreadsheetId: string | null; importedFrom?: string | null; lastImportAt: string | null; exportedAt: string | null; usdKrwRate: number | null },
  file: PhoneFilePersisted | null,
): PcSource {
  const sheetSource: PcSource | null = sheet.spreadsheetId
    ? { spreadsheetId: sheet.importedFrom ?? sheet.spreadsheetId, exportedAt: sheet.exportedAt, usdKrwRate: sheet.usdKrwRate }
    : null;
  const fileSource: PcSource | null = file ? { spreadsheetId: FILE_SOURCE_ID, exportedAt: file.exportedAt, usdKrwRate: file.usdKrwRate } : null;
  const none: PcSource = { spreadsheetId: null, exportedAt: null, usdKrwRate: null };
  if (!fileSource || !file) return sheetSource ?? none;
  const sheetAt = sheet.lastImportAt ? Date.parse(sheet.lastImportAt) : Number.NEGATIVE_INFINITY;
  const fileAt = Date.parse(file.importedAt);
  const sheetIsLater = Number.isFinite(sheetAt) && !(fileAt >= sheetAt);
  // 시트가 나중인데 연결을 해제했으면 저장소는 시트 값이다 — 옛 파일(과 그 환율)로 되돌아가지 않는다(해제하면 PC 기준 값을 쓰지 않는 기존 규칙).
  if (sheetIsLater) return sheetSource ?? none;
  return fileSource;
}

/**
 * 대체 보유·월평균 환율 파일에 적힌 출처를 지금 써도 되는지 — 지금 연결된 시트 자신이거나, 가져온 파일(상태가 남아 있을 때)이면 된다.
 * 출처가 바뀐 회차에 그 탭을 건너뛰면 파일은 이전 출처의 것인 채로 남는데 그 값은 여전히 이 사용자가 가져온 PC 값이다.
 * 해제했거나 바꾼 시트의 값, 출처를 모르는 옛 파일은 쓰지 않는다.
 */
export function isPcSourceValid(sourceId: string | undefined, sheet: { spreadsheetId: string | null }, file: PhoneFilePersisted | null): boolean {
  if (!sourceId) return false;
  return sourceId === FILE_SOURCE_ID ? file !== null : sourceId === sheet.spreadsheetId;
}

export const FILE_TOO_LARGE_MESSAGE = 'MyStock 휴대폰용 파일이 아닙니다(너무 큽니다).';
export const FILE_READ_MESSAGE = '파일을 읽지 못했습니다. 다시 골라 주세요.';
const UNKNOWN_MESSAGE = '파일을 열지 못했습니다. 아무것도 바꾸지 않았습니다.';
/** 풀렸는데 Meta(schemaVersion·exportedAt)가 맞지 않는다 — 시트의 같은 경우(`META_INVALID_MESSAGE`)와 같은 뜻. */
export const META_INVALID_FILE_MESSAGE = '파일 형식이 맞지 않습니다. PC에서 파일을 다시 내보내 주세요. 이전 데이터를 그대로 둡니다.';

export type PhoneFileImportResult =
  | { ok: true; exportedAt: string; skipped: TabSkip[] }
  | { ok: false; error: string };

export interface PhoneFileImportDeps {
  /** 기본은 코어 `openPhoneFile`(WebCrypto). */
  open?(text: string, passphrase: string): Promise<PhoneFileContent>;
  apply(snap: SheetSnapshot, sourceId: string, opts?: ApplyOptions): ApplyResult;
  /** 이 기기 KB 키에 적어 둔 계좌번호(없으면 null) — 시트 가져오기와 같이 KB 계좌번호 표기를 맞춘다. 못 읽으면 없는 것으로. */
  kbAccountId?(): Promise<string | null>;
  /** 반영한 뒤 — 화면이 다시 읽게. */
  onApplied(): void;
  now?: () => number;
}

/** 고른 파일의 크기(바이트)가 읽을 만한가 — 읽기 전에 본다. */
export function phoneFileSizeOk(bytes: number): boolean {
  return bytes > 0 && bytes <= PHONE_FILE_MAX_LENGTH;
}

/**
 * 파일 글자와 암호로 가져온다. 던지지 않는다 — 실패는 사용자에게 보일 문구로 돌려준다(우리 문구만: 파일 내용·암호가 섞인 오류 문구는 보이지 않는다).
 * 암호는 이 함수 밖으로 나가지 않는다(저장·로그 없음).
 */
export async function importPhoneFile(text: string, passphrase: string, deps: PhoneFileImportDeps): Promise<PhoneFileImportResult> {
  let content: PhoneFileContent;
  try {
    content = await (deps.open ?? openPhoneFile)(text, passphrase);
  } catch (err) {
    return { ok: false, error: err instanceof PhoneFileError ? err.message : UNKNOWN_MESSAGE };
  }
  const kbAccountId = (await deps.kbAccountId?.().catch(() => null)) ?? null;
  let result: ApplyResult;
  try {
    result = deps.apply({ tabs: content.tabs }, FILE_SOURCE_ID, { kbAccountId });
  } catch {
    return { ok: false, error: STORE_WRITE_MESSAGE };
  }
  if (!result.ok) return { ok: false, error: META_INVALID_FILE_MESSAGE };
  // 저장소는 이미 바뀌었다 — 상태 쓰기가 실패해도 화면 갱신·시트 표시 지우기(onApplied)는 꼭 한다.
  let stateWritten = true;
  try {
    stateFile().write({
      importedAt: new Date((deps.now ?? Date.now)()).toISOString(),
      exportedAt: result.exportedAt,
      usdKrwRate: result.usdKrwRate,
      skipped: result.skipped,
    });
  } catch {
    stateWritten = false;
  }
  deps.onApplied();
  if (!stateWritten) return { ok: false, error: STORE_WRITE_MESSAGE };
  return { ok: true, exportedAt: result.exportedAt, skipped: result.skipped };
}
