import { useMemo, useState } from 'react';
import {
  compareHighDividend,
  HIGH_DIVIDEND_FIRST_YEAR,
  HIGH_DIVIDEND_LAST_YEAR,
  highDividendSummary,
  type HighDividendRow,
} from '../../calc/highDividend';
import Hint from '../../components/Hint';
import StockCell from '../../components/StockCell';
import { krw } from '../../format';
import type { PlannerPatch } from '../../usePlanner';
import type { AccountTaxType, DividendRecord, PlannerState } from '../../types';
import TaxMoneyInput, { parseTaxMoney, withYearAmount } from './TaxMoneyInput';

const won = (v: number) => `${krw.format(Math.round(v))}원`;

/**
 * 고배당기업 배당 분리과세 — 사용자가 고배당기업으로 표시한 종목의 그해 배당을 분리과세할 때와 종합과세할 때의 세금 비교(calc/highDividend.ts). 참고용.
 * 세금은 사람 단위라 화면의 증권사 선택과 상관없이 일반 계좌 전체로 계산한다. 다른 소득을 적지 않으면 비교 결과를 만들지 않는다.
 */
export function HighDividendCard({
  year,
  dividends,
  taxTypeOf,
  rateFor,
  planner,
  onUpdate,
}: {
  year: number;
  dividends: DividendRecord[];
  taxTypeOf: (d: DividendRecord) => AccountTaxType;
  rateFor: (month: string) => number | null;
  planner: PlannerState | null;
  onUpdate: (patch: PlannerPatch) => Promise<unknown>;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const summary = useMemo(
    () => (planner ? highDividendSummary(dividends, planner.highDividendMarks, year, taxTypeOf, rateFor) : null),
    [dividends, planner, year, taxTypeOf, rateFor]
  );
  const otherBase = planner?.otherTaxBaseKrw[String(year)] ?? null;

  if (!planner || !summary) return null;
  const c = compareHighDividend(summary, otherBase, year);

  const save = async (patch: PlannerPatch) => {
    setSaving(true);
    try {
      await onUpdate(patch);
      setMessage(null);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const toggle = (row: HighDividendRow, on: boolean) => {
    void save((latest) => {
      const rest = latest.highDividendMarks.filter((m) => !(m.year === String(year) && m.symbol === row.symbol));
      return { highDividendMarks: on ? [...rest, { year: String(year), symbol: row.symbol, name: row.name.slice(0, 100) }] : rest };
    });
  };
  const saveBase = (raw: string) => {
    const v = parseTaxMoney(raw);
    if (v === undefined) return setMessage('과세표준은 0 이상의 숫자로 입력하세요.');
    void save((latest) => ({ otherTaxBaseKrw: withYearAmount(latest.otherTaxBaseKrw, String(year), v) }));
  };

  if (c.status === 'NOT_APPLICABLE') {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>고배당기업 배당 분리과세</h3>
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>
          {HIGH_DIVIDEND_FIRST_YEAR}~{HIGH_DIVIDEND_LAST_YEAR}년에 받은 배당에만 적용됩니다. {year}년은 대상이 아닙니다.
        </p>
      </div>
    );
  }

  const diff = c.comprehensiveTaxKrw !== null && c.separateTaxKrw !== null ? c.comprehensiveTaxKrw - c.separateTaxKrw : null;
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>고배당기업 배당 분리과세 ({year}년)</h3>
      <Hint>
        고배당기업에서 받은 배당은 다른 소득과 합치지 않고 14~30%(지방소득세 별도)로 따로 낼 수 있습니다. <b>저절로 적용되지 않습니다</b> — 다음 해 5월 종합소득세 신고 때 분리과세신청서를
        내야 합니다. 앱은 어느 회사가 고배당기업인지 모르니, 한국거래소 상장공시시스템(KIND)에서 확인해 아래 표에 표시하세요. ETF·펀드·리츠 같은
        투자회사와 코넥스 종목, 외국 회사는 대상이 아닙니다. ETF·리츠는 이름으로 짐작해 막고, 나머지는 앱이 확인하지 못합니다. 못 알아본 펀드는 배당가산 대상으로도 잘못 들어가 종합과세 세금이 달라질 수 있습니다. 현금으로 받은 배당만 대상입니다.
        <br />
        <b>계산을 단순하게 한 부분</b>: 일반 계좌의 배당 기록만 쓰고 이자소득은 넣지 않습니다. 국내 상장 종목(ETF·리츠로 보이는 것 제외)의 배당은 모두 배당가산(2026년 10%, 2027년부터 11%)
        대상으로 봅니다. 다른 소득에서 다 쓰지 못한 소득공제는 반영하지 않아, 다른 소득이 적으면 종합과세 세금이 실제보다 크게 나옵니다.
        자본준비금을 줄여 준 배당(감액배당)은 세금이 없을 수 있지만 구분하지 못해 과세 배당으로 셉니다. 외국납부세액공제 등 다른 공제·감면과 건강보험료는 넣지 않습니다. 지방소득세는 소득세의 10%로 봅니다. 참고용 추정이며 세무 자문이 아닙니다.
      </Hint>
      {message && <p className="text-critical">{message}</p>}

      <div className="summary-row">
        <div className="stat-tile">
          <div className="label">고배당기업 배당(세전)</div>
          <div className="value">{c.status === 'NO_MARKED' ? '—' : won(summary.highKrw)}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>일반 계좌 배당 전체 {won(summary.financialKrw)}</div>
        </div>
        <div className="stat-tile">
          <div className="label">고배당 배당만의 분리과세 세금(추정)</div>
          <div className="value">{c.highSeparateTaxKrw === null ? '—' : won(c.highSeparateTaxKrw)}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>지방소득세 포함</div>
        </div>
        <div className="stat-tile">
          <div className="label">배당 전체 세금(추정)</div>
          <div className="value" style={{ fontSize: 16 }}>
            신청 안 함 {c.comprehensiveTaxKrw === null ? '—' : won(c.comprehensiveTaxKrw)}
            <br />
            분리과세 신청 {c.separateTaxKrw === null ? '—' : won(c.separateTaxKrw)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>이미 원천징수한 세금과 지방소득세 포함</div>
        </div>
      </div>

      <p>
        {c.status === 'NO_MARKED' && '아래 표에서 고배당기업을 표시하면 세금을 비교합니다.'}
        {c.status === 'MISSING_RATE' && '환율이 없는 달러 배당이 있어 배당 전체 금액을 알 수 없습니다. 설정에서 수동 환율을 적으면 비교합니다.'}
        {c.status === 'NO_DIFFERENCE' &&
          '앱에 있는 배당이 2,000만원 이하라 신청해도 세금 차이가 거의 없습니다(둘 다 15.4%). 이자까지 더해 2,000만원을 넘으면 결과가 달라집니다.'}
        {c.status === 'NEED_OTHER_BASE' && '배당이 2,000만원을 넘어 다른 소득에 따라 결과가 달라집니다. 아래에 다른 종합소득 과세표준을 적으면 비교합니다.'}
        {c.status === 'COMPARED' &&
          diff !== null &&
          (diff === 0 ? (
            '두 방식의 추정 세금이 같습니다.'
          ) : (
            <>
              <b>{diff > 0 ? '분리과세를 신청하는 쪽' : '신청하지 않는 쪽'}</b>이 {won(Math.abs(diff))} 적습니다(추정).
            </>
          ))}
      </p>
      <p style={{ fontSize: 13 }}>
        분리과세는 다음 해 5월 종합소득세 신고 때 <b>신청해야</b> 하고, 회사가 고배당기업이라고 공시했어야 합니다. 이자소득은 이 계산에 없습니다.
      </p>
      <label style={{ fontSize: 13 }}>
        {year}년 다른 종합소득 과세표준(원, 선택){' '}
        <TaxMoneyInput value={otherBase} onSave={saveBase} label={`${year}년 다른 종합소득 과세표준(원)`} />
      </label>
      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        근로·사업소득 등에서 소득공제를 뺀 금액입니다(이자·배당 제외). 다른 소득이 없으면 0을 적으세요. 이 컴퓨터에 저장하고 데이터 백업에도 들어갑니다.
      </p>
      {(summary.unconvertedCount > 0 || summary.taxUnknownCount > 0) && (
        <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {summary.unconvertedCount > 0 && `환율이 없는 달러 배당 ${summary.unconvertedCount}건은 빠졌습니다. `}
          {summary.taxUnknownCount > 0 && `세금 칸이 빈 배당 ${summary.taxUnknownCount}건은 적힌 금액을 세전으로 봤습니다.`}
        </p>
      )}

      {summary.rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{year}년 일반 계좌의 국내 상장 종목 배당 기록이 없습니다.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>고배당기업</th>
                <th>종목</th>
                <th>{year}년 세전 배당</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((r) => (
                <tr key={r.symbol}>
                  <td>
                    <input
                      type="checkbox"
                      checked={r.marked}
                      disabled={saving || (!r.eligible && !r.marked)}
                      onChange={(e) => toggle(r, e.target.checked)}
                      aria-label={`${r.name} ${year}년 고배당기업`}
                    />
                  </td>
                  <td>
                    <StockCell symbol={r.symbol} name={r.name} url={null} />
                    {!r.eligible && <span className="cell-sub">ETF·리츠로 보여 대상에서 뺐습니다</span>}
                  </td>
                  <td>
                    {r.grossKrw === null ? '—' : won(r.grossKrw)}
                    <span className="cell-sub">{r.count}건</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
