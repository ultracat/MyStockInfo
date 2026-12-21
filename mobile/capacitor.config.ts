import type { CapacitorConfig } from '@capacitor/cli';

// Capacitor 설정 — `npx cap sync android`가 읽어 mobile/android/app/src/main/assets/capacitor.config.json으로 복사한다.
// - 앱 id·이름은 바꾸지 않는다(설치된 앱의 데이터·보안 저장소가 id에 묶인다). 데스크톱 appId(com.ultracat.mystock)와는 별개.
// - CapacitorHttp 전역 패치는 끈다: 패치된 fetch는 POST에서 signal·timeout을 무시한다 — 증권사 요청은 라이브러리에 주입한
//   네이티브 fetch(src/platform/nativeFetch.ts)로만 보낸다. 노트: mobile/notes/모바일-골격.md
// - loggingBehavior 'none': 디버그 빌드 기본값은 플러그인 호출 옵션·결과를 logcat에 찍는다 — 보안 저장소 값(API 키), HTTP 헤더(토큰),
//   파일 내용이 그대로 남는다. logcat은 adb·다른 도구가 볼 수 있으니 끈다.
const config: CapacitorConfig = {
  appId: 'io.github.ultracat.mystock',
  appName: 'MyStock',
  webDir: 'dist',
  loggingBehavior: 'none',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
