import type { ApiBrokerId } from './types';
/** Shared shape of TossApiError / KisApiError (and any future broker's). */
export interface BrokerApiError extends Error {
  status: number;
  body: string;
}

/** 증권사 API 오류(`status`·`body`를 가진 오류)인지 — HTTP 응답으로 바꾸는 일은 쓰는 쪽이 한다. */
export function isBrokerApiError(err: unknown): err is BrokerApiError {
  return (
    err instanceof Error &&
    typeof (err as Partial<BrokerApiError>).status === 'number' &&
    typeof (err as Partial<BrokerApiError>).body === 'string'
  );
}

/**
 * 자격증명이 없을 때 던진다 — `configureBrokers`의 `credentials.get(broker)`가 값을 주지 않았다.
 * 문구는 쓰는 쪽 화면을 가정하지 않는다. 사용자에게 보여 줄 안내는 `label`·`fields`로 쓰는 쪽이 만든다.
 */
export class BrokerCredentialsMissingError extends Error {
  constructor(
    readonly broker: ApiBrokerId,
    /** 증권사 이름(예: '토스증권'). */
    readonly label: string,
    /** 필요한 자격증명 이름(예: 'Client ID/Secret'). */
    readonly fields: string,
  ) {
    super(`${label} 자격증명이 없습니다(${fields}) — configureBrokers의 credentials가 '${broker}' 값을 돌려주는지 확인하세요.`);
    this.name = 'BrokerCredentialsMissingError';
  }
}
