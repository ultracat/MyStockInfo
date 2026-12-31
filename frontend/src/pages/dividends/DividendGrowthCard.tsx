import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import {
  dividendGrowthRows,
  EXCLUDE_TEXT,
  expectedByStock,
  GROWTH_ISSUE_TEXT,
  portfolioDividendGrowth,
  stockKey,
  type DividendYear,
  type GrowthIssue,
  type PortfolioDividendGrowth,
  type StockDividendGrowth,
  type YearChange,
} from '../../calc/dividendGrowth';
import { sortByText, sortByValue } from '../../calc/sort';
import CollapseToggle from '../../components/CollapseToggle';
import Hint from '../../components/Hint';
import SortButton, { ariaSort } from '../../components/SortButton';
import StockCell from '../../components/StockCell';
import type { UpcomingDividendsState } from '../../components/UpcomingDividends';
import { formatRatePct, localToday, plain } from '../../format';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../../pageActivity';
import type { DividendHistoryResult, DividendRecord, UpcomingDividend } from '../../types';

type SortKey = 'expected' | 'name' | 'yoy' | 'avg';
const COLUMNS = 5;
const muted = { color: 'var(--text-muted)' } as const;

/** 주당 배당은 공개 값이라 금액 가리기와 무관하게 보인다(다가오는 배당과 같음). */
const perShare = (currency: 'KRW' | 'USD', v: number) => (currency === 'USD' ? plain.usd4dp.format(v) : `${plain.krw2dp.format(v)}원`);
const yearText = (y: DividendYear, currency: 'KRW' | 'USD') =>
  y.total !== null ? perShare(currency, y.total) : y.issue ? GROWTH_ISSUE_TEXT[y.issue] : '-';
const changeText = (c: YearChange) => (c.issue === null ? formatRatePct(c.rate) : GROWTH_ISSUE_TEXT[c.issue]);
/** 어느 한 해의 금액을 모르는 이유 — 그 해 칸에 이미 보이므로 비교 자리에서 되풀이하지 않는다. */
const AMOUNT_ISSUES = new Set<GrowthIssue | null>(['none', 'pending', 'unknown', 'conflict']);
const times = (y: DividendYear) => `${y.count}회${y.pending ? ` · ${y.issue === 'unknown' ? GROWTH_ISSUE_TEXT.unknown : GROWTH_ISSUE_TEXT.pending} ${y.pending}회` : ''}`;

/**
 * 배당 성장 — 지금 보유 종목의 해마다 주당 배당과 증감률(calc/dividendGrowth.ts). 이력은 백엔드가 종목마다 받아 저장하므로
 * 카드를 펼쳤을 때만 부른다. 비교할 수 없는 해는 숫자 대신 이유를 적고, 증감에 손익 색을 쓰지 않는다.
 */
export function DividendGrowthCard({
  records,
  upcoming,
  upcomingItems,
  rateFor,
}: {
  records: DividendRecord[];
  upcoming: UpcomingDividendsState;
  /** 앞으로 12개월 배당(받은 것 제외) — 전체 증감률의 가중치. */
  upcomingItems: UpcomingDividend[] | null;
  rateFor: (month: string) => number | null;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const [result, setResult] = useState<DividendHistoryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'expected', asc: false });
  const lastLoad = useRef(0);
  const load = useCallback((retry = false) => {
    const id = ++lastLoad.current;
    setLoading(true);
    api
      .getDividendHistory(retry)
      .then((r) => {
        if (id !== lastLoad.current) return;
        setResult(r);
        setError(null);
      })
      .catch((e) => id === lastLoad.current && setError((e as Error).message))
      .finally(() => id === lastLoad.current && setLoading(false));
  }, []);
  useEffect(() => {
    if (!collapsed) load();
  }, [collapsed, load]);
  useResumeRefresh(() => {
    if (!collapsed) load();
  }, RESUME_REFRESH_MS);

  const today = localToday();
  const view = useMemo(() => {
    if (!result?.available) return null;
    const { rows, others, nonPayers } = dividendGrowthRows(result, records, today);
    const expected = upcomingItems && expectedByStock(upcomingItems, rateFor, today);
    return { rows, nonPayers, expected, total: expected && portfolioDividendGrowth(rows, expected, others, today) };
  }, [result, records, upcomingItems, rateFor, today]);
  const sorted = useMemo(() => {
    if (!view) return [];
    const byName = sortByText(view.rows, (r) => r.name, true);
    if (sort.key === 'name') return sort.asc ? byName : sortByText(view.rows, (r) => r.name, false);
    const value = (r: StockDividendGrowth) =>
      sort.key === 'yoy' ? r.yoy.rate : sort.key === 'avg' ? longAverage(r)?.rate ?? null : view.expected?.get(stockKey(r)) ?? null;
    return sortByValue(byName, value, sort.asc);
  }, [view, sort]);
  const onSort = (key: SortKey, asc: boolean) => setSort({ key, asc });
  const oldest = result?.stocks.reduce<string | null>((min, s) => (min === null || s.fetchedOn < min ? s.fetchedOn : min), null);

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>배당 성장</h3>
        <CollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
      </div>
      {!collapsed && (
        <>
          <Hint>
            지금 보유한 종목의 <b>주당 배당</b>(세전, 그 종목의 통화)을 해마다 비교합니다. 한 해는 기준일이 1~12월에 든 배당이고, 끝난 해끼리만 비교합니다.
            지급 횟수나 기준일의 때가 다르거나, 분할·특별배당이 있거나, 회당 금액이 1.5배 넘게 바뀌어 이어진 해는 비교하지 않고 이유를 적습니다. 매주 분배하는 종목은
            한 번 평균 × 52로 비교합니다. 주당 금액은 분할에 맞춰 고치지 않은
            값이고, ETF 분배금도 같은 방법으로 셉니다. 이력은 한국투자증권에서 최근 6년까지 받으며, 자료가 있는 해만 나옵니다.
          </Hint>
          {error && (
            <p className="text-critical">
              {error}{' '}
              <button type="button" className="ghost" onClick={() => load(true)}>
                다시 시도
              </button>
            </p>
          )}
          {result && !result.available ? (
            <p style={muted}>한국투자증권 API 키를 등록하면 주당 배당 이력을 받아 비교할 수 있습니다.</p>
          ) : !view ? (
            !error && <p style={muted}>불러오는 중... (처음에는 종목 수에 따라 수십 초 걸립니다)</p>
          ) : (
            <>
              <PortfolioLine total={view.total} state={upcoming} />
              {!!result?.failed.length && (
                <p style={{ ...muted, fontSize: 13 }}>
                  이력을 받지 못한 종목이 {result.failed.length}개 있습니다.{' '}
                  <button type="button" className="ghost" disabled={loading} onClick={() => load(true)}>
                    {loading ? '받는 중...' : '다시 받기'}
                  </button>
                </p>
              )}
              {sorted.length === 0 ? (
                <p style={muted}>주당 배당 이력이 있는 보유 종목이 없습니다.</p>
              ) : (
                <div className="table-scroll">
                  <table className="num2">
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }} aria-sort={ariaSort(sort.key, sort.asc, 'name')}>
                          <SortButton sortKey="name" label="종목" current={sort.key} asc={sort.asc} onChange={onSort} text />
                        </th>
                        <th>주당 배당</th>
                        <th aria-sort={ariaSort(sort.key, sort.asc, 'yoy')}>
                          <SortButton sortKey="yoy" label="전년 대비" current={sort.key} asc={sort.asc} onChange={onSort} />
                          <span className="cell-sub">줄지 않은 해</span>
                        </th>
                        <th aria-sort={ariaSort(sort.key, sort.asc, 'avg')}>
                          <SortButton sortKey="avg" label="연평균" current={sort.key} asc={sort.asc} onChange={onSort} />
                        </th>
                        <th>
                          {today.slice(0, 4)}년<span className="cell-sub">진행 중</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((r) => (
                        <GrowthRow key={stockKey(r)} row={r} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p style={{ ...muted, fontSize: 12 }}>
                {oldest && `이력 기준 ${oldest}`}
                {view.nonPayers > 0 && `${oldest ? ' · ' : ''}배당 기록이 없는 보유 종목 ${view.nonPayers}개는 뺐습니다`}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** 5년 → 3년 → 비교할 수 있는 가장 긴 기간 순서로. */
function longAverage(r: StockDividendGrowth): { years: number; rate: number } | null {
  if (r.avg5 !== null) return { years: 5, rate: r.avg5 };
  if (r.avg3 !== null) return { years: 3, rate: r.avg3 };
  return r.avgLongest;
}

function PortfolioLine({ total, state }: { total: PortfolioDividendGrowth | null; state: UpcomingDividendsState }) {
  if (!total)
    return <p style={muted}>{state.error ? `전체 증감률을 계산하지 못했습니다 — 예상 배당 조회 실패: ${state.error}` : '예상 배당을 불러오는 중이라 전체 증감률은 잠시 뒤에 나옵니다.'}</p>;
  return (
    <div style={{ margin: '8px 0 12px' }}>
      <p style={{ margin: 0 }}>
        <b>보유 종목 전체</b> — {total.year}년 주당 배당 전년 대비{' '}
        {total.rate === null ? '계산할 수 있는 종목이 없습니다.' : <b>{formatRatePct(total.rate)}</b>}
        {total.rate !== null && ` (${total.included}종목, 앞으로 12개월 예상 배당만큼 반영)`}
      </p>
      {total.excluded.length > 0 && (
        <Hint>
          뺀 종목 {total.excluded.reduce((n, e) => n + e.names.length, 0)}개:{' '}
          {total.excluded.map((e) => `${EXCLUDE_TEXT[e.reason]} ${e.names.length}개(${e.names.join(', ')})`).join(' · ')}
        </Hint>
      )}
    </div>
  );
}

function GrowthRow({ row }: { row: StockDividendGrowth }) {
  const [open, setOpen] = useState(false);
  const base = row.years.find((y) => y.year === row.baseYear);
  const before = row.years.find((y) => row.baseYear !== null && y.year === row.baseYear - 1);
  const skipped = row.years.filter((y) => row.baseYear !== null && y.year > row.baseYear);
  const avg = longAverage(row);
  return (
    <Fragment>
      <tr>
        {/* 좁은 창에서는 "연도별" 단추가 코드 아래로 내려가 표가 넘치지 않게 */}
        <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>
          <StockCell symbol={row.symbol} name={row.name} url={null}>
            {row.years.length > 0 && (
              <button type="button" className="ghost" style={{ marginLeft: 4, padding: '0 3px', fontSize: 12 }} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                {open ? '연도별 ▾' : '연도별 ▸'}
              </button>
            )}
          </StockCell>
        </td>
        <td>
          {base ? `${base.year}년 ${yearText(base, row.currency)}` : '-'}
          {before && (
            <span className="cell-sub">
              {before.year}년 {yearText(before, row.currency)}
            </span>
          )}
          {skipped.map((y) => (
            <span key={y.year} className="cell-sub">
              {y.year}년 {yearText(y, row.currency)}
            </span>
          ))}
        </td>
        <td>
          {row.yoy.issue === null ? formatRatePct(row.yoy.rate) : '-'}
          {row.yoy.issue === null && row.yoy.perPayment && <span className="cell-sub">한 번 평균 × 52</span>}
          {row.yoy.issue !== null && <span className="cell-sub">{GROWTH_ISSUE_TEXT[row.yoy.issue]}</span>}
          {row.noCut && !row.lower && <span className="cell-sub">{`${row.noCut.years}년${row.noCut.atLeast ? ' 이상' : ''}`}</span>}
          {row.lower && (
            <span className="cell-sub">
              <span className="basis-badge">앞 해보다 적음</span>
            </span>
          )}
        </td>
        <td>
          {avg ? `${avg.years}년 ${formatRatePct(avg.rate)}` : '-'}
          {avg?.years === 5 && <span className="cell-sub">3년 {formatRatePct(row.avg3)}</span>}
        </td>
        <td>
          {row.current.issue === 'conflict' ? GROWTH_ISSUE_TEXT.conflict : row.current.count > 0 ? perShare(row.currency, row.current.knownSum) : '-'}
          {(row.current.count > 0 || row.current.pending > 0) && <span className="cell-sub">{times(row.current)}</span>}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={COLUMNS} style={{ textAlign: 'left', whiteSpace: 'normal' }}>
            {row.years.map((y) => (
              <span key={y.year} style={{ display: 'inline-block', marginRight: 20, fontSize: 13 }}>
                {y.year}년 <b>{yearText(y, row.currency)}</b>
                <span className="cell-sub">
                  {[y.issue === 'none' ? null : times(y), y.change && !AMOUNT_ISSUES.has(y.change.issue) ? changeText(y.change) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
            ))}
          </td>
        </tr>
      )}
    </Fragment>
  );
}
