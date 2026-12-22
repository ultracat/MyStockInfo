import { useMemo } from 'react';
import DonutChart from '@frontend/components/DonutChart';
import NetWorthChart from '@frontend/components/NetWorthChart';
import { currentYear, formatKrwValue } from '@frontend/format';
import { useOverviewData } from '@frontend/pages/overview/useOverviewData';
import { reloadOverview } from '@frontend/pages/overview/overviewStore';
import type { BrokerId } from '@frontend/types';
import { KeyStatusGate } from '../KeyStatusGate';
import { useKeyedBrokers } from '../useKeyedBrokers';
import { useSheetApplied } from '../useSheetApplied';
import { emptyReason } from '../view/holdings';
import { brokerSlices, NET_WORTH_EMPTY_TEXT, summaryTiles, unconvertedNotice, unconvertedUsdCount } from '../view/overview';
import { pcBasisFxNote, pcBasisTotalNote } from '../view/pcBasis';
import type { MobileTab } from '../view/shell';

// 모바일 대시보드 — 데이터는 데스크톱 useOverviewData 그대로(공용 저장소 overviewStore: 전 증권사·전 계좌 보유, 배당, 환율, 순자산 기록),
// 배치만 좁은 화면용: 요약 타일 셋 → 증권사 비중 도넛 → 순자산 흐름. 계산은 view/overview.ts.
// "오늘 손익"은 보유에 당일 변동 필드가 없어 넣지 않는다. 지수 월말 종가는 앱 안 전송이 빈 결과로 넘긴다(inAppTransport.ts).

/**
 * 바깥 — 키 있는 증권사(useKeyedBrokers)를 알아낸 뒤에만 안쪽(useOverviewData)을 그린다(그 전·조회 실패는 KeyStatusGate). useOverviewData는 KB 연동 상태를 읽지 않아(KB는 로컬 저장소 값만 — 동기화는 보유 화면)
 * 보유 화면 같은 `key` 다시 마운트는 필요 없다. 다시 볼 때 다시 읽는다(설정에서 키를 넣고 돌아오는 경우).
 */
export function Overview({ goTo }: { goTo: (tab: MobileTab) => void }) {
  const status = useKeyedBrokers();
  return (
    <KeyStatusGate title="대시보드" status={status}>
      {({ keyed }) =>
        keyed.length === 0 ? (
          <section className="m-page">
            <h1 className="m-page-title">대시보드</h1>
            <div className="m-card m-empty">
              <p>설정에서 증권사 키를 넣어 주세요</p>
              <button type="button" className="primary" onClick={() => goTo('settings')}>
                설정으로
              </button>
            </div>
          </section>
        ) : (
          <OverviewBody keyed={keyed} />
        )
      }
    </KeyStatusGate>
  );
}

function OverviewBody({ keyed }: { keyed: BrokerId[] }) {
  const data = useOverviewData();
  const { holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates, toKrw } = data;
  const year = currentYear();

  const tiles = useMemo(
    () => summaryTiles({ holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates }, year),
    [holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates, year],
  );
  const slices = useMemo(() => brokerSlices(holdings, toKrw), [holdings, toKrw]);
  const fxNotice = unconvertedNotice(unconvertedUsdCount(holdings, toKrw));

  const reason = emptyReason(keyed, data.loading, data.error, holdings.length);
  // 휴대폰이 시트에서 받은 PC 값이 섞였으면 증권사 단위로 알린다(공급자는 boot.ts — 4단계 작업 5).
  const totalNote = pcBasisTotalNote(data.fallbackBrokers, data.fxFallbackAt);
  const fxNote = pcBasisFxNote(data.fxFallbackAt);

  // 시트를 다시 가져오면(시작·재개) 보이는 화면도 바로 다시 읽는다(숨은 화면은 markDataChanged가 다음에 보일 때).
  useSheetApplied(() => void reloadOverview());

  return (
    <section className="m-page">
      <div className="m-page-head">
        <h1 className="m-page-title">대시보드</h1>
        <button type="button" className="ghost" onClick={() => void data.handleRefresh()} disabled={data.refreshing || data.loading}>
          {data.refreshing ? '새로고침 중…' : '새로고침'}
        </button>
      </div>

      {reason === 'loading' && <p className="text-muted">불러오는 중…</p>}
      {/* 일부 증권사·계좌만 실패하면(밀려남 409·502 등) 받은 것은 그대로 두고 오류 한 줄 — 데스크톱 holdingsFailureMessage 문구 */}
      {data.error && (
        <p className="notice text-critical" role="alert">
          {data.error}
        </p>
      )}
      {reason === 'noHoldings' && <p className="text-muted">표시할 데이터가 없습니다.</p>}
      {data.fallbackNotice && <p className="notice">{data.fallbackNotice}</p>}

      {reason === null && (
        <>
          {fxNotice && <p className="notice">{fxNotice}</p>}
          <ul className="m-list">
            {tiles.map((t) => (
              <li key={t.label} className="m-tile">
                <div className="m-tile-line">
                  <span className="text-muted">{t.label}</span>
                  <span className={`m-tile-value ${toneClass(t.tone)}`}>{t.value}</span>
                </div>
                {t.sub && <div className="m-tile-sub text-muted">{t.sub}</div>}
              </li>
            ))}
          </ul>
          {data.lastLoadedAt && <p className="m-note text-muted">{data.lastLoadedAt.toLocaleTimeString('ko-KR')} 기준</p>}
          {totalNote && <p className="m-note text-muted">{totalNote}</p>}
          {fxNote && <p className="m-note text-muted">{fxNote}</p>}

          <h2 className="m-section-title">증권사 비중</h2>
          <div className="m-card">
            <DonutChart slices={slices} centerLabel="총자산" centerValue={formatKrwValue(totalMarketKrw)} formatValue={formatKrwValue} />
          </div>

          <h2 className="m-section-title">순자산 흐름</h2>
          <div className="m-card">
            {data.netWorthSnapshots.length === 0 ? (
              <p className="m-note text-muted">{NET_WORTH_EMPTY_TEXT}</p>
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
