import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryPlatform, phase1Routes, platform, isPlatformConfigured, setPlatform, type RouteDef } from '@mystock/backend/core';
import { createInAppTransport, MOBILE_SILENT_SKIPS } from '../src/inAppTransport';

// 앱 안 전송 — 화면의 api.*가 HTTP 없이 코어 라우트를 부른다. 계좌·종목·금액은 가짜 값.

const ACCOUNT = '123-45-678901';
const UNSUPPORTED = { error: '모바일에서는 지원하지 않는 기능입니다.' };

const previous = isPlatformConfigured() ? platform() : null;
beforeEach(() => setPlatform(createMemoryPlatform()));
after(() => {
  if (previous) setPlatform(previous);
});

test('GET /planner: 코어 라우트가 200으로 답한다', async () => {
  const transport = createInAppTransport(phase1Routes);
  const res = await transport('GET', '/planner', undefined);
  assert.equal(res.status, 200);
  assert.equal(typeof res.json, 'object');
  assert.notEqual(res.json, null);
});

test('GET /holdings-store?broker=kb: 쿼리를 떼어 문자열만 넘기므로 걸러진다(반복 키는 걸러지지 않음)', async () => {
  const holding = { broker: 'kb', accountId: ACCOUNT, symbol: '000001', quantity: 1 };
  const other = { ...holding, broker: 'samsung', accountId: '987-65-432109' };
  platform().store<unknown[]>('holdings.json', []).write([holding, other]);
  const transport = createInAppTransport(phase1Routes);
  assert.deepEqual(await transport('GET', '/holdings-store?broker=kb', undefined), { status: 200, json: [holding] });
  assert.deepEqual((await transport('GET', '/holdings-store?broker=kb&broker=samsung', undefined)).json, [holding, other]);
});

test('응답은 복사본이다 — 화면이 고쳐도 저장소 값은 그대로(HTTP의 JSON 직렬화와 같게)', async () => {
  const holding = { broker: 'kb', accountId: ACCOUNT, symbol: '000001', quantity: 1 };
  platform().store<unknown[]>('holdings.json', []).write([holding]);
  const transport = createInAppTransport(phase1Routes);
  const res = await transport('GET', '/holdings-store', undefined);
  (res.json as { quantity: number }[])[0].quantity = 999;
  assert.deepEqual(platform().store<unknown[]>('holdings.json', []).read(), [holding]);
});

test('모바일에 없는 라우트(GET /backup)는 404 지원 안 함 문구', async () => {
  const transport = createInAppTransport(phase1Routes);
  assert.deepEqual(await transport('GET', '/backup', undefined), { status: 404, json: UNSUPPORTED });
  assert.deepEqual(await transport('DELETE', '/planner', undefined), { status: 404, json: UNSUPPORTED });
});

test('화면이 뒤에서 조용히 부르는 쓰기(POST /portfolio-snapshots)는 오류 없이 204', async () => {
  assert.ok(MOBILE_SILENT_SKIPS.some((s) => s.method === 'POST' && s.path === '/portfolio-snapshots'));
  const transport = createInAppTransport(phase1Routes);
  assert.deepEqual(await transport('POST', '/portfolio-snapshots', { date: '2026-01-01' }), { status: 204, json: undefined });
  // GET은 코어 라우트 그대로(빈 목록).
  assert.deepEqual(await transport('GET', '/portfolio-snapshots', undefined), { status: 200, json: [] });
});

test('화면이 뒤에서 부르는 선택 읽기(GET /market-info/index-monthly)는 그 라우트의 빈 결과(빈 객체) 200', async () => {
  assert.ok(MOBILE_SILENT_SKIPS.some((s) => s.method === 'GET' && s.path === '/market-info/index-monthly'));
  const transport = createInAppTransport(phase1Routes);
  assert.deepEqual(await transport('GET', '/market-info/index-monthly?months=13', undefined), { status: 200, json: {} });
});

test('핸들러가 던지면 데스크톱 전역 처리기와 같은 500 — 긴 숫자열은 가린다', async () => {
  const routes: RouteDef[] = [
    {
      method: 'GET',
      path: '/boom',
      handler: async () => {
        throw new Error('계좌 12345678901 조회 실패');
      },
    },
  ];
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logged.push(args.map(String).join(' '));
  let res;
  try {
    res = await createInAppTransport(routes)('GET', '/boom', undefined);
  } finally {
    console.error = original;
  }
  assert.equal(res.status, 500);
  const { error } = res.json as { error: string };
  assert.ok(!error.includes('12345678901'), error);
  assert.match(error, /^계좌 .+ 조회 실패$/);
  // 로그도 남기되(데스크톱 `[server] Unhandled error:`처럼) 긴 숫자열은 가린다
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^\[mobile\] Unhandled error: .*조회 실패/);
  assert.ok(!logged[0].includes('12345678901'), logged[0]);
});

test("'#' 뒤의 '?'는 쿼리가 아니다", async () => {
  const seen: unknown[] = [];
  const routes: RouteDef[] = [
    {
      method: 'GET',
      path: '/q',
      handler: async (req) => {
        seen.push(req.query);
        return { status: 204 };
      },
    },
  ];
  const transport = createInAppTransport(routes);
  await transport('GET', '/q#frag?broker=kb', undefined);
  await transport('GET', '/q?broker=kb#frag?x=1', undefined);
  assert.deepEqual(seen, [{}, { broker: 'kb' }]);
});

test('경로 매개변수·본문·쿼리가 핸들러에 넘어간다', async () => {
  const seen: unknown[] = [];
  const routes: RouteDef[] = [
    {
      method: 'POST',
      path: '/echo/:id',
      handler: async (req) => {
        seen.push(req);
        return { status: 200, json: { ok: true } };
      },
    },
  ];
  const body = { a: 1 };
  const res = await createInAppTransport(routes)('POST', '/echo/a%2Fb?x=1&y=a+b', body);
  assert.deepEqual(res, { status: 200, json: { ok: true } });
  assert.deepEqual(seen, [{ params: { id: 'a/b' }, query: { x: '1', y: 'a b' }, body }]);
  assert.notEqual((seen[0] as { body: unknown }).body, body, '본문도 복사본');
});

test('경로 문법이 잘못된 표는 만들 때 던진다', () => {
  const routes: RouteDef[] = [{ method: 'GET', path: '/bad/*rest', handler: async () => ({ status: 204 }) }];
  assert.throws(() => createInAppTransport(routes));
});
