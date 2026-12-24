import { StrictMode } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { restoreHideAmounts } from '@frontend/hideAmounts';
import { App } from './App';
import { resetDeviceData } from './boot';
import { bootOrDemo } from './demo/demoBoot';
import { followIosTextSize } from './platform/iosTextScale';
import { LockGate } from './LockGate';
import { createStartup } from './startup';
import { StartupGate } from './StartupGate';
import { startAppLock } from './useAppLock';
import './mobile.css';

// 시작(boot.ts — 저장 파일 읽기 → Platform → 증권사 모듈 → 앱 안 전송)을 마친 뒤에만 앱을 그린다(StartupGate).
// 시작이 실패하면 복구 화면(다시 시도 / 기록만 초기화) — 오류 원문에는 파일 내용·키가 섞일 수 있어 화면·로그에 남기지 않는다(오류 종류만 로그, startup.ts).
// mobile.css의 플랫폼별 규칙([data-platform='ios'])용.
document.documentElement.dataset.platform = Capacitor.getPlatform();
// Android WebView는 OS 글자 크기를 스스로 따른다. iOS만 네이티브에서 배율을 받는다.
if (Capacitor.getPlatform() === 'ios') followIosTextSize();

// 금액 가리기 — 첫 화면을 그리기 전에 저장해 둔 상태를 적용한다(가려 둔 금액이 시작할 때 잠깐 보이지 않게).
restoreHideAmounts();

const root = createRoot(document.getElementById('root')!);

// 시작 함수 — 보통은 boot(). "예시 데이터로 둘러보기"를 켠 실행이면 예시로 시작한다(demo/demoBoot.ts bootOrDemo — 메모리 저장소·네트워크 없음).
// 개발용 데모(`?demo=1`, dev 서버에서만 — demo/devDemo.ts)는 배포 빌드에선 import.meta.env.DEV가 false라 이 분기와 동적 import가 통째로 빠진다
// (그 파일의 표식 글자가 dist에 없음을 test/hardening.test.ts가 본다 — 노트 "개발용 데모").
const startup = createStartup({
  boot: () =>
    import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')
      ? import('./demo/devDemo').then((m) => m.devDemoBoot())
      : bootOrDemo(),
  reset: resetDeviceData,
});

root.render(
  <StrictMode>
    <LockGate>
      <StartupGate startup={startup}>
        <App />
      </StartupGate>
    </LockGate>
  </StrictMode>,
);
// 앱 잠금(LockGate)은 시작 화면보다 바깥 — 잠겨 있으면 시작 실패 화면의 [기록만 초기화]도 보이지 않는다. 시작(boot)은 증권사를 부르지 않으므로 잠긴 채로도 미리 돈다.
startAppLock();
void startup.start();
