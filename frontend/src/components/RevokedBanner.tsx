import { useState } from 'react';
import { BROKER_LABELS } from '../brokers';
import { reconnectRevoked } from '../brokerReconnect';
import { useReconnectFailedBrokers, useRevokedBrokers } from '../brokerSession';
import type { BrokerId } from '../types';

/**
 * "다른 기기에서 사용 중" 배너 — 같은 키로 다른 기기·PC가 토큰을 새로 받아 이 앱의 연결이 끊긴 증권사마다 한 줄(brokerSession.ts).
 * App.tsx가 메인 영역 맨 위에 둔다(어느 화면에서든 보이게). 없으면 아무것도 그리지 않는다. 줄의 버튼은 그 증권사만 다시 연결한다.
 */
export default function RevokedBanner() {
  const brokers = useRevokedBrokers();
  const failed = useReconnectFailedBrokers();
  const [busy, setBusy] = useState<BrokerId[]>([]);
  if (brokers.length === 0) return null;

  async function onReconnect(b: BrokerId) {
    setBusy((v) => [...v, b]);
    try {
      await reconnectRevoked(b);
    } finally {
      setBusy((v) => v.filter((id) => id !== b));
    }
  }

  return (
    <div className="notice revoked-banner" role="alert">
      {brokers.map((b) => (
        <div key={b} className="revoked-banner-row">
          <span>
            다른 기기에서 사용 중이라 {BROKER_LABELS[b]} 연결이 끊어졌습니다.
            {failed.includes(b) && <span className="revoked-banner-failed"> 다시 연결하지 못했습니다.</span>}
          </span>
          <button type="button" className="primary" disabled={busy.includes(b)} onClick={() => void onReconnect(b)}>
            다시 연결
          </button>
        </div>
      ))}
    </div>
  );
}
