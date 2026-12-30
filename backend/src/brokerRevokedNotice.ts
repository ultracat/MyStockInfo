// 증권사 연결 "다른 기기에 밀려남"(core/brokerConfig.ts BROKER_TOKEN_REVOCATION)을 OS 알림으로 이미 알렸는지 — 다시 연결 전까지 증권사마다 한 번.
// core/errors.ts(밀려남 409 응답 + 알림)와 brokerIds.ts(토큰 무효화 = 키 저장·삭제)가 함께 쓰려고 따로 뺐다 — 무거운 alerts.ts를
// 끌고 오지 않게(순환·코어 오염). 메모리에만 둔다: 토스 토큰도 메모리뿐이라 앱을 다시 켜면 새로 연결된다.
import type { ApiBrokerId } from '@ultracat/korea-broker-api';

const notified = new Set<ApiBrokerId>();

/** 이번이 처음이면 기록하고 true(알린다), 이미 알렸으면 false. */
export function markBrokerRevokedNotified(broker: ApiBrokerId): boolean {
  if (notified.has(broker)) return false;
  notified.add(broker);
  return true;
}

/** 토큰을 버릴 때(다시 연결·키 저장·삭제) — 다음에 또 밀려나면 다시 알린다. */
export function clearBrokerRevokedNotice(broker: ApiBrokerId): void {
  notified.delete(broker);
  resets++;
}

/** 지금 밀려나 있다고 아는 증권사가 있나 — 토큰이나 증권사는 건드리지 않는다. */
export function hasRevokedBroker(): boolean {
  return notified.size > 0;
}

let resets = 0;
/** 토큰을 버린 횟수(다시 연결·키 저장·삭제) — 긴 조회 앞뒤로 견줘 그 사이 계좌가 바뀌었을 수 있는지 본다(dailyNetWorth.ts). */
export function brokerResetCount(): number {
  return resets;
}

/** 화면 오류 문구와 OS 알림 본문이 같은 문장을 쓴다. */
export function brokerRevokedMessage(label: string): string {
  return `다른 기기에서 사용 중이라 ${label} 연결이 끊어졌습니다.`;
}
