import { useEffect, useMemo, useState } from 'react';
import { BROKER_LABELS } from '../../brokers';
import { findAccountLabel, formatAccountOption } from '../../accountLabels';
import AccountCell from '../../components/AccountCell';
import { krw } from '../../format';
import {
  isaStatuses,
  pensionStatus,
  withAccountPlan,
  ISA_OVER_LIMIT_TAX_RATE,
  type TaxAccountRef,
} from '../../calc/taxAccounts';
import type { PlannerPatch } from '../../usePlanner';
import type { RealizedSale } from '../../calc/realizedGains';
import type { AccountLabel, BrokerId, DividendRecord, IsaType, PlannerState, StoredHolding, TaxAccountPlan, TaxLimits } from '../../types';
import Hint from '../../components/Hint';
import { IsaContributionTable } from './IsaContributionTable';
import TaxMoneyInput, { parseTaxMoney, withYearAmount } from './TaxMoneyInput';

const won = (v: number) => `${krw.format(Math.round(v))}원`;
const pct = (used: number, limit: number) => (limit > 0 ? `${Math.min(999, Math.round((used / limit) * 100))}%` : '-');
const LIMIT_LABELS: Record<keyof TaxLimits, string> = {
  isaGeneral: 'ISA 비과세 한도(일반형)',
  isaSeomin: 'ISA 비과세 한도(서민형)',
  isaAnnualContribution: 'ISA 연간 납입 한도',
  isaTotalContribution: 'ISA 총 납입 한도',
  productiveAnnualContribution: '생산적금융 ISA 연간 납입 한도',
  productiveTotalContribution: '생산적금융 ISA 총 납입 한도',
  pensionSavings: '연금저축 세액공제 한도(연)',
  pensionTotal: '연금저축 + IRP 세액공제 한도(연)',
};

/**
 * ISA·연금 한도 관리 — 설정에서 세금 유형을 ISA·연금저축·IRP로 정한 계좌만 나온다.
 * ISA는 가입일부터의 매매 손익 + 배당이 비과세 한도에 얼마나 찼는지, 연금저축·IRP는 올해 납입액이 세액공제 한도에 얼마나 찼는지.
 * ISA 납입 한도(이월 포함)는 아래 표(IsaContributionTable). 납입액·ISA 유형·가입일은 여기서 적는다(증권사 API가 입금 내역을 주지 않는 계좌가 많다). 한도 수치는 세법이 바뀌면 직접 고친다.
 */
export function TaxAccountLimitsCard({
  accounts,
  planner,
  onUpdate,
  sales,
  dividends,
  holdings,
  dividendAccountOf,
  rateFor,
  accountLabels,
  year,
  currentMonth,
}: {
  accounts: TaxAccountRef[];
  planner: PlannerState | null;
  onUpdate: (patch: PlannerPatch) => Promise<unknown>;
  sales: RealizedSale[];
  dividends: DividendRecord[];
  holdings: StoredHolding[];
  dividendAccountOf: (d: DividendRecord) => string | null;
  rateFor: (month: string) => number | null;
  accountLabels: AccountLabel[];
  year: string;
  currentMonth: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [limitDraft, setLimitDraft] = useState<Record<string, string>>({});
  const savedLimits = planner ? JSON.stringify(planner.taxLimits) : null; // 내용이 바뀔 때만 — 납입액을 저장해도 입력 중인 한도가 지워지지 않게
  useEffect(() => {
    if (savedLimits !== null) setLimitDraft(Object.fromEntries(Object.entries(JSON.parse(savedLimits) as TaxLimits).map(([k, v]) => [k, String(v)])));
  }, [savedLimits]);

  const plans = useMemo(() => planner?.taxAccounts ?? [], [planner]);
  const isa = useMemo(
    () => (planner ? isaStatuses(accounts, plans, planner.taxLimits, sales, dividends, holdings, dividendAccountOf, rateFor, year, currentMonth) : []),
    [accounts, plans, planner, sales, dividends, holdings, dividendAccountOf, rateFor, year, currentMonth]
  );
  const pension = useMemo(() => (planner ? pensionStatus(accounts, plans, planner.taxLimits, year) : null), [accounts, plans, planner, year]);

  if (!planner || accounts.every((a) => a.taxType === 'GENERAL')) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>ISA·연금 한도</h3>
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>
          설정 → 계좌 별칭 · 세금 유형에서 계좌를 ISA·연금저축·IRP로 정하면 여기서 비과세·세액공제 한도를 관리할 수 있습니다.
        </p>
      </div>
    );
  }

  const label = (broker: string, accountId: string) =>
    `${BROKER_LABELS[broker as BrokerId] ?? broker} · ${formatAccountOption({ id: accountId }, findAccountLabel(accountLabels, broker as BrokerId, accountId))}`;
  const planFor = (broker: string, accountId: string, from = plans): TaxAccountPlan =>
    from.find((p) => p.broker === broker && p.accountId === accountId) ?? { broker: broker as BrokerId, accountId, contributions: {} };
  // 그려진 값이 아니라 저장할 때의 최신 값에서 고친다 — 빠르게 두 칸을 고쳐도 앞의 것이 남게(usePlanner.ts updatePlanner).
  const save = async (broker: string, accountId: string, change: (plan: TaxAccountPlan) => TaxAccountPlan) => {
    try {
      await onUpdate((latest) => ({ taxAccounts: withAccountPlan(latest.taxAccounts, change(planFor(broker, accountId, latest.taxAccounts))) }));
      setMessage(null);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const saveContribution = (broker: string, accountId: string, forYear: string, raw: string) => {
    const v = parseTaxMoney(raw);
    if (v === undefined) return setMessage('납입액은 0 이상의 숫자로 입력하세요.');
    void save(broker, accountId, (p) => ({ ...p, contributions: withYearAmount(p.contributions, forYear, v) }));
  };
  const saveLimits = async () => {
    const next: Partial<TaxLimits> = {};
    for (const k of Object.keys(LIMIT_LABELS) as Array<keyof TaxLimits>) {
      const v = Number((limitDraft[k] ?? '').replace(/,/g, ''));
      if (!(Number.isFinite(v) && v >= 0)) return setMessage(`${LIMIT_LABELS[k]}을(를) 0 이상의 숫자로 입력하세요.`);
      next[k] = Math.round(v);
    }
    try {
      await onUpdate({ taxLimits: next as TaxLimits });
      setMessage('한도를 저장했습니다.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>ISA·연금 한도</h3>
      <Hint>
        <b>ISA</b>는 가입일부터의 과세 대상 매매 손익과 배당을 합친 순이익이 비과세 한도 안이면 세금이 없고, 넘는 몫만 만기·해지 때 {ISA_OVER_LIMIT_TAX_RATE * 100}%
        분리과세됩니다(가입일을 비우면 기록 전체). 국내 상장 주식을 판 이익은 과세 대상이 아니라 빼고, 손실은 넣습니다. <b>국내 주식형 ETF</b>의 매매 손익도 대부분 과세 대상이 아니지만 앱이 구분하지 못해 모두 넣으므로, 이익이 났으면 순이익과 세금이 실제보다 크게 나올 수 있습니다(손실이면 작게). <b>생산적금융 ISA</b>는 이자·배당이 전액 비과세라 한도가 없습니다. <b>연금저축·IRP</b>는 올해 납입액에 세액공제를 받습니다(총급여 5,500만원 이하 16.5%, 초과 13.2%). 2027년부터 청년의 IRP 납입액은 소득과 상관없이 16.5%입니다(청년 나이 기준은 시행령에서 정함, 아래 예상 세액공제에는 따로 반영하지 않음).
        납입액은 증권사 API로 알 수 없어 직접 적습니다. 참고용 추정이며 세무 자문이 아닙니다.
      </Hint>
      {message && <p className="text-critical">{message}</p>}

      {isa.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>ISA 계좌</th>
                <th style={{ textAlign: 'left' }}>유형 · 가입일</th>
                <th title="위: 과세 대상 매매 손익, 아래: 배당">매매 손익 · 배당</th>
                <th>순이익 / 한도</th>
                <th>초과분 세금(추정)</th>
                <th>지금 해지하면</th>
              </tr>
            </thead>
            <tbody>
              {isa.map((s) => {
                return (
                  <tr key={`${s.broker}:${s.accountId}`}>
                    <td style={{ textAlign: 'left' }}>
                      <AccountCell
                        accountId={s.accountId}
                        entry={findAccountLabel(accountLabels, s.broker as BrokerId, s.accountId)}
                        sub={BROKER_LABELS[s.broker as BrokerId] ?? s.broker}
                      />
                    </td>
                    <td style={{ textAlign: 'left' }}>
                      <select
                        value={s.isaType}
                        onChange={(e) => {
                          const isaType = e.target.value as IsaType;
                          void save(s.broker, s.accountId, (p) => ({ ...p, isaType }));
                        }}
                        aria-label={`${label(s.broker, s.accountId)} ISA 유형`}
                      >
                        <option value="GENERAL">일반형</option>
                        <option value="SEOMIN">서민형</option>
                        <option value="PRODUCTIVE">생산적금융</option>
                      </select>
                      {/* 가입일이 비어 있으면 날짜 칸이 "연도. 월. 일."로만 보여 무엇을 넣는 칸인지 몰랐다(2026-11-18) */}
                      <span className="cell-sub" style={{ marginTop: 4 }}>
                        가입일{' '}
                      <OpenedOnInput
                        value={s.openedOn ?? ''}
                        onSave={(v) => void save(s.broker, s.accountId, (p) => ({ ...p, openedOn: v || undefined }))}
                        label={`${label(s.broker, s.accountId)} 가입일`}
                      />
                      </span>
                    </td>
                    {/* 두 칸을 한 칸으로 — ISA 표가 1280px 창에서 오른쪽 칸이 잘렸다(2026-11-18) */}
                    <td>
                      {won(s.realizedKrw)}
                      <span className="cell-sub">배당 {won(s.dividendsKrw)}</span>
                      {s.exemptGainKrw > 0 && <span className="cell-sub">국내 주식 이익 {won(s.exemptGainKrw)} 제외</span>}
                    </td>
                    <td>
                      {won(s.netIncomeKrw)}
                      <span className="cell-sub" style={{ fontWeight: s.overKrw > 0 ? 700 : undefined }}>
                        {s.limitKrw === null ? '이자·배당 전액 비과세' : `한도 ${won(s.limitKrw)}의 ${pct(Math.max(0, s.netIncomeKrw), s.limitKrw)}`}
                        {s.overKrw > 0 ? ' · 한도 초과' : ''}
                      </span>
                    </td>
                    <td>{s.overKrw > 0 ? won(s.estimatedTaxKrw) : '없음'}</td>
                    <td>
                      {s.unrealizedKrw === null ? (
                        '-'
                      ) : (
                        <>
                          {won(s.netIncomeKrw + s.unrealizedKrw)}
                          <span className="cell-sub">평가손익 {won(s.unrealizedKrw)} 포함</span>
                          {s.exemptUnrealizedKrw > 0 && <span className="cell-sub">국내 주식 평가이익 {won(s.exemptUnrealizedKrw)} 제외</span>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {isa.length > 0 && (
        <IsaContributionTable isa={isa} planFor={planFor} onSave={saveContribution} labelOf={label} accountLabels={accountLabels} year={year} />
      )}

      {pension && pension.accounts.length > 0 && (
        <>
          <h4>{year}년 연금저축·IRP 세액공제</h4>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>계좌</th>
                  <th style={{ textAlign: 'left' }}>종류</th>
                  <th>{year}년 납입액</th>
                </tr>
              </thead>
              <tbody>
                {pension.accounts.map((a) => (
                  <tr key={`${a.broker}:${a.accountId}`}>
                    <td style={{ textAlign: 'left' }}>
                      <AccountCell
                        accountId={a.accountId}
                        entry={findAccountLabel(accountLabels, a.broker as BrokerId, a.accountId)}
                        sub={BROKER_LABELS[a.broker as BrokerId] ?? a.broker}
                      />
                    </td>
                    <td style={{ textAlign: 'left' }}>{a.taxType === 'IRP' ? 'IRP' : '연금저축'}</td>
                    <td>
                      <TaxMoneyInput
                        value={planFor(a.broker, a.accountId).contributions[year] ?? null}
                        onSave={(v) => saveContribution(a.broker, a.accountId, year, v)}
                        label={`${label(a.broker, a.accountId)} ${year}년 납입액(원)`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="summary-row">
            <div className="stat-tile">
              <div className="label">공제 대상 납입액</div>
              <div className="value">
                {won(pension.deductibleKrw)} / {won(planner.taxLimits.pensionTotal)}
              </div>
            </div>
            <div className="stat-tile">
              <div className="label">더 넣을 수 있는 금액</div>
              <div className="value">{won(pension.totalRoom)}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>그중 연금저축 {won(pension.savingsRoom)}까지</div>
            </div>
            <div className="stat-tile">
              <div className="label">예상 세액공제</div>
              <div className="value">{won(pension.creditLowIncome)}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>총급여 5,500만원 초과면 {won(pension.creditHighIncome)}</div>
            </div>
          </div>
        </>
      )}

      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13 }}>한도 수치 바꾸기</summary>
        <Hint>
          기본값은 2027년 1월 1일 시행 법까지 확인한 수치입니다(ISA 비과세 일반 200만·서민형 400만원, 납입 연 2,000만·총 1억원, 생산적금융 ISA 연 2,000만·총 2억원,
          연금저축 600만·합산 900만원). 세법이 바뀌면 여기서 고치세요.
        </Hint>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
          {(Object.keys(LIMIT_LABELS) as Array<keyof TaxLimits>).map((k) => (
            <label key={k} style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {LIMIT_LABELS[k]}
              <input inputMode="numeric" value={limitDraft[k] ?? ''} onChange={(e) => setLimitDraft((d) => ({ ...d, [k]: e.target.value }))} />
            </label>
          ))}
        </div>
        <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => void saveLimits()}>
          한도 저장
        </button>
      </details>
    </div>
  );
}

/** ISA 가입일 — 저장된 값을 따라가는 입력(저장에 실패하거나 다른 곳에서 바뀌면 화면도 그 값으로 돌아간다). */
function OpenedOnInput({ value, onSave, label }: { value: string; onSave: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      type="date"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
      aria-label={label}
      style={{ width: 140 }}
    />
  );
}
