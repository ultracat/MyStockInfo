import { BROKER_LABELS } from './brokers';
import type { BrokerId } from './types';

// 증권사 오류 문구를 사용자 안내로 바꾸는 순수 함수(데스크톱·모바일 공용, 테스트: frontend/test/brokerErrors.test.ts).

/**
 * 허용 IP 밖에서 호출해 막힌 오류인지. 토스 Open API는 허용 IP 목록에 없는 곳에서 토큰 발급을 OAuth2 `access_denied`
 * ("IP address not allowed")로, 다른 호출은 403 `ip-not-allowed`로 막는다(공식 문서 오류 표). 휴대폰은 모바일 데이터(LTE)에서
 * 공인 IP가 계속 바뀌어 늘 여기에 걸린다 — 등록한 와이파이에서만 된다(2026-12-22 실기기에서 확인).
 */
export function isIpNotAllowed(message: string | null | undefined): boolean {
  if (!message) return false;
  return /IP address not allowed|ip-not-allowed|허용되지 않은 IP/i.test(message);
}

/** 허용 IP 오류일 때 덧붙일 안내 — PC·휴대폰 어느 쪽에서 읽어도 맞는 말로. */
export function ipNotAllowedHint(broker: BrokerId): string {
  const name = BROKER_LABELS[broker];
  const where = broker === 'toss' ? `${name} WTS의 설정 > Open API > 허용 IP 관리` : `${name} API 포털의 허용 IP 설정`;
  return (
    `${name}이 지금 네트워크의 IP를 허용하지 않았습니다. 등록해 둔 네트워크(집 와이파이 등)에서 다시 시도하거나, ${where}에 ` +
    '지금 공인 IP를 등록하세요. 휴대폰의 모바일 데이터는 IP가 계속 바뀌어 등록할 수 없습니다.'
  );
}

/** 목적격 조사 — 마지막 글자가 받침 있는 한글이면 '을', 아니면 '를'(한글이 아니면 '를'). */
export function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? '를' : '을';
  return '를';
}
