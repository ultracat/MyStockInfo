import { useEffect, useState } from 'react';
import { api } from '@frontend/api';
import type { BrokerSummary } from '@frontend/types';

// 임시 화면(6단계 골격) — 앱 안 전송으로 증권사 목록을 받아 보이기만 한다. 실제 화면은 7단계.
export function App() {
  const [brokers, setBrokers] = useState<BrokerSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listBrokers().then(setBrokers, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  return (
    <main>
      <h1>MyStock</h1>
      {error && <p role="alert">{error}</p>}
      {brokers === null && !error && <p>불러오는 중…</p>}
      {brokers && (
        <ul>
          {brokers.map((b) => (
            <li key={b.id}>
              {b.displayName} — {b.configured ? '연결됨' : '키 없음'}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
