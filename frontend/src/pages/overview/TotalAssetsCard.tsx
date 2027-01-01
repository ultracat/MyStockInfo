import { useState } from 'react';
import CollapseToggle from '../../components/CollapseToggle';
import Hint from '../../components/Hint';
import { useSaveLock } from '../../saveLock';
import { applyManualAssetDraft, cashNotes, MANUAL_ASSET_LABELS, type ManualAssetDraft, type TotalAssets } from '../../calc/totalAssets';
import { useMaskedInput } from '../../hideAmounts';
import { formatKrwValue, localToday } from '../../format';
import type { ManualAsset, ManualAssetKind } from '../../types';

const EMPTY: ManualAssetDraft = { id: null, name: '', kind: 'DEPOSIT', amount: '' };
const NOTE = { fontSize: 12, color: 'var(--text-muted)', margin: '4px 0' } as const;

/** 총자산 구성(주식·예수금·직접 입력 자산·대출)과 직접 입력 자산 편집. 계산은 calc/totalAssets.ts, 저장은 planner.manualAssets. 처음에는 접혀 있다(합계는 위 요약 타일). */
export function TotalAssetsCard({
  total,
  assets,
  loadError,
  onSave,
}: {
  total: TotalAssets;
  assets: ManualAsset[] | null;
  loadError: string | null;
  onSave: (next: ManualAsset[]) => Promise<void>;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const [draft, setDraft] = useState<ManualAssetDraft>(EMPTY);
  const amountInput = useMaskedInput(draft.amount);
  const [msg, setMsg] = useState<string | null>(null);
  const { saving, run } = useSaveLock();

  /** 삭제는 다른 자산을 적던 입력을 지우지 않는다 — 고치던 자산을 지웠을 때만 비운다. */
  const save = (next: ManualAsset[], deletedId?: string) =>
    run(async () => {
      try {
        await onSave(next);
        setDraft((d) => (deletedId === undefined || d.id === deletedId ? EMPTY : d));
        setMsg(null);
      } catch (e) {
        setMsg((e as Error).message);
      }
    });
  const submit = () => {
    if (!assets) return;
    const r = applyManualAssetDraft(assets, draft, localToday(), `a${Date.now().toString(36)}`);
    if ('error' in r) setMsg(r.error);
    else void save(r.list);
  };

  const parts: [string, number | null, boolean][] = [
    ['주식 평가금액', total.stockKrw, false],
    ['증권사 예수금', total.cashKrw, false],
    ['직접 입력 자산', total.manualKrw, false],
    ['대출', total.loanKrw, true],
  ];
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>총자산</h3>
        <CollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
      </div>
      {!collapsed && (
        <>
          <Hint>
            주식 평가금액에 증권사 예수금과 직접 입력한 자산을 더하고 대출을 뺍니다. 달러 예수금은 지금 환율로 바꿉니다. <b>API로 연결한 증권사의 예수금은 이미 들어
            있으니 다시 적지 마세요.</b> 예수금은 증권사가 알려 주는 값 그대로입니다. 매매 대금이 정산되기 전에는 실제보다 많거나 적을 수 있고, 토스증권은 "매수 가능 금액"입니다.
            수익률·비중 계산에는 주식만 씁니다.
          </Hint>
          <div className="table-scroll">
            <table>
              <tbody>
                {parts.map(([label, value, minus]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td style={{ textAlign: 'right' }}>{value === null ? '알 수 없음' : `${minus && value > 0 ? '-' : ''}${formatKrwValue(value)}`}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 600 }}>총자산</td>
                  <td style={{ fontWeight: 600, textAlign: 'right' }}>{total.totalKrw === null ? '알 수 없음' : formatKrwValue(total.totalKrw)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {cashNotes(total.cash, { usdUnconverted: total.usdUnconverted }).map((n) => (
            <p key={n} style={NOTE}>{n}</p>
          ))}

          <h4 style={{ margin: '20px 0 8px', paddingTop: 12, borderTop: '1px solid var(--gridline)' }}>직접 입력 자산</h4>
          {!assets ? (
            <p className={loadError ? 'text-critical' : undefined}>{loadError ?? '불러오는 중...'}</p>
          ) : (
            <>
              {assets.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>아직 입력한 자산이 없습니다. 예금·부동산·대출이나 CSV로 관리하는 증권사의 예수금을 적어 보세요.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>이름</th>
                        <th style={{ textAlign: 'right' }}>
                          금액<span className="cell-sub">기준일</span>
                        </th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {assets.map((a) => (
                        <tr key={a.id}>
                          <td>
                            {a.name}
                            <span className="cell-sub">{MANUAL_ASSET_LABELS[a.kind]}</span>
                          </td>
                          <td style={{ textAlign: 'right' }}>{`${a.kind === 'LOAN' && a.amountKrw > 0 ? '-' : ''}${formatKrwValue(a.amountKrw)}`}<span className="cell-sub">{a.updatedOn}</span></td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <button
                              type="button"
                              className="ghost"
                              disabled={saving}
                              onClick={() => {
                                setDraft({ id: a.id, name: a.name, kind: a.kind, amount: String(a.amountKrw) });
                                setMsg(null);
                              }}
                            >
                              수정
                            </button>{' '}
                            <button type="button" className="ghost" disabled={saving} onClick={() => {
                                if (window.confirm(`직접 입력 자산 "${a.name}"을 삭제할까요? 되돌릴 수 없습니다.`)) void save(assets.filter((x) => x.id !== a.id), a.id);
                              }}>
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 12 }}>
                <label className="mini-field">
                  이름
                  <input value={draft.name} maxLength={50} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="예: 정기예금" style={{ width: 160 }} />
                </label>
                <label className="mini-field">
                  종류
                  <select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as ManualAssetKind }))}>
                    {(Object.entries(MANUAL_ASSET_LABELS) as [ManualAssetKind, string][]).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mini-field">
                  금액(원)
                  <input {...amountInput} inputMode="numeric" onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} placeholder="예: 10,000,000" style={{ width: 160 }} />
                </label>
                <button type="button" className="ghost" onClick={submit} disabled={saving}>
                  {draft.id ? '수정 저장' : '자산 추가'}
                </button>
                {draft.id && (
                  <button type="button" className="ghost" onClick={() => setDraft(EMPTY)} disabled={saving}>
                    취소
                  </button>
                )}
                {msg && <span className="text-critical" style={{ fontSize: 13 }}>{msg}</span>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
