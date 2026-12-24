import { SHEETS_STATE_FILE } from '../sheets/sheetsSync';
import { parseSpreadsheetId } from '../sheets/sheetsClient';
import type { FileBackend } from './fileStore';

// "이 기기 데이터 초기화(키 유지)" — 데이터 폴더의 파일(시트에서 가져온 기록·조회해 둔 값·캐시·격리본)을 모두 지운다.
// 지우지 않는 것: 증권사 키·토큰(보안 저장소 — 여기서는 손대지 않는다), Google 로그인(Android는 Play 서비스, iOS는 키체인), 그리고
// 연결해 둔 시트 ID(`googleSheets.json`의 spreadsheetId만 다시 써 둔다 — 다음 시작 때 시트에서 다시 받아 채우게).
// 설정 화면과 시작 실패 화면이 같이 쓴다(boot.ts resetDeviceData). 노트: mobile/notes/모바일-골격.md "복구 출구"

/** 지우기 전에 연결된 시트 ID를 읽어 본다 — 파일이 없거나 깨졌으면 null(연결은 다시 하면 된다). */
async function readSpreadsheetId(files: FileBackend): Promise<string | null> {
  try {
    const raw = await files.read(SHEETS_STATE_FILE);
    if (raw === null) return null;
    const id = (JSON.parse(raw) as { spreadsheetId?: unknown } | null)?.spreadsheetId;
    return typeof id === 'string' ? parseSpreadsheetId(id) : null;
  } catch {
    return null;
  }
}

/** 지우지 못하면 던진다 — 그때도 시트 ID는 다시 써 둔다(폴더 지우기는 일부만 되고 실패할 수 있다). 시트 ID를 다시 쓰지 못한 것은 던지지 않는다(데이터는 이미 지워졌다 — 시트만 다시 연결하면 된다). */
export async function wipeDeviceData(files: FileBackend): Promise<void> {
  const spreadsheetId = await readSpreadsheetId(files);
  try {
    await files.clear();
  } finally {
    if (spreadsheetId !== null) {
      await files.write(SHEETS_STATE_FILE, JSON.stringify({ spreadsheetId })).catch((err: unknown) => {
        console.error('[deviceReset] 시트 연결을 다시 쓰지 못했습니다:', err instanceof Error ? err.name : typeof err);
      });
    }
  }
}
