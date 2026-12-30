import { useMemo, useState } from 'react';
import { SavingsPlanCard } from './trades/SavingsPlanCard';
import type { BrokerId, StoredTrade, TradeRecord } from '../types';
import TradesChart from '../components/TradesChart';
import { toDisplayTrades, tradeBuckets, tradeTotals, type DisplayTrade, type ViewMode } from '../calc/trades';
import CollapseToggle from '../components/CollapseToggle';
import { marketLabel } from '../calc/portfolio';
import { currentYear, krw, localToday, recentYears } from '../format';
import { findAccountLabel, formatAccountOption } from '../accountLabels';
import { TradeAddCard } from './trades/TradeAddCard';
import { TradeListCard } from './trades/TradeListCard';
import { TradesToolbar } from './trades/TradesToolbar';
import { previousYearOf } from './trades/previousYear';
import { useTradesData, type BrokerSelection } from './trades/useTradesData';

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1);

// 매매내역 화면 — 2026-11-17 나눴다: 데이터는 trades/useTradesData.ts, 집계는 calc/trades.ts, 머리줄·추가 폼·목록은 trades/*.
// 여기엔 선택(증권사·계좌·보기·연도·월), 상단 타일, 그래프만 둔다.
export default function Trades() {
  // 올해·이번 달은 모듈 상수로 두지 않는다 — 앱을 켜 둔 채 해가 바뀌어도 옛 값으로 남았다(2026-11-26).
  const [year, setYear] = useState(currentYear);
  const [viewMode, setViewMode] = useState<ViewMode>('year');
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [chartCollapsed, setChartCollapsed] = useState(false);
  const data = useTradesData(year);
  const { loading, error, selectedBroker, setSelectedBroker, accounts, accountId, setAccountId, accountLabels, trades, allTrades, effectiveFxRate } = data;

  const isAllMode = selectedBroker === 'ALL';

  // "전체" 모드는 allTrades(로컬 저장소 전체)를, 개별 브로커 모드는 위쪽
  // 선택으로 이미 받아온 trades를 소스로 쓴다 — 둘 다 우선 연도로 좁힌다.
  // (개별 브로커 모드에서 API 브로커는 애초에 [from,to]가 연도 범위라 이 필터가
  // 항상 참이라 무해하지만, CSV 전용 브로커는 계좌 전체 히스토리를 한 번에
  // 받아오므로 이 필터가 실제로 여러 해를 걸러내는 역할을 한다 — 이전엔 연간
  // 보기에서 연도 무관하게 다 합산되는 버그가 있었음.)
  const periodTrades = useMemo(() => {
    const source: (TradeRecord | StoredTrade)[] = isAllMode ? allTrades : trades;
    return source.filter((t) => t.executedAt.startsWith(String(year)));
  }, [isAllMode, allTrades, trades, year]);

  // 연간 보기면 periodTrades를 12개월 버킷으로, 월간 보기면 선택한 달의
  // 거래만 골라 그 달의 날짜 수만큼 일별 버킷으로 나눈다.
  const visibleTrades = useMemo(() => {
    if (viewMode === 'year') return periodTrades;
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return periodTrades.filter((t) => t.executedAt.startsWith(prefix));
  }, [periodTrades, viewMode, year, month]);

  const chartRows = useMemo(() => tradeBuckets(periodTrades, visibleTrades, viewMode, year, month), [periodTrades, visibleTrades, viewMode, year, month]);
  const totals = useMemo(() => tradeTotals(visibleTrades), [visibleTrades]);

  // 매매내역 목록(하단 표)은 별도 필터 없이 위쪽에서 고른 기간(연도/월)·
  // 브로커·계좌를 그대로 따라간다("전체"면 allTrades 기반 visibleTrades를,
  // 개별 브로커면 trades 기반 visibleTrades를 그대로) — 두 소스의 행 모양이
  // 달라서(TradeRecord엔 broker/accountId가 없음) DisplayTrade로 정규화한다.
  const displayTrades = useMemo<DisplayTrade[]>(() => {
    if (isAllMode) return visibleTrades as StoredTrade[];
    if (!selectedBroker || !accountId) return [];
    return toDisplayTrades(visibleTrades as TradeRecord[], selectedBroker, accountId);
  }, [isAllMode, visibleTrades, selectedBroker, accountId]);

  const sortedTrades = useMemo(
    () => [...displayTrades].sort((a, b) => (a.executedAt < b.executedAt ? 1 : -1)),
    [displayTrades]
  );

  function amountTileValue(krwAmount: number, usdAmount: number) {
    if (!usdAmount) return `${krw.format(Math.round(krwAmount))}원`;
    const total = krwAmount + (effectiveFxRate ? usdAmount * effectiveFxRate : 0);
    return effectiveFxRate ? `${krw.format(Math.round(total))}원` : '환율 미적용';
  }

  const brokerNames = (ids: BrokerId[]) => ids.map((id) => data.configuredBrokers.find((b) => b.id === id)?.displayName ?? id).join('·');

  const errorNotice = error && (
    <p className="notice text-critical" style={{ whiteSpace: 'pre-wrap' }}>
      {error}
    </p>
  );
  // 화면 전체를 "불러오는 중"·오류로 바꾸는 건 첫 증권사를 고르기 전뿐이다 — 그 뒤엔 데이터 자리만 바꾼다. 예전엔 증권사를 바꿀 때마다
  // 화면이 통째로 내려가 추가 폼에 적던 값과 "이렇게 고르면 보입니다" 안내가 첫 단계에서 사라졌다(2026-12-27).
  if (!selectedBroker) return errorNotice || <p>불러오는 중...</p>;
  const loadingTrades = loading && !isAllMode && trades.length === 0;

  return (
    <div>
      <TradesToolbar data={data} />
      {!isAllMode && data.failedMarkets.length > 0 && (
        <p className="notice text-critical" role="status">
          {data.failedMarkets.map(marketLabel).join('·')} 매매내역을 불러오지 못해 이번 목록과 합계에서 빠졌습니다. 저장된 기록은 그대로이니 잠시 뒤 다시 열어 보세요.
        </p>
      )}
      {data.previousYearGaps.failed.length > 0 && (
        <p className="notice" role="status">
          {previousYearOf(localToday())}년 거래를 다시 확인하지 못했습니다({brokerNames(data.previousYearGaps.failed)}). 나중에 이 화면을 열 때 다시 시도합니다. 바로 받으려면 그 증권사와 연도를 고르세요.
        </p>
      )}
      {data.previousYearGaps.partial.length > 0 && (
        <p className="notice" role="status">
          {previousYearOf(localToday())}년 거래 중 미국 거래를 확인하지 못했습니다({brokerNames(data.previousYearGaps.partial)}). 국내 거래는 받았습니다. 미국 주식을 거래하지 않는 계좌라면 무시해도 됩니다.
        </p>
      )}

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div className="form-row">
          <label htmlFor="trades-broker">증권사</label>
          <select
            id="trades-broker"
            value={selectedBroker ?? ''}
            onChange={(e) => {
              // Dashboard.tsx와 같은 이유로 accountId를 같은 커밋에서 동기적으로 리셋한다.
              setSelectedBroker(e.target.value as BrokerSelection);
              setAccountId(null);
            }}
          >
            <option value="ALL">전체</option>
            {data.configuredBrokers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.displayName}
              </option>
            ))}
          </select>
        </div>

        {!isAllMode && accounts.length > 1 && selectedBroker && (
          <div className="form-row">
            <label htmlFor="trades-account">계좌</label>
            <select
              id="trades-account"
              value={accountId ?? ''}
              onChange={(e) => {
                data.userPickedAccountRef.current = true;
                setAccountId(e.target.value);
              }}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatAccountOption(
                    a,
                    findAccountLabel(accountLabels, selectedBroker, a.id)
                  )}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-row">
          <label htmlFor="trades-view">보기</label>
          <select
            id="trades-view"
            value={viewMode}
            onChange={(e) => {
              setViewMode(e.target.value as ViewMode);
            }}
          >
            <option value="year">연간</option>
            <option value="month">월간</option>
          </select>
        </div>

        <div className="form-row">
          <label htmlFor="trades-year">연도</label>
          <select
            id="trades-year"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
            }}
          >
            {recentYears().map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
        </div>

        {viewMode === 'month' && (
          <div className="form-row">
            <label htmlFor="trades-month">월</label>
            <select
              id="trades-month"
              value={month}
              onChange={(e) => {
                setMonth(Number(e.target.value));
              }}
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}월
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {errorNotice}
      {!error && (
      <>
      <div className="summary-row">
        <div className="stat-tile">
          <div className="label">총 매수금액</div>
          <div className="value">{loadingTrades ? '-' : amountTileValue(totals.buyKrw, totals.buyUsd)}</div>
        </div>
        <div className="stat-tile">
          <div className="label">총 매도금액</div>
          <div className="value">{loadingTrades ? '-' : amountTileValue(totals.sellKrw, totals.sellUsd)}</div>
        </div>
        <div className="stat-tile">
          <div className="label">매수 건수</div>
          <div className="value">{loadingTrades ? '-' : `${totals.buyCount}건`}</div>
        </div>
        <div className="stat-tile">
          <div className="label">매도 건수</div>
          <div className="value">{loadingTrades ? '-' : `${totals.sellCount}건`}</div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h3 style={{ margin: 0 }}>
            {viewMode === 'year' ? `${year}년 월별 매수/매도` : `${year}년 ${month}월 일별 매수/매도`}
          </h3>
          <CollapseToggle collapsed={chartCollapsed} onClick={() => setChartCollapsed((c) => !c)} />
        </div>
        {!chartCollapsed && (
          <div style={{ marginTop: 12 }}>
            {loadingTrades ? <p>불러오는 중...</p> : <TradesChart rows={chartRows} />}
          </div>
        )}
      </div>
      </>
      )}

      <SavingsPlanCard allTrades={allTrades} fxRate={effectiveFxRate} />
      <TradeAddCard
        allTrades={allTrades}
        accountLabels={accountLabels}
        kbLinkedAccountId={data.kbLinkedAccountId}
        view={{ broker: selectedBroker, accountId, year, month: viewMode === 'month' ? month : null, years: recentYears() }}
        onAdded={data.refreshAfterAdd}
      />
      {!error && (
      <TradeListCard
        key={selectedBroker ?? ''} // 증권사를 바꾸면 쪽 번호·삭제 오류를 이어받지 않는다
        loading={loadingTrades}
        sortedTrades={sortedTrades}
        fxRate={effectiveFxRate}
        isAllMode={isAllMode}
        accountLabels={accountLabels}
        periodKey={`${viewMode}|${year}|${month}`}
        periodLabel={viewMode === 'year' ? `${year}년` : `${year}년 ${month}월`}
        kbLinkedAccountId={data.kbLinkedAccountId}
        onEdited={data.refreshAfterEdit}
        onDeleted={data.refreshAfterDelete}
      />
      )}
    </div>
  );
}
