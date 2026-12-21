import { useEffect, useState } from 'react';
import { api } from '@frontend/api';
import { Shell } from './Shell';
import { configuredCount, initialTab, type MobileTab } from './view/shell';

// 첫 탭 고르기 — 키를 넣은 증권사가 하나도 없으면(첫 실행) 설정부터, 아니면 대시보드(view/shell.ts initialTab).
// 연결 상태를 못 받으면 설정부터 연다 — 설정 화면이 오류와 "다시 시도"를 보여 준다.
export function App() {
  const [first, setFirst] = useState<MobileTab | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.getCredentialStatus().then(
      (status) => {
        if (!cancelled) setFirst(initialTab(configuredCount(status)));
      },
      () => {
        if (!cancelled) setFirst(initialTab(0));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (first === null) return <p className="m-loading text-muted">불러오는 중…</p>;
  return <Shell initialTab={first} />;
}
