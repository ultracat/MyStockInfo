import type { Response } from 'express';
import { tokenRevokedReply, toErrorReply } from '../core/errors';
import type { CoreReply } from '../core/http';

// 남은 Express 라우트용 얇은 래퍼 — 본문·알림은 core/errors.ts가 정한다(코어 라우트와 같은 응답).

function send(res: Response, reply: CoreReply): void {
  res.status(reply.status).json(reply.json);
}

/**
 * 증권사 연결이 "다른 기기에 밀려남"이면 409 + `code: 'BROKER_TOKEN_REVOKED'`로 응답하고 OS 알림(다시 연결 전까지 한 번) → true.
 * 아니면 아무것도 안 하고 false. watchlist 라우트가 맨 앞에서 부른다.
 */
export function respondIfTokenRevoked(err: unknown, res: Response): boolean {
  const reply = tokenRevokedReply(err);
  if (!reply) return false;
  send(res, reply);
  return true;
}

/** 증권사 어댑터 라우트 공용: 오류를 HTTP 응답으로 바꾼다(밀려남 409 / 증권사 오류 502 / 그 밖 500 — core/errors.ts toErrorReply). */
export function handleBrokerApiError(err: unknown, res: Response): void {
  send(res, toErrorReply(err));
}
