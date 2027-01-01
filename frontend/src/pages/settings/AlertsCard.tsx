import { useState } from 'react';
import { usePlanner } from '../../usePlanner';
import type { AlertSettings } from '../../types';

const ITEMS: Array<{ key: keyof AlertSettings; label: string; hint: string }> = [
  { key: 'dividendReceived', label: '배당 입금', hint: '배당 동기화로 새 배당 기록이 생기면(최근 7일 지급분). 앱이 켜져 있으면 한국 시간 9~21시에 4시간마다 백그라운드로 동기화합니다.' },
  { key: 'dividendRecordDate', label: '배당 마지막 매수일', hint: '보유·관심종목에 배당 기준일이 발표되면(관심종목은 40개까지), 마지막 매수일 2거래일 전부터 그날 사이에 한 번 알립니다(한국투자증권 키 필요).' },
  { key: 'dividendChange', label: '배당 변화', hint: '새로 들어온 배당의 주당 금액이 예전보다 20% 이상 달라지면 알립니다. 작년 같은 때, 없으면 지난번과 비교합니다. 매주·매달 분배는 최근 6회 범위를 벗어날 때만 알립니다(한국투자증권 키 필요). 켜 두면 배당 입금 알림을 꺼도 한국 시간 9~21시에 4시간마다 백그라운드로 배당을 동기화합니다.' },
  { key: 'targetPrice', label: '관심종목 목표가', hint: '관심종목 상세에서 정한 목표가 이상·이하가 되면(조건마다 하루 한 번, 그 시장이 열려 있을 때 5분마다 확인).' },
  { key: 'weeklySummary', label: '주간 요약', hint: '금요일 저녁(18시 이후) 한 번 — 이번 주 자산 변화, 받은 배당, 다음 주 배당 예정, 이번 달 적립이 남은 계획.' },
  { key: 'warnings', label: '보유 종목 매수 유의사항', hint: '보유 종목에 토스증권 매수 유의사항(투자경고 등)이 새로 붙으면(2시간마다 확인, 토스증권 키 필요).' },
  { key: 'disclosures', label: '내 종목 공시', hint: '보유·관심종목(국내)에 유상증자·배당 결정·합병·거래정지 같은 중요한 공시가 올라오면 알립니다. 평일 7~20시에 10분마다 확인합니다. 아래 OpenDART 인증키가 필요하고, 끄면 공시를 받아 오지 않습니다.' },
  { key: 'hideDetails', label: '알림에 종목·금액 숨기기', hint: '켜면 알림에 종류만 보이고 종목 이름·금액은 숨깁니다(잠금 화면·화면 공유에 보유가 드러나지 않게).' },
];

/**
 * 알림 — OS 알림 센터로 띄운다(백엔드 alerts.ts, Electron 메인 프로세스). 앱이 켜져 있을 때만 동작한다(창을 닫아도 앱이 떠 있으면 동작).
 * 알림 내용(종목·금액)은 이 PC에만 뜨고 외부로 보내지 않는다.
 */
export function AlertsCard() {
  const { planner, update, error } = usePlanner();
  const [saveError, setSaveError] = useState<string | null>(null);
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>알림</h3>
      <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 0 }}>
        컴퓨터의 알림 센터로 알려 줍니다. 앱이 켜져 있을 때만 동작합니다(창을 닫아도 트레이에 남아 있으면 옵니다 — 아래 "앱 동작"). 토스증권 연결이 다른 기기에 끊기면 "연결 끊김"을 한 번 알리고, 다시 연결할 때까지 토스증권이 필요한 알림은 멈춥니다. 처음엔 운영체제가 MyStock의 알림을 허용할지 물을 수 있습니다.
      </p>
      {error && <p className="text-critical">{error}</p>}
      {saveError && <p className="text-critical" role="alert">알림 설정을 저장하지 못했습니다: {saveError}</p>}
      {planner &&
        ITEMS.map((it) => (
          <label key={it.key} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={planner.alerts[it.key]}
              onChange={(e) => {
                const on = e.target.checked;
                setSaveError(null);
                void update((latest) => ({ alerts: { ...latest.alerts, [it.key]: on } })).catch((err: Error) => setSaveError(err.message));
              }}
            />
            <span>
              {it.label}
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)' }}>{it.hint}</span>
            </span>
          </label>
        ))}
    </div>
  );
}
