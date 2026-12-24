import { useMemo, useState } from 'react';
import { useContainerWidth } from '../../useContainerWidth';
import { maskAmount, plain, qtyFmt } from '../../format';
import { useAmountMemo, useHideAmounts } from '../../hideAmounts';
import type { DailyCandle } from '../../types';
import type { TradeMark } from '../../calc/watchDetail';

/** 이동평균선 — 색은 카테고리 슬롯 3·4·6(종가 1, 매도 표시 2와 겹치지 않게). */
export const MA_LINES = [
  { period: 20, color: 'var(--series-3)' },
  { period: 60, color: 'var(--series-4)' },
  { period: 120, color: 'var(--series-6)' },
] as const;

const PRICE_H = 200;
const VOL_H = 44;
const GAP = 10;
const TOP = 12;
const AXIS_H = 18;
const Y_AXIS = 64;
const RIGHT = 8;

function fmtPrice(v: number, currency: string): string {
  return currency === 'USD' ? plain.usd.format(v) : `${plain.krw.format(Math.round(v))}원`; // 공개 시세 — 가리지 않는다
}

function fmtAxis(v: number, currency: string): string {
  if (currency === 'USD') return `$${v >= 100 ? Math.round(v) : v.toFixed(2)}`;
  return v >= 100_000 ? plain.krwCompact.format(v) : plain.krw.format(Math.round(v));
}

/**
 * 관심종목 상세의 일봉 차트(2026-11-19) — 종가 선 + 이동평균(20·60·120일, 켜고 끔) + 목표가(이상·이하) 점선 + 내 매수(▲)·매도(▼) 표시,
 * 아래에 거래량 막대. 이동평균은 호출부가 **보기 기간보다 긴 일봉으로** 계산해 넘긴다(기간 첫날부터 선이 있게). 목표가가 가격 범위 밖이면
 * 위·아래 가장자리에 화살표 글자로만 알린다(축을 늘리면 가격 움직임이 납작해져서).
 * 금액 가리기 중에는 내 평균 매수가를 그리지 않고(축에도 안 넣는다) 매수·매도 표시를 그날 종가에 둔다 — 축이 공개 시세라 높이만으로 값을 읽을 수 있다.
 */
export default function DailyPriceChart({
  candles,
  ma,
  currency,
  targets,
  marks,
  mode = 'line',
  bands = null,
  avgBuy: avgBuyPrice = null,
}: {
  candles: DailyCandle[];
  /** 보여 줄 이동평균 — `values`는 `candles`와 같은 길이. */
  ma: Array<{ period: number; color: string; values: (number | null)[] }>;
  currency: string;
  targets: { above: number | null; below: number | null };
  marks: TradeMark[];
  /** 'line' = 종가 선, 'candle' = 봉(시가·고가·저가·종가). */
  mode?: 'line' | 'candle';
  /** 볼린저 밴드(위·아래, `candles`와 같은 길이). */
  bands?: { upper: (number | null)[]; lower: (number | null)[] } | null;
  /** 내 평균 매수가 가로선. */
  avgBuy?: number | null;
}) {
  const [ref, boxWidth] = useContainerWidth(640);
  const hiding = useHideAmounts();
  const avgBuy = hiding ? null : avgBuyPrice;
  const [hover, setHover] = useState<number | null>(null);
  // 마우스를 움직이면 hover만 바뀐다 — 축·선·봉·거래량(수백~천여 개 요소)은 아래 두 useMemo로 한 번만 만들어 두고 hover 때는 세로선·점·툴팁만
  // 다시 그린다(2026-11-19 성능 리뷰: 봉 경계를 넘을 때마다 SVG 전체를 다시 만들었다). 같은 React 요소 객체를 돌려주면 그 아래는 비교도 건너뛴다.
  const targetAbove = targets.above;
  const targetBelow = targets.below;
  const geo = useMemo(() => {
    if (candles.length < 2) return null;
    const targets = { above: targetAbove, below: targetBelow };

    const width = Math.max(320, boxWidth);
    const plotW = width - Y_AXIS - RIGHT;
    const values = candles.map((c) => c.close);
    if (mode === 'candle') for (const c of candles) values.push(c.high || c.close, c.low || c.close);
    for (const m of ma) for (const v of m.values) if (v !== null) values.push(v);
    if (bands) for (const v of [...bands.upper, ...bands.lower]) if (v !== null) values.push(v);
    // 내 평균 매수가는 가격 범위의 1.5배 안이면 축에 넣는다(멀면 목표가처럼 가장자리 글자로)
    {
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      if (avgBuy && avgBuy >= lo - (hi - lo) * 0.5 && avgBuy <= hi + (hi - lo) * 0.5) values.push(avgBuy);
    }
    let min = Math.min(...values);
    let max = Math.max(...values);
    const pad = (max - min) * 0.06 || max * 0.02 || 1;
    min -= pad;
    max += pad;
    const step = plotW / candles.length;
    const x = (i: number) => Y_AXIS + i * step + step / 2;
    const y = (v: number) => TOP + PRICE_H - ((v - min) / (max - min)) * PRICE_H;
    const volTop = TOP + PRICE_H + GAP;
    const maxVol = Math.max(...candles.map((c) => c.volume), 1);
    const line = (vals: (number | null)[]) =>
      vals.reduce((d, v, i) => (v === null ? d : `${d}${d === '' || vals[i - 1] === null ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(v).toFixed(1)} `), '');
    const ticks = [0, 0.5, 1].map((t) => min + pad + (max - min - 2 * pad) * t);
    const height = volTop + VOL_H + AXIS_H;
    const byDate = new Map(candles.map((c, i) => [c.date, i]));
    const shownMarks = marks.flatMap((m) => {
      const i = byDate.get(m.date);
      return i === undefined ? [] : [{ ...m, i, at: hiding ? candles[i].close : m.price }];
    });
    // 날짜 라벨 — 대략 6개(월이 바뀌는 첫 봉 우선)
    const labelEvery = Math.max(1, Math.ceil(candles.length / 6));
    const targetLines = (
      [
        ['above', targets.above, '≥'],
        ['below', targets.below, '≤'],
      ] as const
    ).flatMap(([key, v, sign]) => (v === null ? [] : [{ key, v, sign }]));
    return { width, plotW, min, max, step, x, y, volTop, maxVol, line, ticks, height, shownMarks, labelEvery, targetLines };
  }, [candles, ma, bands, avgBuy, mode, marks, hiding, targetAbove, targetBelow, boxWidth]);

  const staticLayer = useAmountMemo(() => {
    if (!geo) return null;
    const { width, min, max, step, x, y, volTop, maxVol, line, ticks, height, shownMarks, labelEvery, targetLines } = geo;
    return (
      <>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={Y_AXIS} x2={width - RIGHT} y1={y(t)} y2={y(t)} stroke="var(--gridline)" />
              <text x={Y_AXIS - 6} y={y(t) + 4} textAnchor="end" fontSize={10} fill="var(--text-muted)">
                {fmtAxis(t, currency)}
              </text>
            </g>
          ))}
          {targetLines.map((t) => {
            const inRange = t.v >= min && t.v <= max;
            const ty = inRange ? y(t.v) : t.v > max ? TOP + 8 : TOP + PRICE_H - 4;
            return (
              <g key={t.key}>
                {inRange && <line x1={Y_AXIS} x2={width - RIGHT} y1={ty} y2={ty} stroke="var(--text-muted)" strokeDasharray="4 3" />}
                {/* 범위 밖이면 축 바로 옆 위·아래 귀퉁이에(오른쪽 끝은 최근 가격 선과 겹친다) */}
                <text x={inRange ? width - RIGHT - 2 : Y_AXIS + 4} y={inRange ? ty - 4 : t.v > max ? TOP - 2 : TOP + PRICE_H + 8} textAnchor={inRange ? 'end' : 'start'} fontSize={10} fill="var(--text-secondary)" stroke="var(--surface-1)" strokeWidth={3} paintOrder="stroke">
                  {inRange ? '' : t.v > max ? '↑ ' : '↓ '}목표 {t.sign} {fmtPrice(t.v, currency)}
                </text>
              </g>
            );
          })}
          {bands && (
            <path
              d={`${line(bands.upper)} ${bands.lower
                .map((v, i) => [v, i] as const)
                .filter(([v]) => v !== null)
                .reverse()
                .map(([v, i]) => `L ${x(i).toFixed(1)} ${y(v!).toFixed(1)}`)
                .join(' ')} Z`}
              fill="var(--series-1)"
              fillOpacity={0.08}
              stroke="var(--series-1)"
              strokeOpacity={0.35}
              strokeWidth={1}
            />
          )}
          {avgBuy !== null && avgBuy > 0 && (() => {
            const inRange = avgBuy >= min && avgBuy <= max;
            const ay = inRange ? y(avgBuy) : avgBuy > max ? TOP - 2 : TOP + PRICE_H + 8;
            return (
              <g>
                {inRange && <line x1={Y_AXIS} x2={width - RIGHT} y1={ay} y2={ay} stroke="var(--series-5)" strokeWidth={1.25} />}
                <text x={inRange ? Y_AXIS + 4 : width - RIGHT - 2} y={inRange ? ay - 4 : ay} textAnchor={inRange ? 'start' : 'end'} fontSize={10} fill="var(--series-5)" stroke="var(--surface-1)" strokeWidth={3} paintOrder="stroke">
                  {inRange ? '' : avgBuy > max ? '↑ ' : '↓ '}내 평균 매수가 {maskAmount(fmtPrice(avgBuy, currency))}
                </text>
              </g>
            );
          })()}
          {candles.map((c, i) => {
            const bh = (c.volume / maxVol) * VOL_H;
            return <rect key={c.date} x={x(i) - Math.max(0.5, step * 0.35)} width={Math.max(1, step * 0.7)} y={volTop + VOL_H - bh} height={bh} fill="var(--baseline)" />;
          })}
          {ma.map((m) => (
            <path key={m.period} d={line(m.values)} fill="none" stroke={m.color} strokeWidth={1.25} />
          ))}
          {mode === 'candle' ? (
            candles.map((c, i) => {
              const up = c.close >= c.open;
              const color = up ? 'var(--good)' : 'var(--critical)';
              const bw = Math.max(1, step * 0.6);
              const top = y(Math.max(c.open, c.close));
              return (
                <g key={c.date}>
                  {c.high > 0 && c.low > 0 && <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth={1} />}
                  <rect x={x(i) - bw / 2} width={bw} y={top} height={Math.max(1, y(Math.min(c.open, c.close)) - top)} fill={color} stroke={color} strokeWidth={1} />
                </g>
              );
            })
          ) : (
            <path d={line(candles.map((c) => c.close))} fill="none" stroke="var(--series-1)" strokeWidth={2} />
          )}
          {shownMarks.map((m, k) => {
            const px = x(m.i);
            const py = y(Math.min(max, Math.max(min, m.at)));
            const up = m.side === 'BUY';
            const d = up ? `M ${px} ${py + 3} l -5 9 l 10 0 Z` : `M ${px} ${py - 3} l -5 -9 l 10 0 Z`;
            return <path key={k} d={d} fill={up ? 'var(--series-1)' : 'var(--series-2)'} stroke="var(--surface-1)" strokeWidth={1} />;
          })}
          {candles.map((c, i) =>
            i % labelEvery === 0 ? (
              <text key={c.date} x={x(i)} y={height - 4} textAnchor="middle" fontSize={10} fill="var(--text-muted)">
                {c.date.slice(2).replace(/-/g, '.')}
              </text>
            ) : null
          )}
      </>
    );
  }, [geo, candles, ma, bands, avgBuy, mode, currency]);

  if (!geo) return <p style={{ color: 'var(--text-muted)' }}>이 기간의 일봉이 없습니다.</p>;
  const { width, plotW, x, y, volTop, height, shownMarks } = geo;
  const h = hover === null ? null : candles[hover];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg width={width} height={height} role="img" aria-label="일봉 종가·이동평균·거래량 차트" onMouseLeave={() => setHover(null)}>
        {staticLayer}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={volTop + VOL_H} stroke="var(--text-muted)" strokeWidth={1} />}
        {hover !== null && <circle cx={x(hover)} cy={y(candles[hover].close)} r={3.5} fill="var(--series-1)" />}
        <rect
          x={Y_AXIS}
          y={0}
          width={plotW}
          height={height}
          fill="transparent"
          onMouseMove={(e) => {
            // 비율로 계산 — 화면 줌(transform)과 무관(frontend/notes/화면-줌.md "화면 줌")
            const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
            const i = Math.floor(((e.clientX - r.left) / r.width) * candles.length);
            setHover(Math.min(candles.length - 1, Math.max(0, i)));
          }}
        />
      </svg>
      {h && hover !== null && (
        <div
          className="tooltip"
          style={{
            left: x(hover),
            top: TOP,
            transform: x(hover) > width * 0.7 ? 'translate(-105%, 0)' : 'translate(8px, 0)',
          }}
        >
          <div>
            <b>{h.date}</b>
          </div>
          <div>종가 {fmtPrice(h.close, currency)}</div>
          {h.high > 0 && (
            <div>
              시가 {fmtPrice(h.open, currency)} · 고가 {fmtPrice(h.high, currency)} · 저가 {fmtPrice(h.low, currency)}
            </div>
          )}
          <div>거래량 {plain.qty.format(h.volume)}</div>
          {ma.map((m) =>
            m.values[hover] !== null ? (
              <div key={m.period}>
                {m.period}일 평균 {fmtPrice(m.values[hover]!, currency)}
              </div>
            ) : null
          )}
          {shownMarks
            .filter((m) => m.i === hover)
            .map((m, k) => (
              <div key={k}>
                내 {m.side === 'BUY' ? '매수' : '매도'} {qtyFmt.format(m.quantity)}주 @ {maskAmount(fmtPrice(m.price, currency))}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
