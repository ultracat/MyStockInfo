// 플랫폼에 따라 달라지는 화면 판단·문구 — 순수(테스트). `platform`은 `Capacitor.getPlatform()` 값('android' · 'ios' · 'web'=개발 데모).

/** Google Sheets 가져오기를 쓸 수 있는가. iOS에는 Google 권한 플러그인이 아직 없다(1단계) — 카드·자동 읽기를 모두 막는다. */
export function sheetsSupported(platform: string): boolean {
  return platform !== 'ios';
}

export const SHEETS_UNSUPPORTED_TEXT =
  'iOS에서는 아직 Google Sheets 연결을 지원하지 않습니다. 시트로만 받는 데이터(CSV 계좌·PC의 배당 기록·월별 흐름)는 보이지 않으며, 증권사 키를 넣으면 직접 조회는 됩니다.';

/** 기록이 비었을 때 문구 — 시트를 못 쓰는 곳에서 "Google Sheets를 연결하면"이라고 안내하지 않는다. */
export function emptyRecordsText(platform: string, text: string): string {
  if (sheetsSupported(platform)) return text;
  const hint = text.indexOf(' 설정 → Google Sheets');
  return hint < 0 ? text : `${text.slice(0, hint)} iOS에서는 아직 PC 기록을 받아 오지 못합니다.`;
}

/** 설정의 키 저장 안내에 쓰는 기기 보안 저장소 이름. */
export function secureStoreName(platform: string): string {
  return platform === 'ios' ? 'iOS 키체인에 저장' : '보통 Android Keystore로 암호화';
}
