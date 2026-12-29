import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { formatMonthDayTime } from '../../format';
import { usePageActive, useResumeRefresh } from '../../pageActivity';
import type { DartFilingsStatus } from '../../types';

const COLLAPSED_ROWS = 5;
const REFRESH_MS = 2 * 60_000; // 백엔드가 10분마다 확인해 저장한 것을 읽기만 한다(밖으로 나가는 요청 없음)

/** 공시 상태 — 카드와 화면 위 바로가기가 같이 쓴다. 인증키가 없거나 알림을 껐으면 null(카드도 바로가기도 없음). */
export function useDisclosures(): DartFilingsStatus | null {
  const [status, setStatus] = useState<DartFilingsStatus | null>(null);
  const load = useRef(() => api.getDartFilings().then(setStatus).catch(() => {})).current;
  useEffect(() => void load(), [load]);
  useResumeRefresh(load, 0); // 저장된 것을 읽기만 하니 돌아올 때마다 — 설정에서 알림·인증키를 바꾸고 와도 바로 맞게
  const active = usePageActive();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, load]);
  return status?.configured && status.enabled ? status : null;
}

/**
 * 대시보드 "내 종목 공시" — 보유·관심종목의 최근 공시(OpenDART). 인증키가 없거나 알림을 껐으면 그리지 않는다.
 * 제목은 https 링크 — 시스템 브라우저로 열린다(electron main.ts의 setWindowOpenHandler).
 */
export function DisclosuresCard({ status }: { status: DartFilingsStatus }) {
  const [all, setAll] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const matched = all ? status.filings : status.filings.filter((f) => f.category !== null);
  const rows = showMore ? matched : matched.slice(0, COLLAPSED_ROWS);
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>내 종목 공시</h3>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={!all} onChange={(e) => setAll(!e.target.checked)} />
          중요한 공시만
        </label>
      </div>
      <Hint>
        보유·관심종목(국내)의 최근 공시입니다. 제목을 누르면 전자공시(DART) 원문이 열립니다. 평일 7~20시에 10분마다 확인하고, 앱이 꺼져 있던 날은
        4일 전까지 이어서 봅니다. 중요한 공시는 제목으로 가려서 빠지는 것이 있을 수 있습니다. ETF 공시는 나오지 않을 수 있습니다.
        {status.lastCheckedAt && ` 마지막 확인 ${formatMonthDayTime(status.lastCheckedAt)}.`}
      </Hint>
      {status.error && <p className="text-critical" style={{ fontSize: 13 }}>{status.error}</p>}
      {rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>{status.lastCheckedAt ? '아직 받은 공시가 없습니다.' : '아직 확인하지 않았습니다.'}</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>접수일</th>
                <th style={{ textAlign: 'left' }}>종목</th>
                <th style={{ textAlign: 'left' }}>공시</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.receiptNo}>
                  <td>{f.receivedOn}</td>
                  <td style={{ textAlign: 'left' }}>
                    <StockCell symbol={f.symbol} name={f.corpName} url={null} />
                  </td>
                  <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>
                    <a className="stock-link" href={`https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${f.receiptNo}`} target="_blank" rel="noreferrer">
                      {f.reportName}
                    </a>
                    {f.category && <span className="cell-sub">{f.category}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matched.length > COLLAPSED_ROWS && (
        <button type="button" className="ghost no-print" style={{ marginTop: 8 }} aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
          {showMore ? `최근 ${COLLAPSED_ROWS}건만 보기` : `전체 ${matched.length}건 보기`}
        </button>
      )}
    </div>
  );
}
