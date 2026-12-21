import type { NextFunction, Request, Response, Router } from 'express';
import { validateRoutes, type CoreReply, type CoreRequest, type RouteDef } from './core/http';
import { tokenRevokedReply, unhandledErrorReply } from './core/errors';

// 데스크톱: 코어 라우트 표(RouteDef[])를 Express 라우터에 꽂는다. 등록 순서 = 배열 순서(Express 첫 일치 규칙 그대로).
// 오류 계약: 핸들러가 던진 오류는 next(err) → server.ts의 expressErrorHandler(아래) — 예전 Express 라우트가 던졌을 때와 바이트 단위로 같다
// (밀려남 409, 그 밖 500 + `[server] Unhandled error:` 로그). 증권사 오류를 502로 내고 싶은 라우트는 스스로 `catch (e) { return toErrorReply(e); }`.

/** Express `req.query`(기본 'simple' 파서 — 문자열 또는 배열)에서 문자열만 남긴다 — 배열·객체는 undefined. */
function stringQuery(query: Request['query']): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(query)) out[k] = typeof v === 'string' ? v : undefined;
  return out;
}

/** CoreReply를 Express 응답으로 — `json` 없으면 본문 없이 끝낸다(204 등). */
export function sendCoreReply(res: Response, reply: CoreReply): void {
  if (reply.json === undefined) res.status(reply.status).end();
  else res.status(reply.status).json(reply.json);
}

/** 경로 문법이 잘못된 표는 여기서(앱 시작 때) 던진다. */
export function mountCoreRoutes(router: Router, routes: RouteDef[]): void {
  validateRoutes(routes);
  for (const route of routes) {
    const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete';
    router[method](route.path, async (req, res, next) => {
      const coreReq: CoreRequest = { params: { ...req.params } as Record<string, string>, query: stringQuery(req.query), body: req.body };
      let reply: CoreReply;
      try {
        reply = await route.handler(coreReq);
      } catch (err) {
        next(err);
        return;
      }
      sendCoreReply(res, reply);
    });
  }
}

/**
 * 마지막 안전망(server.ts가 맨 끝에 꽂는다): try/catch 없이 던진 라우트가 Express 기본 HTML 오류 페이지로 떨어지지 않게 JSON으로 —
 * 화면이 "요청 실패: 500"만 보이지 않도록 진짜 문구를 주고, 서버 쪽엔 스택을 남긴다. 본문은 core/errors.ts의 unhandledErrorReply와 같다.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function expressErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  // 밀려남(다른 기기가 같은 키로 새로 발급)은 예상한 상태라 스택을 찍지 않고 409로.
  const revoked = res.headersSent ? null : tokenRevokedReply(err);
  if (revoked) {
    sendCoreReply(res, revoked);
    return;
  }
  console.error('[server] Unhandled error:', err);
  if (res.headersSent) return;
  // 응답 문장도 로그처럼 긴 숫자열(계좌번호 등)을 가린다(2026-11-19 보안 리뷰). 증권사 오류도 여기선 500.
  sendCoreReply(res, unhandledErrorReply(err));
}
