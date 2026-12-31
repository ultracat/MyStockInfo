import { useMemo, useState } from 'react';
import { computeContribution, topContributions, type Contribution, type ContributionAmounts } from '../../calc/contribution';
import { addMonths, valuationDate } from '../../calc/timeWeighted';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { formatKrwValue, formatSignedKrw } from '../../format';
import type { AccountLabel } from '../../types';
import { emptyText, ExcludedStocks, TwrStatus, TwrToolbar, type TwrInputs } from './TwrCard';

const TOP = 10;
const signClass = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'text-good' : 'text-critical');
const points = (v: number | null) => (v === null ? '-' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%p`);
const signed = (v: number) => (v === 0 ? formatKrwValue(0) : formatSignedKrw(v));
const names = (list: Array<{ name: string }>) => {
  const all = [...new Set(list.map((u) => u.name))];
  return all.length > 6 ? `${all.slice(0, 6).join(', ')} 외 ${all.length - 6}개` : all.join(', ');
};

function AmountCells({ a }: { a: ContributionAmounts }) {
  return (
    <>
      <td>
        <b className={signClass(a.profitKrw)}>{signed(a.profitKrw)}</b>
        <span className="cell-sub">{points(a.points)}</span>
      </td>
      <td>{signed(a.priceKrw)}</td>
      <td>{signed(a.fxKrw)}</td>
      <td>{formatKrwValue(a.dividendKrw)}</td>
      <td>
        {formatKrwValue(a.startKrw)}
        <span className="cell-sub">→ {formatKrwValue(a.endKrw)}</span>
      </td>
      <td>
        {formatKrwValue(a.buyKrw)}
        <span className="cell-sub">판 금액 {formatKrwValue(a.sellKrw)}</span>
      </td>
    </>
  );
}

/** 계산 결과 표시(자료 받기와 나눠 둔 순수 화면). `from`·`to`는 처음·끝 평가를 하는 날. */
export function ContributionView({
  result,
  from,
  to,
  accountLabels,
  tossConfigured = null,
}: {
  result: Contribution;
  from: string;
  to: string;
  accountLabels: AccountLabel[];
  tossConfigured?: boolean | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const { rows, total } = result;
  const { shown, rest, restCount } = topContributions(rows, showAll ? rows.length : TOP);
  const notes = [
    result.excluded.length > 0 && `뺀 종목 ${result.excluded.length}개의 수익은 합계에 없습니다. 아래에서 이유를 확인하세요.`,
    result.unevenBase && '짧은 동안 큰돈을 넣었거나 손익이 하루 평균 투자금액보다 커서, 평균으로 나눈 기여도(%p)가 크게 보일 수 있습니다.',
    result.freeShares.length > 0 && `단가 0으로 들어온 주식은 그날 시세만큼 산 것으로 셌습니다: ${names(result.freeShares)}.`,
    result.bigMoves.length > 0 && `체결가와 월말 종가가 크게 다른 종목을 실제 등락으로 보고 넣었습니다: ${names(result.bigMoves)}. 액면분할이 있었는지 확인하세요.`,
    result.unknownFeeTrades > 0 && `수수료·세금 기록이 없는 거래 ${result.unknownFeeTrades}건은 비용 없이 계산했습니다.`,
    result.skippedDividends > 0 && `계좌·종목을 찾지 못했거나 기간 전에 판 주식의 배당 ${result.skippedDividends}건은 뺐습니다.`,
  ].filter((n): n is string => !!n);

  return (
    <>
      {rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{emptyText(result, tossConfigured)}</p>
      ) : (
        <>
          <div className="summary-row">
            <div className="stat-tile">
              <div className="label">기간 수익</div>
              <div className={`value ${signClass(total.profitKrw) ?? ''}`}>{signed(total.profitKrw)}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>평균 투자금액의 {points(total.points).replace('%p', '%')}</div>
            </div>
            {(
              [
                ['가격', total.priceKrw],
                ['환율', total.fxKrw],
                ['배당', total.dividendKrw],
              ] as const
            ).map(([label, v]) => (
              <div className="stat-tile" key={label}>
                <div className="label">{label}</div>
                <div className={`value ${signClass(v) ?? ''}`}>{signed(v)}</div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {from} 평가 ~ {to} 평가 · 종목 {rows.length}개(다 판 종목 {rows.filter((r) => r.closed).length}개 포함)
            {result.averageKrw !== null && ` · 하루 평균 투자금액 ${formatKrwValue(result.averageKrw)}`}
          </p>
          <div className="table-scroll">
            <table className="num2">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>종목</th>
                  <th>수익 · 기여도</th>
                  <th>가격</th>
                  <th>환율</th>
                  <th>배당</th>
                  <th>처음 → 끝 평가</th>
                  <th>산 금액 · 판 금액</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key}>
                    <td style={{ textAlign: 'left' }}>
                      <StockCell symbol={r.symbol} name={r.name} url={null}>
                        {r.closed && <span className="cell-inline-muted"> 다 판 종목</span>}
                        {r.partial && <span className="cell-inline-muted"> 일부 계좌 빠짐</span>}
                      </StockCell>
                    </td>
                    <AmountCells a={r} />
                  </tr>
                ))}
                {rest && (
                  <tr>
                    <td style={{ textAlign: 'left' }}>나머지 {restCount}종목</td>
                    <AmountCells a={rest} />
                  </tr>
                )}
                <tr>
                  <td style={{ textAlign: 'left' }}>
                    <b>합계</b>
                  </td>
                  <AmountCells a={total} />
                </tr>
              </tbody>
            </table>
          </div>
          {rows.length > TOP + 1 && (
            <button type="button" className="ghost no-print" style={{ fontSize: 13, marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
              {showAll ? `금액이 큰 ${TOP}종목만 보기` : `전체 ${rows.length}종목 보기`}
            </button>
          )}
        </>
      )}
      {notes.length > 0 && (
        <ul style={{ fontSize: 13, color: 'var(--text-secondary)', paddingLeft: 18 }}>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <ExcludedStocks excluded={result.excluded} accountLabels={accountLabels} tossConfigured={tossConfigured} />
    </>
  );
}

/** 수익 기여도 — 기간 동안 어느 종목이 벌거나 잃었는지. 기간·자료는 시간가중 수익률 카드와 같다(useTwrInputs). 계산은 calc/contribution.ts. */
export function ContributionCard({ twr }: { twr: TwrInputs }) {
  const { today, built, months, data, ready, accountLabels } = twr;
  const result = useMemo(
    () => (ready ? computeContribution(built, months, today, data?.closes ?? {}, data?.rates ?? {}) : null),
    [built, months, today, ready, data]
  );
  const incomplete = !!result && result.excluded.some((e) => e.reason === 'price' || e.reason === 'fx' || e.reason === 'fx-gap');
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>수익 기여도</h3>
      <Hint>
        고른 기간에 어느 종목이 얼마를 벌거나 잃었는지 봅니다. 기간은 위 시간가중 수익률 카드와 같이 바뀝니다. 수익은 <b>끝 평가 − 처음 평가 − 산 금액 + 판 금액 + 배당</b>이고, 다 판 종목도 들어갑니다.
        기록된 수수료·세금은 산 금액에 더하고 판 금액에서 뺐습니다. 배당은 세금을 뗀 금액입니다. <b>기여도(%p)</b>는 수익을 주식을 들고 있던 날들의 하루 평균 투자금액으로 나눈 값입니다. 돈을 넣고 뺀 영향이
        들어 있어 합계가 시간가중 수익률과 다릅니다. 달러 종목은 달러로 번 돈을 기간 끝(다 팔았으면 마지막으로 판 날) 환율로 바꾼 것이 <b>가격</b>, 나머지가 <b>환율</b>입니다.
      </Hint>
      <TwrToolbar twr={twr} incomplete={incomplete} />
      <TwrStatus twr={twr} />
      {result && (
        <ContributionView
          result={result}
          from={months.length ? valuationDate(addMonths(months[0], -1), today) : today}
          to={today}
          accountLabels={accountLabels}
          tossConfigured={data?.tossConfigured ?? null}
        />
      )}
    </div>
  );
}
