import React from 'react';
import ReactDOM from 'react-dom/client';
import { restoreHideAmounts } from './hideAmounts';
import App from './App';
import './styles.css';

// 금액 가리기 — 첫 화면을 그리기 전에 저장해 둔 상태를 적용한다(가려 둔 금액이 시작할 때 잠깐 보이지 않게).
restoreHideAmounts();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
