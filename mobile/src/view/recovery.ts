// 복구 안내 문구 — 읽지 못해 비운 저장소 알림(셸 배너), 시작 실패 화면, 설정의 "이 기기 데이터 초기화". 순수 함수·상수(테스트: test/recoveryView.test.ts).

/** 배너에 이름을 그대로 보일 파일 수 — 넘으면 "외 N개". */
const MAX_NAMES = 3;

/**
 * 읽지 못해 비운 저장소가 있을 때의 안내(없으면 null). 파일 이름만 보인다(내용·경로 없음).
 * `sheetConnected`면 다음 가져오기로 다시 채워진다고, 아니면 다시 조회하면 된다고 말한다 — 폰에 없는 "백업 복원"은 안내하지 않는다.
 */
export function storeRecoveryText(files: readonly string[], sheetConnected: boolean): string | null {
  if (files.length === 0) return null;
  const names = files.slice(0, MAX_NAMES).join(', ') + (files.length > MAX_NAMES ? ` 외 ${files.length - MAX_NAMES}개` : '');
  const next = sheetConnected
    ? 'PC 시트에서 가져온 기록은 설정의 [지금 가져오기]로 다시 채울 수 있습니다.'
    : '증권사에서 받는 값은 다시 조회하면 채워집니다.';
  return `저장해 둔 데이터 일부를 읽지 못해 비웠습니다(${names}). ${next} 증권사 키는 그대로입니다.`;
}

export const BOOT_FAILED_TEXT = '앱을 시작하지 못했습니다.';
export const BOOT_FAILED_HELP =
  '다시 시도해도 안 되면 이 기기에 저장한 기록만 지우고 시작할 수 있습니다. 증권사 키는 지우지 않습니다. 연결해 둔 PC 시트 주소도 남겨 기록을 다시 가져오지만, 주소를 읽지 못한 경우에는 설정에서 다시 넣어야 합니다.';
export const RESET_FAILED_TEXT = '기록을 지우지 못했습니다. 앱을 완전히 닫았다가 다시 열어 시도해 주세요.';

export const RESET_LABEL = '이 기기 데이터 초기화(키 유지)';
export const RESET_HELP =
  '이 기기에 저장한 기록(PC 시트에서 가져온 보유·매매·배당, 조회해 둔 값)을 지웁니다. 증권사 키와 Google 연결(시트 주소 포함)은 그대로 둡니다.';
export const RESET_CONFIRM_TEXT = '이 기기의 기록을 지울까요? 되돌릴 수 없습니다(키는 그대로).';
