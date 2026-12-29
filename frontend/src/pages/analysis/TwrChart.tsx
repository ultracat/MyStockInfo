import { useState } from 'react';
import { useContainerWidth } from '../../useContainerWidth';
import { formatRatePct } from '../../format';
import type { TwrMonth } from '../../calc/timeWeighted';

export interface TwrSeries {
  label: string;
  /** 달마다의 수익률(내 달들과 같은 길이). */
  monthly: Array<number | null>;
}

const LINE_H = 180;
const BAR_H = 90;
const GAP = 26;
const TOP = 10;
const AXIS = 22;
const LEFT = 52;
const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

/** 시작 0%부터 잇는다 — 값이 없는 달에서 선을 끊고 그 뒤는 그리지 않는다(이어 그리면 없는 달을 0%로 치는 셈). */
export function cumulativePoints(monthly: Array<number | null>): number[] {
  const out = [0];
  for (const r of monthly) {
    if (r === null) break;
    out.push((1 + out[out.length - 1]) * (1 + r) - 1);
  }
  return out;
}

const TOOLTIP_SPACE = 212; // 최대 폭 200px(styles.css .tooltip) + 띄움 12px

/** 말풍선 자리 — 오른쪽에 다 들어가면 오른쪽, 아니면 왼쪽. 좁아서 둘 다 안 되면 왼쪽 끝에 붙여 차트 밖으로 나가지 않게 한다. */
export function tooltipSide(cx: number, width: number): { left: number; transform: string } {
  if (cx + TOOLTIP_SPACE <= width) return { left: cx + 12, transform: 'none' };
  if (cx >= TOOLTIP_SPACE) return { left: cx - 12, transform: 'translate(-100%, 0)' };
  return { left: 0, transform: 'none' };
}

/** 위: 누적 수익률 선(내 것·지수), 아래: 내 월간 수익률 막대. 값은 마우스를 올리거나 카드의 달별 표에서. */
export default function TwrChart({ months, benches }: { months: TwrMonth[]; benches: TwrSeries[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [boxRef, boxWidth] = useContainerWidth();
  const series = [{ label: '내 수익률', monthly: months.map((m) => m.r) }, ...benches];
  const lines = series.map((s) => cumulativePoints(s.monthly));

  const col = Math.max(7, (boxWidth - LEFT) / months.length);
  const width = LEFT + col * months.length;
  const height = TOP + LINE_H + GAP + BAR_H + AXIS;
  const all = lines.flat();
  const max = Math.max(...all, 0.01);
  const min = Math.min(...all, 0);
  const y = (v: number) => TOP + ((max - v) / (max - min)) * LINE_H;
  const x = (i: number) => LEFT + i * col; // i = 지난 달 수(0 = 시작)

  const rs = months.map((m) => m.r ?? 0);
  const up = Math.max(...rs, 0);
  const down = Math.max(...rs.map((r) => -r), 0);
  const unit = BAR_H / Math.max(up + down, 0.01);
  const zero = TOP + LINE_H + GAP + up * unit;
  const labelEvery = Math.ceil(52 / col);
  const barWidth = Math.min(28, Math.max(2, col - 2));
  const h = hover === null ? null : months[hover];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
        {series.map((s, i) => (
          <span key={s.label}>
            <span style={{ display: 'inline-block', width: 14, height: 2, background: COLORS[i], marginRight: 6, verticalAlign: 'middle' }} />
            {s.label}
          </span>
        ))}
      </div>
      <div ref={boxRef} style={{ position: 'relative', overflowX: 'auto' }}>
        <svg width={width} height={height} role="img" aria-label="누적 수익률 선과 월간 수익률 막대" onMouseLeave={() => setHover(null)}>
          {[max, 0, min].filter((v, i, a) => a.findIndex((o) => Math.abs(y(o) - y(v)) < 14) === i).map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={width} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--baseline)' : 'var(--gridline)'} strokeWidth={1} />
              <text x={LEFT - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--text-muted)">
                {(v * 100).toFixed(0)}%
              </text>
            </g>
          ))}
          {lines.map((pts, i) => (
            <polyline key={i} points={pts.map((v, k) => `${x(k)},${y(v)}`).join(' ')} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" />
          ))}
          <line x1={LEFT} x2={width} y1={zero} y2={zero} stroke="var(--baseline)" strokeWidth={1} />
          <text x={LEFT - 6} y={zero + 4} textAnchor="end" fontSize={11} fill="var(--text-muted)">
            월간
          </text>
          {months.map((m, i) => {
            const cx = x(i) + col / 2;
            return (
              <g key={m.month}>
                {m.status === 'blank' ? (
                  <text x={cx} y={zero - 4} textAnchor="middle" fontSize={11} fill="var(--text-muted)">
                    ?
                  </text>
                ) : (
                  <rect
                    x={cx - barWidth / 2}
                    y={m.r! >= 0 ? zero - m.r! * unit : zero}
                    width={barWidth}
                    height={Math.max(1, Math.abs(m.r!) * unit)}
                    rx={Math.min(3, barWidth / 3)}
                    fill={m.r! >= 0 ? 'var(--good)' : 'var(--critical)'}
                  />
                )}
                {i % labelEvery === 0 && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--text-muted)">
                    {m.month.slice(2)}
                  </text>
                )}
                <rect x={x(i)} y={0} width={col} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover + 1)} x2={x(hover + 1)} y1={TOP} y2={TOP + LINE_H} stroke="var(--baseline)" strokeDasharray="3,3" />
              {lines.map((pts, i) =>
                pts[hover + 1] === undefined ? null : <circle key={i} cx={x(hover + 1)} cy={y(pts[hover + 1])} r={4} fill={COLORS[i]} stroke="var(--surface-1)" strokeWidth={2} />
              )}
            </g>
          )}
        </svg>
        {h && hover !== null && (
          <div className="tooltip" style={{ ...tooltipSide(x(hover) + col / 2, width), top: TOP, textAlign: 'left' }}>
            <b>{h.month}</b>
            {series.map((s, i) => (
              <div key={s.label}>
                {s.label} {formatRatePct(s.monthly[hover])}
                {lines[i][hover + 1] !== undefined && ` (누적 ${formatRatePct(lines[i][hover + 1])})`}
              </div>
            ))}
            {h.status === 'blank' && <div>환율이 없어 계산하지 못한 달</div>}
            {h.status === 'empty' && <div>보유가 없던 달</div>}
          </div>
        )}
      </div>
    </div>
  );
}
