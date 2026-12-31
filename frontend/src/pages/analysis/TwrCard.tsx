import { useMemo, useState } from 'react';
import { findAccountLabel } from '../../accountLabels';
import { BROKER_LABELS } from '../../brokers';
import type { FlatHolding, ToKrw } from '../../calc/overview';
import {
  benchmarkFor,
  buildTwrUnits,
  computeTwr,
  twrMonths,
  twrNeeds,
  valuationDate,
  type HoldingGaps,
  type TwrExcluded,
  type TwrPeriod,
  type TwrResult,
} from '../../calc/timeWeighted';
import AccountCell from '../../components/AccountCell';
import CollapseToggle from '../../components/CollapseToggle';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { formatKrwValue, formatRatePct, localToday, qtyFmt } from '../../format';
import type { AccountLabel, DividendRecord, StoredTrade } from '../../types';
import TwrChart from './TwrChart';
import { useTwrData } from './useTwrData';

const PERIODS: Array<[TwrPeriod, string]> = [
  ['12m', '12개월'],
  ['ytd', '올해'],
  ['3y', '3년'],
  ['all', '전체'],
];
const signClass = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'text-good' : 'text-critical');
const pct0 = (v: number | null) => (v === null ? '알 수 없음' : `${Math.floor(v * 1000) / 10}%`);
const monthList = (ms: string[]) => (ms.length > 6 ? `${ms.slice(0, 6).join(', ')} 외 ${ms.length - 6}개` : ms.join(', '));

export function excludeReasonText({ unit, reason, months }: TwrExcluded, tossConfigured: boolean | null = null): string {
  switch (reason) {
    case 'holdings-unknown':
      return '지금 보유 수량을 불러오지 못해 매매내역이 맞는지 확인할 수 없음';
    case 'no-trades':
      return '저장된 매매내역이 없음';
    case 'quantity':
      return `매매내역으로 계산한 수량(${qtyFmt.format(unit.computedQty)}주)이 보유 수량(${qtyFmt.format(unit.heldQty ?? 0)}주)과 다름 — 입고·출고, 액면분할, 빠진 매매내역`;
    case 'oversold':
      return '산 수량보다 판 수량이 많음 — 입고, 액면분할, 빠진 매매내역';
    case 'currency':
      return '통화가 섞였거나 원화·달러가 아님';
    case 'price':
      if (tossConfigured === false) return '월말 종가를 받을 토스증권 키가 없음 — 설정에서 키를 넣으세요';
      return `월말 종가가 없음(${monthList(months ?? [])})`;
    case 'price-mismatch':
      return '체결가와 월말 종가가 모두 같은 분할 비율만큼 다름 — 판 뒤의 액면분할로 봄';
    case 'fx':
      return '달러 환율이 없음 — 설정의 한국수출입은행 인증키 필요';
    case 'fx-gap':
      return '월말·매매일·배당일 중 달러 환율을 받지 못한 날이 있음';
  }
}

/** 계산할 종목이 하나도 없을 때 — 빠진 이유에 맞는 다음 할 일. */
export function emptyText(result: Pick<TwrResult, 'excluded'>, tossConfigured: boolean | null): string {
  const has = (...reasons: string[]) => result.excluded.some((e) => reasons.includes(e.reason));
  const todo = [
    has('price') && (tossConfigured === false ? '설정에서 토스증권 키를 넣으면 월말 종가를 받습니다.' : '월말 종가를 받지 못했습니다. 잠시 뒤 다시 받아 보세요.'),
    has('fx') && '달러 종목은 설정에서 한국수출입은행 환율 인증키를 넣어야 계산합니다.',
    has('fx-gap') && '달러 환율을 받지 못한 날이 있습니다. 잠시 뒤 다시 받아 보세요.',
    has('holdings-unknown') && '보유 종목을 불러오지 못한 계좌가 있습니다. 새로고침해 보세요.',
    (has('quantity', 'oversold', 'no-trades') || !result.excluded.length) && '매매내역 화면에서 예전 연도까지 조회하면 채워질 수 있습니다.',
  ].filter(Boolean);
  return ['이 기간에 계산할 수 있는 종목이 없습니다.', ...todo].join(' ');
}

export interface TwrBench {
  label: string;
  monthly: Array<number | null>;
  cumulative: number | null;
  /** 누적이 없을 때 타일에 적을 이유. */
  missing?: string;
}

/** 계산에서 뺀 종목과 이유 — 접힌 채 시작한다. 수익 기여도 카드도 쓴다. */
export function ExcludedStocks({ excluded, accountLabels, tossConfigured }: { excluded: TwrExcluded[]; accountLabels: AccountLabel[]; tossConfigured: boolean | null }) {
  const [showExcluded, setShowExcluded] = useState(false);
  if (!excluded.length) return null;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
        <h4 style={{ margin: 0 }}>계산에서 뺀 종목 {excluded.length}개</h4>
        <CollapseToggle collapsed={!showExcluded} onClick={() => setShowExcluded((v) => !v)} />
      </div>
      {showExcluded && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>종목</th>
                <th style={{ textAlign: 'left' }}>계좌</th>
                <th style={{ textAlign: 'left' }}>이유</th>
                <th>지금 평가금액</th>
              </tr>
            </thead>
            <tbody>
              {excluded.map((e) => (
                <tr key={e.unit.key}>
                  <td style={{ textAlign: 'left' }}>
                    <StockCell symbol={e.unit.symbol} name={e.unit.name} url={null} />
                  </td>
                  <td style={{ textAlign: 'left' }}>
                    <AccountCell accountId={e.unit.accountId} entry={findAccountLabel(accountLabels, e.unit.broker, e.unit.accountId)} sub={BROKER_LABELS[e.unit.broker]} />
                  </td>
                  <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>{excludeReasonText(e, tossConfigured)}</td>
                  <td>{e.unit.heldQty === null || e.unit.heldValueKrw === null ? '-' : formatKrwValue(e.unit.heldValueKrw)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** 계산 결과 표시(자료 받기와 나눠 둔 순수 화면). */
export function TwrResultView({
  result,
  benches,
  accountLabels,
  tossConfigured = null,
}: {
  result: TwrResult;
  benches: TwrBench[];
  accountLabels: AccountLabel[];
  tossConfigured?: boolean | null;
}) {
  const [showMonths, setShowMonths] = useState(false);
  const r = result;
  const notes = [
    r.blankMonths.length > 0 && `환율이 없어 계산하지 못한 달이 있어 누적을 내지 않습니다: ${monthList(r.blankMonths)}. 그 뒤로 시작하는 짧은 기간을 고르거나 나중에 다시 받으세요.`,
    r.emptyMonths.length > 0 && `보유가 없던 달은 0%로 이었습니다: ${monthList(r.emptyMonths)}.${r.annualised !== null ? ' 연환산의 기간에도 이 달들이 들어 있어 그만큼 낮게 나옵니다.' : ''}`,
    r.largeFlowMonths.length > 0 && `큰돈이 들고 난 날에 다른 종목의 가격을 추정한 달은 오차가 클 수 있습니다: ${monthList(r.largeFlowMonths)}.`,
    r.bigMoves.length > 0 && `체결가와 월말 종가가 크게 다른 종목을 실제 등락으로 보고 넣었습니다: ${monthList(r.bigMoves.map((u) => u.name))}. 액면분할이 있었는지 확인하세요.`,
    r.freeShares.length > 0 && `단가 0으로 들어온 주식은 수익이 아니라 그날 시세만큼 들어온 돈으로 셌습니다: ${monthList(r.freeShares.map((u) => u.name))}. 가격이 수량 비율만큼 내려간 때만 액면분할·무상증자로 봅니다.`,
    r.from && !r.from.endsWith('-01') && benches.length > 0 && `첫 달은 내 수익률이 첫 매수일(${r.from})부터이고 지수는 그 달 전체입니다.`,
    r.unknownFeeTrades > 0 && `수수료·세금 기록이 없는 거래 ${r.unknownFeeTrades}건은 비용 없이 계산했습니다.`,
    r.skippedDividends > 0 && `계좌·종목을 찾지 못했거나 기간 전에 판 주식의 배당 ${r.skippedDividends}건은 뺐습니다.`,
  ].filter((n): n is string => !!n);

  return (
    <>
      {r.months.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{emptyText(r, tossConfigured)}</p>
      ) : (
        <>
          <div className="summary-row">
            <div className="stat-tile">
              <div className="label">누적 수익률</div>
              <div className={`value ${signClass(r.cumulative) ?? ''}`}>{formatRatePct(r.cumulative)}</div>
            </div>
            <div className="stat-tile">
              <div className="label">연환산</div>
              <div className={`value ${signClass(r.annualised) ?? ''}`}>{formatRatePct(r.annualised)}</div>
              {r.days < 365 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>1년 이상일 때만</div>}
            </div>
            {benches.map((b) => (
              <div className="stat-tile" key={b.label}>
                <div className="label">{b.label} 누적</div>
                <div className={`value ${signClass(b.cumulative) ?? ''}`}>{formatRatePct(b.cumulative)}</div>
                {b.cumulative === null && b.missing && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{b.missing}</div>}
              </div>
            ))}
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {r.from} ~ {r.to} · 계좌별 종목 {r.includedCount}개(다 판 종목 {r.closedCount}개 포함) · 반영 비율: 지금 평가금액의 {pct0(r.heldCoverage)}, 기간 매매금액의{' '}
            {pct0(r.tradeCoverage)}
          </p>
          <TwrChart months={r.months} benches={benches.filter((b) => b.monthly[0] !== null)} />
        </>
      )}
      {notes.length > 0 && (
        <ul style={{ fontSize: 13, color: 'var(--text-secondary)', paddingLeft: 18 }}>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <ExcludedStocks excluded={r.excluded} accountLabels={accountLabels} tossConfigured={tossConfigured} />
      {r.months.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
            <h4 style={{ margin: 0 }}>달별 표</h4>
            <CollapseToggle collapsed={!showMonths} onClick={() => setShowMonths((v) => !v)} />
          </div>
          {showMonths && (
            <div className="table-scroll">
              <table className="num2">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>월</th>
                    <th>내 수익률</th>
                    {benches.map((b) => (
                      <th key={b.label}>{b.label}</th>
                    ))}
                    <th>월초 평가</th>
                    <th>매수</th>
                    <th>매도</th>
                    <th>배당</th>
                    <th>월말 평가</th>
                  </tr>
                </thead>
                <tbody>
                  {[...r.months.entries()].reverse().map(([i, m]) => (
                    <tr key={m.month}>
                      <td style={{ textAlign: 'left' }}>{m.month}</td>
                      <td className={signClass(m.r)}>{m.status === 'empty' ? '보유 없음' : formatRatePct(m.r)}</td>
                      {benches.map((b) => (
                        <td key={b.label} className={signClass(b.monthly[i])}>
                          {formatRatePct(b.monthly[i])}
                        </td>
                      ))}
                      {[m.startKrw, m.buyKrw, m.sellKrw, m.dividendKrw, m.endKrw].map((v, k) => (
                        <td key={k}>{v === null ? '-' : formatKrwValue(v)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** 시간가중 수익률·수익 기여도가 같이 쓰는 기간과 자료 — 한 번만 받고, 두 카드의 기간이 늘 같아 합계를 맞춰 볼 수 있다. */
export function useTwrInputs({
  holdings,
  holdingGaps,
  trades,
  dividends,
  accountLabels,
  toKrw,
}: {
  holdings: FlatHolding[];
  holdingGaps: HoldingGaps;
  trades: StoredTrade[];
  dividends: DividendRecord[];
  accountLabels: AccountLabel[];
  toKrw: ToKrw;
}) {
  const [period, setPeriod] = useState<TwrPeriod>('12m');
  const today = localToday();
  const built = useMemo(
    () => buildTwrUnits(holdings, trades, dividends, accountLabels, holdingGaps, toKrw),
    [holdings, trades, dividends, accountLabels, holdingGaps, toKrw]
  );
  const months = useMemo(() => twrMonths(built.units, period, today), [built, period, today]);
  const needs = useMemo(() => twrNeeds(built.units, months, today), [built, months, today]);
  const { data, error, loading, progress, retry } = useTwrData(needs, months.length);
  /** 계산할 수 있는가 — 받을 것이 없거나 다 받았다. */
  const ready = !needs || !!data;
  return { period, setPeriod, today, built, months, data, ready, error, loading, progress, retry, accountLabels, toKrw };
}
export type TwrInputs = ReturnType<typeof useTwrInputs>;

/** 기간 단추와 "다시 받기" — 두 카드가 같은 기간을 바꾼다. */
export function TwrToolbar({ twr, incomplete, children }: { twr: TwrInputs; incomplete: boolean; children?: React.ReactNode }) {
  return (
    <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '12px 0' }}>
      <div role="group" aria-label="기간" style={{ display: 'flex', gap: 6 }}>
        {PERIODS.map(([id, label]) => (
          <button key={id} type="button" className={twr.period === id ? 'primary' : 'ghost'} aria-pressed={twr.period === id} style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => twr.setPeriod(id)}>
            {label}
          </button>
        ))}
      </div>
      {children}
      {(incomplete || twr.error) && !twr.loading && (
        <button type="button" className="ghost" style={{ fontSize: 13 }} onClick={twr.retry}>
          못 받은 자료 다시 받기
        </button>
      )}
    </div>
  );
}

/** 받는 중·실패 문구. */
export function TwrStatus({ twr }: { twr: TwrInputs }) {
  const { loading, progress, error } = twr;
  return (
    <>
      {loading && (
        <p style={{ color: 'var(--text-muted)' }}>
          월말 종가와 환율을 받는 중입니다{progress.total > 0 ? ` — ${progress.done}/${progress.total}` : ''}. 처음 보는 기간은 시간이 걸리고, 한 번 받은 지난 값은 저장해 둡니다.
        </p>
      )}
      {error && <p className="text-critical">종가·환율을 받지 못했습니다: {error}</p>}
    </>
  );
}

/** 시간가중 수익률 — 다 판 종목까지. 종가·환율은 고른 기간만큼만 받는다(useTwrData). 계산은 calc/timeWeighted.ts. */
export function TwrCard({ twr }: { twr: TwrInputs }) {
  const { today, built, months, data, ready, accountLabels, toKrw } = twr;
  const [includeDividends, setIncludeDividends] = useState(true);
  const result = useMemo(
    () => (ready ? computeTwr(built, months, today, data?.closes ?? {}, data?.rates ?? {}, toKrw, includeDividends) : null),
    [built, months, today, ready, data, toKrw, includeDividends]
  );
  const benches = useMemo((): TwrBench[] => {
    if (!data || !result) return [];
    const shown = result.months.map((m) => m.month);
    const spy = (data.closes.SPY ?? []).map((c) => ({ month: c.month, close: c.closePrice }));
    const inKrw = benchmarkFor(spy, shown, (m) => data.rates[valuationDate(m, today)] ?? null);
    return [
      { label: '코스피', ...benchmarkFor(data.index.KOSPI ?? [], shown), missing: data.index.KOSPI?.length ? '최근 5년까지만 비교' : '지수를 받지 못함' },
      inKrw.cumulative !== null ? { label: 'S&P500(SPY, 원화 환산)', ...inKrw } : { label: 'S&P500(SPY, 달러 기준)', ...benchmarkFor(spy, shown), missing: '종가를 받지 못함' },
    ];
  }, [data, result, today]);
  const incomplete = !!result && (result.blankMonths.length > 0 || result.excluded.some((e) => e.reason === 'price' || e.reason === 'fx'));

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>시간가중 수익률 (다 판 종목 포함)</h3>
      <Hint>
        돈을 언제 얼마나 넣었는지의 영향을 빼고 고른 종목이 얼마나 올랐는지를 봅니다. 보유 종목 화면의 입금 기준 연환산(XIRR)은 넣고 뺀 시점과 금액까지 반영한 내 돈의
        수익률이라 서로 다릅니다. 저장된 매매내역으로 수량을 되살려 월말 실제 종가(수정주가 아님)·체결가와 그날 환율로 평가하고, 그 사이 날의 가격은 일정하게 변했다고 보고 날마다의 수익률을 곱해 이은 <b>추정값</b>입니다.
        주식만 계산하고 계좌의 현금은 넣지 않습니다. 배당은 세금을 뗀 금액이고, 지수에는 배당이 들어 있지 않습니다. 매매내역의 수량이 지금 보유와 맞지 않는 종목은 짐작하지 않고 뺍니다.
      </Hint>
      <TwrToolbar twr={twr} incomplete={incomplete}>
        <label style={{ fontSize: 13, marginLeft: 8 }}>
          <input type="checkbox" checked={includeDividends} onChange={(e) => setIncludeDividends(e.target.checked)} /> 배당 포함
        </label>
      </TwrToolbar>
      <TwrStatus twr={twr} />
      {result && <TwrResultView result={result} benches={benches} accountLabels={accountLabels} tossConfigured={data?.tossConfigured ?? null} />}
    </div>
  );
}
