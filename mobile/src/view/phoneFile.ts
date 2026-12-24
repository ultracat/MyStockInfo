import { formatLocalDateTime } from '@frontend/format';

// 설정 "파일에서 가져오기" 카드 문구 — 순수(테스트). 시각은 이 휴대폰 시간대의 'YYYY-MM-DD HH:mm'.

/** "파일 기준 2026-12-24 15:05" — PC가 파일을 내보낸 시각. 읽을 수 없으면 "파일 기준 · 시각 모름". */
export function phoneFileBasisText(exportedAt: string): string {
  return Number.isNaN(Date.parse(exportedAt)) ? '파일 기준 · 시각 모름' : `파일 기준 ${formatLocalDateTime(exportedAt)}`;
}

/**
 * 파일을 가져온 뒤 Google 시트에서 더 나중에 가져왔으면 지금 값은 시트 것이다 — 그 안내(아니면 null).
 * `sheet`는 시트 상태 — 연결을 해제했어도 마지막 가져오기가 파일보다 나중이면 저장소는 시트 값이다.
 */
export function phoneFileSupersededText(
  file: { importedAt: string } | null,
  sheet: { spreadsheetId: string | null; lastImportAt: string | null },
): string | null {
  if (!file || !sheet.lastImportAt) return null;
  return Date.parse(sheet.lastImportAt) > Date.parse(file.importedAt)
    ? '그 뒤에 Google 시트에서 가져왔습니다 — 지금 보이는 값은 시트 기준입니다.'
    : null;
}

export const PHONE_FILE_HELP =
  'Google 계정 없이 PC 데이터를 봅니다. PC 앱 설정의 [휴대폰용 파일로 내보내기]로 만든 파일(.mystock)을 이 휴대폰으로 옮긴 뒤 고르고, 내보낼 때 정한 암호를 넣으세요. 파일은 내보낸 시점의 값이며 자동으로 갱신되지 않습니다.';

export const PHONE_FILE_SHEET_NOTE = 'Google 시트도 연결돼 있습니다 — PC가 시트에 이 파일보다 새로 내보내면 자동으로 시트 값으로 바뀝니다.';

export const PHONE_FILE_DONE_TEXT = '파일에서 가져왔습니다. 다 쓴 파일은 휴대폰에서 지워 두세요(보유 내역이 들어 있습니다).';
