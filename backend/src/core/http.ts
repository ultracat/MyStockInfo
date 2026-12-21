// 프레임워크 없는 라우트 정의 — 코어 라우트는 Express를 모른다. 데스크톱은 expressAdapter.ts의 mountCoreRoutes로 Express에 꽂고,
// 모바일은 같은 표를 matchRoute로 앱 안에서 부른다.
// ⚠ 이 파일(과 core/** 전체)은 node:*·electron·express를 import하지 않는다 — 모바일 WebView에서도 돌아야 한다.

export interface CoreRequest {
  /** 경로 매개변수(퍼센트 인코딩을 푼 값 — Express `req.params`와 같다). */
  params: Record<string, string>;
  /** 쿼리 — **문자열만** 담는다(`?a=1&a=2` 같은 배열·객체는 undefined). 지금 라우트들이 `typeof req.query.x === 'string'`으로만 읽던 것과 같다. */
  query: Record<string, string | undefined>;
  body: unknown;
}

/** `json` 없음 = 본문 없음(204 등). */
export interface CoreReply {
  status: number;
  json?: unknown;
}

export type CoreHandler = (req: CoreRequest) => Promise<CoreReply>;

/** `path`는 '/api' 아래, Express 문법 중 정적 세그먼트와 `:param`만('/holdings/:broker/:accountId'). */
export interface RouteDef {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  handler: CoreHandler;
}

export const ok = (json: unknown): CoreReply => ({ status: 200, json });
export const noContent = (): CoreReply => ({ status: 204 });
export const fail = (status: number, error: string): CoreReply => ({ status, json: { error } });

/**
 * 쿼리를 CoreRequest.query 모양으로 — **값이 문자열 하나인 키만** 남긴다(반복 키 `?a=1&a=2`·객체는 undefined).
 * 데스크톱 Express 어댑터(`req.query` 객체)와 모바일 라우터·테스트(`'?a=1'`·`URLSearchParams`)가 같은 규칙을 쓰게 여기 하나로 둔다.
 * 문자열은 앞의 '?'를 떼고 URLSearchParams로 푼다('+' = 공백, 퍼센트 인코딩 풂 — Express 기본 'simple' 파서와 같다).
 */
export function parseQuery(search: string | URLSearchParams | Record<string, unknown>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if (typeof search === 'string' || search instanceof URLSearchParams) {
    const params = typeof search === 'string' ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search) : search;
    for (const k of new Set(params.keys())) {
      const all = params.getAll(k);
      out[k] = all.length === 1 ? all[0] : undefined;
    }
    return out;
  }
  for (const [k, v] of Object.entries(search)) out[k] = typeof v === 'string' ? v : undefined;
  return out;
}

// ─── 경로 일치 ─────────────────────────────────────────────────────────────────────────────────────────────
// Express 5 기본 설정(router 2 + path-to-regexp 8, 'case sensitive routing'·'strict routing' 꺼짐)과 같은 답을 낸다 — test/coreHttp.test.ts가
// 진짜 Express와 나란히 비교한다:
// - 등록 순서대로 첫 일치(정적 경로를 매개변수 경로보다 먼저 두면 정적이 이긴다).
// - 정적 세그먼트는 대소문자를 가리지 않는다. 매개변수 값은 받은 그대로(대소문자 유지)에 decodeURIComponent.
// - 끝 슬래시 **하나**는 있어도 없어도 된다('/accounts/' = '/accounts'). 두 개 이상·빈 세그먼트('/a//b')는 불일치.
// - `:param`은 빈 문자열이 아닌 한 세그먼트('/' 없음).
// 지원하지 않는 것: 와일드카드(`*name`)·선택(`{...}`)·정규식·`?` 문법 — 쓰면 던진다. HEAD → GET 대응도 없다(Express는 GET 라우트가 HEAD도 받는다).
// 깨진 퍼센트 인코딩 매개변수는 Express처럼 URIError("Failed to decode param '…'")를 던진다(데스크톱에선 전역 처리기 → 500).

type Segment = { param: string } | { literal: string };

const PARAM_RE = /^:([A-Za-z_$][A-Za-z0-9_$]*)$/;
const UNSUPPORTED_RE = /[*{}()?+\\]/;
const compiled = new WeakMap<RouteDef, Segment[]>();

/** 끝 슬래시 하나를 떼고 '/'로 나눈다 — '/'·''는 빈 배열 한 칸(['']). */
function splitPath(path: string): string[] {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
  return trimmed.split('/');
}

function compile(route: RouteDef): Segment[] {
  const cached = compiled.get(route);
  if (cached) return cached;
  if (UNSUPPORTED_RE.test(route.path)) throw new Error(`지원하지 않는 경로 문법입니다(정적 세그먼트와 :param만): ${route.path}`);
  const segments = splitPath(route.path).map((s): Segment => {
    if (s.startsWith(':')) {
      const m = PARAM_RE.exec(s);
      if (!m) throw new Error(`지원하지 않는 경로 문법입니다(정적 세그먼트와 :param만): ${route.path}`);
      return { param: m[1] };
    }
    return { literal: s.toLowerCase() };
  });
  compiled.set(route, segments);
  return segments;
}

function decodeParam(val: string): string {
  if (!val.includes('%')) return val;
  try {
    return decodeURIComponent(val);
  } catch (err) {
    if (err instanceof URIError) err.message = `Failed to decode param '${val}'`;
    throw err;
  }
}

/** 표 전체의 경로 문법을 한 번에 검사한다 — 잘못된 경로가 있으면 던진다(앱 시작 때 부른다: mountCoreRoutes·모바일 라우터). */
export function validateRoutes(routes: RouteDef[]): void {
  for (const route of routes) compile(route);
}

/** `path`는 '/api' 아래 경로(인코딩된 그대로 — `?쿼리`·`#조각`이 붙어 있으면 떼고 본다). 일치하는 첫 라우트와 매개변수, 없으면 null. */
export function matchRoute(
  routes: RouteDef[],
  method: string,
  path: string,
): { route: RouteDef; params: Record<string, string> } | null {
  const upper = method.toUpperCase();
  const end = path.search(/[?#]/);
  const parts = splitPath(end === -1 ? path : path.slice(0, end));
  for (const route of routes) {
    const segments = compile(route);
    if (route.method !== upper || segments.length !== parts.length) continue;
    const raw: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const part = parts[i];
      if ('param' in seg) {
        if (part === '') {
          matched = false;
          break;
        }
        raw[seg.param] = part;
      } else if (seg.literal !== part.toLowerCase()) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) params[k] = decodeParam(v);
    return { route, params };
  }
  return null;
}
