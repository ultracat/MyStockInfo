import type { Response } from 'express';
import { isBrokerApiError } from '@ultracat/korea-broker-api';
import { redactText } from '@ultracat/korea-broker-api/util';
import { userErrorMessage } from '../userErrorMessage';

/** 증권사 어댑터 라우트 공용: 오류를 HTTP 응답으로 바꾼다. 증권사 모듈(brokers)은 Express를 모르게 두려고 앱 쪽에 있다(2026-12-08). */
export function handleBrokerApiError(err: unknown, res: Response): void {
  if (isBrokerApiError(err)) {
    console.error(`[broker] ${redactText(err.message)} (status ${err.status}):`, redactText(err.body));
    // 응답에도 server.ts 전역 오류 처리기와 같은 가리기를 건다 — 증권사 오류 본문엔 계좌번호·금액 같은 긴 숫자열이
    // 섞여 올 수 있고, 화면·스크린샷에 그대로 보이면 안 된다(2026-11-19 보안 리뷰와 같은 기준).
    res.status(502).json({ error: redactText(err.message), detail: redactText(err.body) });
    return;
  }
  res.status(500).json({ error: redactText(userErrorMessage(err)) });
}
