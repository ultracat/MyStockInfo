import { useState } from 'react';
import { DEMO_ENTER_LABEL, DEMO_ENTRY_HELP, DEMO_UNAVAILABLE_TEXT } from '../view/onboarding';
import { demoSession } from './demoSession';

// 설정의 "둘러보기" — 첫 실행 안내를 지나친 뒤에도 예시를 다시 열 수 있게. 실제 키·기록은 건드리지 않는다(예시는 메모리 저장소로 따로 시작한다).

export function DemoEntryCard() {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <h2 className="m-section-title">둘러보기</h2>
      <p className="text-muted m-note">{DEMO_ENTRY_HELP}</p>
      {failed && (
        <p role="alert" className="text-critical">
          {DEMO_UNAVAILABLE_TEXT}
        </p>
      )}
      <button type="button" className="ghost" onClick={() => setFailed(!demoSession.enter())}>
        {DEMO_ENTER_LABEL}
      </button>
    </>
  );
}
