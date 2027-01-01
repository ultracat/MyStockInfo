import { useCallback, useEffect, useMemo, useState } from 'react';
import { accountParts, findAccountLabel } from '../../accountLabels';
import { api } from '../../api';
import { BROKER_LABELS } from '../../brokers';
import {
  acquiredText,
  buildTaxFiling,
  COST_METHOD_LABELS,
  EXCLUDE_TEXT,
  filingBrokers,
  filingCsv,
  filingFxDates,
  filingNotes,
  remarkText,
  SOURCE_TEXT,
  type CostMethod,
  type FilingExcluded,
  type FilingRemark,
  type FilingRow,
  type TaxFiling,
} from '../../calc/taxFiling';
import AccountCell from '../../components/AccountCell';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { downloadCsv } from '../../csv';
import { formatKrwValue, formatMoneyIn, formatSignedKrw, localToday, plain, qtyFmt, recentYears } from '../../format';
import type { AccountLabel, BrokerId, StoredHolding, StoredTrade } from '../../types';
import { confirmedUsdKrwOn, forgetMissingUsdKrwOn, loadUsdKrwOn, missingUsdKrwOn } from '../../usdKrwOn';

const METHODS_KEY = 'mystock.taxFiling.methods';
const ROWS_SHOWN = 50;

/** 증권사마다 고른 계산 방법 — 이 PC에만 남는다(못 쓰는 환경이면 기록만 안 된다). */
function readMethods(): Partial<Record<BrokerId, CostMethod>> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(METHODS_KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Partial<Record<BrokerId, CostMethod>>) : {};
  } catch {
    return {};
  }
}

/**
 * 해외주식 양도세 신고 자료 — 그해 결제된 일반 계좌의 해외 매도를 신고서 칸에 맞춘 줄로 보여 주고 CSV로 낸다(calc/taxFiling.ts).
 * 날짜별 환율을 많이 받으므로 버튼을 눌러야 시작한다. 세금은 사람 단위라 위쪽 증권사 선택을 따르지 않는다.
 */
export function TaxFilingCard({
  year,
  onYearChange,
  thisYear,
  trades,
  isGeneral,
  taxTypesLoaded,
  holdings,
  accountLabels,
}: {
  year: number;
  onYearChange: (year: number) => void;
  thisYear: number;
  trades: StoredTrade[];
  isGeneral: (broker: BrokerId, accountId: string) => boolean;
  taxTypesLoaded: boolean;
  /** 받지 못했으면 null. */
  holdings: StoredHolding[] | null;
  accountLabels: AccountLabel[];
}) {
  const [started, setStarted] = useState(false);
  const [methods, setMethods] = useState(readMethods);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; keyMissing: boolean; error: string | null } | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const today = localToday();

  const methodOf = useCallback((b: BrokerId): CostMethod => (methods[b] === 'AVERAGE' ? 'AVERAGE' : 'FIFO'), [methods]);
  const setMethod = (b: BrokerId, m: CostMethod) => {
    const next = { ...methods, [b]: m };
    setMethods(next);
    try {
      window.localStorage.setItem(METHODS_KEY, JSON.stringify(next));
    } catch {
      // 저장만 안 된다
    }
  };

  const brokers = useMemo(() => filingBrokers({ trades, isGeneral, year }), [trades, isGeneral, year]);
  // 토스 매매를 다시 열라는 안내는 지금 조회할 수 있는 계좌에만 한다 — 키가 없거나 목록을 못 받으면 안내하지 않는다
  const [tossAccounts, setTossAccounts] = useState<ReadonlySet<string>>(() => new Set());
  const askToss = started && brokers.includes('toss');
  useEffect(() => {
    if (!askToss) return;
    let alive = true;
    api.listAccounts('toss').then(
      (list) => alive && setTossAccounts(new Set(list.map((a) => a.id))),
      () => {}
    );
    return () => {
      alive = false;
    };
  }, [askToss]);

  const datesNow = useCallback(() => filingFxDates({ trades, isGeneral, year }, today, confirmedUsdKrwOn), [trades, isGeneral, year, today]);
  const key = useMemo(() => JSON.stringify([attempt, filingFxDates({ trades, isGeneral, year }, today)]), [attempt, trades, isGeneral, year, today]);
  const active = started && taxTypesLoaded;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    void (async () => {
      try {
        const configured = await api.getEximbankKeyStatus().then(
          (s) => s.configured,
          () => true // 확인하지 못했으면 그냥 받아 본다
        );
        if (!alive) return;
        // 추정한 결제일에 고시가 없으면 다음 날 환율이 또 필요하다 — 더 받을 날이 없을 때까지(연휴가 길어도 몇 번이면 끝난다)
        for (let round = 0; configured && alive && round < 12; round++) {
          const wanted = missingUsdKrwOn(datesNow());
          if (!wanted.length) break;
          setProgress({ done: 0, total: wanted.length });
          let done = 0;
          await loadUsdKrwOn(wanted, () => alive, (n) => alive && setProgress({ done: (done += n), total: wanted.length }));
        }
        if (alive) setLoaded({ key, keyMissing: !configured, error: null });
      } catch (e) {
        if (alive) setLoaded({ key, keyMissing: false, error: (e as Error).message });
      }
    })();
    return () => {
      alive = false;
    };
  }, [active, key, datesNow]);

  const current = loaded?.key === key ? loaded : null;
  const filing = useMemo(
    () =>
      active && current && !current.keyMissing && !current.error
        ? buildTaxFiling({ trades, isGeneral, holdings, year, methodOf, rateOn: confirmedUsdKrwOn, today, tossAccounts })
        : null,
    [active, current, trades, isGeneral, holdings, year, methodOf, today, tossAccounts]
  );

  const retry = () => {
    forgetMissingUsdKrwOn(datesNow());
    setAttempt((n) => n + 1);
  };
  const onExport = () => {
    if (!filing) return;
    const account = (broker: BrokerId, accountId: string) => {
      const { number, label } = accountParts({ id: accountId }, findAccountLabel(accountLabels, broker, accountId));
      return label ? `${number} (${label})` : number;
    };
    downloadCsv(`overseas-tax-filing-${filing.year}.csv`, filingCsv(filing, { broker: (b) => BROKER_LABELS[b], account }));
  };

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>해외주식 양도세 신고 자료</h3>
      <Hint>
        5월 신고 때 옮겨 적기 쉽게 만든 <strong>참고 자료</strong>입니다. 증권사가 주는 공식 양도소득 자료와 꼭 맞춰 보세요. 세무 자문이 아닙니다. 일반
        계좌의 해외 상장 종목만 넣고, 모든 증권사를 합칩니다. 위 카드와 숫자가 다릅니다 — 여기는 체결일이 아니라 <strong>결제일</strong>로 연도를 나누고,
        산 날과 판 날 각각의 결제일 환율(수출입은행 매매기준율)을 씁니다. 증권사가 결제일을 알려 준 매매는 그 날을 쓰고 <strong>증권사 결제일</strong>로, 나머지는
        추정하고 <strong>추정</strong>으로 표시합니다. 토스증권은 체결 시각으로 미국 거래일을 알아내 셉니다. 추정은 미국 결제일(거래일 다음 영업일, 2024년 5월 28일 전 거래는 2영업일 뒤, 2017년 9월 5일 전 거래는
        3영업일 뒤)의 다음 한국 영업일입니다. 달러가 아닌 통화로 기록된 해외 종목은 환율을 구할 수 없어 뺍니다.
      </Hint>

      <p className="hint">
        만들기 전에 두 가지를 하세요. ① 매매내역 화면에서 처음 산 해부터 올해까지 모든 연도를 한 번씩 엽니다. ② 보유 종목 화면을 새로고침합니다. 매매로
        센 수량이 지금 보유와 다르면 맞는 매도도 합계에서 빠집니다.
      </p>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', margin: '12px 0' }}>
        <div className="form-row" style={{ marginBottom: 0 }}>
          <label htmlFor="tax-filing-year">결제 연도</label>
          <select id="tax-filing-year" value={year} onChange={(e) => onYearChange(Number(e.target.value))}>
            {recentYears(5, thisYear).map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
        </div>
        {started &&
          brokers.map((b) => (
            <div key={b} className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor={`tax-filing-method-${b}`}>{BROKER_LABELS[b]} 취득가액</label>
              <select id={`tax-filing-method-${b}`} value={methodOf(b)} onChange={(e) => setMethod(b, e.target.value as CostMethod)}>
                {(Object.keys(COST_METHOD_LABELS) as CostMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {COST_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        {!started && (
          <button type="button" className="primary" onClick={() => setStarted(true)}>
            신고 자료 만들기
          </button>
        )}
        {filing && filing.rows.length + filing.maybeRows.length + filing.excluded.length > 0 && (
          <button type="button" className="primary" onClick={onExport}>
            CSV 내보내기
          </button>
        )}
      </div>
      {started && brokers.length > 0 && (
        <p className="hint" style={{ marginTop: 0 }}>
          취득가액 계산 방법은 증권사 양도소득 자료의 방법과 같아야 합니다. 처음 값은 원칙인 선입선출입니다. 이동평균은 그 증권사가 이동평균으로 계산할
          때만 고르세요. 2010년 국세청 회신(국제세원-229)은 매매나 단기투자 목적으로 샀을 것과 증권사가 해마다 계속 같은 방법을 쓸 것도 조건으로 적었습니다.
          2022년 회신에는 이 말이 없어, 지금도 필요한 조건인지는 확인하지 못했습니다.
        </p>
      )}

      {started && !taxTypesLoaded && <p className="text-critical">계좌별 세금 유형을 받지 못했습니다. ISA·연금 계좌를 가릴 수 없어 계산하지 않습니다.</p>}
      {active && !current && (
        <p style={{ color: 'var(--text-muted)' }}>
          결제일 환율을 받는 중… ({progress.done}/{progress.total}일)
        </p>
      )}
      {current?.keyMissing && (
        <div className="notice">
          <strong>한국수출입은행 환율 인증키가 없습니다.</strong> 결제일 환율을 알 수 없어 계산하지 않습니다.{' '}
          <strong>설정 → 한국수출입은행 환율 인증키</strong>에 직접 발급받은 키를 넣은 뒤 다시 받아 주세요.
        </div>
      )}
      {current?.error && <p className="text-critical">환율을 받지 못했습니다: {current.error}</p>}
      {current && (current.keyMissing || current.error || filing?.excluded.some((e) => e.reason === 'fx' || e.reason === 'fx-today')) && (
        <button type="button" className="ghost-button" onClick={retry}>
          환율 다시 받기
        </button>
      )}
      {filing && <TaxFilingView filing={filing} accountLabels={accountLabels} />}
    </div>
  );
}

/** 계산 결과 — 합계, 확인할 것, 줄 표, 뺀 매도. */
export function TaxFilingView({ filing, accountLabels }: { filing: TaxFiling; accountLabels: AccountLabel[] }) {
  const { year, rows, maybeRows, excluded, totals } = filing;
  if (rows.length + maybeRows.length + excluded.length === 0)
    return <p style={{ color: 'var(--text-muted)' }}>{year}년에 결제된 해외 상장 종목 매도가 매매내역에 없습니다.</p>;
  return (
    <>
      {filingNotes(filing).map((n) => (
        <div key={n.title} className="notice">
          <strong>{n.title}</strong> {n.body}
        </div>
      ))}
      <div className="summary-row">
        <Tile label="양도가액" value={formatKrwValue(totals.proceedsKrw)} />
        <Tile label="취득가액" value={formatKrwValue(totals.costKrw)} />
        <Tile label="필요경비" value={formatKrwValue(totals.expensesKrw)} />
        <Tile label="양도소득금액" value={formatSignedKrw(totals.gainKrw)} />
        <Tile label="추정 세액(참고용)" value={formatKrwValue(totals.taxKrw)} sub={`기본공제 250만 원 뒤 22%${excluded.length ? ' · 뺀 매도 있음' : ''}`} />
      </div>
      {rows.length > 0 && <FilingTable rows={rows} accountLabels={accountLabels} />}
      {maybeRows.length > 0 && (
        <>
          <h4>{year}년일 수도 있는 매도 (합계 제외)</h4>
          <FilingTable rows={maybeRows} accountLabels={accountLabels} />
        </>
      )}
      {excluded.length > 0 && (
        <>
          <h4>계산하지 못한 매도 (합계 제외)</h4>
          <ExcludedTable rows={excluded} accountLabels={accountLabels} />
        </>
      )}
      <Hint>
        금액 칸 이름은 신고서의 "주식등 양도소득금액 계산명세서"를 따랐습니다. 신고서에는 종목코드 대신 ISIN 코드를 적으므로 증권사 자료에서 찾아 적으세요.
        원화 금액은 거래마다 원 단위로 반올림해 증권사 자료와 몇 원 다를 수 있습니다. 이동평균은 섞인 매수의 첫날과 마지막 날을 취득일로 보여 줍니다. 신고서에
        적을 날짜는 증권사 자료를 따르세요.
      </Hint>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

/** 금액이나 연도가 달라질 수 있어 굵게 보일 비고. */
const STRONG: FilingRemark[] = ['year', 'order', 'unverified'];
const rateText = (rate: number) => `환율 ${plain.krw2dp.format(rate)}`;

function FilingTable({ rows, accountLabels }: { rows: FilingRow[]; accountLabels: AccountLabel[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, ROWS_SHOWN);
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>
                양도일자<span className="cell-sub">체결일</span>
              </th>
              <th>계좌</th>
              <th className="text">종목</th>
              <th>수량</th>
              <th>양도가액</th>
              <th>
                취득가액<span className="cell-sub">취득일자</span>
              </th>
              <th>필요경비</th>
              <th>양도소득금액</th>
              <th className="text">비고</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.settlement.date}
                  <span className="cell-sub">{SOURCE_TEXT[r.settlement.source]}</span>
                  <span className="cell-sub">체결 {r.tradeDate}</span>
                </td>
                <td>
                  <AccountCell accountId={r.accountId} entry={findAccountLabel(accountLabels, r.broker, r.accountId)} sub={BROKER_LABELS[r.broker]} />
                </td>
                <td className="text">
                  <StockCell symbol={r.symbol} name={r.name} url={null} />
                </td>
                <td>{qtyFmt.format(r.quantity)}</td>
                <td>
                  {formatKrwValue(r.proceedsKrw)}
                  <span className="cell-sub">
                    {formatMoneyIn(r.sellForeign, r.currency)} · {rateText(r.sellRate)}
                  </span>
                </td>
                <td>
                  {formatKrwValue(r.costKrw)}
                  <span className="cell-sub">
                    {formatMoneyIn(r.buyForeign, r.currency)} · {rateText(r.buyRate)}
                  </span>
                  <span className="cell-sub">
                    {acquiredText(r)} · {SOURCE_TEXT[r.acquiredSource]}
                  </span>
                </td>
                <td>{formatKrwValue(r.expensesKrw)}</td>
                <td className={r.gainKrw >= 0 ? 'text-good' : 'text-critical'}>{formatSignedKrw(r.gainKrw)}</td>
                <td className="text cell-memo">
                  {r.remarks.map((m) => (
                    <div key={m}>{STRONG.includes(m) ? <strong>{remarkText(m, r)}</strong> : remarkText(m, r)}</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROWS_SHOWN && (
        <button type="button" className="ghost-button" onClick={() => setAll((v) => !v)}>
          {all ? '접기' : `모두 보기 (${rows.length}줄)`}
        </button>
      )}
    </>
  );
}

function ExcludedTable({ rows, accountLabels }: { rows: FilingExcluded[]; accountLabels: AccountLabel[] }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>
              양도일자<span className="cell-sub">체결일</span>
            </th>
            <th>계좌</th>
            <th className="text">종목</th>
            <th>수량</th>
            <th className="text">이유</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ trade: t, settlement, reason }) => (
            <tr key={`${t.broker}|${t.accountId}|${t.id}`}>
              <td>
                {settlement?.date ?? '알 수 없음'}
                <span className="cell-sub">{t.executedAt}</span>
              </td>
              <td>
                <AccountCell accountId={t.accountId} entry={findAccountLabel(accountLabels, t.broker, t.accountId)} sub={BROKER_LABELS[t.broker]} />
              </td>
              <td className="text">
                <StockCell symbol={t.symbol} name={t.name} url={null} />
              </td>
              <td>{qtyFmt.format(t.quantity)}</td>
              <td className="text cell-memo">
                {EXCLUDE_TEXT[reason]}
                {settlement && settlement.earliest.slice(0, 4) !== settlement.date.slice(0, 4) && <div><strong>귀속 연도 확인 필요</strong></div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
