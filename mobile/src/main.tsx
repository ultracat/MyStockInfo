import { StrictMode } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot } from './boot';
import { followIosTextSize } from './platform/iosTextScale';
import './mobile.css';

// 시작(boot.ts — 저장 파일 읽기 → Platform → 증권사 모듈 → 앱 안 전송)을 마친 뒤에만 렌더한다.
// 시작이 실패하면 짧은 문구만 보인다 — 오류 원문에는 파일 내용·키가 섞일 수 있어 화면·로그에 남기지 않는다(오류 종류만 로그).
// mobile.css의 플랫폼별 규칙([data-platform='ios'])용.
document.documentElement.dataset.platform = Capacitor.getPlatform();
// Android WebView는 OS 글자 크기를 스스로 따른다. iOS만 네이티브에서 배율을 받는다.
if (Capacitor.getPlatform() === 'ios') followIosTextSize();

const root = createRoot(document.getElementById('root')!);

// 개발용 데모(`?demo=1`, dev 서버에서만 — 가짜 데이터·네트워크 없음, src/demo/). 배포 빌드에선 import.meta.env.DEV가 false라 이 분기와
// 동적 import가 통째로 빠진다(데모 문자열이 dist에 없음을 빌드 뒤 grep으로 확인 — 노트 "개발용 데모").
const start =
  import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')
    ? import('./demo/demoBoot').then((m) => m.demoBoot())
    : boot();

start.then(
  () => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  },
  (err: unknown) => {
    console.error('[mobile] 시작 실패:', err instanceof Error ? err.name : typeof err);
    root.render(<p role="alert">앱을 시작하지 못했습니다. 앱을 완전히 닫았다가 다시 열어 주세요.</p>);
  },
);
