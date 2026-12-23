// 프론트엔드의 HOLDINGS_CSV_HEADER(Dashboard.tsx)/TRADES_CSV_HEADER(Trades.tsx)/
// DIVIDEND_CSV_HEADER(Dividends.tsx)와 컬럼 이름·순서를 그대로 맞춘다 — CSV
// export/import와 같은 모양이어야 두 경로를 오가며 데이터를 옮길 수 있다.
// 프론트/백엔드가 별도 워크스페이스라 상수를 공유할 수 없어 값만 동일하게 둔다.

export const HOLDINGS_SHEET_HEADER = [
  'broker',
  'accountId',
  'symbol',
  'quantity',
  'averagePurchasePrice',
  'lastPrice',
  'purchaseAmount',
  'marketValue',
  'profitLossAmount',
  'profitLossRate',
  'commission',
  'tax',
  'currency',
  'market',
  'memo',
];

/** 휴대폰용 시트의 Holdings 탭만 — 맨 뒤에 종목명을 더한다. 폰이 종목명을 매매 행에서만 얻으면 매매가 없는 보유는 코드만 보인다.
 *  PC의 "MyStock" 시트·CSV는 `HOLDINGS_SHEET_HEADER` 그대로다. 컬럼은 헤더 이름으로 찾으므로 예전 폰·예전 시트도 그대로 읽힌다(schemaVersion 1). */
export const PHONE_HOLDINGS_SHEET_HEADER = [...HOLDINGS_SHEET_HEADER, 'name'];

export const TRADES_SHEET_HEADER = [
  'broker',
  'accountId',
  'symbol',
  'name',
  'side',
  'quantity',
  'price',
  'amount',
  'currency',
  'executedAt',
  'commission',
  'tax',
  // 맨 뒤에 둔다 — 가져오기는 헤더 이름으로 컬럼을 찾으므로 이 컬럼이 없는
  // 예전 시트도 그대로 읽힌다(db/tradesStore.ts의 "중복 방지" 참고).
  'id',
];

// amount = 세후(실수령), tax = 원천징수 세금(선택, 맨 뒤 — 예전 시트도 그대로 읽힌다).
export const DIVIDENDS_SHEET_HEADER = ['broker', 'accountId', 'symbol', 'currency', 'amount', 'paidDate', 'memo', 'tax'];

// ---- 내보내기 전용 탭(폰이 읽는다) — PC 가져오기 대상이 아니라 `SheetDataType`에 넣지 않는다.
export const ACCOUNT_LABELS_SHEET_HEADER = ['broker', 'accountId', 'label', 'accountNumber'];
export const SNAPSHOTS_SHEET_HEADER = ['date', 'totalMarketValueKrw', 'totalPurchaseAmountKrw', 'totalProfitLossKrw'];
/** PC가 달러 배당 원화 환산에 쓰는 월평균 USD/KRW(한국수출입은행) — 폰에는 그 키가 없어 이 탭으로 받는다(달러 배당이 있는 달만). */
export const FX_MONTHLY_SHEET_HEADER = ['month', 'usdKrwRate'];
export const META_SHEET_HEADER = ['key', 'value'];
export const SHEET_SCHEMA_VERSION = 1;

export type SheetDataType = 'holdings' | 'trades' | 'dividends';

export const SHEET_DATA_TYPES: SheetDataType[] = ['holdings', 'trades', 'dividends'];

export type SheetTab = SheetDataType | 'accountLabels' | 'snapshots' | 'fxMonthly' | 'meta';

export const SHEET_TAB_TITLES: Record<SheetTab, string> = {
  holdings: 'Holdings',
  trades: 'Trades',
  dividends: 'Dividends',
  accountLabels: 'AccountLabels',
  snapshots: 'Snapshots',
  // 휴대폰용 시트의 탭 순서(새로 만들 때) — Meta는 맨 끝.
  fxMonthly: 'FxMonthly',
  meta: 'Meta',
};
