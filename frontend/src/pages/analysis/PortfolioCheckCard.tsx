import { useMemo, useState } from 'react';
import type { FlatHolding, ToKrw } from '../../calc/overview';
import { CHECK_IDS, CHECK_LABELS, isMinimum, parseLimit, portfolioCheck, type CheckRow, type CheckState } from '../../calc/portfolioCheck';
import type { HoldingGaps } from '../../calc/timeWeighted';
import type { CashSummary } from '../../calc/totalAssets';
import CardNotice from '../../components/CardNotice';
import Hint from '../../components/Hint';
import { domesticSymbols, useLoadedEtfComponents } from '../../etfComponents';
import { useWarningCheck } from '../../marketInsights';
import type { useWhenActive } from '../../pageActivity';
import type { CheckLimits } from '../../types';
import { useSectorWeights } from '../overview/useSectorWeights';
import { errorText, useCardNotice } from '../settings/notify';

const STATE_LABELS: Record<CheckState, string> = { pass: '통과', check: '확인', unknown: '확인할 수 없음', none: '기준 없음' };
const limitText = (r: CheckRow) => (r.limit === null ? '-' : `${r.limit}% ${isMinimum(r.id) ? '이상' : '이하'}`);
const draftOf = (limits: CheckLimits) => Object.fromEntries(CHECK_IDS.map((id) => [id, limits[id] === null ? '' : String(limits[id])])) as Record<string, string>;

/** 점검 표와 기준 고치기(자료 받기와 나눠 둔 화면). `onSave(null)`은 기본값으로 되돌리기. */
export function PortfolioCheckView({ rows, limits, onSave }: { rows: CheckRow[]; limits: CheckLimits; onSave: (limits: CheckLimits | null) => Promise<unknown> }) {
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const { notice, notify } = useCardNotice();
  const count = (s: CheckState) => rows.filter((r) => r.state === s).length;

  const save = async (next: CheckLimits | null) => {
    setSaving(true);
    notify.clear();
    try {
      await onSave(next);
      setDraft(null);
      notify.ok(next ? '기준을 저장했습니다.' : '기준을 기본값으로 되돌렸습니다.');
    } catch (e) {
      notify.fail(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  const saveDraft = () => {
    const next = { ...limits };
    for (const id of CHECK_IDS) {
      const v = parseLimit(draft?.[id] ?? '');
      if (v === undefined) return notify.fail(`${CHECK_LABELS[id]}의 기준은 0~100 사이의 숫자로 입력하세요. 비우면 기준 없이 값만 보입니다.`);
      next[id] = v;
    }
    void save(next);
  };

  return (
    <>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
        통과 {count('pass')}개 · 확인 {count('check')}개 · 확인할 수 없음 {count('unknown')}개{count('none') > 0 && ` · 기준 없음 ${count('none')}개`}
      </p>
      <div className="table-scroll">
        <table className="num2">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>항목</th>
              <th>지금</th>
              <th>기준</th>
              <th>결과</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>
                  {r.label}
                  <span className="cell-sub" style={{ whiteSpace: 'normal' }}>{r.text}</span>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>{r.pct === null ? '-' : `${r.atLeast ? '적어도 ' : ''}${r.pct.toFixed(1)}%`}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {draft ? (
                    <>
                      <input
                        inputMode="decimal"
                        style={{ width: 64, textAlign: 'right' }}
                        aria-label={`${r.label} 기준(%)`}
                        value={draft[r.id]}
                        onChange={(e) => setDraft({ ...draft, [r.id]: e.target.value })}
                      />{' '}
                      % {isMinimum(r.id) ? '이상' : '이하'}
                    </>
                  ) : (
                    limitText(r)
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap', fontWeight: r.state === 'check' ? 700 : undefined, color: r.state === 'unknown' || r.state === 'none' ? 'var(--text-muted)' : undefined }}>
                  {STATE_LABELS[r.state]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {draft ? (
          <>
            <button type="button" className="primary" disabled={saving} onClick={saveDraft}>
              기준 저장
            </button>
            <button type="button" className="ghost" disabled={saving} onClick={() => setDraft(null)}>
              취소
            </button>
            <button type="button" className="ghost" disabled={saving} onClick={() => void save(null)}>
              기본값으로
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              notify.clear();
              setDraft(draftOf(limits));
            }}
          >
            기준 바꾸기
          </button>
        )}
        <button type="button" className="ghost" onClick={() => document.getElementById('an-diversification')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          분산 현황 보기
        </button>
      </div>
      <CardNotice notice={notice} />
    </>
  );
}

/** 포트폴리오 점검 — 비중을 사용자가 정한 기준과 견준다. 계산은 calc/portfolioCheck.ts, 기준은 planner `checkLimits`. */
export function PortfolioCheckCard({
  holdings,
  holdingGaps,
  toKrw,
  cash,
  fxRate,
  whenActive,
  limits,
  plannerError,
  onSave,
}: {
  holdings: FlatHolding[];
  holdingGaps: HoldingGaps;
  toKrw: ToKrw;
  cash: CashSummary;
  fxRate: number | null;
  whenActive: ReturnType<typeof useWhenActive>;
  limits: CheckLimits | null;
  plannerError: string | null;
  onSave: (limits: CheckLimits | null) => Promise<unknown>;
}) {
  const held = useMemo(() => holdings.filter((h) => h.quantity > 0), [holdings]);
  const { weights, available } = useSectorWeights(held, whenActive);
  const warnings = useWarningCheck(held.map((h) => h.symbol));
  const etfs = useLoadedEtfComponents(useMemo(() => domesticSymbols(held), [held]));
  const rows = useMemo(
    () => (limits ? portfolioCheck({ holdings: held, holdingGaps, toKrw, limits, sectors: weights && { weights, available }, cash, fxRate, etfs, warnings }) : null),
    [held, holdingGaps, toKrw, limits, weights, available, cash, fxRate, etfs, warnings]
  );
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>포트폴리오 점검</h3>
      <Hint>
        지금 비중을 내가 정한 기준과 견줍니다. 기준은 <b>스스로 정하는 참고 값</b>이고, 처음 값도 권하는 비중이 아닙니다. "확인"은 기준을 벗어났다는 뜻일 뿐 사거나 팔라는 뜻이 아닙니다. 모든 계좌의 주식
        평가금액을 합쳐 계산하고(모의투자 계좌 제외), 예수금만 주식과 예수금을 더한 금액으로 나눕니다. ETF도 한 종목으로 셉니다. 자료가 없어 판단하지 못한 항목은 통과로 치지 않고 "확인할 수 없음"으로 적습니다.
      </Hint>
      {!holdings.some((h) => h.quantity > 0) ? (
        <p style={{ color: 'var(--text-muted)' }}>보유 종목이 없습니다.</p>
      ) : rows && limits ? (
        <PortfolioCheckView rows={rows} limits={limits} onSave={onSave} />
      ) : plannerError ? (
        <p className="text-critical">기준을 불러오지 못했습니다: {plannerError}</p>
      ) : (
        <p style={{ color: 'var(--text-muted)' }}>불러오는 중...</p>
      )}
    </div>
  );
}
