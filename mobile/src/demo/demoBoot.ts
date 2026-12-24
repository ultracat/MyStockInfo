import { boot, realWiring, type BootDeps, type BootWiring } from '../boot';
import { applySheetSnapshot } from '../sheets/sheetImport';
import { setSheetReadOverride } from '../sheets/useSheetsSync';
import { demoSnapshot } from './demoData';
import { demoSession, setDemoRun, type DemoSession } from './demoSession';
import { createDemoTransport } from './demoTransport';
import { memoryFiles, memorySecureStorage } from './memoryDeps';

// "예시 데이터로 둘러보기" 시작 — 사용자가 쓰는 기능이라 **배포 번들에 들어간다**(가짜 데이터만, demoData.ts).
// 실제 boot() 순서를 그대로 타되 바깥 자원을 전부 메모리로 바꾼다 — 그래서 예시 중에는:
//  - 기기의 기록 파일·보안 저장소(키)를 읽지도 쓰지도 않는다(memoryDeps.ts — Filesystem·보안 저장소 플러그인을 부르지 않는다).
//  - 증권사 HTTP가 나가지 않는다: 키가 없어 코어가 부를 일이 없고, 불러도 `blockedFetch`가 던진다. Google 시트 읽기도 막아 둔다(연결된 시트가 없어 부르지 않는다).
//  - 화면의 요청은 demoTransport.ts를 거친다(쓰기 거부, 증권사 조회는 가짜 값).
// 예시 데이터는 시트 가져오기와 같은 경로(applySheetSnapshot)로 메모리 저장소에 넣는다. 예시를 끝내면 화면을 다시 불러와 실제 boot()로 돌아간다(demoSession.ts).
// 노트: mobile/notes/모바일-골격.md "예시 데이터로 둘러보기"

let blockedCalls = 0;

/** 예시 중 증권사 HTTP를 부른 횟수 — 늘 0이어야 한다(테스트가 본다). */
export function demoBlockedFetchCalls(): number {
  return blockedCalls;
}

const blockedFetch: typeof fetch = async () => {
  blockedCalls += 1;
  throw new TypeError('예시 데이터 — 네트워크를 쓰지 않습니다');
};

export function demoDeps(): BootDeps {
  return { files: memoryFiles(), secureStorage: memorySecureStorage(), brokerFetch: blockedFetch };
}

export async function demoBoot(deps: BootDeps = demoDeps(), wiring: BootWiring = realWiring): Promise<void> {
  setSheetReadOverride(async () => {
    throw new Error('예시 데이터 — 시트를 읽지 않습니다');
  });
  await boot(deps, { ...wiring, setTransport: (inner) => wiring.setTransport(createDemoTransport(inner)) });
  if (!applySheetSnapshot(demoSnapshot()).ok) throw new Error('예시 데이터를 넣지 못했습니다');
}

/**
 * main.tsx의 시작 함수 — 예시 모드 표시가 켜져 있으면 예시로, 아니면 실제로 시작한다.
 * 예시 시작이 실패하면 표시를 지우고 실제 시작으로 넘어간다(예시 때문에 앱이 막히지 않게).
 */
export async function bootOrDemo(session: DemoSession = demoSession, real: () => Promise<void> = boot, demo: () => Promise<void> = demoBoot): Promise<void> {
  // 화면이 보는 값(isDemoRun)은 여기서만 정한다 — 예시 시작이 끝난 뒤에 켜고, 그 밖에는 늘 끈다(전송과 화면이 어긋나지 않게).
  setDemoRun(false);
  if (!session.isDemo()) return real();
  try {
    await demo();
    setDemoRun(true);
  } catch (err) {
    console.error('[mobile] 예시 데이터 시작 실패:', err instanceof Error ? err.name : typeof err);
    session.clear();
    setSheetReadOverride(null);
    await real();
  }
}
