import type { ApiBrokerId } from './types';
/**
 * Shared shape of every broker's API error (`status` + raw `body`) — check for it with `isBrokerApiError`.
 *
 * 증권사 API 오류의 공통 모양(`status`와 응답 본문 원문 `body`) — `isBrokerApiError`로 가린다.
 */
export interface BrokerApiError extends Error {
  /** HTTP status code of the failed broker response. / 실패한 응답의 HTTP 상태 코드. */
  status: number;
  /** Raw response body text. / 응답 본문 원문. */
  body: string;
}

/**
 * Type guard: `true` for errors carrying a numeric `status` and string `body` (a broker API error). Mapping it to an
 * HTTP response is up to the consumer.
 *
 * 증권사 API 오류(`status`·`body`를 가진 오류)인지 — HTTP 응답으로 바꾸는 일은 쓰는 쪽이 한다. */
export function isBrokerApiError(err: unknown): err is BrokerApiError {
  return (
    err instanceof Error &&
    typeof (err as Partial<BrokerApiError>).status === 'number' &&
    typeof (err as Partial<BrokerApiError>).body === 'string'
  );
}

/**
 * Thrown when no credentials are stored for a broker (`credentials.get(broker)` from `configureBrokers` returned
 * nothing). The message assumes no particular UI; build user guidance from `broker`, `label` and `fields`.
 *
 * 자격증명이 없을 때 던진다 — `configureBrokers`의 `credentials.get(broker)`가 값을 주지 않았다.
 * 문구는 쓰는 쪽 화면을 가정하지 않는다. 사용자에게 보여 줄 안내는 `label`·`fields`로 쓰는 쪽이 만든다.
 */
export class BrokerCredentialsMissingError extends Error {
  constructor(
    /** Broker id. / 증권사 id. */
    readonly broker: ApiBrokerId,
    /** Broker name, e.g. '토스증권'. / 증권사 이름(예: '토스증권'). */
    readonly label: string,
    /** Required credential names, e.g. 'Client ID/Secret'. / 필요한 자격증명 이름(예: 'Client ID/Secret'). */
    readonly fields: string,
  ) {
    super(`${label} 자격증명이 없습니다(${fields}) — configureBrokers의 credentials가 '${broker}' 값을 돌려주는지 확인하세요.`);
    this.name = 'BrokerCredentialsMissingError';
  }
}

/**
 * Thrown under the `'throw'` token revocation policy (`BrokerDeps.tokenRevocation`) when the broker rejects a token that
 * has not expired yet — a new token for the same key was issued elsewhere. Every later call for that broker throws it
 * too, without network access, until `invalidateBrokerTokens(broker)` is called (= reconnect). It has no `status`/`body`,
 * so `isBrokerApiError` returns `false` for it.
 *
 * 토큰 무효화 정책이 `'throw'`일 때(`BrokerDeps.tokenRevocation`) 만료 전인 토큰을 증권사가 거절하면 던진다 — 같은 키로
 * 다른 곳에서 새로 발급했다. 그 뒤 그 증권사 호출도 `invalidateBrokerTokens(broker)`를 부를 때까지(= 다시 연결) 네트워크 없이
 * 이 오류를 던진다. `status`·`body`가 없어 `isBrokerApiError`는 `false`다.
 */
export class BrokerTokenRevokedError extends Error {
  constructor(
    /** Broker id. / 증권사 id. */
    readonly broker: ApiBrokerId,
  ) {
    super(`토큰이 다른 곳에서 새로 발급되어 무효화됐습니다(${broker}). 다시 연결하려면 invalidateBrokerTokens를 부르세요.`);
    this.name = 'BrokerTokenRevokedError';
  }
}
