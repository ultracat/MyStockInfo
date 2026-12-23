// 플랫폼에 따라 달라지는 화면 판단·문구 — 순수(테스트). `platform`은 `Capacitor.getPlatform()` 값('android' · 'ios' · 'web'=개발 데모).

/** 설정의 키 저장 안내에 쓰는 기기 보안 저장소 이름. */
export function secureStoreName(platform: string): string {
  return platform === 'ios' ? 'iOS 키체인에 저장' : '보통 Android Keystore로 암호화';
}
