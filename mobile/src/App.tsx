import { useEffect, useState } from 'react';
import { api } from '@frontend/api';
import { demoSession, isDemoRun } from './demo/demoSession';
import { Onboarding } from './pages/Onboarding';
import { sheetsSync } from './sheets/useSheetsSync';
import { Shell } from './Shell';
import { fetchKeyInfo } from './useKeyedBrokers';
import { shouldShowOnboarding } from './view/onboarding';
import { configuredCount, initialTab, type MobileTab } from './view/shell';

// 첫 탭 고르기 — 키를 넣은 증권사가 있거나 시트에서 받아 둔 데이터가 있으면 대시보드(배당 기록만 있으면 배당), 정말 보일 것이 없으면 설정부터
// (view/shell.ts initialTab).
// 연결 상태를 못 받으면 설정부터 연다 — 설정 화면이 오류와 "다시 시도"를 보여 준다.
// 키도 가져온 데이터도 연결한 시트도 없고 안내를 본 적이 없으면 탭 대신 첫 실행 안내를 먼저 보인다(view/onboarding.ts, pages/Onboarding.tsx).
export function App() {
  const [first, setFirst] = useState<MobileTab | null>(null);
  const [onboarding, setOnboarding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const status = await api.getCredentialStatus().catch(() => null);
      const configured = configuredCount(status);
      // 키가 없으면 시트에서 받아 둔 데이터(로컬 저장소 — 증권사 호출 없음)가 있는지 본다. 못 읽으면 "없음"(설정이 오류·다시 시도를 보인다).
      const sheet =
        configured > 0
          ? { shownBrokers: 0, records: 0 }
          : await Promise.all([fetchKeyInfo().catch(() => null), api.listDividends().catch(() => [])]).then(([info, records]) => ({
              shownBrokers: info?.keyed.length ?? 0,
              records: records.length,
            }));
      if (cancelled) return;
      setOnboarding(
        shouldShowOnboarding({
          statusKnown: status !== null,
          configured,
          ...sheet,
          sheetConnected: sheetsSync().getState().spreadsheetId !== null,
          seen: demoSession.onboardingSeen(),
          demo: isDemoRun(),
        }),
      );
      setFirst(initialTab(configured, sheet));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (first === null) return <p className="m-loading text-muted">불러오는 중…</p>;
  if (onboarding) {
    return (
      <Onboarding
        onStart={() => {
          demoSession.markOnboardingSeen();
          setOnboarding(false);
        }}
        onDemo={() => demoSession.enter()}
      />
    );
  }
  return <Shell initialTab={first} />;
}
