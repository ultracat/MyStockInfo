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
/** 휴대폰용 시트·파일의 AccountLabels 탭 — 맨 뒤에 세금 유형(ISA·PENSION_SAVINGS·IRP, 일반 계좌는 빈칸). 폰의 예상 배당이 이 계좌들의 국내 세금을
 *  떼지 않게 한다. 필수 컬럼은 위 네 개뿐이라 옛 폰·옛 시트도 그대로 읽힌다(schemaVersion 1). */
export const PHONE_ACCOUNT_LABELS_SHEET_HEADER = [...ACCOUNT_LABELS_SHEET_HEADER, 'taxType'];
export const SNAPSHOTS_SHEET_HEADER = ['date', 'totalMarketValueKrw', 'totalPurchaseAmountKrw', 'totalProfitLossKrw'];
/** 휴대폰용 시트·파일의 Snapshots 탭 — 맨 뒤에 총자산(없는 날은 빈칸). 폰은 필수 컬럼을 `SNAPSHOTS_SHEET_HEADER`로만 보므로 옛 폰·옛 시트도
 *  그대로 읽힌다(schemaVersion 1). */
export const PHONE_SNAPSHOTS_SHEET_HEADER = [...SNAPSHOTS_SHEET_HEADER, 'totalAssetsKrw'];
/** PC가 달러 배당 원화 환산에 쓰는 월평균 USD/KRW(한국수출입은행) — 폰에는 그 키가 없어 이 탭으로 받는다(달러 배당이 있는 달만). */
export const FX_MONTHLY_SHEET_HEADER = ['month', 'usdKrwRate'];
/**
 * 관심종목 — 폰의 관심종목 화면만 읽는다. `order`는 등록 순서(1부터, 순서만 바뀌어도 자동 내보내기가 알아채게 컬럼으로 둔다),
 * 목표가는 계획(planner.json `watchTargets`)의 값이고 없으면 빈칸. 현재가·메모는 넣지 않는다.
 * 옛 폰은 이 탭을 읽지 않고, 이 탭이 없는 옛 시트·파일은 새 폰이 "PC 앱 업데이트"를 안내한다(schemaVersion 1 그대로).
 */
export const WATCHLIST_SHEET_HEADER = ['order', 'symbol', 'name', 'market', 'currency', 'addedAt', 'targetAbove', 'targetBelow'];
export const META_SHEET_HEADER = ['key', 'value'];
/**
 * Meta 키 앞부분 — `holdingsFetchedAt.<증권사>` = 그 API 증권사의 내보낸 보유 행을 PC가 증권사에서 마지막으로 받은 시각(ISO, 가장 오래된 행).
 * `exportedAt`은 다른 데이터만 바뀌어도 새로워지므로 보유 값의 나이가 아니다. 있을 수도 없을 수도 있는 줄이다 — 모르는 키는 옛 폰이 무시하고,
 * 줄이 없는 옛 시트·파일은 새 폰이 `exportedAt`으로 본다(schemaVersion 1 그대로).
 */
export const META_HOLDINGS_FETCHED_PREFIX = 'holdingsFetchedAt.';
export const SHEET_SCHEMA_VERSION = 1;

export type SheetDataType = 'holdings' | 'trades' | 'dividends';

export const SHEET_DATA_TYPES: SheetDataType[] = ['holdings', 'trades', 'dividends'];

export type SheetTab = SheetDataType | 'accountLabels' | 'snapshots' | 'fxMonthly' | 'watchlist' | 'meta';

export const SHEET_TAB_TITLES: Record<SheetTab, string> = {
  holdings: 'Holdings',
  trades: 'Trades',
  dividends: 'Dividends',
  accountLabels: 'AccountLabels',
  snapshots: 'Snapshots',
  // 휴대폰용 시트의 탭 순서(새로 만들 때) — Meta는 맨 끝.
  fxMonthly: 'FxMonthly',
  watchlist: 'Watchlist',
  meta: 'Meta',
};
