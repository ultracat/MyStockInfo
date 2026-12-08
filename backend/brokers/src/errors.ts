/** Shared shape of TossApiError / KisApiError (and any future broker's). */
export interface BrokerApiError extends Error {
  status: number;
  body: string;
}

/** 증권사 API 오류(`status`·`body`를 가진 오류)인지 — HTTP 응답으로 바꾸는 일은 쓰는 쪽(앱 라우트)이 한다. */
export function isBrokerApiError(err: unknown): err is BrokerApiError {
  return (
    err instanceof Error &&
    typeof (err as Partial<BrokerApiError>).status === 'number' &&
    typeof (err as Partial<BrokerApiError>).body === 'string'
  );
}
