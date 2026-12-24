import {
  matchRoute,
  parseQuery,
  redactText,
  tokenRevokedReply,
  unhandledErrorReply,
  validateRoutes,
  type CoreReply,
  type RouteDef,
} from '@mystock/backend/core';
import type { Transport, TransportResponse } from '@frontend/api';

// 앱 안 전송 — 화면(frontend/src/api.ts)의 요청을 HTTP 없이 코어 라우트 표에서 찾아 바로 부른다.
// 데스크톱 Express 어댑터(backend/src/expressAdapter.ts)와 같은 규칙: 쿼리는 parseQuery(문자열 하나인 키만), 던진 오류는 unhandledErrorReply
// (밀려남 409, 그 밖 500 + 긴 숫자열 가림 — 로그 `[mobile] Unhandled error:`도 가린다: 기기 로그(logcat)는 다른 앱·도구가 볼 수 있다). 본문·응답은 JSON으로 한 번 복사한다 — HTTP를 거치던 때처럼 화면이 받은 값을 고쳐도
// 저장소 값(read()가 돌려준 객체)이 바뀌지 않게.

const UNSUPPORTED: CoreReply = { status: 404, json: { error: '모바일에서는 지원하지 않는 기능입니다.' } };

/**
 * 모바일에 없지만 화면이 뒤에서 조용히 부르는 것 — 오류 배너 대신 쓰기는 204, 읽기는 그 라우트의 빈 응답 모양(200)으로 넘긴다.
 * - `POST /portfolio-snapshots`: 대시보드 진입 때 자동 저장(모바일 스냅숏은 Google Sheets만 쓴다 — 설계 5-1).
 * - `GET /market-info/index-monthly`: 대시보드 데이터(overviewStore)가 뒤에서 받는 코스피·코스닥 월말 종가 — 데스크톱 "지수와 비교" 표에만 쓰고
 *   모바일 대시보드엔 그 표가 없다. 데스크톱 라우트 응답은 `Record<지수, 월말 종가[]>`라 빈 결과는 `{}`(실패해도 이전 값을 두는 읽기라 화면엔 영향 없음).
 */
export const MOBILE_SILENT_SKIPS: ReadonlyArray<{ method: RouteDef['method']; path: string; reply: CoreReply }> = [
  { method: 'POST', path: '/portfolio-snapshots', reply: { status: 204 } },
  { method: 'GET', path: '/market-info/index-monthly', reply: { status: 200, json: {} } },
];

const silentSkipRoutes: RouteDef[] = MOBILE_SILENT_SKIPS.map(({ method, path, reply }) => ({ method, path, handler: async () => reply }));

function copyJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function toResponse(reply: CoreReply): TransportResponse {
  return { status: reply.status, json: copyJson(reply.json) };
}

/**
 * 라우트를 부르기 전에 한 번 — 답을 돌려주면 라우트 대신 그 답을 쓴다(null이면 그대로 진행). `path`는 쿼리를 뗀 경로.
 * boot.ts가 "보안 저장소 키 목록을 아직 못 읽음"을 여기서 다시 읽고, 그래도 안 되면 키 상태 요청을 오류로 답한다.
 */
export type TransportGuard = (method: string, path: string) => Promise<CoreReply | null>;

/** `routes`는 '/api' 아래 경로 표(보통 코어의 phase1Routes). 경로 문법이 잘못된 표는 여기서(앱 시작 때) 던진다. */
export function createInAppTransport(routes: RouteDef[], guard?: TransportGuard): Transport {
  validateRoutes(routes);
  validateRoutes(silentSkipRoutes);
  return async (method, path, body) => {
    try {
      const blocked = guard ? await guard(method, path.split(/[?#]/, 1)[0]) : null;
      if (blocked) return toResponse(blocked);
      const m = matchRoute(routes, method, path) ?? matchRoute(silentSkipRoutes, method, path);
      if (!m) return toResponse(UNSUPPORTED);
      const hash = path.indexOf('#');
      const beforeHash = hash === -1 ? path : path.slice(0, hash);
      const q = beforeHash.indexOf('?');
      const search = q === -1 ? '' : beforeHash.slice(q);
      const reply = await m.route.handler({ params: m.params, query: parseQuery(search), body: copyJson(body) });
      return toResponse(reply);
    } catch (err) {
      // 밀려남(다른 기기가 같은 키로 새로 발급)은 예상한 상태라 로그를 남기지 않는다 — 데스크톱 expressErrorHandler와 같게.
      const revoked = tokenRevokedReply(err);
      if (revoked) return toResponse(revoked);
      console.error('[mobile] Unhandled error:', redactText(err instanceof Error ? (err.stack ?? err.message) : String(err)));
      return toResponse(unhandledErrorReply(err));
    }
  };
}
