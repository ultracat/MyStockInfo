// 계좌번호 표기 맞추기 — 같은 계좌를 한쪽은 "123-45-678901", 다른 쪽은 "12345678901"처럼 적으면 문자열로는 다른 계좌가 된다.
// KB증권은 계좌번호를 API가 알려 주지 않아(자격증명의 세 번째 칸에 사용자가 적는다) PC와 휴대폰, CSV와 자격증명의 표기가 갈릴 수 있고,
// 그러면 같은 계좌가 두 계좌로 합계에 두 번 들어간다. 숫자와 구분 기호(하이픈·공백)로만 된 번호끼리만 비교한다 —
// 글자가 섞인 id(사용자가 붙인 이름 등)는 숫자가 같아도 다른 계좌로 둔다.
// 지금 쓰는 곳은 휴대폰의 시트 반영뿐이다(mobile/src/sheets/sheetImport.ts — 시트의 KB 계좌번호를 이 기기 키의 표기로). 데스크톱은 아직 문자열 그대로 비교한다
// (backend/notes/KB증권.md "계좌번호 표기" — 알려진 한계).

const NUMBER_ONLY = /^[\d\s-]+$/;
/** 이보다 짧은 숫자는 계좌번호로 보지 않는다(토스 accountSeq "1" 같은 내부 id가 우연히 겹치지 않게). */
const MIN_DIGITS = 6;

function digitsOf(id: string): string | null {
  const t = id.trim();
  if (!NUMBER_ONLY.test(t)) return null;
  const d = t.replace(/\D/g, '');
  return d.length >= MIN_DIGITS ? d : null;
}

/** 표기만 다른 같은 계좌번호인가(하이픈·공백 유무). 완전히 같은 문자열도 true. */
export function sameAccountNumber(a: string, b: string): boolean {
  if (a === b) return true;
  const da = digitsOf(a);
  return da !== null && da === digitsOf(b);
}
