// kb 증권사 공개 입구 — 앱(backend/src)이 실제로 쓰는 것만 내보낸다. 나머지는 내부(린트가 막는다).
export { fetchKbPortfolio, fetchKbStockName, fetchKbTradeHistory, getKbLinkedAccountId, isKbConfigured } from './kbClient';
