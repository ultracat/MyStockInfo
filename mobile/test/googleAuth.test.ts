import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGoogleAuth,
  GoogleAuthCanceledError,
  GoogleAuthRequiredError,
  SHEETS_READONLY_SCOPE,
  SHEETS_TOKEN_CACHE_MS,
  type GoogleAuthPlugin,
} from '../src/platform/googleAuth';

// Google 권한 JS 래퍼 — 네이티브 플러그인(MyStockGoogleAuth)을 가짜로 바꿔 캐시·무효화·비대화형·취소를 본다. 토큰은 가짜 값.

type AuthorizeOpts = Parameters<GoogleAuthPlugin['authorize']>[0];

function fakePlugin(reply: (opts: AuthorizeOpts, n: number) => Promise<{ accessToken?: string; needsResolution?: boolean }>) {
  const calls: AuthorizeOpts[] = [];
  const cleared: string[] = [];
  const signOuts = { count: 0 };
  const plugin: GoogleAuthPlugin = {
    authorize: (opts) => {
      calls.push(opts);
      return reply(opts, calls.length);
    },
    clearToken: ({ token }) => {
      cleared.push(token);
      return Promise.resolve();
    },
    signOut: () => {
      signOuts.count++;
      return Promise.resolve();
    },
  };
  return { plugin, calls, cleared, signOuts };
}

const token = (n: number) => Promise.resolve({ accessToken: `fake-token-${n}` });

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

test('범위는 spreadsheets.readonly 하나', () => {
  assert.equal(SHEETS_READONLY_SCOPE, 'https://www.googleapis.com/auth/spreadsheets.readonly');
});

test('받은 토큰을 55분 동안 다시 쓰고, 지나면 다시 받는다', async () => {
  const { plugin, calls } = fakePlugin((_o, n) => token(n));
  const c = clock();
  const auth = createGoogleAuth(() => plugin, { now: c.now });

  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-1');
  assert.deepEqual(calls[0], { scopes: [SHEETS_READONLY_SCOPE], interactive: true });
  c.advance(SHEETS_TOKEN_CACHE_MS - 1);
  assert.equal(await auth.getSheetsAccessToken({ interactive: false }), 'fake-token-1');
  assert.equal(calls.length, 1);
  assert.equal(SHEETS_TOKEN_CACHE_MS, 55 * 60 * 1000);

  c.advance(1);
  assert.equal(await auth.getSheetsAccessToken({ interactive: false }), 'fake-token-2');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].interactive, false);
});

test('무효화하면 캐시를 버리고 네이티브 캐시에서도 지운 뒤 다시 받는다', async () => {
  const { plugin, calls, cleared } = fakePlugin((_o, n) => token(n));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });

  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-1');
  await auth.invalidateSheetsToken();
  assert.deepEqual(cleared, ['fake-token-1']);
  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-2');
  assert.equal(calls.length, 2);
});

test('무효화는 네이티브 지우기가 실패해도 던지지 않는다', async () => {
  const { plugin } = fakePlugin((_o, n) => token(n));
  plugin.clearToken = () => Promise.reject(new Error('boom'));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await auth.getSheetsAccessToken();
  await auth.invalidateSheetsToken();
  await auth.invalidateSheetsToken(); // 캐시가 비어 있어도 그대로 끝난다
});

test('비대화형에서 권한 창이 필요하면 GoogleAuthRequiredError(창을 띄우지 않는다)', async () => {
  const { plugin, calls } = fakePlugin(() => Promise.resolve({ needsResolution: true }));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await assert.rejects(auth.getSheetsAccessToken({ interactive: false }), GoogleAuthRequiredError);
  assert.equal(calls[0].interactive, false);
});

test('사용자가 창을 닫으면(CANCELED) 취소 오류 — 권한 필요 오류와 구분된다', async () => {
  const { plugin } = fakePlugin(() => Promise.reject(Object.assign(new Error('canceled'), { code: 'CANCELED' })));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await assert.rejects(auth.getSheetsAccessToken(), (err: unknown) => {
    assert.ok(err instanceof GoogleAuthCanceledError);
    assert.ok(!(err instanceof GoogleAuthRequiredError));
    return true;
  });
});

test('그 밖의 실패는 그대로 던지고 캐시하지 않는다', async () => {
  const { plugin, calls } = fakePlugin((_o, n) =>
    n === 1 ? Promise.reject(Object.assign(new Error('x'), { code: 'FAILED' })) : token(n),
  );
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await assert.rejects(auth.getSheetsAccessToken(), (err: unknown) => {
    assert.ok(!(err instanceof GoogleAuthCanceledError));
    assert.ok(!(err instanceof GoogleAuthRequiredError));
    return true;
  });
  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-2');
  assert.equal(calls.length, 2);
});

test('토큰 없는 성공 응답은 오류', async () => {
  const { plugin } = fakePlugin(() => Promise.resolve({}));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await assert.rejects(auth.getSheetsAccessToken());
});

test('동시에 부르면 네이티브 호출은 한 번(권한 창이 두 번 뜨지 않게)', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { plugin, calls } = fakePlugin(async (_o, n) => {
    await gate;
    return { accessToken: `fake-token-${n}` };
  });
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  const a = auth.getSheetsAccessToken();
  const b = auth.getSheetsAccessToken();
  release();
  assert.deepEqual(await Promise.all([a, b]), ['fake-token-1', 'fake-token-1']);
  assert.equal(calls.length, 1);
});

test('비대화형 요청이 진행 중일 때 대화형 요청은 따로 부른다(비대화형 결과가 권한 필요여도 창을 띄울 수 있게)', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { plugin, calls } = fakePlugin(async (o, n) => {
    if (!o.interactive) {
      await gate;
      return { needsResolution: true };
    }
    return { accessToken: `fake-token-${n}` };
  });
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  const quiet = auth.getSheetsAccessToken({ interactive: false });
  const loud = auth.getSheetsAccessToken();
  release();
  await assert.rejects(quiet, GoogleAuthRequiredError);
  assert.equal(await loud, 'fake-token-2');
  assert.equal(calls.length, 2);
});

test('받는 도중 무효화되면 그 결과는 돌려주되 캐시하지 않는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { plugin, calls } = fakePlugin(async (_o, n) => {
    if (n === 1) await gate;
    return { accessToken: `fake-token-${n}` };
  });
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  const first = auth.getSheetsAccessToken();
  await auth.invalidateSheetsToken();
  release();
  assert.equal(await first, 'fake-token-1');
  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-2');
  assert.equal(calls.length, 2);
});

test('연결 해제 — iOS(nativeSignOut)는 캐시를 버리고 네이티브 signOut까지 부른다', async () => {
  const { plugin, cleared, signOuts, calls } = fakePlugin((_o, n) => token(n));
  const auth = createGoogleAuth(() => plugin, { now: clock().now, nativeSignOut: true });
  await auth.getSheetsAccessToken();
  await auth.disconnect();
  assert.deepEqual(cleared, ['fake-token-1']);
  assert.equal(signOuts.count, 1);
  assert.equal(await auth.getSheetsAccessToken(), 'fake-token-2');
  assert.equal(calls.length, 2);
});

test('연결 해제 — 받아 둔 토큰이 없어도(앱을 새로 켠 뒤) iOS는 signOut을 부른다', async () => {
  const { plugin, cleared, signOuts } = fakePlugin((_o, n) => token(n));
  await createGoogleAuth(() => plugin, { nativeSignOut: true }).disconnect();
  assert.deepEqual(cleared, []);
  assert.equal(signOuts.count, 1);
});

test('연결 해제 — Android는 signOut을 부르지 않는다', async () => {
  const { plugin, signOuts } = fakePlugin((_o, n) => token(n));
  const auth = createGoogleAuth(() => plugin, { now: clock().now });
  await auth.getSheetsAccessToken();
  await auth.disconnect();
  assert.equal(signOuts.count, 0);
});

test('연결 해제 — 네이티브 signOut이 실패하면 알린다', async () => {
  const { plugin } = fakePlugin((_o, n) => token(n));
  const auth = createGoogleAuth(() => ({ ...plugin, signOut: () => Promise.reject(new Error('x')) }), { nativeSignOut: true });
  await assert.rejects(auth.disconnect());
});
