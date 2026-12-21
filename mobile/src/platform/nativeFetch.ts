import type { HttpOptions, HttpResponse } from '@capacitor/core';

// 증권사 요청용 `fetch` — WebView fetch 대신 네이티브 HTTP(`CapacitorHttp.request`)로 보낸다(증권사 서버는 CORS를 열어 주지 않는다).
// 전역 패치(`plugins.CapacitorHttp.enabled`)는 켜지 않는다: 패치된 fetch는 POST에서 signal·timeout을 무시한다(설계 조사 결과 1절).
// 그래서 이 함수를 증권사 라이브러리에 `configureBrokers({ fetch })`로 주입하고(boot.ts), 제한 시간은 네이티브 옵션으로,
// 중단은 AbortSignal로 직접 지킨다. 네이티브 요청 자체는 취소할 수 없다 — 중단되면 결과를 버릴 뿐(응답은 뒤에서 끝난다).
// 노트: mobile/notes/ (6단계)

export const NATIVE_FETCH_TIMEOUT_MS = 15_000;

/** 본문을 가질 수 없는 상태 코드 — new Response(body, { status })가 이 상태에 본문을 주면 던진다(1xx는 아래에서 먼저 거른다). */
const NULL_BODY_STATUS = new Set([204, 205, 304]);

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** 라이브러리가 보내는 본문은 문자열(JSON)과 URLSearchParams(토큰 발급 폼)뿐이다 — 그 밖은 네이티브 층이 제대로 못 보내므로 던진다. */
function requestBody(body: BodyInit | null | undefined, headers: Record<string, string>): string | undefined {
  if (body === null || body === undefined) return undefined;
  if (typeof body === 'string') {
    // 브라우저 fetch와 같은 기본값 — 네이티브 층이 content-type 없는 본문을 다르게 다루지 않게.
    headers['content-type'] ??= 'text/plain;charset=UTF-8';
    return body;
  }
  if (body instanceof URLSearchParams) {
    headers['content-type'] ??= 'application/x-www-form-urlencoded;charset=UTF-8';
    return body.toString();
  }
  throw new TypeError('네이티브 HTTP는 문자열·URLSearchParams 본문만 보낼 수 있습니다.');
}

/** 응답 본문 — `responseType: 'text'`로 받아도 JSON 응답은 네이티브 층이 이미 파싱해 줄 수 있다 → 다시 문자열로. */
function responseText(data: unknown): string {
  if (data === null || data === undefined) return '';
  return typeof data === 'string' ? data : JSON.stringify(data);
}

/** `signal`이 중단되면 `p`를 기다리지 않고 AbortError로 거부한다. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/**
 * `request`는 보통 `CapacitorHttp.request`(테스트는 가짜). `timeoutMs`(기본 15초)는 네이티브 `connectTimeout`·`readTimeout`으로 넘긴다 —
 * 본문 전체의 제한 시간은 라이브러리 fetchWithTimeout의 signal이 맡는다.
 */
export function createNativeFetch(
  request: (opts: HttpOptions) => Promise<HttpResponse>,
  opts: { timeoutMs?: number } = {},
): typeof fetch {
  const timeoutMs = opts.timeoutMs ?? NATIVE_FETCH_TIMEOUT_MS;
  const nativeFetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const signal = init.signal ?? undefined;
    if (signal?.aborted) throw abortError();
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const data = requestBody(init.body, headers);
    const pending = request({
      url: requestUrl(input),
      method: (init.method ?? 'GET').toUpperCase(),
      headers,
      data,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: 'text',
    });
    const res = signal ? await raceAbort(pending, signal) : await pending;
    // Response가 만들 수 없는 상태(0·1xx·600 이상)는 브라우저 fetch처럼 네트워크 오류로 — RangeError 대신.
    if (!Number.isInteger(res.status) || res.status < 200 || res.status > 599) throw new TypeError('network error');
    return new Response(NULL_BODY_STATUS.has(res.status) ? null : responseText(res.data), {
      status: res.status,
      headers: res.headers,
    });
  };
  return nativeFetch as typeof fetch;
}
