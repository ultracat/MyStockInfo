import { useMemo, useState } from 'react';
import { BROKER_LABELS } from '../../brokers';
import { AFTER_SALE_EXCLUDE_TEXT, afterSaleSummary, sortAfterSale, type AfterSale, type AfterSaleRow, type AfterSaleSortKey, type SaleGroup } from '../../calc/afterSale';
import SortButton, { ariaSort } from '../../components/SortButton';
import StockCell from '../../components/StockCell';
import { formatMonthDayTime, formatMoneyIn, formatPriceIn, formatRatePct, plain, qtyFmt } from '../../format';
import type { LastPrice } from '../../types';

const ROWS_SHOWN = 50;
/** 이보다 오래된 체결이면 줄에 그 시각을 적는다 — 긴 연휴를 뺀 보통 주말보다 길게. */
const OLD_TRADE_MS = 4 * 86400_000;

const signedMoney = (v: number, currency: string) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${formatMoneyIn(Math.abs(v), currency)}`;
const krwDiff = (v: number) => signedMoney(Math.round(v), 'KRW');
const rateText = (v: number | null) => formatRatePct(v, v !== 0);

/** "현재가는 토스증권 3종목(12월 31일 오후 3:30 체결까지), 한국투자증권 1종목에서 받았습니다." */
function sourceText(quotes: LastPrice[]): string {
  const parts = (['toss', 'kis'] as const).flatMap((source) => {
    const own = quotes.filter((q) => q.source === source);
    if (own.length === 0) return [];
    const last = own.reduce<string | null>((max, q) => (q.tradedAt && (!max || Date.parse(q.tradedAt) > Date.parse(max)) ? q.tradedAt : max), null);
    const time = last && formatMonthDayTime(last);
    return [`${BROKER_LABELS[source]} ${own.length}종목(${time ? `${time} 체결까지` : '체결 시각 모름'})`];
  });
  return `지금 주가는 ${parts.join(', ')}에서 받았습니다.`;
}

/** 판 날짜 칸 — 여러 번 팔았으면 마지막 날과 첫날. */
function DateCell({ g }: { g: SaleGroup }) {
  return (
    <>
      {g.lastDate}
      <span className="cell-sub">
        {qtyFmt.format(g.quantity)}주{g.sells.length > 1 && ` · ${g.sells.length}번`}
      </span>
      {g.firstDate !== g.lastDate && <span className="cell-sub">{g.firstDate.slice(5)}부터</span>}
    </>
  );
}

function PriceCell({ g, quote, at }: { g: SaleGroup; quote: LastPrice; at: number }) {
  return (
    <>
      {formatPriceIn(quote.price, quote.currency)}
      <span className="cell-sub">{formatMoneyIn(g.sellAmount / g.quantity, g.currency)}</span>
      {quote.tradedAt && at - Date.parse(quote.tradedAt) > OLD_TRADE_MS && <span className="cell-sub">마지막 거래 {formatMonthDayTime(quote.tradedAt)}</span>}
    </>
  );
}

/**
 * "판 뒤 주가"의 결과 — 요약 한 줄, 비교표, 분할을 확인할 종목, 비교하지 못한 종목.
 * 차이는 실제 손익이 아니라 "안 팔았다면"의 가정이라 손익 색(--good/--critical)을 쓰지 않는다.
 */
export function AfterSaleView({ result, usdRate, fxSettled, at, fetchedAt }: { result: AfterSale; usdRate: number | null; fxSettled: boolean; at: number; /** 시세를 받은 때. */ fetchedAt: number | null }) {
  const { rows, excluded, totalDiffKrw, totalRate } = result;
  const suspects = excluded.filter((e) => e.reason === 'split');
  const others = excluded.filter((e) => e.reason !== 'split');
  const quotes = [...rows, ...suspects].flatMap((x) => x.quote ?? []);
  const hasUsd = rows.some((r) => r.group.currency !== 'KRW');
  const noRateText = fxSettled ? '환율 미적용' : '환율 받는 중…';
  return (
    <>
      <p>{afterSaleSummary(result)}</p>
      {rows.length > 0 && <RowsTable rows={rows} at={at} totalDiffKrw={totalDiffKrw} totalRate={totalRate} noRateText={noRateText} />}
      {quotes.length > 0 && (
        <p className="hint" style={{ marginTop: 8 }}>
          {sourceText(quotes)} {fetchedAt !== null && `시세를 받은 때는 ${formatMonthDayTime(new Date(fetchedAt).toISOString())}입니다. `}
          {hasUsd && (usdRate === null
            ? '달러 환율이 없어 원화 차이와 합계를 내지 않았습니다.'
            : `원화 차이는 달러 차이에 적용 환율(1달러 ${plain.krw2dp.format(usdRate)}원)을 곱한 값입니다. 판 뒤 환율이 달라진 몫은 넣지 않았습니다.`)}
        </p>
      )}
      {suspects.length > 0 && (
        <>
          <h4>액면분할이 있었는지 확인 (합계 제외)</h4>
          <p className="hint">
            판 가격과 지금 주가가 이어지지 않습니다. 액면분할·병합, 무상증자, 종목코드 변경일 수 있고, 실제로 크게 오르내린 것일 수도 있습니다. 증권사 앱이나 공시에서 확인하세요.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>종목</th>
                  <th>판 날짜</th>
                  <th>
                    지금 주가<span className="cell-sub">판 평균가</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {suspects.map(({ group: g, quote }) => (
                  <tr key={g.key}>
                    <td>
                      <StockCell symbol={g.symbol} name={g.name} url={null} />
                    </td>
                    <td>
                      <DateCell g={g} />
                    </td>
                    <td>{quote && <PriceCell g={g} quote={quote} at={at} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {others.length > 0 && (
        <p className="hint" style={{ marginTop: 8 }}>
          비교하지 못한 종목: {others.map((e) => `${e.group.name || e.group.symbol} (${AFTER_SALE_EXCLUDE_TEXT[e.reason]})`).join(', ')}.
          {others.some((e) => e.reason === 'no-quote' || e.reason === 'stale') && ' 현재가나 최근 거래가 없는 것은 상장폐지, 거래 정지, 종목코드 변경 때문일 수 있습니다.'}
          {others.some((e) => e.reason === 'failed') && ' 조회하지 못한 종목은 시세를 다시 받으면 나올 수 있습니다.'}
        </p>
      )}
    </>
  );
}

function RowsTable({ rows, at, totalDiffKrw, totalRate, noRateText }: { rows: AfterSaleRow[]; at: number; totalDiffKrw: number | null; totalRate: number | null; noRateText: string }) {
  const [sortKey, setSortKey] = useState<AfterSaleSortKey>('date');
  const [sortAsc, setSortAsc] = useState(false);
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => sortAfterSale(rows, sortKey, sortAsc), [rows, sortKey, sortAsc]);
  const shown = all ? sorted : sorted.slice(0, ROWS_SHOWN);
  const btn = (key: AfterSaleSortKey, label: string, text = false) => (
    <SortButton
      sortKey={key}
      label={label}
      current={sortKey}
      asc={sortAsc}
      onChange={(k, asc) => {
        setSortKey(k);
        setSortAsc(asc);
      }}
      text={text}
    />
  );
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th aria-sort={ariaSort(sortKey, sortAsc, 'name')}>{btn('name', '종목', true)}</th>
              <th aria-sort={ariaSort(sortKey, sortAsc, 'date')}>
                {btn('date', '판 날짜')}
                <span className="cell-sub">판 수량</span>
              </th>
              <th>
                지금 주가<span className="cell-sub">판 평균가</span>
              </th>
              <th aria-sort={ariaSort(sortKey, sortAsc, 'rate')}>{btn('rate', '판 뒤 변화')}</th>
              <th aria-sort={ariaSort(sortKey, sortAsc, 'diff')}>
                {btn('diff', '금액 차이')}
                <span className="cell-sub">원화</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const g = r.group;
              return (
                <tr key={g.key}>
                  <td>
                    <StockCell symbol={g.symbol} name={g.name} url={null} />
                    {g.boughtAgain && <span className="cell-sub">판 뒤 다시 샀음</span>}
                  </td>
                  <td>
                    <DateCell g={g} />
                  </td>
                  <td>
                    <PriceCell g={g} quote={r.quote} at={at} />
                  </td>
                  <td>
                    {rateText(r.changeRate)}
                    {!r.splitChecked && <span className="cell-sub">분할 확인 못 함</span>}
                  </td>
                  <td>
                    {signedMoney(r.diff, g.currency)}
                    {g.currency !== 'KRW' && <span className="cell-sub">{r.diffKrw === null ? noRateText : krwDiff(r.diffKrw)}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr>
                <td style={{ fontWeight: 600 }}>합계 ({rows.length}종목)</td>
                <td />
                <td />
                <td style={{ fontWeight: 600 }}>{rateText(totalRate)}</td>
                <td style={{ fontWeight: 600 }}>{totalDiffKrw === null ? noRateText : krwDiff(totalDiffKrw)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > ROWS_SHOWN && (
        <button type="button" className="ghost-button" onClick={() => setAll((v) => !v)}>
          {all ? '접기' : `모두 보기 (${rows.length}종목)`}
        </button>
      )}
    </>
  );
}
