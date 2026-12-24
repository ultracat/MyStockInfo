// 휴대폰용 파일 내보내기(설정 > 휴대폰용 파일) — 화면 쪽 규칙. 암호 규칙은 백엔드 `src/phoneFile.ts`와 맞춘다(서버도 다시 검사한다).

export const MIN_PHONE_FILE_PASSPHRASE_LENGTH = 8;

/** 암호·확인 입력이 규칙에 안 맞으면 보일 문구, 맞으면 null. */
export function phoneFilePassphraseProblem(passphrase: string, confirm: string): string | null {
  if (passphrase.length < MIN_PHONE_FILE_PASSPHRASE_LENGTH) return `파일 암호는 ${MIN_PHONE_FILE_PASSPHRASE_LENGTH}자 이상이어야 합니다.`;
  if (passphrase !== confirm) return '파일 암호 확인이 일치하지 않습니다.';
  return null;
}

/** `mystock-phone-YYYYMMDD.mystock` — `localDate`는 이 PC 날짜 'YYYY-MM-DD'(format.ts localToday). */
export function phoneFileName(localDate: string): string {
  return `mystock-phone-${localDate.replaceAll('-', '')}.mystock`;
}
