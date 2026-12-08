import { BrokerCredentialsMissingError } from '@ultracat/korea-broker-api';

/** 받침이 있으면 '을', 없으면 '를' — 한글이 아닌 끝 글자(예: Secret)는 '을'로 읽는다(패키지 분리 전 문구와 같게). */
function objectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return '을';
  return code % 28 === 0 ? '를' : '을';
}

/**
 * 화면에 보여 줄 오류 문장. 증권사 패키지는 쓰는 쪽 화면을 모르므로 자격증명 없음은 중립 문구로 던진다 —
 * 앱은 여기서 "설정 화면에서 … 입력" 안내로 바꾼다(패키지 분리 전 문구와 같다, 2026-12-08).
 */
export function userErrorMessage(err: unknown): string {
  if (err instanceof BrokerCredentialsMissingError) {
    return `${err.label} API 키가 설정되지 않았습니다. 설정 화면에서 ${err.fields}${objectParticle(err.fields)} 입력해주세요.`;
  }
  return err instanceof Error ? err.message : '알 수 없는 서버 오류가 발생했습니다.';
}
