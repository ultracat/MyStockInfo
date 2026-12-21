import type { Request, Response, Router } from 'express';
import type { CoreReply, CoreRequest, RouteDef } from './core/http';
import { toErrorReply } from './core/errors';

// 데스크톱: 코어 라우트 표(RouteDef[])를 Express 라우터에 꽂는다. 등록 순서 = 배열 순서(Express 첫 일치 규칙 그대로).

/** Express `req.query`(기본 'simple' 파서 — 문자열 또는 배열)에서 문자열만 남긴다 — 배열·객체는 undefined. */
function stringQuery(query: Request['query']): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(query)) out[k] = typeof v === 'string' ? v : undefined;
  return out;
}

function send(res: Response, reply: CoreReply): void {
  if (reply.json === undefined) res.status(reply.status).end();
  else res.status(reply.status).json(reply.json);
}

export function mountCoreRoutes(router: Router, routes: RouteDef[]): void {
  for (const route of routes) {
    const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete';
    router[method](route.path, async (req, res) => {
      const coreReq: CoreRequest = { params: { ...req.params } as Record<string, string>, query: stringQuery(req.query), body: req.body };
      let reply: CoreReply;
      try {
        reply = await route.handler(coreReq);
      } catch (err) {
        reply = toErrorReply(err);
      }
      send(res, reply);
    });
  }
}
