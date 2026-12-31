import { useEffect, useMemo, useState } from 'react';
import PurchaseMarketTile from '../components/PurchaseMarketTile';
import { currentYear, formatKrwValue, formatRatePct, formatSignedKrw, ratioOf } from '../format';
import { HELD_DIVIDEND_HELP, HELD_DIVIDEND_SCOPE, yearDividendBasis } from '../calc/dividendBasis';
import { TileLabel, TileScope } from '../components/TileBasis';
import {
  dividendMonthlyRows as dividendMonthlyRowsOf,
  heldDividendTotal,
  holdingDetailRows,
  indexComparisonRows as indexComparisonRowsOf,
  monthlyAmountRows as monthlyAmountRowsOf,
  yearDividendTotal,
} from '../calc/overview';
import { TODAY_PNL_LABEL, todayPnlEmptyText, todayPnl as todayPnlOf, todayPnlExcludedNote, todayPnlQuoteNote, TODAY_PNL_LOADING_TEXT } from '../calc/todayPnl';
import { DividendCards } from './overview/DividendCards';
import { TodayPnlCard } from './overview/TodayPnlCard';
import { useDayQuotes } from './overview/dayQuotesStore';
import { DisclosuresCard, useDisclosures } from './overview/DisclosuresCard';
import { HoldingsCards } from './overview/HoldingsCards';
import { TrendCards } from './overview/TrendCards';
import { useOverviewData } from './overview/useOverviewData';
import { FxEffectCard, LookThroughCard } from './overview/InsightCards';
import { totalAssets } from '../calc/totalAssets';
import { usePlanner } from '../usePlanner';
import { lastLiveText } from '../lastLive';
import { recaptureTotalAssets, showStoredFirst } from './overview/overviewStore';
import { TotalAssetsCard } from './overview/TotalAssetsCard';
import SectionNav from '../components/SectionNav';

/**
 * 대시보드 — 전체 브로커/계좌를 한데 합친 요약 화면. 다른 화면들(보유 종목/배당금/
 * 매매내역)은 브로커·계좌 단위로 파고드는 화면이고, 이 화면만 유일하게 "전부 합쳐서"
 * 본다 — 그래서 자동 새로고침 없이 마운트 시 한 번 + 수동 새로고침 버튼만 둔다
 * (브로커마다 계좌 목록 조회 + 계좌마다 보유종목 조회를 병렬로 하므로 호출량이 다른
 * 화면보다 훨씬 많다 — Dashboard.tsx의 "전체 계좌" 모드를 브로커 여러 개로 넓힌 것).
 *
 * 2026-11-17 나눴다: 데이터는 overview/useOverviewData.ts, 계산은 calc/overview.ts(테스트 frontend/test/overview.test.ts),
 * 카드는 overview/HoldingsCards·DividendCards·TrendCards. 여기엔 상단 요약 타일과 여러 카드가 같이 쓰는 값만 둔다.
 */
export default function Overview() {
  const data = useOverviewData();
  // 첫 받기(증권사마다 계좌·보유 조회)가 끝날 때까지 저장된 보유를 먼저 보인다 — 휴대폰 화면은 부르지 않는다
  useEffect(() => void showStoredFirst(), []);
  const { holdings, dividends, trades, accountLabels, toKrw, dividendFxRateFor } = data;
  const { planner, error: plannerError, update: updatePlanner, reload: reloadPlanner } = usePlanner();
  const [year, setYear] = useState(new Date().getFullYear());
  const disclosures = useDisclosures();

  // 배당 팝업의 "총 주식갯수"(오늘 기준 보유수량) — 종목별 상세 집계의 수량을 그대로 쓴다.
  const qtyBySymbol = useMemo(
    () => new Map(holdingDetailRows(holdings, toKrw).map((r) => [r.symbol, r.quantity])),
    [holdings, toKrw]
  );
  // 오늘 손익(전일 대비) — 증권사 값이 없는 보유는 보유가 보인 뒤 시세로 채운다(calc/todayPnl.ts). 타일과 종목별 카드가 같은 값을 쓴다.
  const dayQuotes = useDayQuotes(holdings, data.lastLoadedAt);
  const todayPnl = useMemo(() => todayPnlOf(holdings, toKrw, dayQuotes.quotes), [holdings, toKrw, dayQuotes.quotes]);
  const dividendMonthlyRows = useMemo(() => dividendMonthlyRowsOf(dividends, year), [dividends, year]);
  const yearDividends = useMemo(() => yearDividendTotal(dividendMonthlyRows, dividendFxRateFor), [dividendMonthlyRows, dividendFxRateFor]);
  const heldDividends = useMemo(
    () => heldDividendTotal(holdings, dividends, accountLabels, dividendFxRateFor),
    [holdings, dividends, accountLabels, dividendFxRateFor]
  );

  // 월별 수익률·투자금 두 카드와 지수 비교가 같은 월별 체크포인트에서 나온다 — 한 번만 계산해 나눠 쓴다.
  const monthlyAmountRows = useMemo(
    () => monthlyAmountRowsOf(holdings, trades, data.monthlyClosePrices, toKrw),
    [holdings, trades, data.monthlyClosePrices, toKrw]
  );
  const monthlyReturnRows = useMemo(
    () =>
      monthlyAmountRows.map((r) => ({
        month: r.month,
        rate: (r.currentKrw - r.investedKrw) / r.investedKrw,
        amountKrw: r.currentKrw - r.investedKrw,
      })),
    [monthlyAmountRows]
  );
  const indexComparisonRows = useMemo(() => indexComparisonRowsOf(monthlyAmountRows, data.indexCloses), [monthlyAmountRows, data.indexCloses]);
  const hasIndexData = Object.values(data.indexCloses).some((l) => l.length > 0);

  const { storedView } = data;
  if (data.loading && !storedView) return <p>불러오는 중...</p>;
  const busy = data.refreshing || data.loading;
  const errorNotice = data.error && (
    <p className="notice text-critical" style={{ whiteSpace: 'pre-wrap' }}>
      {data.error}
    </p>
  );
  const refreshButton = (
    <button
      className="ghost"
      onClick={() => {
        if (!planner) reloadPlanner(); // 직접 입력 자산을 못 받았으면 같이 다시 받는다
        void data.handleRefresh();
      }}
      disabled={busy}
    >
      {busy ? '새로고침 중...' : '새로고침'}
    </button>
  );
  // 보유를 모를 때(한 번도 못 받음 — 증권사가 모두 실패)만 오류로 화면을 대신한다. 0원으로 보이지 않게.
  // 일부 증권사만 실패했거나 새로고침이 실패했으면 받은 값은 보이고 위에 알린다.
  if (errorNotice && !data.lastLoadedAt && !storedView)
    return (
      <div>
        {errorNotice}
        {refreshButton}
      </div>
    );

  const { totalPurchaseKrw, totalMarketKrw } = data;
  const totalPl = totalMarketKrw - totalPurchaseKrw;
  const totalPlWithDividends = totalPl + heldDividends.totalKrw;
  // 맨 위 카드의 % — 전부 **총 매입금액(지금 보유 종목의 투자금) 대비**(2026-11-20 사용자 요청). 종목별 수익 화면의 손익률·배당수익률과 같은 기준.
  const plRate = ratioOf(totalPl, totalPurchaseKrw);
  const plWithDividendsRate = ratioOf(totalPlWithDividends, totalPurchaseKrw);
  const yearDividendRate = ratioOf(yearDividends.totalKrw, totalPurchaseKrw);
  // 총자산 — 평가금액·손익·비중 계산과 따로다(calc/totalAssets.ts)
  const total = totalAssets({ stockKrw: totalMarketKrw, cash: data.cash, manualAssets: planner?.manualAssets ?? null, fxRate: data.effectiveFxRate });
  const cashMissing = data.cash.krwUnknown.length + data.cash.usdUnknown.length + data.cash.unsupported.length > 0;
  const tileNote = { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 } as const;
  const yearBasis = yearDividendBasis(year, currentYear());

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h2 className="page-title">대시보드</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {data.lastLoadedAt && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {data.lastLoadedAt.toLocaleTimeString('ko-KR')} 기준
            </span>
          )}
          {refreshButton}
        </div>
      </div>

      {/* 카드가 많아 화면이 길다 — 분석·실현손익처럼 맨 위에 바로가기(2026-12-01 사용자 요청). 섹터·순자산 앵커는 카드 컴포넌트 안에 있다 */}
      <SectionNav
        items={[
          ...(holdings.length > 0 && !storedView ? [{ id: 'ov-today', label: '오늘 손익' }] : []),
          { id: 'ov-assets', label: '총자산' },
          ...(disclosures ? [{ id: 'ov-disclosures', label: '내 종목 공시' }] : []),
          { id: 'ov-holdings', label: '보유종목 비중' },
          { id: 'ov-sector', label: '섹터 비중' },
          { id: 'ov-dividends', label: '배당금' },
          // 달러 보유가 없으면 이 카드를 그리지 않는다(FxEffectCard) — 바로가기도 뺀다
          ...(holdings.some((h) => h.currency === 'USD' && h.quantity > 0) ? [{ id: 'ov-fx', label: '주가·환율 효과' }] : []),
          { id: 'ov-etf', label: 'ETF 실질 비중' },
          { id: 'ov-returns', label: '수익률' },
          { id: 'ov-networth', label: '순자산 추이' },
        ]}
      />

      {storedView && (
        <div className="notice" role="status">
          <b>저장된 보유입니다 — {lastLiveText(storedView.at?.toISOString() ?? '')}.</b>{' '}
          {busy ? '새 값을 받는 중입니다. 다 받으면 저절로 바뀝니다.' : '새 값을 받지 못했습니다. 지금 금액과 다를 수 있습니다.'}
        </div>
      )}
      {errorNotice}
      {data.unconvertedUsdHoldings && (
        <div className="notice">
          USD 보유종목이 있지만 환율을 가져오지 못해 일부 합계에서 제외됩니다. 설정 화면에서 USD/KRW 환율을
          직접 입력하시거나, 토스증권 연동 상태를 확인해주세요.
        </div>
      )}

      <div className="summary-grid-box">
      <div className="summary-row summary-grid">
        <PurchaseMarketTile
          purchase={{ krw: totalPurchaseKrw }}
          market={{ krw: totalMarketKrw, note: plRate === null ? undefined : `매입 대비 ${formatRatePct(plRate)}` }}
        />
        <div className="stat-tile">
          <div className="label">총 손익금액 (배당 제외)</div>
          <div className="value" style={{ color: totalPl >= 0 ? 'var(--good)' : 'var(--critical)' }}>
            {totalPl >= 0 ? '+' : ''}
            {formatKrwValue(totalPl)}
          </div>
          <div style={tileNote}>수익률 {formatRatePct(plRate)}</div>
        </div>
        <div className="stat-tile">
          <TileLabel badge="오늘">{TODAY_PNL_LABEL}</TileLabel>
          {storedView || todayPnl.totalKrw === null ? (
            <>
              <div className="value" style={{ color: 'var(--text-muted)' }}>—</div>
              <div style={tileNote}>{storedView ? '새 값을 받은 뒤 계산합니다' : dayQuotes.loading ? TODAY_PNL_LOADING_TEXT : todayPnlEmptyText(todayPnl)}</div>
            </>
          ) : (
            <>
              <div className="value" style={{ color: todayPnl.totalKrw > 0 ? 'var(--good)' : todayPnl.totalKrw < 0 ? 'var(--critical)' : undefined }}>
                {formatSignedKrw(todayPnl.totalKrw)}
              </div>
              <div style={tileNote}>전일 평가금액 대비 {formatRatePct(todayPnl.rate)}</div>
              {/* 합계에서 빠진 보유가 있으면 반드시 보인다 — 줄어든 합계를 전체처럼 읽지 않게 */}
              {todayPnlExcludedNote(todayPnl) && <div style={tileNote}>{dayQuotes.loading ? `일부 제외 — ${TODAY_PNL_LOADING_TEXT}` : todayPnlExcludedNote(todayPnl)}</div>}
              {todayPnlQuoteNote(todayPnl) && <div style={tileNote}>{todayPnlQuoteNote(todayPnl)}</div>}
            </>
          )}
        </div>
        <div className="stat-tile">
          <TileLabel badge="누적">총 손익금액 (배당 포함)</TileLabel>
          <div className="value" style={{ color: totalPlWithDividends >= 0 ? 'var(--good)' : 'var(--critical)' }}>
            {totalPlWithDividends >= 0 ? '+' : ''}
            {formatKrwValue(totalPlWithDividends)}
          </div>
          {/* 더한 배당 금액을 화면에 직접 보인다 — 예전엔 title 툴팁에만 있어 Electron에서 볼 수 없었다(2026-12-09) */}
          {/* 두 줄로 — 한 줄이면 1280px 창에서 "+ 누적 / 배당"처럼 말 중간에서 줄이 바뀌었다 */}
          <div style={tileNote}>평가손익 {formatSignedKrw(totalPl)}</div>
          <div style={tileNote}>누적 배당 {formatSignedKrw(heldDividends.totalKrw)}</div>
          <div style={tileNote}>
            수익률 {formatRatePct(plWithDividendsRate)}
            {heldDividends.totalKrw > 0 && ` · 배당 ${formatRatePct(ratioOf(heldDividends.totalKrw, totalPurchaseKrw), false)}`}
          </div>
          <TileScope text={HELD_DIVIDEND_SCOPE} help={HELD_DIVIDEND_HELP} />
          {heldDividends.unconverted && <div style={tileNote}>일부 배당은 환율이 없어 빠짐</div>}
        </div>
        <div className="stat-tile">
          <TileLabel badge={yearBasis.badge}>{yearBasis.title}</TileLabel>
          <div className="value">{formatKrwValue(yearDividends.totalKrw)}</div>
          <div style={tileNote}>투자금 대비 {formatRatePct(yearDividendRate, false)}</div>
          <TileScope text={yearBasis.range} />
        </div>
        <div className="stat-tile">
          <div className="label">총자산</div>
          <div className="value">{total.totalKrw === null ? '—' : formatKrwValue(total.totalKrw)}</div>
          <div style={tileNote}>주식 {formatKrwValue(total.stockKrw)}</div>
          <div style={tileNote}>예수금 {total.cashKrw === null ? '알 수 없음' : formatKrwValue(total.cashKrw)}</div>
          {!!total.manualKrw && <div style={tileNote}>직접 입력 {formatKrwValue(total.manualKrw)}</div>}
          {!!total.loanKrw && <div style={tileNote}>대출 -{formatKrwValue(total.loanKrw)}</div>}
          {cashMissing && <div style={tileNote}>일부 증권사 예수금 빠짐 — 총자산 카드 참고</div>}
        </div>
      </div>
      </div>

      <div id="ov-today" className="section-anchor" />
      {!storedView && <TodayPnlCard pnl={todayPnl} loading={dayQuotes.loading} />}
      <div id="ov-assets" className="section-anchor" />
      <TotalAssetsCard
        total={total}
        assets={planner?.manualAssets ?? null}
        loadError={planner ? null : plannerError}
        onSave={async (manualAssets) => {
          const saved = await updatePlanner({ manualAssets });
          void recaptureTotalAssets(saved.manualAssets);
        }}
      />
      {disclosures && (
        <>
          <div id="ov-disclosures" className="section-anchor" />
          <DisclosuresCard status={disclosures} />
        </>
      )}
      <div id="ov-holdings" className="section-anchor" />
      <HoldingsCards
        holdings={holdings}
        accountLabels={accountLabels}
        totalMarketKrw={totalMarketKrw}
        toKrw={toKrw}
        whenActive={data.whenActive}
      />
      <div id="ov-dividends" className="section-anchor" />
      <DividendCards
        year={year}
        onYearChange={setYear}
        dividends={dividends}
        monthlyRows={dividendMonthlyRows}
        yearTotalKrw={yearDividends.totalKrw}
        hasUnconvertedUsdDividend={yearDividends.hasUnconvertedUsd}
        accountLabels={accountLabels}
        rateFor={dividendFxRateFor}
        qtyBySymbol={qtyBySymbol}
      />
      <div id="ov-fx" className="section-anchor" />
      <FxEffectCard holdings={holdings} trades={trades} currentFx={toKrw(1, 'USD')} />
      <div id="ov-etf" className="section-anchor" />
      <LookThroughCard holdings={holdings} toKrw={toKrw} />
      <div id="ov-returns" className="section-anchor" />
      <TrendCards
        monthlyReturnRows={monthlyReturnRows}
        monthlyAmountRows={monthlyAmountRows}
        indexComparisonRows={indexComparisonRows}
        hasIndexData={hasIndexData}
        loadingClosePrices={data.loadingClosePrices}
        netWorthSnapshots={data.netWorthSnapshots}
      />
    </div>
  );
}
