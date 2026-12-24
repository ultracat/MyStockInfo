import { DEMO_BANNER_TEXT, DEMO_EXIT_LABEL } from '../view/onboarding';
import { demoSession, isDemoRun } from './demoSession';

// 예시 모드 띠 — 예시인 동안 모든 화면 위에 늘 보인다(스크롤되지 않는 셸에 둔다). 실제 실행에서는 아무것도 그리지 않는다.
// [끝내기] = 예시 표시를 지우고 화면을 다시 불러온다(demoSession.ts).

export function DemoBanner() {
  if (!isDemoRun()) return null;
  return (
    <div className="m-demo-banner" role="status">
      <span>{DEMO_BANNER_TEXT}</span>
      <button type="button" onClick={() => demoSession.exit()}>
        {DEMO_EXIT_LABEL}
      </button>
    </div>
  );
}
