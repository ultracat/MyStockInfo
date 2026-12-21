import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@frontend/api';
import DonutChart from '@frontend/components/DonutChart';
import NetWorthChart from '@frontend/components/NetWorthChart';
import { currentYear, formatKrwValue } from '@frontend/format';
import { getKbLinkStatus } from '@frontend/kbSync';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import { useOverviewData } from '@frontend/pages/overview/useOverviewData';
import type { BrokerId } from '@frontend/types';
import { emptyReason, keyedBrokers } from '../view/holdings';
import { brokerSlices, summaryTiles, unconvertedNotice, unconvertedUsdCount } from '../view/overview';
import type { MobileTab } from '../view/shell';

// 모바일 대시보드 — 데이터는 데스크톱 useOverviewData 그대로(공용 저장소 overviewStore: 전 증권사·전 계좌 보유, 배당, 환율, 순자산 기록),
// 배치만 좁은 화면용: 요약 타일 셋 → 증권사 비중 도넛 → 순자산 흐름. 계산은 view/overview.ts.
// "오늘 손익"은 보유에 당일 변동 필드가 없어 넣지 않는다. 지수 월말 종가는 앱 안 전송이 빈 결과로 넘긴다(inAppTransport.ts).

/**
 * 바깥 — 키 있는 증권사(`keyedBrokers`)를 알아낸 뒤에만 안쪽(useOverviewData)을 그린다. `/accounts`는 CSV 전용(KB 포함)을 늘 configured로
 * 주므로 KB 키는 `getKbLinkStatus`로 따로 본다. useOverviewData는 KB 연동 상태를 읽지 않아(KB는 로컬 저장소 값만 — 동기화는 보유 화면)
 * 보유 화면 같은 `key` 다시 마운트는 필요 없다. 다시 볼 때 다시 읽는다(설정에서 키를 넣고 돌아오는 경우).
 */
export function Overview({ goTo }: { goTo: (tab: MobileTab) => void }) {
  // null = 아직 모름(첫 조회 중 또는 실패)
  const [keyed, setKeyed] = useState<BrokerId[] | null>(null);
  const [failed, setFailed] = useState(false);
  const fetchKeyed = useCallback(
    () => Promise.all([api.listBrokers(), getKbLinkStatus()]).then(([brokers, kb]) => keyedBrokers(brokers, kb.configured)),
    [],
  );
  const load = useCallback(() => {
    setFailed(false);
    fetchKeyed()
      .then(setKeyed)
      .catch(() => setFailed(true)); // "키 없음"으로 보지 않는다 — 키가 있는 사용자에게 설정 안내가 뜨면 안 된다
  }, [fetchKeyed]);
  useEffect(load, [load]);
  // 다시 볼 때 — 실패하면 이전 값을 둔다.
  useResumeRefresh(
    () =>
      fetchKeyed()
        .then((k) => {
          setFailed(false);
          setKeyed(k);
        })
        .catch(() => {}),
    RESUME_REFRESH_MS,
  );

  if (keyed === null) {
    return (
      <section className="m-page">
        <h1 className="m-page-title">대시보드</h1>
        {failed ? (
          <div className="m-card m-empty">
            <p className="text-critical" role="alert">
              증권사 연결 상태를 불러오지 못했습니다.
            </p>
            <button type="button" className="ghost" onClick={load}>
              다시 시도
            </button>
          </div>
        ) : (
          <p className="text-muted">불러오는 중...</p>
        )}
      </section>
    );
  }
  if (keyed.length === 0) {
    return (
      <section className="m-page">
        <h1 className="m-page-title">대시보드</h1>
        <div className="m-card m-empty">
          <p>설정에서 증권사 키를 넣어 주세요</p>
          <button type="button" className="primary" onClick={() => goTo('settings')}>
            설정으로
          </button>
        </div>
      </section>
    );
  }
  return <OverviewBody keyed={keyed} />;
}

function OverviewBody({ keyed }: { keyed: BrokerId[] }) {
  const data = useOverviewData();
  const { holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, toKrw } = data;
  const year = currentYear();

  const tiles = useMemo(
    () => summaryTiles({ holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor }, year),
    [holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, year],
  );
  const slices = useMemo(() => brokerSlices(holdings, toKrw), [holdings, toKrw]);
  const fxNotice = unconvertedNotice(unconvertedUsdCount(holdings, toKrw));

  const reason = emptyReason(keyed, data.loading, data.error, holdings.length);

  return (
    <section className="m-page">
      <div className="m-page-head">
        <h1 className="m-page-title">대시보드</h1>
        <button type="button" className="ghost" onClick={() => void data.handleRefresh()} disabled={data.refreshing || data.loading}>
          {data.refreshing ? '새로고침 중...' : '새로고침'}
        </button>
      </div>

      {reason === 'loading' && <p className="text-muted">불러오는 중...</p>}
      {/* 일부 증권사·계좌만 실패하면(밀려남 409·502 등) 받은 것은 그대로 두고 오류 한 줄 — 데스크톱 holdingsFailureMessage 문구 */}
      {data.error && (
        <p className="notice text-critical" role="alert">
          {data.error}
        </p>
      )}
      {reason === 'noHoldings' && <p className="text-muted">표시할 데이터가 없습니다.</p>}

      {reason === null && (
        <>
          {fxNotice && <p className="notice">{fxNotice}</p>}
          <ul className="m-list">
            {tiles.map((t) => (
              <li key={t.label} className="m-holding">
                <div className="m-holding-line">
                  <span className="text-muted">{t.label}</span>
                  <span className={`m-holding-value ${toneClass(t.tone)}`}>{t.value}</span>
                </div>
                {t.sub && <div className="m-holding-line m-holding-sub text-muted">{t.sub}</div>}
              </li>
            ))}
          </ul>
          {data.lastLoadedAt && <p className="m-note text-muted">{data.lastLoadedAt.toLocaleTimeString('ko-KR')} 기준</p>}

          <h2 className="m-section-title">증권사 비중</h2>
          <div className="m-card">
            <DonutChart slices={slices} centerLabel="총자산" centerValue={formatKrwValue(totalMarketKrw)} formatValue={formatKrwValue} />
          </div>

          <h2 className="m-section-title">순자산 흐름</h2>
          <div className="m-card">
            {data.netWorthSnapshots.length === 0 ? (
              <p className="m-note text-muted">PC에서 Google Sheets로 내보낸 기록은 다음 업데이트에서 볼 수 있습니다.</p>
            ) : (
              <NetWorthChart rows={data.netWorthSnapshots} />
            )}
          </div>
        </>
      )}
    </section>
  );
}

function toneClass(tone: 'good' | 'critical' | 'flat'): string {
  return tone === 'good' ? 'text-good' : tone === 'critical' ? 'text-critical' : '';
}
