import './setup';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { matchRoute, parseQuery, type CoreReply } from '../src/core/http';
import { platform, setPlatform } from '../src/core/platform';
import { createMemoryPlatform } from '../src/core/memoryPlatform';
import { parseUpcomingDividendsQuery, storeRoutes } from '../src/core/routes/stores';
import * as core from '../src/core';
import { markBrokerRevokedNotified } from '../src/brokerRevokedNotice';

// 모바일 5단계 Task 5 — 저장소만 읽는 1단계 GET을 Express 없이(matchRoute + 핸들러) 메모리 Platform으로 부른다.
// 응답 모양은 phase1Routes.test.ts(데스크톱 특성 테스트)와 같아야 한다. 계좌·종목·금액은 가짜 값.

const ACCOUNT = '123-45-678901';

const desktop = platform();
beforeEach(() => setPlatform(createMemoryPlatform()));
after(() => setPlatform(desktop));

/** '/api' 아래 경로(쿼리 포함)를 표에서 찾아 부른다 — 모바일 라우터가 할 일과 같다. 쿼리는 문자열만(반복 키는 undefined). */
async function call(method: string, url: string): Promise<CoreReply> {
  const m = matchRoute(storeRoutes, method, url);
  assert.ok(m, `${method} ${url} 일치하는 코어 라우트가 있어야 한다`);
  return m.route.handler({ params: m.params, query: parseQuery(url.includes('?') ? url.slice(url.indexOf('?')) : ''), body: undefined });
}

const DIVIDEND_A = {
  id: 'd1', broker: 'kb', accountId: ACCOUNT, symbol: '000001', name: '가짜전자', currency: 'KRW', amount: 500, paidDate: '2026-03-31', memo: null, tax: 77,
};
const DIVIDEND_B = { ...DIVIDEND_A, id: 'd2', symbol: 'FAKE', name: '가짜US', currency: 'USD', amount: 3, paidDate: '2026-04-15', tax: null };

test('GET /dividends: 메모리 저장소의 배당 2건이 데스크톱과 같은 모양으로(지급일 내림차순)', async () => {
  platform().store<unknown[]>('dividends.json', []).write([DIVIDEND_A, DIVIDEND_B]);
  assert.deepEqual(await call('GET', '/dividends'), { status: 200, json: [DIVIDEND_B, DIVIDEND_A] });
});

test('저장소 GET: 비어 있으면 빈 목록, broker·accountId 쿼리 거르기(배열 쿼리는 걸러지지 않음)', async () => {
  for (const p of ['/holdings-store', '/trades-store', '/dividends', '/account-labels', '/stock-links', '/portfolio-snapshots']) {
    assert.deepEqual(await call('GET', p), { status: 200, json: [] }, p);
  }
  const holding = { broker: 'kb', accountId: ACCOUNT, symbol: '000001', quantity: 1 };
  const other = { ...holding, broker: 'samsung', accountId: '987-65-432109' };
  platform().store<unknown[]>('holdings.json', []).write([holding, other]);
  assert.deepEqual((await call('GET', '/holdings-store?broker=kb')).json, [holding]);
  assert.deepEqual((await call('GET', `/holdings-store?accountId=${ACCOUNT}`)).json, [holding]);
  assert.deepEqual((await call('GET', '/holdings-store?broker=kb&broker=samsung')).json, [holding, other]);
});

test('GET /holdings-store/current: 키가 없는 API 증권사의 옛 행은 빼고 CSV 증권사 행은 준다', async () => {
  const kb = { broker: 'kb', accountId: ACCOUNT, symbol: '000001', quantity: 1, updatedAt: '2026-12-01T00:00:00.000Z' };
  platform().store<unknown[]>('holdings.json', []).write([kb, { ...kb, broker: 'toss', accountId: '1' }]);
  assert.deepEqual(await call('GET', '/holdings-store/current'), { status: 200, json: [kb] });
});

test('GET /dividends/upcoming: KIS 키가 없으면 available:false', async () => {
  assert.deepEqual(await call('GET', '/dividends/upcoming?months=12'), {
    status: 200,
    json: { items: [], available: false, builtAt: null, refreshing: false },
  });
});

test('/dividends/upcoming 쿼리 파싱 — 예전 Express 핸들러(Number(req.query.months))와 같다', () => {
  const p = (query: Record<string, string | undefined>) => parseUpcomingDividendsQuery(query);
  assert.deepEqual(p({}), { refresh: false, horizonMonths: undefined });
  assert.deepEqual(p({ months: '12' }), { refresh: false, horizonMonths: 12 });
  assert.deepEqual(p({ months: '1' }).horizonMonths, 1);
  assert.deepEqual(p({ months: '24' }).horizonMonths, 24);
  for (const bad of ['0', '25', '-3', '1.5', 'abc', '', undefined]) {
    assert.equal(p({ months: bad }).horizonMonths, undefined, String(bad));
  }
  // Number()의 관대한 파싱도 그대로(' 12 '·'0x0c'·'12e0' → 12) — 바꾸면 응답이 달라진다.
  assert.equal(p({ months: ' 12 ' }).horizonMonths, 12);
  assert.equal(p({ months: '0x0c' }).horizonMonths, 12);
  assert.equal(p({ months: '12e0' }).horizonMonths, 12);
  assert.equal(p({ refresh: 'true' }).refresh, true);
  for (const r of ['TRUE', '1', '', undefined]) assert.equal(p({ refresh: r }).refresh, false, String(r));
});

// ─── Task 8: 코어 입구(core/index.ts)만으로 — 모바일이 할 일 그대로(createMemoryPlatform + phase1Routes + matchRoute + parseQuery) ───
async function callCore(method: string, url: string, body: unknown = {}): Promise<CoreReply> {
  const m = core.matchRoute(core.phase1Routes, method, url);
  assert.ok(m, `${method} ${url} 일치하는 코어 라우트가 있어야 한다`);
  const q = url.indexOf('?');
  return m.route.handler({ params: m.params, query: core.parseQuery(q === -1 ? '' : url.slice(q)), body });
}

test('코어 입구: 메모리 Platform + phase1Routes로 대표 GET 5개(배당·보유 저장소·계좌 별칭·계획·환율 설정)가 Express 없이 성공', async () => {
  const writes: string[] = [];
  const holding = { broker: 'kb', accountId: ACCOUNT, symbol: '000001', quantity: 1 };
  core.setPlatform(core.createMemoryPlatform({ initialData: { 'dividends.json': [DIVIDEND_A], 'holdings.json': [holding] }, onWrite: (f) => writes.push(f) }));
  assert.deepEqual(await callCore('GET', '/dividends'), { status: 200, json: [DIVIDEND_A] });
  assert.deepEqual(await callCore('GET', '/holdings-store?broker=kb'), { status: 200, json: [holding] });
  assert.deepEqual(await callCore('GET', '/account-labels'), { status: 200, json: [] });
  const planner = await callCore('GET', '/planner');
  assert.equal(planner.status, 200);
  assert.equal(typeof planner.json, 'object');
  assert.deepEqual(await callCore('GET', '/settings/fx-rate'), { status: 200, json: { usdKrwRate: null } });
  assert.deepEqual(writes, [], 'GET은 저장소에 쓰지 않는다');
  assert.deepEqual(await callCore('POST', '/settings/fx-rate', { usdKrwRate: 1400 }), { status: 200, json: { usdKrwRate: 1400 } });
  assert.deepEqual(writes, ['settings.json'], '쓰기는 onWrite로 알린다(모바일 영속 저장 자리)');
  assert.deepEqual(await callCore('GET', '/settings/fx-rate'), { status: 200, json: { usdKrwRate: 1400 } });
});

test('createMemoryPlatform 자격증명: changed는 데스크톱과 같은 의미(처음 저장 false, 같은 값 false, 다른 값 true), get은 복사본', async () => {
  const p = core.createMemoryPlatform({ credentials: { kis: { appKey: 'a' } } });
  assert.deepEqual(p.credentials.list(), ['kis']);
  assert.deepEqual(await p.credentials.set('kis', { appKey: 'a' }), { changed: false });
  assert.deepEqual(await p.credentials.set('kis', { appKey: 'b' }), { changed: true });
  assert.deepEqual(await p.credentials.set('nh', { appKey: 'x' }), { changed: false });
  const got = await p.credentials.get('kis');
  got!.appKey = 'mutated';
  assert.deepEqual(await p.credentials.get('kis'), { appKey: 'b' });
  await p.credentials.clear('kis');
  assert.equal(p.credentials.has('kis'), false);
  assert.equal(core.invalidatesTokensOnSave('kis', false), false);
  assert.equal(core.invalidatesTokensOnSave('kis', true), true);
  assert.equal(core.invalidatesTokensOnSave('toss', false), true);
});

test('createMemoryPlatform 자격증명: 저장·삭제 뒤 토큰 무효화가 실제로 일어난다(밀려남 알림 기록이 풀림) — 바뀌지 않은 비토스 저장은 그대로', async () => {
  const p = core.createMemoryPlatform({ credentials: { toss: { clientId: 'a', clientSecret: 'b' }, kis: { appKey: 'k' } } });
  // markBrokerRevokedNotified: 기록이 없으면 true(이번에 기록), 이미 있으면 false — 무효화(invalidateTokensFor)가 기록을 지운다.
  markBrokerRevokedNotified('toss');
  await p.credentials.set('toss', { clientId: 'a', clientSecret: 'b' }); // 같은 값이어도 토스는 늘 무효화
  assert.equal(markBrokerRevokedNotified('toss'), true, '토스 같은 값 저장 → 기록 지워짐');
  await p.credentials.clear('toss');
  assert.equal(markBrokerRevokedNotified('toss'), true, '삭제 → 기록 지워짐');

  markBrokerRevokedNotified('kis');
  await p.credentials.set('kis', { appKey: 'k' });
  assert.equal(markBrokerRevokedNotified('kis'), false, '비토스 같은 값 저장 → 무효화 안 함');
  await p.credentials.set('kis', { appKey: 'k2' });
  assert.equal(markBrokerRevokedNotified('kis'), true, '비토스 바뀐 값 저장 → 기록 지워짐');
  await p.credentials.clear('kis');
  assert.equal(markBrokerRevokedNotified('kis'), true, '비토스 삭제 → 기록 지워짐');
});
