import { useState } from 'react';
import { formatKrwValue, formatRatePct, formatSignedKrw, krwCompact } from '@frontend/format';
import type { SnapshotRecord } from '@frontend/types';
import {
  defaultNetWorthPeriod,
  filterNetWorth,
  NET_WORTH_PERIODS,
  netWorthChange,
  netWorthLines,
  netWorthRowsFor,
  netWorthValue,
  type MonthlyDividendBars,
  type NetWorthMode,
  type NetWorthPeriod,
  type StackedShare,
  type TopHoldings,
} from '../view/dashboard';

// 휴대폰 대시보드 차트 — 새 의존성 없이 직접 그린다(가로 막대·누적 막대는 div 폭, 월별 막대·선은 SVG).
// 색은 데스크톱 팔레트 변수(--series-*), 손익 색(--good/--critical)은 손익에만. 계산은 view/dashboard.ts.
// CSP style-src 'self': React style 객체는 CSSOM이라 막히지 않는다(노트 "앱 셸").

/** 보유 비중 상위 종목 — 이름·비중·평가액 + 가로 막대. 줄을 누르면 `onSelect`(보유 탭으로). */
export function TopHoldingsList({
  data,
  onSelect,
  today,
}: {
  data: TopHoldings;
  onSelect: () => void;
  /** 종목 코드 → 오늘 손익 글자·색(view/overview.ts `todayRowText`). 없는 종목은 "오늘 —". */
  today: (symbol: string) => { text: string; tone: 'good' | 'critical' | 'flat' };
}) {
  const max = data.rows[0]?.weight ?? 0;
  return (
    <ul className="m-bars" aria-label="보유 비중 상위 종목">
      {data.rows.map((r) => (
        <li key={r.symbol}>
          <button
            type="button"
            className="m-bar-row"
            onClick={onSelect}
            aria-label={`${r.name} ${pct(r.weight)} ${formatKrwValue(r.valueKrw)} ${today(r.symbol).text} — 보유 화면으로`}
          >
            <span className="m-bar-line">
              <span className="m-bar-name">{r.name}</span>
              <span className="m-bar-pct">{pct(r.weight)}</span>
            </span>
            <span className="m-bar-track" aria-hidden="true">
              <span className="m-bar-fill" style={{ width: `${max > 0 ? (r.weight / max) * 100 : 0}%` }} />
            </span>
            <span className="m-bar-sub text-muted">
              {formatKrwValue(r.valueKrw)} ·{' '}
              <span className={today(r.symbol).tone === 'good' ? 'text-good' : today(r.symbol).tone === 'critical' ? 'text-critical' : undefined}>
                {today(r.symbol).text}
              </span>
            </span>
          </button>
        </li>
      ))}
      {data.rest && (
        <li>
          <div className="m-bar-row m-bar-rest">
            <span className="m-bar-line">
              <span className="m-bar-name text-muted">기타 {data.rest.count}종목</span>
              <span className="m-bar-pct text-muted">{pct(data.rest.weight)}</span>
            </span>
            <span className="m-bar-sub text-muted">{formatKrwValue(data.rest.valueKrw)}</span>
          </div>
        </li>
      )}
    </ul>
  );
}

/** 증권사 비중 — 누적 막대 한 줄 + 색 표시가 붙은 짧은 목록(도넛 대신 — 좁은 화면에서 글자를 크게 둘 수 있다). */
export function StackedShareBar({ shares }: { shares: StackedShare[] }) {
  const label = shares.map((s) => `${s.label} ${s.pctText}`).join(', ');
  return (
    <div>
      <div className="m-stack" role="img" aria-label={`증권사 비중: ${label}`}>
        {shares.map((s) => (
          <span key={s.label} className="m-stack-seg" style={{ width: `${s.share * 100}%`, background: s.color }} />
        ))}
      </div>
      <ul className="m-legend">
        {shares.map((s) => (
          <li key={s.label}>
            <span className="m-legend-dot" style={{ background: s.color }} aria-hidden="true" />
            <span className="m-legend-name">{s.label}</span>
            <span className="m-legend-pct">{s.pctText}</span>
            <span className="m-legend-value text-muted">{formatKrwValue(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const BAR_H = 96;

/** 월별 배당 — 1~12월 막대(세후 원화). 막대를 누르면 그 달 금액이 위에 보인다. */
export function MonthBarsChart({ data, year, currentMonth }: { data: MonthlyDividendBars; year: number; currentMonth: number | null }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = picked !== null ? data.bars[picked - 1] : null;
  const label = data.bars.filter((b) => b.krw > 0).map((b) => `${b.month}월 ${formatKrwValue(b.krw)}`).join(', ');
  return (
    <div>
      <div className="m-mbars-head">
        {shown ? (
          <span>
            {shown.month}월 <strong>{formatKrwValue(shown.krw)}</strong>
            {shown.unconvertedUsd && <span className="text-muted"> · 환율 미적용 달러 제외</span>}
          </span>
        ) : (
          <span className="text-muted">막대를 누르면 그 달 금액</span>
        )}
      </div>
      <div className="m-mbars" role="group" aria-label={`${year}년 월별 배당(세후): ${label || '없음'}`}>
        {data.bars.map((b) => (
          <button
            key={b.month}
            type="button"
            className={`m-mbar${picked === b.month ? ' active' : ''}${currentMonth !== null && b.month > currentMonth ? ' future' : ''}`}
            aria-label={`${b.month}월 ${formatKrwValue(b.krw)}`}
            onClick={() => setPicked(picked === b.month ? null : b.month)}
          >
            <span className="m-mbar-col" style={{ height: BAR_H }}>
              <span className="m-mbar-fill" style={{ height: data.max > 0 ? Math.max(b.krw > 0 ? 2 : 0, (b.krw / data.max) * BAR_H) : 0 }} />
            </span>
            <span className="m-mbar-label">{b.month}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const LINE_W = 320;
const LINE_H = 120;

const NET_WORTH_VIEW: Record<NetWorthMode, { main: string; sub: string; mainColor: string; subColor: string }> = {
  stock: { main: '평가금액', sub: '투자금', mainColor: 'var(--series-2)', subColor: 'var(--series-1)' },
  total: { main: '총자산', sub: '평가금액', mainColor: 'var(--series-3)', subColor: 'var(--series-2)' },
};

/**
 * 순자산 흐름 — 주식/총자산 칩(PC가 총자산을 기록한 날이 있을 때만) + 기간 칩 + 선 두 개(색은 데스크톱 NetWorthChart와 같게).
 * 값은 PC가 그날 기록한 것이라 기록 날짜를 함께 적는다(위 총 평가금액은 지금 값).
 */
export function NetWorthLineChart({ rows: allRows, today }: { rows: SnapshotRecord[]; today: string }) {
  const [pickedMode, setMode] = useState<NetWorthMode>('stock');
  const hasTotal = netWorthRowsFor(allRows, 'total').length > 0;
  const mode = hasTotal ? pickedMode : 'stock';
  const view = NET_WORTH_VIEW[mode];
  const rows = netWorthRowsFor(allRows, mode);
  // 고르기 전엔 기본(3개월, 그 기간에 기록이 없으면 기록이 있는 가장 짧은 기간 — defaultNetWorthPeriod). 칩도 그 기간을 선택으로 보인다.
  const [picked, setPeriod] = useState<NetWorthPeriod | null>(null);
  const period = picked ?? defaultNetWorthPeriod(rows, today);
  const visible = filterNetWorth(rows, period, today);
  const geo = netWorthLines(visible, LINE_W, LINE_H, mode);
  const change = netWorthChange(visible, mode);
  const last = visible[visible.length - 1];
  return (
    <div>
      {hasTotal && (
        <div className="m-chips" role="group" aria-label="보기">
          {(['stock', 'total'] as const).map((m) => (
            <button key={m} type="button" className={`m-chip${m === mode ? ' active' : ''}`} aria-pressed={m === mode} onClick={() => setMode(m)}>
              {m === 'stock' ? '주식' : '총자산'}
            </button>
          ))}
        </div>
      )}
      <div className="m-chips" role="group" aria-label="기간">
        {NET_WORTH_PERIODS.map((p) => (
          <button key={p.key} type="button" className={`m-chip${p.key === period ? ' active' : ''}`} aria-pressed={p.key === period} onClick={() => setPeriod(p.key)}>
            {p.label}
          </button>
        ))}
      </div>
      {geo === null || !last ? (
        <p className="m-note text-muted">이 기간에는 기록이 없습니다.</p>
      ) : (
        <>
          <div className="m-line-summary">
            <span className="m-line-value">{formatKrwValue(netWorthValue(last, mode))}</span>
            {change && (
              <span className={change.amount >= 0 ? 'text-good' : 'text-critical'}>
                {formatSignedKrw(change.amount)} ({formatRatePct(change.rate)})
              </span>
            )}
          </div>
          <p className="m-note text-muted">
            {last.date.replaceAll('-', '.')} PC 앱이 기록한 {view.main}
          </p>
          <svg
            className="m-line"
            viewBox={`0 0 ${LINE_W} ${LINE_H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`${visible[0].date}부터 ${last.date}까지 ${view.main} ${formatKrwValue(netWorthValue(visible[0], mode))}에서 ${formatKrwValue(netWorthValue(last, mode))}, ${view.sub} ${formatKrwValue(mode === 'total' ? last.totalMarketValueKrw : last.totalPurchaseAmountKrw)}`}
          >
            {[0, 0.5, 1].map((f) => (
              <line key={f} x1={0} x2={LINE_W} y1={LINE_H * f} y2={LINE_H * f} stroke="var(--gridline)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            <path d={geo.sub} fill="none" stroke={view.subColor} strokeWidth={1.5} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            <path d={geo.main} fill="none" stroke={view.mainColor} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="m-line-axis text-muted">
            <span>{visible[0].date.slice(2).replaceAll('-', '.')}</span>
            <span>
              {krwCompact.format(geo.lo)} ~ {krwCompact.format(geo.hi)}
            </span>
            <span>{last.date.slice(2).replaceAll('-', '.')}</span>
          </div>
          <div className="m-legend-inline">
            <span>
              <span className="m-legend-dot" style={{ background: view.mainColor }} aria-hidden="true" />
              {view.main}
            </span>
            <span>
              <span className="m-legend-dash" style={{ borderColor: view.subColor }} aria-hidden="true" />
              {view.sub}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function pct(w: number): string {
  return `${(w * 100).toFixed(1)}%`;
}
