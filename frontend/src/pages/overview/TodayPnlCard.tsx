import { useState } from 'react';
import CollapseToggle from '../../components/CollapseToggle';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { formatRatePct, formatSignedKrw } from '../../format';
import { TODAY_PNL_HELP, TODAY_PNL_LOADING_TEXT, todayPnlEmptyText, todayPnlExcludedNote, todayPnlQuoteNote, todayPnlRowNotes, type TodayPnl } from '../../calc/todayPnl';

/** 처음 보이는 줄 수 — 넘으면 "전체 보기". */
const COLLAPSED_ROWS = 10;

const tone = (v: number) => (v > 0 ? 'var(--good)' : v < 0 ? 'var(--critical)' : undefined);

/**
 * 대시보드 "오늘 손익 — 종목별" 카드 — 전 증권사·계좌를 종목으로 합친 오늘 변동(calc/todayPnl.ts). 시세로 채운 종목은 출처를 적고, 값이 없는 종목은 "—"로 두고
 * 합계에서 빠졌다는 것을 카드 위에 알린다. 보유가 없으면 그리지 않는다.
 * 처음에는 접혀 있다 — 합계와 빠진 종목 안내는 위 요약 타일에 늘 보인다.
 */
export function TodayPnlCard({ pnl, loading }: { pnl: TodayPnl; loading: boolean }) {
  const [collapsed, setCollapsed] = useState(true);
  const [showAll, setShowAll] = useState(false);
  if (pnl.rows.length === 0) return null;
  const excluded = todayPnlExcludedNote(pnl);
  const quoted = todayPnlQuoteNote(pnl);
  const rows = showAll ? pnl.rows : pnl.rows.slice(0, COLLAPSED_ROWS);
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>오늘 손익 — 종목별</h3>
        <CollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
      </div>
      {!collapsed && (
        <>
          <Hint>{TODAY_PNL_HELP}</Hint>
          {pnl.totalKrw === null ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>{loading ? TODAY_PNL_LOADING_TEXT : todayPnlEmptyText(pnl)}</p>
          ) : (
            <>
              {excluded && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{loading ? `일부 제외 — ${TODAY_PNL_LOADING_TEXT}` : excluded} — 아래 "—" 줄은 합계에 들어 있지 않습니다.</p>}
              {quoted && (
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {quoted}.
                  {pnl.storedQuantitySymbols > 0 && ` 그중 ${pnl.storedQuantitySymbols}종목은 수량의 전부 또는 일부가 마지막으로 입력하거나 동기화한 값입니다.`}
                </p>
              )}
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>종목</th>
                      <th>오늘 손익</th>
                      <th>전일 대비</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.symbol}>
                        <td style={{ textAlign: 'left' }}>
                          <StockCell symbol={r.symbol} name={r.name} url={null} />
                        </td>
                        <td style={{ color: r.changeKrw === null ? 'var(--text-muted)' : tone(r.changeKrw) }}>
                          {r.changeKrw === null ? '—' : formatSignedKrw(r.changeKrw)}
                          {todayPnlRowNotes(r, loading).map((n) => (
                            <span key={n} className="cell-sub" style={{ color: 'var(--text-muted)' }}>
                              {n}
                            </span>
                          ))}
                        </td>
                        <td style={{ color: r.changeKrw === null ? 'var(--text-muted)' : tone(r.changeKrw) }}>
                          {r.changeKrw === null ? '—' : formatRatePct(r.rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pnl.rows.length > COLLAPSED_ROWS && (
                <button type="button" className="ghost no-print" style={{ marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? `상위 ${COLLAPSED_ROWS}개만 보기` : `전체 ${pnl.rows.length}개 보기`}
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
