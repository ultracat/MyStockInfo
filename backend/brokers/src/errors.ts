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
