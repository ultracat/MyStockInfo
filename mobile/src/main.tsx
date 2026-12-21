import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot } from './boot';
import './mobile.css';

// 시작(boot.ts — 저장 파일 읽기 → Platform → 증권사 모듈 → 앱 안 전송)을 마친 뒤에만 렌더한다.
// 시작이 실패하면 짧은 문구만 보인다 — 오류 원문에는 파일 내용·키가 섞일 수 있어 화면·로그에 남기지 않는다(오류 종류만 로그).
const root = createRoot(document.getElementById('root')!);

boot().then(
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
