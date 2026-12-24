import { BrokerTokenRevokedError, isBrokerApiError } from '@ultracat/korea-broker-api';
import { redactText } from '@ultracat/korea-broker-api/util';
import { brokerRevokedMessage, markBrokerRevokedNotified } from '../brokerRevokedNotice';
import { KNOWN_BROKERS } from '../knownBrokers';
import { userErrorMessage } from '../userErrorMessage';
import { platform } from './platform';
import type { CoreReply } from './http';

// 오류 → 응답 변환. 데스크톱 Express 라우트(routes/brokerApiError.ts의 handleBrokerApiError)·server.ts 전역 처리기·코어 라우트(expressAdapter·모바일)가
// 같은 본문을 낸다. ⚠ alerts.ts를 import하지 않는다(배당 동기화·SQLite 등을 끌고 온다) — 알림은 platform().notify로.

/**
 * 밀려남 오류면 "연결 끊김" OS 알림을 띄우고 true — 다시 연결 전까지 증권사마다 한 번(brokerRevokedNotice.ts), 아니면 false.
 * 라우트 응답(아래 tokenRevokedReply)과, 오류를 삼키고 계속 가는 곳(알림용 시세·매수 유의사항·배당 동기화)이 같이 쓴다 — 창 없이 트레이에만
 * 있으면 라우트가 불리지 않아, 삼키는 쪽이 직접 부르지 않으면 알림이 조용히 멈춘다. 토큰을 다시 받지는 않는다(서로 밀어내기 방지).
 */
export function notifyIfTokenRevoked(err: unknown): err is BrokerTokenRevokedError {
  if (!(err instanceof BrokerTokenRevokedError)) return false;
  const label = brokerLabel(err.broker);
  if (markBrokerRevokedNotified(err.broker)) platform().notify(`연결 끊김 — ${label}`, brokerRevokedMessage(label));
  return true;
}

const brokerLabel = (broker: string): string => KNOWN_BROKERS.find((b) => b.id === broker)?.displayName ?? broker;

/**
 * 증권사 연결이 "다른 기기에 밀려남"(core/brokerConfig.ts BROKER_TOKEN_REVOCATION — 지금은 토스만)이면 409 + `code: 'BROKER_TOKEN_REVOKED'` →
 * 프론트는 이 code로 배너·다시 연결을 보인다. OS 알림은 다시 연결 전까지 증권사마다 한 번(brokerRevokedNotice.ts) — 종목·금액이 없는
 * 문구라 "알림에 종목·금액 숨기기"와 관계없이 그대로 보낸다(어느 증권사를 다시 연결해야 하는지 알아야 한다). 밀려남이 아니면 null.
 */
export function tokenRevokedReply(err: unknown): CoreReply | null {
  if (!notifyIfTokenRevoked(err)) return null;
  return { status: 409, json: { error: brokerRevokedMessage(brokerLabel(err.broker)), code: 'BROKER_TOKEN_REVOKED', broker: err.broker } };
}

/** 그 밖의 오류 — 500 + 화면용 문구. 긴 숫자열(계좌번호 등)을 가린다 — 화면·스크린샷에 증권사 오류 원문이 그대로 보이지 않게(2026-11-19 보안 리뷰). */
export function internalErrorReply(err: unknown): CoreReply {
  return { status: 500, json: { error: redactText(userErrorMessage(err)) } };
}

/**
 * 핸들러가 **잡지 않고 던진** 오류 — 데스크톱 server.ts 전역 처리기와 같은 응답: 밀려남 409, 그 밖은 전부 500(증권사 오류도 502가 아니다 —
 * 예전부터 try/catch 없이 던진 라우트의 응답이 그랬다). 모바일 라우터가 쓴다(데스크톱은 expressAdapter가 next(err) → expressErrorHandler).
 */
export function unhandledErrorReply(err: unknown): CoreReply {
  return tokenRevokedReply(err) ?? internalErrorReply(err);
}

/** 명시적으로 고르는 증권사 라우트용(예전 handleBrokerApiError 자리 — `catch (e) { return toErrorReply(e); }`): 밀려남 409 → 증권사 오류 502(문구·본문 가림, 서버 로그에도 가려서) → 그 밖 500. */
export function toErrorReply(err: unknown): CoreReply {
  const revoked = tokenRevokedReply(err);
  if (revoked) return revoked;
  if (isBrokerApiError(err)) {
    console.error(`[broker] ${redactText(err.message)} (status ${err.status}):`, redactText(err.body));
    // 증권사 오류 본문엔 계좌번호·금액 같은 긴 숫자열이 섞여 올 수 있다 — 화면에 그대로 보이면 안 된다.
    return { status: 502, json: { error: redactText(err.message), detail: redactText(err.body) } };
  }
  return internalErrorReply(err);
}
