import './setup';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express, { Router } from 'express';
import { BrokerCredentialsMissingError, BrokerTokenRevokedError } from '@ultracat/korea-broker-api';
import { fail, matchRoute, noContent, ok, parseQuery, validateRoutes, type CoreRequest, type RouteDef } from '../src/core/http';
import { toErrorReply, unhandledErrorReply } from '../src/core/errors';
import { expressErrorHandler, mountCoreRoutes } from '../src/expressAdapter';
import { setNotifier } from '../src/alerts';
import { clearBrokerRevokedNotice } from '../src/brokerRevokedNotice';

// 모바일 5단계 Task 4 — 프레임워크 없는 라우트 정의(core/http.ts)·오류 → 응답(core/errors.ts)·Express 어댑터(expressAdapter.ts).
// matchRoute는 Express 5(router 2 + path-to-regexp 8, 기본 설정: 대소문자 무시·끝 슬래시 하나 허용)와 같은 답을 내는지 진짜 Express와 나란히 비교한다.
// 계좌·숫자는 가짜 값.

const FAKE_ACCOUNT = '1234567890';

// 일부러 오류 경로를 타므로 서버 쪽 오류 로그는 조용히 한다 — 첫 인자만 모아 두고 단언에 쓴다.
const realConsoleError = console.error;
let errorLogs: unknown[] = [];
console.error = (first: unknown) => {
  errorLogs.push(first);
};
after(() => {
  console.error = realConsoleError;
});

const echo = (path: string): RouteDef['handler'] => async (req) => ok({ path, params: req.params });

/** 등록 순서 = 우선순위(Express와 같은 첫 일치) — 정적 경로를 매개변수 경로보다 먼저 둔다. */
const ROUTES: RouteDef[] = [
  { method: 'GET', path: '/accounts', handler: echo('/accounts') },
  { method: 'GET', path: '/dividends/upcoming', handler: echo('/dividends/upcoming') },
  { method: 'GET', path: '/dividends/:broker', handler: echo('/dividends/:broker') },
  { method: 'GET', path: '/holdings/:broker/:accountId', handler: echo('/holdings/:broker/:accountId') },
  { method: 'POST', path: '/accounts/:broker/reconnect', handler: echo('/accounts/:broker/reconnect') },
  { method: 'PUT', path: '/settings/credentials/:broker', handler: echo('/settings/credentials/:broker') },
  { method: 'DELETE', path: '/settings/credentials/:broker', handler: echo('/settings/credentials/:broker') },
  { method: 'GET', path: '/', handler: echo('/') },
];

async function withApp<T>(routes: RouteDef[], fn: (base: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(express.json());
  const router = Router();
  mountCoreRoutes(router, routes);
  app.use('/api', router);
  app.use(expressErrorHandler); // server.ts와 같은 마지막 안전망
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    return await fn(`http://127.0.0.1:${port}/api`);
  } finally {
    server.close();
  }
}

test('matchRoute: 정적 경로가 먼저 등록되면 매개변수 경로보다 이긴다', () => {
  const m = matchRoute(ROUTES, 'GET', '/dividends/upcoming');
  assert.equal(m?.route.path, '/dividends/upcoming');
  assert.deepEqual(m?.params, {});
  // 순서를 뒤집으면 매개변수 경로가 먼저 잡는다(Express와 같다)
  const reversed = [ROUTES[2], ROUTES[1]];
  assert.equal(matchRoute(reversed, 'GET', '/dividends/upcoming')?.route.path, '/dividends/:broker');
});

test('matchRoute: :param을 뽑고 퍼센트 인코딩을 푼다', () => {
  const m = matchRoute(ROUTES, 'GET', '/holdings/toss/123-45%2F678901');
  assert.equal(m?.route.path, '/holdings/:broker/:accountId');
  assert.deepEqual(m?.params, { broker: 'toss', accountId: '123-45/678901' });
});

test('matchRoute: 메서드가 다르면 null, 메서드 대소문자는 가리지 않는다', () => {
  assert.equal(matchRoute(ROUTES, 'POST', '/holdings/toss/1'), null);
  assert.equal(matchRoute(ROUTES, 'get', '/holdings/toss/1')?.route.path, '/holdings/:broker/:accountId');
  assert.equal(matchRoute(ROUTES, 'DELETE', '/settings/credentials/kis')?.route.method, 'DELETE');
});

test('matchRoute: 끝 슬래시 하나는 허용, 둘·빈 세그먼트·남는 세그먼트는 불일치, 정적 부분은 대소문자 무시', () => {
  assert.equal(matchRoute(ROUTES, 'GET', '/accounts/')?.route.path, '/accounts');
  assert.equal(matchRoute(ROUTES, 'GET', '/accounts//'), null);
  assert.equal(matchRoute(ROUTES, 'GET', '/holdings/toss/'), null);
  assert.equal(matchRoute(ROUTES, 'GET', '/holdings//1'), null);
  assert.equal(matchRoute(ROUTES, 'GET', '/holdings/toss/1/extra'), null);
  assert.deepEqual(matchRoute(ROUTES, 'GET', '/HOLDINGS/Toss/1')?.params, { broker: 'Toss', accountId: '1' });
  assert.equal(matchRoute(ROUTES, 'GET', '')?.route.path, '/');
});

test('matchRoute: 경로에 붙은 ?쿼리·#조각은 떼고 본다', () => {
  assert.deepEqual(matchRoute(ROUTES, 'GET', '/holdings/toss/1?refresh=true')?.params, { broker: 'toss', accountId: '1' });
  assert.equal(matchRoute(ROUTES, 'GET', '/accounts/?x=1')?.route.path, '/accounts');
  assert.equal(matchRoute(ROUTES, 'GET', '/accounts#top')?.route.path, '/accounts');
  assert.equal(matchRoute(ROUTES, 'GET', '/dividends/upcoming?a=b#c')?.route.path, '/dividends/upcoming');
});

test('validateRoutes·mountCoreRoutes: 잘못된 경로 문법은 꽂을 때(시작 때) 던진다', () => {
  assert.doesNotThrow(() => validateRoutes(ROUTES));
  const bad: RouteDef[] = [...ROUTES, { method: 'GET', path: '/files/*rest', handler: echo('/files/*rest') }];
  assert.throws(() => validateRoutes(bad), /지원하지 않는 경로/);
  assert.throws(() => mountCoreRoutes(Router(), bad), /지원하지 않는 경로/);
});

test('matchRoute: 지원하지 않는 경로 문법(와일드카드·선택·정규식)은 던진다', () => {
  for (const path of ['/files/*rest', '/a{/:b}', '/a/:b(\\d+)', '/a/:b?']) {
    assert.throws(() => matchRoute([{ method: 'GET', path, handler: echo(path) }], 'GET', '/a/1'), /지원하지 않는 경로/);
  }
});

test('matchRoute는 같은 경로 표를 꽂은 Express와 같은 라우트·params를 고른다', async () => {
  const cases: Array<[string, string]> = [
    ['GET', '/accounts'],
    ['GET', '/accounts/'],
    ['GET', '/Accounts'],
    ['GET', '/accounts//'],
    ['GET', '/dividends/upcoming'],
    ['GET', '/dividends/UPCOMING'],
    ['GET', '/dividends/kis'],
    ['GET', '/dividends/kis/'],
    ['GET', '/holdings/toss/123-45%2F678901'],
    ['GET', '/holdings/toss/%ED%86%A0%EC%8A%A4'],
    ['GET', '/holdings/toss/'],
    ['GET', '/holdings//1'],
    ['GET', '/holdings/toss/1/extra'],
    ['POST', '/accounts/toss/reconnect'],
    ['POST', '/accounts/toss/reconnect/'],
    ['GET', '/accounts/toss/reconnect'],
    ['PUT', '/settings/credentials/kis'],
    ['DELETE', '/settings/credentials/kis'],
    ['GET', '/'],
    ['GET', '/nope'],
  ];
  await withApp(ROUTES, async (base) => {
    for (const [method, path] of cases) {
      const res = await fetch(base + path, { method });
      const expressResult = res.status === 404 ? null : ((await res.json()) as { path: string; params: Record<string, string> });
      const m = matchRoute(ROUTES, method, path);
      const coreResult = m ? { path: m.route.path, params: m.params } : null;
      assert.deepEqual(coreResult, expressResult, `${method} ${path}`);
    }
  });
});

test('toErrorReply: 밀려남은 409 + code, OS 알림은 증권사마다 한 번', () => {
  const notices: Array<{ title: string; body: string }> = [];
  setNotifier((title, body) => notices.push({ title, body }));
  clearBrokerRevokedNotice('toss');
  const expected = { status: 409, json: { error: '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.', code: 'BROKER_TOKEN_REVOKED', broker: 'toss' } };
  assert.deepEqual(toErrorReply(new BrokerTokenRevokedError('toss')), expected);
  assert.deepEqual(toErrorReply(new BrokerTokenRevokedError('toss')), expected);
  assert.deepEqual(notices, [{ title: '연결 끊김 — 토스증권', body: '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.' }]);
  clearBrokerRevokedNotice('toss');
});

test('toErrorReply: 증권사 오류는 502, 문구·본문의 긴 숫자열을 가린다', () => {
  const err = Object.assign(new Error(`계좌 ${FAKE_ACCOUNT} 조회 실패`), { status: 500, body: `{"msg":"계좌 ${FAKE_ACCOUNT} 없음"}` });
  const reply = toErrorReply(err);
  assert.equal(reply.status, 502);
  const body = reply.json as { error: string; detail: string };
  assert.deepEqual(Object.keys(body), ['error', 'detail']);
  assert.ok(!body.error.includes(FAKE_ACCOUNT) && !body.detail.includes(FAKE_ACCOUNT), JSON.stringify(body));
  assert.match(body.error, /#{10}/);
  assert.match(body.detail, /#{10}/);
});

test('toErrorReply: 그 밖은 500 + 화면용 문구(가림 적용)', () => {
  assert.deepEqual(toErrorReply(new Error(`계좌 ${FAKE_ACCOUNT} 실패`)), { status: 500, json: { error: '계좌 ########## 실패' } });
  assert.deepEqual(toErrorReply('문자열'), { status: 500, json: { error: '알 수 없는 서버 오류가 발생했습니다.' } });
  assert.deepEqual(toErrorReply(new BrokerCredentialsMissingError('toss', '토스증권', 'Client ID/Secret')), {
    status: 500,
    json: { error: '토스증권 API 키가 설정되지 않았습니다. 설정 화면에서 Client ID/Secret을 입력해주세요.' },
  });
});

test('unhandledErrorReply: 밀려남 409, 증권사 오류도 500(전역 처리기와 같다)', () => {
  setNotifier(() => {});
  clearBrokerRevokedNotice('toss');
  assert.equal(unhandledErrorReply(new BrokerTokenRevokedError('toss')).status, 409);
  clearBrokerRevokedNotice('toss');
  const err = Object.assign(new Error(`계좌 ${FAKE_ACCOUNT} 조회 실패`), { status: 500, body: 'x' });
  assert.deepEqual(unhandledErrorReply(err), { status: 500, json: { error: '계좌 ########## 조회 실패' } });
});

test('ok·noContent·fail 모양', () => {
  assert.deepEqual(ok({ a: 1 }), { status: 200, json: { a: 1 } });
  assert.deepEqual(noContent(), { status: 204 });
  assert.deepEqual(fail(409, '안 됨'), { status: 409, json: { error: '안 됨' } });
});

test('mountCoreRoutes: 쿼리는 문자열만(배열은 undefined), params·body를 넘기고 응답을 그대로 쓴다', async () => {
  let seen: CoreRequest | null = null;
  const routes: RouteDef[] = [
    {
      method: 'POST',
      path: '/echo/:id',
      handler: async (req) => {
        seen = req;
        return ok({ got: true });
      },
    },
    { method: 'DELETE', path: '/thing/:id', handler: async () => noContent() },
    { method: 'GET', path: '/bad', handler: async () => fail(400, '잘못된 요청') },
    {
      method: 'GET',
      path: '/throws',
      handler: async () => {
        throw new Error(`계좌 ${FAKE_ACCOUNT} 실패`);
      },
    },
  ];
  await withApp(routes, async (base) => {
    const r1 = await fetch(`${base}/echo/a%20b?x=1&arr=1&arr=2&empty=`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: 'v' }),
    });
    assert.equal(r1.status, 200);
    assert.deepEqual(await r1.json(), { got: true });
    assert.deepEqual(seen, { params: { id: 'a b' }, query: { x: '1', arr: undefined, empty: '' }, body: { k: 'v' } });

    const r2 = await fetch(`${base}/thing/1`, { method: 'DELETE' });
    assert.equal(r2.status, 204);
    assert.equal(await r2.text(), '');

    const r3 = await fetch(`${base}/bad`);
    assert.equal(r3.status, 400);
    assert.deepEqual(await r3.json(), { error: '잘못된 요청' });

    errorLogs = [];
    const r4 = await fetch(`${base}/throws`);
    assert.equal(r4.status, 500);
    assert.deepEqual(await r4.json(), { error: '계좌 ########## 실패' });
    assert.deepEqual(errorLogs, ['[server] Unhandled error:']);
  });
});

test('mountCoreRoutes: 핸들러가 던진 증권사 오류는 전역 처리기처럼 500(502 아님), 밀려남은 409·스택 로그 없음', async () => {
  setNotifier(() => {});
  clearBrokerRevokedNotice('toss');
  const routes: RouteDef[] = [
    {
      method: 'GET',
      path: '/broker-error',
      handler: async () => {
        throw Object.assign(new Error(`계좌 ${FAKE_ACCOUNT} 조회 실패`), { status: 503, body: `{"acct":"${FAKE_ACCOUNT}"}` });
      },
    },
    {
      method: 'GET',
      path: '/revoked',
      handler: async () => {
        throw new BrokerTokenRevokedError('toss');
      },
    },
  ];
  await withApp(routes, async (base) => {
    errorLogs = [];
    const r1 = await fetch(`${base}/broker-error`);
    assert.equal(r1.status, 500);
    assert.deepEqual(await r1.json(), { error: '계좌 ########## 조회 실패' });
    assert.deepEqual(errorLogs, ['[server] Unhandled error:']);

    errorLogs = [];
    const r2 = await fetch(`${base}/revoked`);
    assert.equal(r2.status, 409);
    assert.deepEqual(await r2.json(), { error: '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.', code: 'BROKER_TOKEN_REVOKED', broker: 'toss' });
    assert.deepEqual(errorLogs, []);
  });
  clearBrokerRevokedNotice('toss');
});

test('parseQuery: 문자열·URLSearchParams·Express req.query가 같은 규칙(반복 키·객체는 undefined, + = 공백)', () => {
  const expected = { x: '1', arr: undefined, empty: '', sp: 'a b', ko: '가짜' };
  const raw = '?x=1&arr=1&arr=2&empty=&sp=a+b&ko=%EA%B0%80%EC%A7%9C';
  assert.deepEqual(parseQuery(raw), expected);
  assert.deepEqual(parseQuery(raw.slice(1)), expected);
  assert.deepEqual(parseQuery(new URLSearchParams(raw)), expected);
  // Express 기본 'simple' 파서가 만드는 모양(반복 키 = 배열)
  assert.deepEqual(parseQuery({ x: '1', arr: ['1', '2'], empty: '', sp: 'a b', ko: '가짜', obj: { a: '1' } }), { ...expected, obj: undefined });
  assert.deepEqual(parseQuery(''), {});
});
