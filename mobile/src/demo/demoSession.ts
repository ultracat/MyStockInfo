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
  /** 예시 표시가 켜져 있는지(저장소 값) — **시작 함수만** 읽는다. 화면은 `isDemoRun()`을 쓴다. */
  isDemo(): boolean;
  onboardingSeen(): boolean;
  markOnboardingSeen(): void;
  /** 예시 시작 — 표시를 켜고, 안내를 본 것으로 적고, 화면을 다시 불러온다. 표시를 못 켜면 false(아무 일도 없다 — 안내 표시도 적지 않는다). */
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
      // 예시 표시를 켠 뒤에만 "안내를 봤다"를 적는다 — 못 켰는데 안내만 사라지면 다음 실행에 안내도 예시도 없다.
      if (!write(deps.session, DEMO_FLAG_KEY, true)) return false;
      write(deps.local, ONBOARDING_SEEN_KEY, true);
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

// ---- 이번 실행이 예시인지 — 시작 때 한 번 정하고 바꾸지 않는다 ----
// 전송(예시 전송 / 실제 전송)은 시작(boot) 때 정해진다. 화면이 저장소 표시를 그릴 때마다 다시 읽으면, 켜고 끄는 순간(표시는 바뀌었고 다시 불러오기는 아직)에
// "실제 데이터 + 예시 띠"나 "예시 데이터 + 실제 설정 화면"이 한순간 그려질 수 있다. 그래서 화면은 시작이 정한 이 값만 본다(demoBoot.ts bootOrDemo가 적는다).

let demoRun = false;

/** 이번 실행이 예시로 시작했는지 — 띠·설정 분기·첫 실행 안내가 읽는다. */
export function isDemoRun(): boolean {
  return demoRun;
}

/** 시작 함수(bootOrDemo)만 부른다. */
export function setDemoRun(value: boolean): void {
  demoRun = value;
}
