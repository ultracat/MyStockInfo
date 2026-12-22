import { useEffect, useState } from 'react';
import { api } from '@frontend/api';
import { Shell } from './Shell';
import { fetchKeyInfo } from './useKeyedBrokers';
import { configuredCount, initialTab, type MobileTab } from './view/shell';

// 첫 탭 고르기 — 키를 넣은 증권사가 있거나 시트에서 받아 둔 데이터가 있으면 대시보드(배당 기록만 있으면 배당), 정말 보일 것이 없으면 설정부터
// (view/shell.ts initialTab).
// 연결 상태를 못 받으면 설정부터 연다 — 설정 화면이 오류와 "다시 시도"를 보여 준다.
export function App() {
  const [first, setFirst] = useState<MobileTab | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const configured = await api.getCredentialStatus().then(configuredCount, () => 0);
      // 키가 없으면 시트에서 받아 둔 데이터(로컬 저장소 — 증권사 호출 없음)가 있는지 본다. 못 읽으면 "없음"(설정이 오류·다시 시도를 보인다).
      const sheet =
        configured > 0
          ? { shownBrokers: 0, records: 0 }
          : await Promise.all([fetchKeyInfo().catch(() => null), api.listDividends().catch(() => [])]).then(([info, records]) => ({
              shownBrokers: info?.keyed.length ?? 0,
              records: records.length,
            }));
      if (!cancelled) setFirst(initialTab(configured, sheet));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (first === null) return <p className="m-loading text-muted">불러오는 중…</p>;
  return <Shell initialTab={first} />;
}
