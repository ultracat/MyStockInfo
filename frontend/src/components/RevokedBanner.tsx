import { useState } from 'react';
import { BROKER_LABELS } from '../brokers';
import { reconnectRevoked } from '../brokerReconnect';
import { useRevokedBrokers } from '../brokerSession';

/**
 * "다른 기기에서 사용 중" 배너 — 같은 키로 다른 기기·PC가 토큰을 새로 받아 이 앱의 연결이 끊긴 증권사마다 한 줄(brokerSession.ts).
 * App.tsx가 메인 영역 맨 위에 둔다(어느 화면에서든 보이게). 없으면 아무것도 그리지 않는다.
 */
export default function RevokedBanner() {
  const brokers = useRevokedBrokers();
  const [busy, setBusy] = useState(false);
  if (brokers.length === 0) return null;

  async function onReconnect() {
    setBusy(true);
    try {
      await reconnectRevoked();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice revoked-banner" role="alert">
      {brokers.map((b) => (
        <div key={b} className="revoked-banner-row">
          <span>다른 기기에서 사용 중이라 {BROKER_LABELS[b]} 연결이 끊어졌습니다.</span>
          <button type="button" className="primary" disabled={busy} onClick={() => void onReconnect()}>
            다시 연결
          </button>
        </div>
      ))}
    </div>
  );
}
