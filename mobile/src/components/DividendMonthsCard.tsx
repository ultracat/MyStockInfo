import { useMemo, useState } from 'react';
import type { RateFor } from '@frontend/calc/overview';
import { formatKrwValue, localToday } from '@frontend/format';
import type { UpcomingDividendsState } from '@frontend/components/UpcomingDividends';
import type { DividendRecord, UpcomingDividend } from '@frontend/types';
import type { FxFallback } from '@frontend/fxLoader';
import { currentRateNote, dividendMonths, dividendViews, forecastNotice, hasForecast, viewTitle, type DividendMonths, type DividendView } from '../view/dividendMonths';
import { UNCONVERTED_DIVIDEND_TEXT } from '../view/overview';

const BAR_H = 96;

/** 월별 배당 카드 — 대시보드와 배당 탭이 같이 쓴다. 보기(연도·앞으로 12개월) 칩 + 합계 + 막대(진함 = 받음, 흐림 = 예상). 계산은 view/dividendMonths.ts. */
export function DividendMonthsCard({
  records,
  pending,
  upcoming,
  rateFor,
  view,
  onView,
  hasMonthlyAvg,
  fxFallback,
}: {
  records: DividendRecord[];
  /** 아직 받지 않은 배당(`pendingDividends`) — null = 모름(키 없음·불러오는 중·실패). */
  pending: UpcomingDividend[] | null;
  upcoming: UpcomingDividendsState;
  rateFor: RateFor;
  view: DividendView;
  onView: (view: DividendView) => void;
  /** 그 달의 평균 환율을 받았는지 — 아니면 오늘 환율로 바꾼 것이라 알린다. */
  hasMonthlyAvg: (month: string) => boolean;
  /** 오늘 환율이 대체 환율이면 그 출처. */
  fxFallback: FxFallback | null;
}) {
  const today = localToday();
  const views = useMemo(() => dividendViews(records, today), [records, today]);
  const data = useMemo(() => dividendMonths(view, records, pending, rateFor, today), [view, records, pending, rateFor, today]);
  const forecast = hasForecast(view, today);
  const notice = forecast ? forecastNotice(upcoming) : null;
  const lines = [
    notice,
    forecast && pending && records.length === 0 ? '받은 배당 기록이 없어 이번 달부터의 예상만 보입니다.' : null,
    currentRateNote(view, records, pending, rateFor, hasMonthlyAvg, fxFallback, today),
    data.hasUnconvertedUsd ? UNCONVERTED_DIVIDEND_TEXT : null,
  ];
  return (
    <div className="m-card">
      <div className="m-chips m-chips-scroll" role="group" aria-label="볼 기간">
        {views.map((v) => (
          <button
            key={v.view}
            type="button"
            className={`m-chip${v.view === view ? ' active' : ''}`}
            aria-pressed={v.view === view}
            onClick={() => onView(v.view)}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div className="m-tile-line">
        <span className="text-muted">{forecast && pending ? '합계(예상 포함)' : '받은 배당'}</span>
        <span className="m-tile-value">{formatKrwValue(data.totalKrw)}</span>
      </div>
      {forecast && pending && (
        <div className="m-tile-sub text-muted">
          받음 {formatKrwValue(data.receivedKrw)} · 예상 {formatKrwValue(data.expectedKrw)}
        </div>
      )}
      {data.average && (
        <div className="m-tile-sub text-muted">
          월평균 {formatKrwValue(data.average.krw)} ({data.average.months}개월)
        </div>
      )}
      {lines.map((n) => n && (
        <div key={n} className="m-tile-sub text-muted">
          {n}
        </div>
      ))}
      <Bars key={view} data={data} title={viewTitle(view)} />
      {forecast && pending && (
        <>
          <div className="m-legend-inline">
            <span>
              <span className="m-legend-dot" style={{ background: 'var(--series-1)' }} aria-hidden="true" />
              받음
            </span>
            <span>
              <span className="m-legend-dot" style={{ background: 'var(--series-1)', opacity: 0.45 }} aria-hidden="true" />
              예상
            </span>
          </div>
          <p className="m-note text-muted">
            예상은 배당 일정과 지난 배당으로 짐작한 세후 금액입니다(지금 보유 수량 기준). 배당 정책이 바뀌면 달라집니다. 받음은 PC가 마지막으로
            내보낸 기록까지입니다.
          </p>
        </>
      )}
    </div>
  );
}

/** 막대 12개 — 누르면 그 달 금액이 위에 보인다. */
function Bars({ data, title }: { data: DividendMonths; title: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const shown = data.bars.find((b) => b.month === picked);
  const height = (krw: number) => (data.max > 0 && krw > 0 ? Math.max(2, (krw / data.max) * BAR_H) : 0);
  const text = (b: DividendMonths['bars'][number]) =>
    [
      b.receivedKrw > 0 || b.expectedKrw === 0 ? `받음 ${formatKrwValue(b.receivedKrw)}` : null,
      b.expectedKrw > 0 ? `예상 ${formatKrwValue(b.expectedKrw)}` : null,
      b.unconvertedUsd ? '환율 미적용 달러 제외' : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const name = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
  return (
    <div>
      <div className="m-mbars-head" aria-live="polite">
        {shown ? (
          <span>
            {name(shown.month)} <strong>{text(shown)}</strong>
          </span>
        ) : (
          <span className="text-muted">막대를 누르면 그 달 금액</span>
        )}
      </div>
      <div className="m-mbars" role="group" aria-label={`${title} 월별 배당(세후)`}>
        {data.bars.map((b) => (
          <button
            key={b.month}
            type="button"
            className={`m-mbar${picked === b.month ? ' active' : ''}`}
            aria-label={`${name(b.month)} ${text(b)}`}
            aria-pressed={picked === b.month}
            onClick={() => setPicked(picked === b.month ? null : b.month)}
          >
            <span className="m-mbar-col" style={{ height: BAR_H }}>
              <span className="m-mbar-fill m-mbar-expected" style={{ height: height(b.expectedKrw) }} />
              <span className="m-mbar-fill" style={{ height: height(b.receivedKrw) }} />
            </span>
            <span className="m-mbar-label">{Number(b.month.slice(5, 7))}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
