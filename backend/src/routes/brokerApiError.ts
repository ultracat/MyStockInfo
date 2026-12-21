import type { Response } from 'express';
import { BrokerTokenRevokedError, isBrokerApiError } from '@ultracat/korea-broker-api';
import { redactText } from '@ultracat/korea-broker-api/util';
import { notifyBrokerRevoked } from '../alerts';
import { brokerRevokedMessage } from '../brokerRevokedNotice';
import { KNOWN_BROKERS } from '../knownBrokers';
import { userErrorMessage } from '../userErrorMessage';

/**
 * 증권사 연결이 "다른 기기에 밀려남"(brokerSetup.ts tokenRevocation — 지금은 토스만)이면 409 + `code: 'BROKER_TOKEN_REVOKED'`로
 * 응답하고 OS 알림을 띄운다(다시 연결 전까지 한 번) → true. 프론트는 이 code로 배너·다시 연결을 보인다. 아니면 아무것도 안 하고 false.
 * handleBrokerApiError와 server.ts 전역 오류 처리기가 맨 앞에서 부른다.
 */
export function respondIfTokenRevoked(err: unknown, res: Response): boolean {
  if (!(err instanceof BrokerTokenRevokedError)) return false;
  const label = KNOWN_BROKERS.find((b) => b.id === err.broker)?.displayName ?? err.broker;
  notifyBrokerRevoked(err.broker, label);
  res.status(409).json({ error: brokerRevokedMessage(label), code: 'BROKER_TOKEN_REVOKED', broker: err.broker });
  return true;
}

/** 증권사 어댑터 라우트 공용: 오류를 HTTP 응답으로 바꾼다. 증권사 모듈(brokers)은 Express를 모르게 두려고 앱 쪽에 있다(2026-12-08). */
export function handleBrokerApiError(err: unknown, res: Response): void {
  if (respondIfTokenRevoked(err, res)) return;
  if (isBrokerApiError(err)) {
    console.error(`[broker] ${redactText(err.message)} (status ${err.status}):`, redactText(err.body));
    // 응답에도 server.ts 전역 오류 처리기와 같은 가리기를 건다 — 증권사 오류 본문엔 계좌번호·금액 같은 긴 숫자열이
    // 섞여 올 수 있고, 화면·스크린샷에 그대로 보이면 안 된다(2026-11-19 보안 리뷰와 같은 기준).
    res.status(502).json({ error: redactText(err.message), detail: redactText(err.body) });
    return;
  }
  res.status(500).json({ error: redactText(userErrorMessage(err)) });
}
