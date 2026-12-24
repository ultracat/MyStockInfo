import { useState } from 'react';
import {
  DEMO_ENTER_LABEL,
  DEMO_UNAVAILABLE_TEXT,
  ONBOARDING_DEMO_HELP,
  ONBOARDING_LEAD,
  ONBOARDING_SECTIONS,
  ONBOARDING_START_LABEL,
} from '../view/onboarding';

// 첫 실행 안내 — 키도 가져온 데이터도 없고 아직 본 적이 없을 때만(view/onboarding.ts shouldShowOnboarding, App.tsx가 고른다).
// 한 화면을 스크롤해 읽는다: 무엇을 하는 앱인지 · 데이터가 어디에 있는지 · 연결 방법 · 버튼 둘(예시 둘러보기 / 설정으로).

export function Onboarding({ onStart, onDemo }: { onStart: () => void; onDemo: () => boolean }) {
  const [demoFailed, setDemoFailed] = useState(false);
  return (
    <div className="m-shell">
      <div className="m-content">
        <section className="m-page m-onboarding">
          <h1 className="m-page-title">MyStock</h1>
          <p>{ONBOARDING_LEAD}</p>
          {ONBOARDING_SECTIONS.map((s) => (
            <div className="m-card" key={s.title}>
              <h2 className="m-section-title">{s.title}</h2>
              <ul>
                {s.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-muted m-note">{ONBOARDING_DEMO_HELP}</p>
          {demoFailed && (
            <p role="alert" className="text-critical">
              {DEMO_UNAVAILABLE_TEXT}
            </p>
          )}
          <div className="m-onboarding-actions">
            <button type="button" className="primary" onClick={() => setDemoFailed(!onDemo())}>
              {DEMO_ENTER_LABEL}
            </button>
            <button type="button" onClick={onStart}>
              {ONBOARDING_START_LABEL}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
