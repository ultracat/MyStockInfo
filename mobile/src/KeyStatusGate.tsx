import type { ReactNode } from 'react';
import type { BrokerId } from '@frontend/types';
import type { KeyedBrokersState } from './useKeyedBrokers';
import { useShownOnce } from './useShownOnce';

/**
 * 키 있는 증권사를 알기 전의 화면 — 제목 + "불러오는 중…" 또는 오류 + [다시 시도]. 알면 `children`(안쪽 화면)을 그린다 — 처음은 화면이 보일 때.
 * 대시보드·보유·배당이 같이 쓴다(useKeyedBrokers와 짝).
 */
export function KeyStatusGate({
  title,
  status,
  children,
}: {
  title: string;
  status: KeyedBrokersState;
  children: (keys: { keyed: BrokerId[]; kbKey: boolean }) => ReactNode;
}) {
  const { keyed, kbKey, failed, retry } = status;
  const known = keyed !== null && kbKey !== null;
  const shown = useShownOnce(known);
  if (known && shown) return <>{children({ keyed, kbKey })}</>;
  return (
    <section className="m-page">
      <h1 className="m-page-title">{title}</h1>
      {failed ? (
        <div className="m-card m-empty">
          <p className="text-critical" role="alert">
            증권사 연결 상태를 불러오지 못했습니다.
          </p>
          <button type="button" className="ghost" onClick={retry}>
            다시 시도
          </button>
        </div>
      ) : (
        <p className="text-muted">불러오는 중…</p>
      )}
    </section>
  );
}
