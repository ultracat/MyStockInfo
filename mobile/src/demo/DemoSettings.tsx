import { DEMO_EXIT_LONG_LABEL, DEMO_SETTINGS_LINES, DEMO_SETTINGS_TITLE } from '../view/onboarding';
import { demoSession } from './demoSession';

// 예시 모드의 설정 화면 — 키 입력·Google Sheets·기기 데이터 초기화를 보이지 않는다(예시 중에는 실제 저장소·키·Google에 닿는 길이 없어야 한다).
// 대신 예시임을 알리고 끝내는 버튼만 둔다. 셸(Shell.tsx)이 예시일 때 Settings 대신 이것을 그린다.

export function DemoSettings() {
  return (
    <section className="m-page">
      <h1 className="m-page-title">설정</h1>
      <div className="m-card m-demo-card">
        <h2 className="m-section-title">{DEMO_SETTINGS_TITLE}</h2>
        {DEMO_SETTINGS_LINES.map((line) => (
          <p className="text-muted m-note" key={line}>
            {line}
          </p>
        ))}
        <button type="button" className="primary" onClick={() => demoSession.exit()}>
          {DEMO_EXIT_LONG_LABEL}
        </button>
      </div>
      <h2 className="m-section-title">앱 정보</h2>
      <p className="text-muted">MyStock 모바일 {__MOBILE_VERSION__}</p>
    </section>
  );
}
