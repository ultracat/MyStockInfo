import type { CapacitorConfig } from '@capacitor/cli';

// Capacitor 설정 — `npx cap sync android|ios`가 읽어 각 네이티브 프로젝트의 capacitor.config.json(생성 파일)으로 복사한다.
// - 앱 id·이름은 바꾸지 않는다(설치된 앱의 데이터·보안 저장소가 id에 묶인다). 데스크톱 appId(com.ultracat.mystock)와는 별개.
// - CapacitorHttp 전역 패치는 끈다: 패치된 fetch는 POST에서 signal·timeout을 무시한다 — 증권사 요청은 라이브러리에 주입한
//   네이티브 fetch(src/platform/nativeFetch.ts)로만 보낸다. 노트: mobile/notes/모바일-골격.md
// - loggingBehavior 'none': 디버그 빌드 기본값은 플러그인 호출 옵션·결과를 logcat에 찍는다 — 보안 저장소 값(API 키), HTTP 헤더(토큰),
//   파일 내용이 그대로 남는다. logcat은 adb·다른 도구가 볼 수 있으니 끈다.
// - CapacitorCookies는 등록 자체를 끈다(disabled): 기본값은 `enabled: false`여도 Android에서 모든 응답의 쿠키를 WebView 저장소(디스크)에 남긴다.
//   증권사는 토큰 헤더로 인증하므로 쿠키가 필요 없다(iOS는 AppDelegate가 막는다). 예전 버전이 남긴 쿠키는 MainActivity가 한 번 지운다.
const config: CapacitorConfig = {
  appId: 'io.github.ultracat.mystock',
  appName: 'MyStock',
  webDir: 'dist',
  loggingBehavior: 'none',
  android: {
    allowMixedContent: false,
  },
  // iOS: 안전 영역은 mobile.css의 env(safe-area-inset-*)가 띄우므로 WKWebView가 따로 여백을 넣지 않는다(이중 여백 방지).
  // scrollEnabled는 기본(true) — 문서는 원래 스크롤하지 않고, 끄면 키보드가 열릴 때 입력칸을 보이게 옮기는 동작까지 건드린다.
  ios: {
    contentInset: 'never',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
    CapacitorCookies: {
      disabled: true,
    },
  },
};

export default config;
