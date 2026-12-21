import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryPlatform, phase1Routes, setPlatform } from '@mystock/backend/core';
import { setTransport } from '@frontend/api';
import { App } from './App';
import { createInAppTransport } from './inAppTransport';

// TODO(Task 4): boot()으로 바꾼다 — 파일 저장 Platform을 읽어 setPlatform → configureBrokers(네이티브 HTTP fetch) → setTransport를
// 마친 뒤에만 렌더한다. 지금은 메모리 Platform(앱을 끄면 사라짐)과 앱 안 전송만 꽂고 바로 렌더한다.
setPlatform(createMemoryPlatform());
setTransport(createInAppTransport(phase1Routes));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
