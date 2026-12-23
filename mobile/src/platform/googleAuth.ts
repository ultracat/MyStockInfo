import { Capacitor, registerPlugin } from '@capacitor/core';

// Google 권한(시트 읽기) — 앱 안 플러그인 `MyStockGoogleAuth`를 감싼다(Android·iOS가 같은 이름·모양).
// - Android(GoogleAuthPlugin.java, Play 서비스 AuthorizationClient): 빌드에 Client ID가 없다(패키지 이름 + 서명 SHA-1). 리프레시 토큰을 쓰지 않는다.
// - iOS(GoogleAuthPlugin.swift, ASWebAuthenticationSession + PKCE): 공개 iOS 클라이언트 ID가 Swift에 들어 있고, 리프레시 토큰은 네이티브 키체인에만 있다.
// 액세스 토큰(수명 1시간)은 이 모듈의 메모리에만 55분 두고, 필요하면 authorize()를 다시 부른다(한 번 승인한 뒤엔 창 없이 새 토큰이 나온다).
// 토큰·이메일은 로그·오류 메시지에 넣지 않는다. 노트: mobile/notes/모바일-골격.md "Google 권한 플러그인"·"iOS Google 로그인"

export const SHEETS_READONLY_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';

/** 메모리 캐시 수명 — 토큰 수명(1시간)보다 짧게 잡아, 쓰는 도중 만료될 여지를 줄인다. */
export const SHEETS_TOKEN_CACHE_MS = 55 * 60 * 1000;

/** 네이티브 플러그인 모양(`GoogleAuthPlugin.java`·`GoogleAuthPlugin.swift`). */
export interface GoogleAuthPlugin {
  /**
   * `interactive: false`면 권한 창이 필요할 때 창을 띄우지 않고 `{ needsResolution: true }`로 답한다.
   * 사용자가 창을 닫으면 code `CANCELED`로 거부, 그 밖의 실패는 `FAILED`·`BUSY`·`INVALID`, 도중에 `signOut`이면 `SIGNED_OUT`(iOS).
   */
  authorize(opts: { scopes: string[]; interactive: boolean }): Promise<{ accessToken?: string; needsResolution?: boolean }>;
  /** 네이티브의 토큰 캐시에서 지운다(Play 서비스) — 401을 받은 토큰을 다음 authorize()가 다시 주지 않게. */
  clearToken(opts: { token: string }): Promise<void>;
  /** **iOS에만 있다** — 키체인의 리프레시 토큰만 지운다(Google 허가는 취소하지 않는다). */
  signOut(): Promise<void>;
}

/** 오류 공통 — `code`는 네이티브 거부 코드(CANCELED·FAILED·BUSY·INVALID·SIGNED_OUT) 또는 REQUIRED·NO_TOKEN. */
export class GoogleAuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'GoogleAuthError';
  }
}

/** 비대화형 호출에서 권한 창이 필요함 — 화면이 "Google 연결" 버튼을 보여 사용자가 누를 때 대화형으로 다시 부른다. */
export class GoogleAuthRequiredError extends GoogleAuthError {
  constructor() {
    super('Google 권한이 필요합니다. 설정에서 Google을 연결해 주세요.', 'REQUIRED');
    this.name = 'GoogleAuthRequiredError';
  }
}

/** 사용자가 권한 창을 닫음 — 오류로 크게 알리지 않아도 되는 경우. */
export class GoogleAuthCanceledError extends GoogleAuthError {
  constructor() {
    super('Google 권한 요청을 취소했습니다.', 'CANCELED');
    this.name = 'GoogleAuthCanceledError';
  }
}

function errorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export interface GoogleAuth {
  getSheetsAccessToken(opts?: { interactive?: boolean }): Promise<string>;
  /** 캐시를 버리고 네이티브 캐시에서도 지운다(실패해도 던지지 않음). Sheets가 401이면 부르고 한 번 다시 받는다. */
  invalidateSheetsToken(): Promise<void>;
  /** 연결 해제 — 토큰을 버리고, iOS면 네이티브 `signOut`까지(실패하면 던진다 — 기기에 권한이 남았을 수 있다). */
  disconnect(): Promise<void>;
}

export function createGoogleAuth(getPlugin: () => GoogleAuthPlugin, opts: { now?: () => number; nativeSignOut?: boolean } = {}): GoogleAuth {
  const now = opts.now ?? Date.now;
  let cached: { token: string; at: number } | null = null;
  /** 무효화 세대 — 받는 도중 무효화되면 늦게 온 결과를 캐시하지 않는다. */
  let generation = 0;
  /** 진행 중인 네이티브 호출(대화형·비대화형 따로) — 동시에 불러도 권한 창이 두 번 뜨지 않게. */
  const inflight: { interactive?: Promise<string>; quiet?: Promise<string> } = {};

  async function fetchToken(interactive: boolean): Promise<string> {
    const gen = generation;
    let result: { accessToken?: string; needsResolution?: boolean };
    try {
      result = await getPlugin().authorize({ scopes: [SHEETS_READONLY_SCOPE], interactive });
    } catch (err) {
      const code = errorCode(err);
      if (code === 'CANCELED') throw new GoogleAuthCanceledError();
      throw new GoogleAuthError('Google 권한을 받지 못했습니다.', code ?? 'FAILED');
    }
    if (result.needsResolution) throw new GoogleAuthRequiredError();
    const token = result.accessToken;
    if (typeof token !== 'string' || token === '') throw new GoogleAuthError('Google 권한을 받지 못했습니다.', 'NO_TOKEN');
    if (gen === generation) cached = { token, at: now() };
    return token;
  }

  async function invalidate(): Promise<void> {
    generation++;
    const old = cached;
    cached = null;
    if (!old) return;
    try {
      await getPlugin().clearToken({ token: old.token });
    } catch {
      // 지우기 실패는 무시 — 다음 authorize()가 같은 토큰을 주면 호출부가 "다시 연결"을 안내한다.
    }
  }

  return {
    getSheetsAccessToken(o = {}) {
      const interactive = o.interactive ?? true;
      if (cached && now() - cached.at < SHEETS_TOKEN_CACHE_MS) return Promise.resolve(cached.token);
      const slot = interactive ? 'interactive' : 'quiet';
      const running = inflight[slot];
      if (running) return running;
      const p = fetchToken(interactive).finally(() => {
        if (inflight[slot] === p) delete inflight[slot];
      });
      inflight[slot] = p;
      return p;
    },
    invalidateSheetsToken: invalidate,
    async disconnect() {
      // 해제 전에 시작한 호출에 다음 호출이 합쳐지지 않게.
      delete inflight.interactive;
      delete inflight.quiet;
      await invalidate();
      if (opts.nativeSignOut) await getPlugin().signOut();
    },
  };
}

let defaultAuth: GoogleAuth | null = null;
function auth(): GoogleAuth {
  if (!defaultAuth) {
    const plugin = registerPlugin<GoogleAuthPlugin>('MyStockGoogleAuth');
    defaultAuth = createGoogleAuth(() => plugin, { nativeSignOut: Capacitor.getPlatform() === 'ios' });
  }
  return defaultAuth;
}

/** 시트 읽기용 액세스 토큰. `interactive: false`(앱 시작·재개 자동 읽기)면 창이 필요할 때 `GoogleAuthRequiredError`. */
export function getSheetsAccessToken(opts?: { interactive?: boolean }): Promise<string> {
  return auth().getSheetsAccessToken(opts);
}

export function invalidateSheetsToken(): Promise<void> {
  return auth().invalidateSheetsToken();
}

export function disconnectGoogle(): Promise<void> {
  return auth().disconnect();
}
