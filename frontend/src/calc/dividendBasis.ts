/**
 * 배당이 들어간 타일의 "기준" 문구 — 대시보드와 종목별 수익 화면의 배당 금액은 기간(올해/누적)과 더하는 범위
 * (지금 보유 중인 계좌만 / 종목 기준 모든 계좌)가 서로 달라 숫자가 다르다. 기준을 타일에 직접 보여 줘서
 * 어느 숫자가 무엇인지 바로 알게 한다(2026-12-09 사용자 요청). 계산 규칙은 바꾸지 않는다 — 계좌별 매칭은 dividendMatch.ts.
 */

/** 대시보드 "총 손익금액 (배당 포함)"의 범위 한 줄. 계산: calc/overview.ts heldDividendTotal. */
export const HELD_DIVIDEND_SCOPE = '지금 보유 중인 계좌 기준';

/** 위 범위 줄의 ⓘ 설명 — title 툴팁은 Electron에서 안 뜨므로 help-tip(CSS 툴팁)으로 보여 준다. */
export const HELD_DIVIDEND_HELP =
  '지금 들고 있는 종목을, 그 종목을 들고 있는 계좌에서 받은 배당만 더합니다. 전량 매도한 종목과, 그 종목을 이제 갖고 있지 않은 계좌에서 받은 배당은 빠집니다. 종목별 수익 화면은 같은 종목이면 어느 계좌에서 받았든(기본으로 매도한 종목까지) 더하므로 금액이 더 클 수 있습니다.';

/** 종목별 수익 "총 수익" 타일의 ⓘ 설명. */
export const STOCK_RETURNS_DIVIDEND_HELP =
  '같은 종목이면 어느 계좌에서 받았든 배당을 모두 더합니다("매도 종목 포함"을 켜면 다 판 종목의 배당까지). 대시보드의 "총 손익금액 (배당 포함)"은 지금 그 종목을 들고 있는 계좌의 배당만 더하므로 금액이 다를 수 있습니다.';

/** 대시보드 연도 배당 타일의 제목·배지·기간 줄. 연도는 배당 카드의 연도 선택과 같이 움직인다. */
export function yearDividendBasis(year: number, thisYear: number): { title: string; badge: string; range: string } {
  const isThisYear = year === thisYear;
  return {
    title: isThisYear ? '올해 받은 배당금' : `${year}년 받은 배당금`,
    badge: `${year}년`,
    range: `1월 1일 ~ ${isThisYear ? '오늘' : '12월 31일'} · 모든 계좌·매도한 종목 포함`,
  };
}

/** 종목별 수익 "누적배당금" 타일의 범위 한 줄 — "매도 종목 포함" 체크에 따라 합계 범위가 바뀐다. */
export function stockReturnsDividendScope(includeSoldOut: boolean): string {
  return includeSoldOut ? '종목 기준 · 모든 계좌·매도한 종목 포함' : '종목 기준 · 지금 보유 종목, 모든 계좌';
}
