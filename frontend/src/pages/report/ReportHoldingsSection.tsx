import { BROKER_LABELS } from '../../brokers';
import StockCell from '../../components/StockCell';
import type { HoldingLine } from '../../allHoldings';
import { formatRatePct, formatSignedKrw, krw, ratioOf } from '../../format';

const won = (v: number) => `${krw.format(Math.round(v))}원`;

/** 종목별로 합친 평가금액 상위 10과 전체 합계(원화). */
function topHoldingsOf(lines: HoldingLine[], fxRate: number | null) {
  const by = new Map<string, { name: string; valueKrw: number; costKrw: number }>();
  let unconverted = false;
  for (const h of lines) {
    const r = h.currency === 'USD' ? fxRate : 1;
    if (!r) {
      unconverted = true;
      continue;
    }
    const cur = by.get(h.symbol) ?? { name: h.name, valueKrw: 0, costKrw: 0 };
    cur.valueKrw += h.marketValue * r;
    cur.costKrw += h.purchaseAmount * r;
    by.set(h.symbol, cur);
  }
  const all = [...by.entries()].map(([symbol, v]) => ({ symbol, ...v }));
  const total = all.reduce((s, v) => s + v.valueKrw, 0);
  const cost = all.reduce((s, v) => s + v.costKrw, 0);
  return { total, cost, unconverted, rows: all.sort((a, b) => b.valueKrw - a.valueKrw).slice(0, 10) };
}

/**
 * 보고서의 "보유 상위 10" — `lines`가 null이면 아직 못 받았거나(`error` 없음) 보유를 모르는 것이다(0원으로 적지 않는다).
 * 일부 증권사만 빠졌으면 `error`가 그 안내다 — PDF에도 찍혀야 하므로 `no-print`를 붙이지 않는다.
 */
export function ReportHoldingsSection({ lines, fxRate, error, onRetry }: { lines: HoldingLine[] | null; fxRate: number | null; error: string | null; onRetry: () => void }) {
  const top = lines && topHoldingsOf(lines, fxRate);
  return (
    <div className="card report-section">
      <h3 style={{ marginTop: 0 }}>보유 상위 10 (작성 시점)</h3>
      {error && (
        <p className="text-critical">
          {error}{' '}
          <button type="button" className="ghost no-print" onClick={onRetry}>
            다시 시도
          </button>
        </p>
      )}
      {!top ? (
        !error && <p style={{ color: 'var(--text-muted)' }}>불러오는 중...</p>
      ) : (
        <>
          {top.unconverted && <p className="text-critical">환율을 가져오지 못해 달러 보유가 합계에서 빠졌습니다.</p>}
          <p style={{ fontSize: 13, margin: '0 0 8px' }}>
            총 평가금액 {won(top.total)} · 총 매입금액 {won(top.cost)} · 평가손익 {formatSignedKrw(top.total - top.cost)}
          </p>
          <table className="num2">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>종목</th>
                <th>평가금액</th>
                <th>비중</th>
                <th>손익률</th>
              </tr>
            </thead>
            <tbody>
              {top.rows.map((r) => (
                <tr key={r.symbol}>
                  <td style={{ textAlign: 'left' }}>
                    <StockCell symbol={r.symbol} name={r.name} url={null} />
                  </td>
                  <td>{won(r.valueKrw)}</td>
                  <td>{top.total > 0 ? ((r.valueKrw / top.total) * 100).toFixed(1) : '0'}%</td>
                  <td className={r.costKrw > 0 ? (r.valueKrw >= r.costKrw ? 'text-good' : 'text-critical') : undefined}>
                    {formatRatePct(ratioOf(r.valueKrw - r.costKrw, r.costKrw))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>증권사: {[...new Set(lines.map((l) => BROKER_LABELS[l.broker]))].join(', ') || '-'}</p>
        </>
      )}
    </div>
  );
}
