import http from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import * as store from './store';
import { getGoogleClientCredentials, hasGoogleClientCredentials } from './clientCredentials';
// 요청마다 15초 제한 — 응답이 없으면 로그인 콜백·Sheets 내보내기가 끝없이 멈춘다(2026-11-26).
import { fetchWithTimeout } from '@ultracat/korea-broker-api/util';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

// spreadsheets 범위만으로 스프레드시트 생성/읽기/쓰기는 다 된다. drive.file은
// 오직 하나의 목적으로만 쓴다 — sheetsSync.ts의 ensureSpreadsheet()가 로컬에
// 저장된 spreadsheetId를 못 찾을 때(최초 연결, 또는 예전에 "연결 해제"가
// spreadsheetId까지 지워버리던 버그로 이미 중복 생성된 경우 등) 이름이
// "MyStock"인 기존 스프레드시트가 있는지 찾아 재사용하기 위해서다(그렇게 안
// 하면 매번 새 파일을 만들어 같은 이름의 파일이 계속 늘어남). drive.file은
// **이 앱이 만들었거나 사용자가 이 앱으로 연 파일만** 보이므로 검색 결과도 그
// 범위로 한정된다 — 찾으려는 "MyStock" 파일은 이 앱이 만든 것이라 충분하다.
// 예전엔 drive.readonly(사용자 Drive 전체 조회)를 썼는데, Google 공식 분류상
// drive.readonly는 "restricted"(가장 무거운 검증 대상), drive.file은
// "non-sensitive"(권장)라 바꿨다(2026-10-30, Drive/Sheets API scopes 문서 확인).
// 이메일은 Settings 화면에 연결된 계정을 표시하기 위한 것.
const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
];

const CONNECT_TIMEOUT_MS = 5 * 60 * 1000;

// 자동 내보내기처럼 사용자가 누르지 않은 작업은 브라우저를 띄우면 안 된다 — 이 안에서 부른 모든 Sheets·Drive 호출은
// 재로그인이 필요해지면 로그인 플로우 대신 오류를 던진다(invalid_grant·스코프 부족 둘 다 reconnectAndGetAccessToken을 거친다).
const nonInteractive = new AsyncLocalStorage<true>();

export function runNonInteractive<T>(fn: () => Promise<T>): Promise<T> {
  return nonInteractive.run(true, fn);
}

let afterConnect: (() => Promise<void>) | null = null;

/** 로그인이 끝난 직후 할 일(sheetsSync.ts가 저장해 둔 스프레드시트 확인을 건다 — 이 파일이 그쪽을 import하면 순환). */
export function setAfterConnect(fn: () => Promise<void>): void {
  afterConnect = fn;
}

export type ConnectStatus =
  | { state: 'idle' }
  | { state: 'waiting' }
  | { state: 'connected' }
  | { state: 'error'; message: string };

let currentStatus: ConnectStatus = { state: 'idle' };
let activeServer: http.Server | null = null;
// 연결 해제·클라이언트 변경 때마다 오른다 — 그 전에 시작한 로그인·토큰 갱신의 늦은 응답이 방금 지운 연결을 되살리지 않게,
// 응답을 기다린 뒤 저장하기 직전마다 확인한다(server.close()는 이미 도는 콜백을 멈추지 않는다).
let generation = 0;

function assertCurrent(started: number): void {
  if (started !== generation) throw new Error('Google 연결이 취소되었습니다. 다시 연결해 주세요.');
}

export function getConnectStatus(): ConnectStatus {
  return currentStatus;
}

/** 사용자가 설정에 OAuth 클라이언트(Client ID/Secret)를 넣었는지 — google/clientCredentials.ts. 없으면 연결 시도를 막는다. */
export function isClientConfigured(): boolean {
  // 파일이 있는지만 본다(복호화 없이) — 풀 수 없으면 연결 시도 때 알려 준다.
  return hasGoogleClientCredentials();
}

async function requireClient(): Promise<{ clientId: string; clientSecret: string }> {
  const c = await getGoogleClientCredentials();
  if (!c) throw new Error('Google OAuth 클라이언트(Client ID/Secret)가 없습니다. 설정 → Google Sheets 연동에서 먼저 넣어 주세요.');
  return c;
}

export function resetStatus(): void {
  currentStatus = { state: 'idle' };
}

/** 연결 해제(routes/google.ts의 disconnect)를 로그인 대기 중에 눌렀을 때, 열려
 *  있던 루프백 서버를 즉시 닫는다 — 없으면 최대 5분(CONNECT_TIMEOUT_MS) 동안
 *  불필요하게 포트를 붙잡고 있는다. 진행 중이던 토큰 요청의 결과도 버린다. */
export function cancelConnectFlow(): void {
  generation += 1;
  if (activeServer) closeServer(activeServer);
  resetStatus();
}

function getElectronShell(): typeof import('electron').shell | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as typeof import('electron');
    return electron?.shell ?? null;
  } catch {
    // Standalone (non-Electron) dev run — fall back to logging the URL.
    return null;
  }
}

function base64url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildAuthUrl(clientId: string, redirectUri: string, codeChallenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    // 매번 refresh_token을 받기 위해 강제로 동의 화면을 다시 띄운다 — 이게
    // 없으면 두 번째 연결부터는 Google이 refresh_token을 아예 안 내려줄 수 있다.
    prompt: 'consent',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    // 이 로그인 시도에서 만든 값만 콜백으로 받는다 — 다른 페이지가 이 루프백 콜백으로 남의 code를
    // 밀어 넣는 것(로그인 CSRF)을 막는다. PKCE가 이미 대부분 막지만 표준 권고대로 둘 다 쓴다.
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function fetchUserEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` }, label: 'Google' });
    if (!res.ok) return null;
    const body = (await res.json()) as { email?: string };
    return body.email ?? null;
  } catch {
    return null;
  }
}

function closeServer(server: http.Server): void {
  if (activeServer === server) activeServer = null;
  server.close();
}

async function exchangeCode(code: string, codeVerifier: string, redirectUri: string, started: number): Promise<void> {
  const client = await requireClient();
  const tokenRes = await fetchWithTimeout(TOKEN_URL, {
    method: 'POST',
    label: 'Google 로그인',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const body = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !body.access_token) {
    throw new Error(body.error_description ?? body.error ?? `토큰 교환 실패: ${tokenRes.status}`);
  }

  assertCurrent(started);
  await store.setTokens({
    refreshToken: body.refresh_token,
    accessToken: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
  });
  const email = await fetchUserEmail(body.access_token);
  assertCurrent(started);
  await store.setEmail(email);
  assertCurrent(started);
  await store.markNewConnection();
  assertCurrent(started);
  await afterConnect?.();
  assertCurrent(started);
}

const CALLBACK_SUCCESS_HTML =
  '<html><body style="font-family:sans-serif;padding:40px;">' +
  '<p>Google 계정 연결이 완료되었습니다. 이 창은 닫고 MyStock 앱으로 돌아가주세요.</p></body></html>';
const CALLBACK_FAILURE_HTML =
  '<html><body style="font-family:sans-serif;padding:40px;">' +
  '<p>Google 계정 연결에 실패했습니다. 이 창은 닫고 MyStock 앱에서 다시 시도해주세요.</p></body></html>';

/** 루프백 리디렉션 + PKCE로 OAuth 로그인을 시작한다 — 임시 로컬 서버를 임의
 *  포트에 띄우고 시스템 브라우저로 Google 로그인 페이지를 연다. 완료/실패 여부는
 *  `getConnectStatus()`를 폴링해서 확인한다(라우트가 이걸 그대로 응답). Client
 *  ID/Secret이 없으면(사용자가 설정에 아직 안 넣은 경우) 호출부
 *  (routes/google.ts)가 먼저 걸러낸다는 전제. */
export async function startConnectFlow(): Promise<void> {
  if (activeServer) return; // 이미 진행 중인 로그인 플로우가 있으면 중복 시작하지 않는다.
  const started = generation;
  const client = await getGoogleClientCredentials();
  if (!client) {
    currentStatus = { state: 'error', message: 'Google OAuth 클라이언트(Client ID/Secret)를 읽지 못했습니다. 설정에서 다시 넣어 주세요.' };
    return;
  }
  if (activeServer || started !== generation) return; // 위에서 기다리는 사이 다른 호출이 먼저 시작했거나 연결을 해제했을 수 있다

  const codeVerifier = base64url(crypto.randomBytes(32));
  const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
  const expectedState = base64url(crypto.randomBytes(16));

  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }

      // state가 다르면 이 로그인 시도의 응답이 아니다 — 무시하고(서버도 닫지 않음) 진짜 콜백을 계속 기다린다.
      if (url.searchParams.get('state') !== expectedState) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('잘못된 요청입니다.');
        return;
      }

      const code = url.searchParams.get('code');
      const errorParam = url.searchParams.get('error');
      const address = server.address();
      const redirectUri = address && typeof address !== 'string' ? `http://127.0.0.1:${address.port}/callback` : '';

      if (errorParam || !code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(CALLBACK_FAILURE_HTML);
        currentStatus = { state: 'error', message: errorParam ?? '인증 코드를 받지 못했습니다.' };
        closeServer(server);
        return;
      }

      try {
        await exchangeCode(code, codeVerifier, redirectUri, started);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(CALLBACK_SUCCESS_HTML);
        currentStatus = { state: 'connected' };
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(CALLBACK_FAILURE_HTML);
        // 취소된 로그인이면 상태는 이미 초기화됐거나 새로 시작한 로그인의 것이다 — 덮어쓰지 않는다.
        if (started === generation) currentStatus = { state: 'error', message: err instanceof Error ? err.message : '알 수 없는 오류' };
      } finally {
        closeServer(server);
      }
    })();
  });

  currentStatus = { state: 'waiting' };
  activeServer = server;

  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') {
      currentStatus = { state: 'error', message: '로컬 서버 포트를 확인하지 못했습니다.' };
      closeServer(server);
      return;
    }
    const redirectUri = `http://127.0.0.1:${address.port}/callback`;
    const authUrl = buildAuthUrl(client.clientId, redirectUri, codeChallenge, expectedState);
    const shell = getElectronShell();
    if (shell) {
      void shell.openExternal(authUrl);
    } else {
      console.log(`[google] 브라우저에서 다음 주소를 열어 Google 로그인을 완료해주세요:\n${authUrl}`);
    }
  });

  // 사용자가 브라우저 로그인 자체를 끝내지 않는 경우를 대비한 안전장치 — 로컬
  // 서버가 무한정 열려 있지 않게 한다.
  setTimeout(() => {
    if (activeServer === server) {
      currentStatus = { state: 'error', message: '로그인 대기 시간이 초과되었습니다. 다시 시도해주세요.' };
      closeServer(server);
    }
  }, CONNECT_TIMEOUT_MS).unref();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** refresh_token 자체가 죽었거나(Google이 `invalid_grant`로 응답 — 만료되었거나,
 *  사용자가 Google 계정 설정에서 이 앱의 접근 권한을 직접 취소한 경우) 스코프가
 *  부족할 때(`sheetsApi.ts`가 403 "insufficient authentication scopes"를 보고
 *  호출 — 코드에 스코프가 추가되기 전에 이미 연결해둔 오래된 refresh_token이
 *  전형적인 원인) 더 이상 조용히 갱신할 방법이 없다(refresh_token으로 access
 *  token만 새로 받아봐야 refresh_token 자체에 없는 스코프는 절대 생기지 않는다
 *  — 재동의 화면을 다시 띄우는 것 외엔 방법이 없음). Sheets 내보내기/가져오기
 *  도중 이 상태를 만나면 에러로 실패시키는 대신 로그인 플로우(`startConnectFlow`)를
 *  자동으로 다시 띄우고(시스템 브라우저가 열림, `prompt: 'consent'`라 매번 전체
 *  동의 화면이 뜬다) 완료될 때까지 기다린 뒤 새 액세스 토큰을 돌려준다 — 사용자는
 *  뜬 브라우저에서 로그인/동의만 다시 하면 되고, 설정 화면에서 수동으로 "연결
 *  해제 → 재연결"을 할 필요가 없다. */
export async function reconnectAndGetAccessToken(): Promise<string> {
  if (nonInteractive.getStore()) {
    throw new Error('Google 로그인이 만료되었거나 권한이 부족합니다. 설정에서 연결을 해제한 뒤 다시 연결해 주세요.');
  }
  await store.clearAccount();
  const started = generation;
  await startConnectFlow();

  const POLL_INTERVAL_MS = 1000;
  const start = Date.now();
  while (Date.now() - start < CONNECT_TIMEOUT_MS) {
    await sleep(POLL_INTERVAL_MS);
    assertCurrent(started); // 그사이 "연결 해제"를 눌렀으면 여기서 끝낸다(5분 동안 다른 내보내기까지 막지 않게)
    const status = currentStatus;
    if (status.state === 'connected') {
      const token = (await store.getState()).accessToken;
      if (!token) throw new Error('Google 재연결 후 액세스 토큰을 확인하지 못했습니다.');
      return token;
    }
    if (status.state === 'error') {
      throw new Error(`Google 계정 재연결에 실패했습니다: ${status.message}`);
    }
  }
  throw new Error('Google 계정 재연결 대기 시간이 초과되었습니다. 설정에서 다시 연결해주세요.');
}

/** Sheets API 호출 전에 항상 이걸 거친다 — 만료 임박이면 refresh_token으로
 *  자동 갱신 후 돌려준다. refresh_token 자체가 만료/취소돼 갱신이 안 되면
 *  (`invalid_grant`) 위 `reconnectAndGetAccessToken()`으로 자동 재로그인까지
 *  시도한다. */
export async function getValidAccessToken(): Promise<string> {
  const started = generation;
  const state = await store.getState();
  if (!state.refreshToken) {
    throw new Error('Google 계정이 연결되어 있지 않습니다. 설정에서 먼저 연결해주세요.');
  }

  const SKEW_MS = 60_000;
  if (state.accessToken && state.accessTokenExpiresAt && state.accessTokenExpiresAt - SKEW_MS > Date.now()) {
    return state.accessToken;
  }
  const client = await requireClient();

  const res = await fetchWithTimeout(TOKEN_URL, {
    method: 'POST',
    label: 'Google 로그인',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      refresh_token: state.refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  assertCurrent(started);
  if (!res.ok || !body.access_token) {
    if (body.error === 'invalid_grant') {
      return reconnectAndGetAccessToken();
    }
    throw new Error(
      body.error_description ?? body.error ?? `Google 액세스 토큰 갱신 실패: ${res.status}. 다시 연결해주세요.`
    );
  }

  await store.setTokens({ accessToken: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

/** 로컬에 캐시된 accessToken을 만료 시각과 무관하게 지운다 — Sheets/Drive API가
 *  401을 돌려줬을 때(로컬 만료 시각은 아직 안 지났지만 실제로는 무효화된 경우,
 *  주로 사용자가 Google 계정 설정에서 이 앱 접근 권한을 방금 취소한 직후) 다음
 *  `getValidAccessToken()` 호출이 죽은 캐시를 다시 쓰지 않고 강제로 갱신을
 *  시도하게 만든다. */
export async function invalidateAccessToken(): Promise<void> {
  await store.invalidateAccessToken();
}
