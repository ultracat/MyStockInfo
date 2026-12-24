// 예시 모드 표시와 "첫 실행 안내를 봤다" 표시 — 둘 다 WebView 저장소의 값 하나씩이고, 앱의 기록 저장소(fileStore)·보안 저장소와 무관하다.
//  - 예시 모드: `sessionStorage` — 화면을 다시 불러와도 남지만 앱을 끄면 사라진다(예시는 앱을 다시 켜면 끝나 있다).
//    켜고 끌 때마다 **화면을 다시 불러와 시작(boot)부터 다시 탄다** — 실제 저장소와 예시 메모리 저장소, 화면 모듈의 캐시가 한 실행 안에서 섞이지 않게.
//  - 안내를 봤다: `localStorage` — 예시가 끝난 뒤 남는 유일한 값. "이 기기 데이터 초기화"는 이 값을 지우지 않는다(키가 남으므로 안내도 다시 뜨지 않는다).
// 저장소 접근이 막혀 있으면(던지면) 예시는 켜지지 않고, 안내는 "아직 안 봤다"로 본다.
// 노트: mobile/notes/모바일-골격.md "예시 데이터로 둘러보기"

export const DEMO_FLAG_KEY = 'mystock.demo';
export const ONBOARDING_SEEN_KEY = 'mystock.onboardingSeen';

export type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface DemoSessionDeps {
  session: () => FlagStorage;
  local: () => FlagStorage;
  reload: () => void;
}

export interface DemoSession {
  /** 지금 실행이 예시 모드인지. */
  isDemo(): boolean;
  onboardingSeen(): boolean;
  markOnboardingSeen(): void;
  /** 예시 시작 — 안내를 본 것으로 적고, 표시를 켜고, 화면을 다시 불러온다. 표시를 못 켜면 false(아무 일도 없다). */
  enter(): boolean;
  /** 예시 끝 — 표시를 지우고 화면을 다시 불러온다(실제 저장소로 다시 시작). */
  exit(): void;
  /** 표시만 지운다(다시 불러오지 않음) — 예시 시작이 실패했을 때 실제 시작으로 넘어가려고. */
  clear(): void;
}

function read(storage: () => FlagStorage, key: string): boolean {
  try {
    return storage().getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(storage: () => FlagStorage, key: string, on: boolean): boolean {
  try {
    if (on) storage().setItem(key, '1');
    else storage().removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function createDemoSession(deps: DemoSessionDeps): DemoSession {
  return {
    isDemo: () => read(deps.session, DEMO_FLAG_KEY),
    onboardingSeen: () => read(deps.local, ONBOARDING_SEEN_KEY),
    markOnboardingSeen: () => void write(deps.local, ONBOARDING_SEEN_KEY, true),
    enter() {
      write(deps.local, ONBOARDING_SEEN_KEY, true);
      if (!write(deps.session, DEMO_FLAG_KEY, true)) return false;
      deps.reload();
      return true;
    },
    exit() {
      write(deps.session, DEMO_FLAG_KEY, false);
      deps.reload();
    },
    clear: () => void write(deps.session, DEMO_FLAG_KEY, false),
  };
}

/** 앱이 쓰는 하나 — WebView의 sessionStorage·localStorage. */
export const demoSession: DemoSession = createDemoSession({
  session: () => window.sessionStorage,
  local: () => window.localStorage,
  reload: () => window.location.reload(),
});
