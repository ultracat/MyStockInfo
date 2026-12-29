import { useCallback, useMemo, useRef, useState } from 'react';
import { TODAY_PNL_LABEL, todayPnl as todayPnlOf } from '@frontend/calc/todayPnl';
import { currentYear, formatKrwValue, localToday } from '@frontend/format';
import { useAmountMemo } from '@frontend/hideAmounts';
import { useOverviewData } from '@frontend/pages/overview/useOverviewData';
import { reloadOverview } from '@frontend/pages/overview/overviewStore';
import type { BrokerId } from '@frontend/types';
import { KeyStatusGate } from '../KeyStatusGate';
import { useKeyedBrokers } from '../useKeyedBrokers';
import { useSheetApplied } from '../useSheetApplied';
import { emptyReason } from '../view/holdings';
import { MonthBarsChart, NetWorthLineChart, StackedShareBar, TopHoldingsList } from '../components/DashboardCharts';
import { usePullToRefresh } from '../usePullToRefresh';
import { monthlyDividendBars, stackedShares, topHoldings } from '../view/dashboard';
import {
  brokerSlices,
  heroSummary,
  NET_WORTH_EMPTY_TEXT,
  todayRowText,
  todaySummary,
  UNCONVERTED_DIVIDEND_TEXT,
  unconvertedNotice,
  unconvertedUsdCount,
} from '../view/overview';
import { pcBasisFxNote, pcBasisTotalNote } from '../view/pcBasis';
import type { MobileTab } from '../view/shell';

// 모바일 대시보드 — 데이터는 데스크톱 useOverviewData 그대로(공용 저장소 overviewStore: 전 증권사·전 계좌 보유, 배당, 환율, 순자산 기록),
// 배치는 휴대폰용(2026-12-22 재설계): 요약 카드(큰 총 평가금액·평가손익·배당 포함·올해 배당) → 보유 비중 상위 종목 → 증권사 비중 누적 막대
// → 월별 배당 → 순자산 흐름(기간 칩). 끌어서 새로고침 = [새로고침]. 계산은 view/overview.ts(요약)·view/dashboard.ts(차트).
// "오늘 손익(전일 대비)"은 데스크톱과 같은 계산(@frontend/calc/todayPnl) — 전일 종가를 주는 증권사의 실시간 보유만, PC 기준 행은 "—"·일부 제외. 지수 월말 종가는 앱 안 전송이 빈 결과로 넘긴다(inAppTransport.ts).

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
          <OverviewBody keyed={keyed} goTo={goTo} />
        )
      }
    </KeyStatusGate>
  );
}

function OverviewBody({ keyed, goTo }: { keyed: BrokerId[]; goTo: (tab: MobileTab) => void }) {
  const data = useOverviewData();
  const { holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates, toKrw } = data;
  const year = currentYear();
  const today = localToday();
  const thisMonth = Number(today.slice(5, 7));
  const [expanded, setExpanded] = useState(false);

  const hero = useAmountMemo(
    () => heroSummary({ holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates }, year),
    [holdings, dividends, accountLabels, totalPurchaseKrw, totalMarketKrw, dividendFxRateFor, monthlyAvgFxRates, year],
  );
  // 오늘 손익(전일 대비) — 요약 카드 한 줄 + 상위 종목 줄마다. 전일 종가가 없는 보유(PC 기준 행 등)는 "—"·일부 제외.
  const pnl = useMemo(() => todayPnlOf(holdings, toKrw), [holdings, toKrw]);
  const todayLine = useAmountMemo(() => todaySummary(pnl), [pnl]);
  const todayBySymbol = useMemo(() => new Map(pnl.rows.map((r) => [r.symbol, r])), [pnl]);
  const todayOf = useCallback((symbol: string) => todayRowText(todayBySymbol.get(symbol)), [todayBySymbol]);
  const top = useMemo(() => topHoldings(holdings, toKrw, expanded ? TOP_EXPANDED : TOP_COLLAPSED), [holdings, toKrw, expanded]);
  const shares = useMemo(() => stackedShares(brokerSlices(holdings, toKrw)), [holdings, toKrw]);
  const bars = useMemo(() => monthlyDividendBars(dividends, year, dividendFxRateFor, thisMonth), [dividends, year, dividendFxRateFor, thisMonth]);
  const fxNotice = unconvertedNotice(unconvertedUsdCount(holdings, toKrw));

  const reason = emptyReason(keyed, data.loading, data.error, holdings.length);
  // 휴대폰이 시트에서 받은 PC 값이 섞였으면 증권사 단위로 알린다(공급자는 boot.ts — 4단계 작업 5).
  const totalNote = pcBasisTotalNote(data.fallbackBrokers, data.fxFallback, data.lastLiveBrokers);
  const fxNote = pcBasisFxNote(data.fxFallback);

  // 시트를 다시 가져오면(시작·재개) 보이는 화면도 바로 다시 읽는다(숨은 화면은 markDataChanged가 다음에 보일 때).
  // 첫 받기가 도는 중에 반영됐으면 그 받기는 옛 저장소를 읽었을 수 있다 — 합류하지 않고 끝난 뒤 한 번 더.
  useSheetApplied(() => void reloadOverview({ afterInflight: true }));

  const busy = data.refreshing || data.loading;
  const refresh = data.handleRefresh;

  return (
    <section className="m-page">
      <div className="m-page-head m-sticky">
        <h1 className="m-page-title">대시보드</h1>
        <button type="button" className="ghost" onClick={() => void refresh()} disabled={busy}>
          {data.refreshing ? '새로고침 중…' : '새로고침'}
        </button>
      </div>
      {/* 끌어서 새로고침 = [새로고침] 버튼과 같은 동작(버튼도 그대로 둔다) */}
      <PullIndicator onRefresh={refresh} busy={busy} />

      {reason === 'loading' && <p className="text-muted">불러오는 중…</p>}
      {/* 일부 증권사·계좌만 실패하면(밀려남 409·502 등) 받은 것은 그대로 두고 오류 한 줄 — 데스크톱 holdingsFailureMessage 문구 */}
      {data.error && (
        <p className="notice text-critical" role="alert">
          {data.error}
        </p>
      )}
      {reason === 'noHoldings' && <p className="text-muted">표시할 데이터가 없습니다.</p>}
      {/* PC 기준으로 채운 증권사 — 증권사마다 한 줄(한 문단으로 이으면 경계가 안 보였다, 2026-12-22 에뮬레이터) */}
      {data.fallbackNoticeLines.length > 0 && (
        <div className="notice m-lines">
          {data.fallbackNoticeLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      {reason === null && (
        <>
          {fxNotice && <p className="notice">{fxNotice}</p>}
          <div className="m-card m-hero">
            <div className="m-hero-label text-muted">총 평가금액</div>
            <div className="m-hero-value">{hero.totalText}</div>
            <div className={`m-hero-pl ${toneClass(hero.tone)}`}>
              <span className="text-muted">평가손익</span> {hero.plText} <span className="m-hero-rate">{hero.plRateText}</span>
            </div>
            <div className={`m-hero-pl ${toneClass(todayLine.tone)}`}>
              <span className="text-muted">{TODAY_PNL_LABEL}</span> {todayLine.text}{' '}
              {todayLine.rateText && <span className="m-hero-rate">{todayLine.rateText}</span>}
            </div>
            {/* 합계에서 빠진 보유가 있으면(또는 값이 없으면) 바로 아래에 알린다 */}
            {todayLine.note && <p className="m-note text-muted">{todayLine.note}</p>}
            <dl className="m-hero-stats">
              {hero.withDividend && (
                <div>
                  <dt className="text-muted">배당 포함 수익</dt>
                  <dd className={toneClass(hero.withDividend.tone)}>{hero.withDividend.text}</dd>
                  {hero.withDividend.unconverted && <dd className="m-note text-muted">{UNCONVERTED_DIVIDEND_TEXT}</dd>}
                </div>
              )}
              <div>
                <dt className="text-muted">올해 배당</dt>
                <dd>{hero.yearDividend.text}</dd>
                {hero.yearDividend.rateText && <dd className="m-note text-muted">투자금 대비 {hero.yearDividend.rateText}</dd>}
              </div>
            </dl>
            {hero.yearDividend.notes.map((n) => (
              <p key={n} className="m-note text-muted">
                {n}
              </p>
            ))}
            <div className="m-hero-foot">
              {data.lastLoadedAt && <p className="m-note text-muted">{data.lastLoadedAt.toLocaleTimeString('ko-KR')} 기준</p>}
              {totalNote && <p className="m-note text-muted">{totalNote}</p>}
              {fxNote && <p className="m-note text-muted">{fxNote}</p>}
            </div>
          </div>

          {top.rows.length > 0 && (
            <>
              <h2 className="m-section-title">보유 비중 상위 종목</h2>
              <div className="m-card m-card-flush">
                <TopHoldingsList data={top} onSelect={() => goTo('holdings')} today={todayOf} />
                {(top.more || expanded) && (
                  <button type="button" className="m-more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
                    {expanded ? `상위 ${TOP_COLLAPSED}개만 보기` : `상위 ${TOP_EXPANDED}개까지 보기`}
                  </button>
                )}
              </div>
            </>
          )}

          {shares.length > 0 && (
            <>
              <h2 className="m-section-title">증권사 비중</h2>
              <div className="m-card">
                <StackedShareBar shares={shares} />
              </div>
            </>
          )}

          <h2 className="m-section-title">월별 배당</h2>
          <div className="m-card">
            {dividends.length === 0 ? (
              <p className="m-note text-muted">배당 기록이 없습니다(위 올해 배당 안내).</p>
            ) : (
              <>
                <div className="m-line-summary">
                  <span className="m-line-value">{formatKrwValue(bars.totalKrw)}</span>
                  <span className="text-muted">
                    월평균 {formatKrwValue(bars.averageKrw)} ({bars.months}개월)
                  </span>
                </div>
                <MonthBarsChart data={bars} year={year} currentMonth={thisMonth} />
                <p className="m-note text-muted">{year}년 세후 실수령액(원화 환산) — 합계는 위 올해 배당과 같습니다.</p>
              </>
            )}
          </div>

          <h2 className="m-section-title">순자산 흐름</h2>
          <div className="m-card">
            {data.netWorthSnapshots.length === 0 ? (
              <p className="m-note text-muted">{NET_WORTH_EMPTY_TEXT}</p>
            ) : (
              <NetWorthLineChart rows={data.netWorthSnapshots} today={today} />
            )}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * 끌어서 새로고침 표시기 — 당기는 상태는 이 작은 컴포넌트 안에만 둔다(손가락이 움직일 때마다 대시보드 전체를 다시 그리지 않게; 높이는
 * usePullToRefresh가 요소에 직접 쓴다). [새로고침] 버튼으로 시작한 새로고침에는 펼치지 않는다.
 */
function PullIndicator({ onRefresh, busy }: { onRefresh: () => Promise<void>; busy: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { phase } = usePullToRefresh(ref, () => void onRefresh(), busy);
  return (
    <div ref={ref} className={`m-pull m-pull-${phase}`} aria-live="polite">
      {phase === 'pulling' && '당겨서 새로고침'}
      {phase === 'ready' && '놓으면 새로고침'}
      {phase === 'refreshing' && '새로고침 중…'}
    </div>
  );
}

/** 상위 종목 — 처음 5개, 펼치면 10개. */
const TOP_COLLAPSED = 5;
const TOP_EXPANDED = 10;

function toneClass(tone: 'good' | 'critical' | 'flat'): string {
  return tone === 'good' ? 'text-good' : tone === 'critical' ? 'text-critical' : '';
}
