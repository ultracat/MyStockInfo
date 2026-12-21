// 외부 HTTP 요청 공용 — 제한 시간(기본 15초)을 건 fetch.
//
// 왜: 외부 서버가 응답을 주지 않으면 fetch는 끝없이 기다린다. 같은 요청은 여러 호출이 공유하고
// (responseCache의 withCache), 토큰 발급도 한 번을 공유하므로 요청 하나가 멈추면 그걸 기다리는 호출
// 전부가 같이 멈춘다. NH는 원래 15초였고(SDK는 10초) 같은 값을 쓴다.
//
// - **본문까지** 제한 시간 안에 받는다: 헤더만 오고 본문이 멈추는 경우도 있어서, 응답을 여기서 다 읽고
//   같은 상태·헤더로 다시 감싼 Response를 돌려준다(호출부는 평소처럼 res.text()/res.json()을 쓰면 된다).
//   JSON API 용도라 본문을 메모리에 다 올려도 문제없다 — 큰 파일 내려받기에는 쓰지 않는다.
// - 호출부가 넘긴 `signal`이 있으면 둘 중 먼저 끝나는 쪽으로 끊는다(AbortSignal.any). 호출부 signal로
//   끊긴 건 원래 오류(AbortError)를 그대로 던지고, 제한 시간으로 끊긴 것만 FetchTimeoutError로 바꾼다.
// - FetchTimeoutError는 status 0·body ''를 가진다 — errors.ts의 isBrokerApiError에 걸려, 쓰는 쪽이 다른 증권사 오류처럼
//   502 + 메시지로 내보낸다(NH·LS·DB의 "연결 오류"도 status 0을 쓴다). 메시지에 URL을 넣지 않는다
//   (NH 토큰 발급처럼 쿼리에 앱키가 실리는 요청이 있다).
// - 매번 `BrokerDeps.fetch ?? globalThis.fetch`를 읽어 부른다(테스트의 가짜 서버가 전역 fetch를 바꿔 끼운다). 이 파일은 '/util'로도
//   공개돼 configureBrokers 없이 쓰일 수 있으므로 설정 전엔 던지지 않고 전역 fetch로 간다.

import { brokerDeps, isBrokersConfigured } from '../config';

/**
 * Default request timeout of `fetchWithTimeout`, in milliseconds (15 s).
 *
 * `fetchWithTimeout`의 기본 제한 시간(ms, 15초).
 */
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

let defaultTimeoutMs = DEFAULT_FETCH_TIMEOUT_MS;

/**
 * Test helper: overrides the default timeout (ms) so timeout paths can be tested quickly; `null` restores 15 s.
 *
 * 테스트 전용 — 기본 제한 시간을 줄여 15초를 기다리지 않고 시간 초과 경로를 확인한다.
 */
export function setDefaultFetchTimeoutForTest(ms: number | null): void {
  defaultTimeoutMs = ms ?? DEFAULT_FETCH_TIMEOUT_MS;
}

/**
 * Thrown by `fetchWithTimeout` when the server did not deliver the full response within the time limit. Has
 * `status` 0 and `body` `''`, so `isBrokerApiError` matches it; the message names `label` but never the URL.
 *
 * 제한 시간 안에 응답(본문까지)을 받지 못하면 던진다 — status 0·body ''라 `isBrokerApiError`에 걸린다. 메시지에 URL은 넣지 않는다.
 */
export class FetchTimeoutError extends Error {
  readonly status = 0;
  readonly body = '';
  constructor(readonly label: string, readonly timeoutMs: number) {
    super(
      `${label} 서버가 ${Math.max(1, Math.round(timeoutMs / 1000))}초 안에 응답하지 않아 요청을 중단했습니다(시간 초과). ` +
        '네트워크 상태를 확인하고 잠시 후 다시 시도해주세요.'
    );
    this.name = 'FetchTimeoutError';
  }
}

/**
 * Type guard for `FetchTimeoutError`.
 *
 * `FetchTimeoutError`인지.
 */
export function isFetchTimeoutError(err: unknown): err is FetchTimeoutError {
  return err instanceof FetchTimeoutError;
}

/**
 * `RequestInit` plus a timeout and a label for error messages.
 *
 * `RequestInit`에 제한 시간과 오류 메시지용 이름을 더한 것.
 */
export interface FetchWithTimeoutInit extends RequestInit {
  /** Timeout in ms, covering headers and body; defaults to 15 s. / 제한 시간(ms). 없으면 15초. */
  timeoutMs?: number;
  /** Name of the remote side used in the timeout message. / 오류 메시지에 쓰는 상대 이름(예: "토스증권", "시세 조회"). */
  label?: string;
}

// 주입한 fetch가 있으면 그것, 없으면 전역 fetch. 전역 fetch는 브라우저에서 this가 바뀌면 "Illegal invocation"이라 감싸서 부른다.
function currentFetch(): typeof fetch {
  const injected = isBrokersConfigured() ? brokerDeps().fetch : undefined;
  return injected ?? ((input, init) => globalThis.fetch(input, init));
}

// 본문을 가질 수 없는 상태 코드 — new Response(body, { status })가 이 상태에 본문을 주면 던진다.
const NULL_BODY_STATUS = new Set([101, 103, 204, 205, 304]);

/**
 * `fetch` with a time limit (default 15 s) that covers the whole body: the body is read fully and returned as a new
 * `Response` with the same status and headers, so `res.text()`/`res.json()` work as usual (meant for JSON APIs, not
 * large downloads). A caller `signal` is honored too; aborts from it rethrow the original error.
 *
 * 제한 시간(기본 15초)을 건 fetch — 본문까지 제한 시간 안에 받아 같은 상태·헤더의 Response로 돌려준다.
 *
 * @throws {FetchTimeoutError} when the time limit is reached.
 */
export async function fetchWithTimeout(input: string | URL, init: FetchWithTimeoutInit = {}): Promise<Response> {
  const { timeoutMs = defaultTimeoutMs, label = '외부', ...rest } = init;
  // AbortSignal.timeout()은 타이머가 unref라, 응답 없는 요청 하나만 남은 프로세스는 시간 초과 전에 끝나 버린다(오류 없이).
  // 보통 setTimeout으로 루프를 붙잡고, 끝나면 반드시 지운다(정상 응답 뒤 제한 시간만큼 프로세스를 잡아 두지 않게).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('제한 시간 초과', 'TimeoutError')), timeoutMs);
  const timeout = controller.signal;
  const callerSignal = rest.signal ?? undefined;
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
  try {
    const res = await currentFetch()(input, { ...rest, signal });
    const buf = await res.arrayBuffer();
    return new Response(NULL_BODY_STATUS.has(res.status) ? null : buf, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } catch (err) {
    if (timeout.aborted && !callerSignal?.aborted) throw new FetchTimeoutError(label, timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
