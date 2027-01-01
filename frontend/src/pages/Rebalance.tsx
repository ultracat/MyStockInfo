import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { holdingsForCalc, loadAllHoldings, type HoldingLine } from '../allHoldings';
import { CASH_TARGET_SYMBOL, currentWeights, rebalance } from '../calc/rebalance';
import { cashNotes, summarizeCash, type CashSummary } from '../calc/totalAssets';
import { krw, formatSignedKrw, maskAmount } from '../format';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../pageActivity';
import { usePlanner } from '../usePlanner';
import type { TargetWeight } from '../types';
import Hint from '../components/Hint';
import StockCell from '../components/StockCell';

const won = (v: number) => `${krw.format(Math.round(v))}원`;
// 부호 있는 원화는 앱 전체가 format.ts 하나로(2026-11-17 UI 점검 — 파일마다 기호가 달랐다)
const signedWon = formatSignedKrw;

/**
 * 리밸런싱 — 종목별 목표 비중을 정해 두면, 모든 증권사·계좌를 합친 지금 보유와 비교해 얼마를 사고팔면 맞춰지는지 계산한다(calc/rebalance.ts).
 * 목표를 정한 종목끼리만 맞추고, 목표 없는 종목은 "유지"로 따로 보여 준다. 추가 투자금을 넣으면 "매수만으로" 나눈 금액도 보여 준다.
 * 주문은 하지 않는다(조회 전용 앱) — 숫자는 참고용이고 수수료·세금·호가 단위는 반영하지 않는다.
 */
export default function Rebalance() {
  const [lines, setLines] = useState<HoldingLine[] | null>(null);
  const [fxRate, setFxRate] = useState<number | null>(null);
  const [cash, setCash] = useState<CashSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { planner, update } = usePlanner();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [extraCash, setExtraCash] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [showSmall, setShowSmall] = useState(false);

  const lastLoad = useRef(0);
  const load = useCallback((forceRefresh = false) => {
    const id = ++lastLoad.current; // 먼저 시작한 받기가 늦게 끝나 새 값을 덮지 않게
    setLoading(true);
    loadAllHoldings({ forceRefresh })
      .then((all) => {
        if (id !== lastLoad.current) return;
        // 일부를 못 받았으면 알리고, 모두 못 받았으면 계산하지 않는다(lines null)
        const { lines: l, error: e } = holdingsForCalc(all);
        setLines(l);
        setCash(summarizeCash(all.cash, all.cashUnsupported));
        setFxRate(all.fxRate);
        setError(e);
      })
      .catch((e) => id === lastLoad.current && setError((e as Error).message))
      .finally(() => id === lastLoad.current && setLoading(false));
  }, []);
  useEffect(() => load(), [load]);
  useResumeRefresh(() => load(), RESUME_REFRESH_MS);
  // 저장된 목표의 **내용**이 바뀔 때만 입력칸을 맞춘다 — planner는 다른 화면에서 무엇을 저장해도 새 객체라, 저장 전 입력이 지워졌다.
  const savedTargets = planner ? JSON.stringify(planner.targets.map((t) => [t.symbol, String(t.weight)])) : null;
  useEffect(() => {
    if (savedTargets !== null) setDraft(Object.fromEntries(JSON.parse(savedTargets) as [string, string][]));
  }, [savedTargets]);

  // 화면의 입력값(draft)으로 바로 다시 계산한다 — 저장 전에도 결과를 보며 고칠 수 있게.
  const draftTargets: TargetWeight[] = useMemo(() => {
    const names = new Map((lines ?? []).map((l) => [l.symbol, l.name]));
    names.set(CASH_TARGET_SYMBOL, '현금');
    for (const t of planner?.targets ?? []) if (!names.has(t.symbol)) names.set(t.symbol, t.name);
    return Object.entries(draft)
      .filter(([, v]) => v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0)
      .map(([symbol, v]) => ({ symbol, name: names.get(symbol) ?? symbol, weight: Number(v) }));
  }, [draft, lines, planner]);
  const extraCashKrw = Number(extraCash.replace(/,/g, '')) || 0;
  const result = useMemo(
    () => (lines ? rebalance(lines, draftTargets, fxRate, extraCashKrw, cash?.krw ?? null) : null),
    [lines, draftTargets, fxRate, extraCashKrw, cash]
  );
  const hasCashTarget = draftTargets.some((t) => t.symbol === CASH_TARGET_SYMBOL);
  const stockCount = result ? result.rows.filter((r) => r.symbol !== CASH_TARGET_SYMBOL).length : 0;
  const dirty = JSON.stringify(draftTargets.map((t) => [t.symbol, t.weight]).sort()) !==
    JSON.stringify((planner?.targets ?? []).map((t) => [t.symbol, t.weight]).sort());

  const save = async () => {
    // 읽을 수 없는 값("62,5"·"60%"·음수)은 계산에서 빠진다 — 그대로 저장하면 그 종목의 목표가 말없이 지워진다.
    const bad = Object.entries(draft).filter(([, v]) => v.trim() !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0)).map(([s]) => (s === CASH_TARGET_SYMBOL ? '현금' : (lines?.find((l) => l.symbol === s)?.name ?? s)));
    if (bad.length > 0) return setMessage(`저장하지 않았습니다 — 목표 비중은 0 이상의 숫자로 적어 주세요(예: 62.5): ${bad.join(', ')}`);
    try {
      await update({ targets: draftTargets });
      setMessage('목표 비중을 저장했습니다.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  // 처음 열면 전 종목이 "목표 없음 · 유지"라 어디서 시작할지 몰랐다(2026-11-18 UX 점검) — 지금 비중을 목표로 채워 두고 바꿀 종목만 고치게.
  const fillFromCurrent = () => {
    if (!result || result.unconverted.length > 0) return; // 빠진 달러 종목의 목표가 지워진다
    // 예수금을 몰라 현금 줄이 없으면 적어 둔 현금 목표를 지우지 않는다
    const keepCash = result.cashIgnored ? (draftTargets.find((t) => t.symbol === CASH_TARGET_SYMBOL)?.weight ?? null) : null;
    setDraft(Object.fromEntries(Object.entries(currentWeights(result.rows, keepCash)).map(([symbol, pct]) => [symbol, pct.toFixed(1)])));
    setMessage('지금 비중으로 채웠습니다. 바꾸고 싶은 종목만 고친 뒤 "목표 저장"을 누르세요.');
  };
  const clearTargets = () => {
    setDraft({});
    setMessage('목표를 모두 지웠습니다(저장해야 반영됩니다).');
  };
  // 목표가 없고 비중이 1% 밑인 종목은 접어 둔다 — 작은 종목 수십 줄이 표를 늘어뜨렸다.
  const SMALL_PCT = 1;
  const isSmall = (r: { targetPct: number | null; currentPct: number; symbol: string }) =>
    r.targetPct === null && r.currentPct < SMALL_PCT && !(draft[r.symbol] ?? '').trim();
  const smallCount = result ? result.rows.filter(isSmall).length : 0;
  // 목표가 있는 줄과 없는 줄은 "현재 비중"의 기준이 다르다 — 둘 다 있으면 나눠 보이고 합계 줄에 100%라고 쓰지 않는다.
  const targeted = result ? result.rows.filter((r) => r.targetPct !== null) : [];
  const mixed = result !== null && targeted.length > 0 && targeted.length < result.rows.length;
  const targetBasis = `목표를 적은 ${hasCashTarget && !result?.cashIgnored ? '종목·현금' : '종목'}끼리${extraCashKrw > 0 ? '(추가 투자금 포함)' : ''} 100%`;
  const shownRows = result ? (showSmall ? result.rows : result.rows.filter((r) => !isSmall(r))) : [];

  const addSymbol = () => {
    const s = newSymbol.trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,20}$/.test(s)) return setMessage('종목코드를 확인하세요(예: 005930, SCHD).');
    setDraft((d) => ({ ...d, [s]: d[s] ?? '0' }));
    setNewSymbol('');
    setMessage(null);
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 16 }}>
        <h2 className="page-title" style={{ margin: 0 }}>리밸런싱</h2>
        <button type="button" className="ghost" onClick={() => load(true)} disabled={loading}>
          {loading ? '불러오는 중...' : '새로고침'}
        </button>
      </div>
      <div className="card">
        <Hint>
          종목별 <b>목표 비중(%)</b>을 적으면 모든 증권사·계좌를 합친 지금 보유와 비교해 맞추려면 얼마를 사고팔아야 하는지 보여 줍니다. 목표를 적은 종목끼리만
          맞추고(합이 100%가 아니면 비례로 환산), 목표가 없는 종목은 그대로 둡니다. <b>추가 투자금</b>을 넣으면 팔지 않고 부족한 종목만 사서 맞추는 배분도 보여 줍니다.
          <b>현금 목표</b>를 적으면 모든 계좌의 원화 예수금도 함께 맞춥니다(달러 예수금·직접 입력 자산 제외). 이때 이미 입금한 돈은 예수금에 들어 있으니 추가 투자금에 다시 적지 마세요. 참고용 계산이며 수수료·세금·호가 단위는 반영하지 않습니다. 앱은 주문하지 않습니다.
        </Hint>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <label htmlFor="extra-cash" style={{ fontSize: 13 }}>
            추가 투자금(원{hasCashTarget ? ', 아직 입금하지 않은 돈' : ''})
          </label>
          <input id="extra-cash" inputMode="numeric" value={extraCash} onChange={(e) => setExtraCash(e.target.value)} placeholder="0" style={{ width: 140 }} />
          <label htmlFor="cash-target" style={{ fontSize: 13 }}>
            현금 목표(%)
          </label>
          <input
            id="cash-target"
            inputMode="decimal"
            value={draft[CASH_TARGET_SYMBOL] ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, [CASH_TARGET_SYMBOL]: e.target.value }))}
            placeholder="없음"
            style={{ width: 70 }}
          />
          <span style={{ flex: 1 }} />
          <input value={newSymbol} onChange={(e) => setNewSymbol(e.target.value)} placeholder="종목코드 추가" style={{ width: 140 }} aria-label="목표에 넣을 종목코드" />
          <button type="button" className="ghost" onClick={addSymbol}>
            추가
          </button>
          <button type="button" className="ghost" onClick={fillFromCurrent} disabled={!result || result.unconverted.length > 0} title={result?.unconverted.length ? '환율이 없어 달러 종목의 비중을 알 수 없습니다' : '모든 종목의 목표를 지금 비중으로 채웁니다'}>
            현재 비중으로 채우기
          </button>
          <button type="button" className="ghost" onClick={clearTargets} disabled={draftTargets.length === 0}>
            목표 지우기
          </button>
          <button type="button" className="primary" onClick={() => void save()} disabled={!dirty}>
            {dirty ? '목표 저장' : '저장됨'}
          </button>
        </div>
        {message && <p style={{ fontSize: 13 }}>{message}</p>}
        {error && <p className="text-critical">{error}</p>}
        {result && (
          <>
            <div className="summary-row">
              <div className="stat-tile">
                <div className="label">목표 종목 기준 금액</div>
                <div className="value">{won(result.baseKrw)}</div>
              </div>
              <div className="stat-tile">
                <div className="label">전체 평가금액</div>
                <div className="value">{won(result.totalKrw)}</div>
              </div>
              <div className="stat-tile">
                <div className="label">목표 비중 합계</div>
                <div className="value">
                  {result.allTargetSum.toFixed(1)}%{draftTargets.length > 0 && Math.abs(result.allTargetSum - 100) > 0.01 ? ' ⚠' : ''}
                </div>
                {draftTargets.length > 0 && Math.abs(result.allTargetSum - 100) > 0.01 && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>100%로 비례 환산해 계산합니다</div>
                )}
              </div>
            </div>
            {draftTargets.length === 0 && (
              <div className="notice" style={{ fontSize: 13 }}>
                아직 목표 비중이 없습니다. <b>현재 비중으로 채우기</b>로 시작해 바꾸고 싶은 종목만 고치거나, 표의 "목표 비중" 칸에 직접 적으세요.
              </div>
            )}
            {result.unconverted.length > 0 && (
              <div className="notice" style={{ fontSize: 13 }}>
                환율이 없어 달러 종목을 빼고 계산했습니다: {result.unconverted.join(', ')}. 적어 둔 목표는 그대로 두지만 이 계산에는 넣지 않았습니다. 새로고침하거나 설정에서 수동 환율을 입력하세요.
              </div>
            )}
            {result.cashIgnored && <div className="notice" style={{ fontSize: 13 }}>예수금을 알 수 없어 현금 목표를 빼고 계산했습니다.</div>}
            {hasCashTarget && cash && cashNotes(cash, { krwOnly: true }).map((n) => (
              <p key={n} style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0' }}>{n}</p>
            ))}
            <div className="table-scroll">
              <table className="num2">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>종목</th>
                    <th>평가금액</th>
                    <th>현재 비중</th>
                    <th>목표 비중(%)</th>
                    <th>
                      맞추려면<span className="cell-sub">대략 수량</span>
                    </th>
                    <th>추가 투자금 배분</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.map((r, i) => (
                    <Fragment key={r.symbol}>
                    {mixed && i === 0 && (
                      <tr className="basis-row">
                        <td colSpan={6}>목표 있음 — 현재 비중은 {targetBasis} 기준</td>
                      </tr>
                    )}
                    {mixed && r.targetPct === null && shownRows[i - 1]?.targetPct !== null && (
                      <tr className="basis-row">
                        <td colSpan={6}>목표 없음 — 현재 비중은 전체 평가금액 기준</td>
                      </tr>
                    )}
                    <tr>
                      <td style={{ textAlign: 'left' }}>
                        {r.symbol === CASH_TARGET_SYMBOL ? <>현금<span className="cell-sub">원화 예수금</span></> : <StockCell symbol={r.symbol} name={r.name} url={null} />}
                      </td>
                      <td>{won(r.valueKrw)}</td>
                      <td>{r.currentPct.toFixed(1)}%</td>
                      <td>
                        <input
                          inputMode="decimal"
                          value={draft[r.symbol] ?? ''}
                          placeholder="목표 없음"
                          onChange={(e) => setDraft((d) => ({ ...d, [r.symbol]: e.target.value }))}
                          style={{ width: 90, textAlign: 'right' }}
                          aria-label={`${r.symbol === CASH_TARGET_SYMBOL ? '현금' : r.symbol} 목표 비중`}
                        />
                      </td>
                      {/* 매수·매도는 좋고 나쁨이 아니라 상태 색(--good/--critical)을 쓰지 않는다(frontend/notes/차트.md TradesChart와 같은 규칙). */}
                      <td style={{ color: r.targetPct === null ? 'var(--text-muted)' : undefined }}>
                        {r.targetPct === null ? '유지' : Math.abs(r.diffKrw) < 1 ? '맞음' : `${r.symbol === CASH_TARGET_SYMBOL ? (r.diffKrw > 0 ? '늘리기' : '줄이기') : r.diffKrw > 0 ? '매수' : '매도'} ${signedWon(r.diffKrw)}`}
                        {r.targetPct !== null && r.diffShares !== null && Math.abs(r.diffKrw) >= 1 && (
                          <span className="cell-sub">{`${r.diffShares > 0 ? '+' : ''}${maskAmount(r.diffShares.toFixed(r.diffShares % 1 === 0 ? 0 : 2))}주`}</span>
                        )}
                      </td>
                      <td>{r.buyOnlyKrw > 0 ? won(r.buyOnlyKrw) : '-'}</td>
                    </tr>
                    </Fragment>
                  ))}
                  {smallCount > 0 && (
                    <tr className="group-toggle-row">
                      <td colSpan={6} style={{ textAlign: 'left' }}>
                        <button type="button" className="ghost" onClick={() => setShowSmall((v) => !v)}>
                          {showSmall ? `▾ 비중 ${SMALL_PCT}% 미만 ${smallCount}종목 접기` : `▸ 목표 없는 비중 ${SMALL_PCT}% 미만 ${smallCount}종목 펼치기`}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
                {/* 합계 줄(2026-11-20) — 접힌 작은 종목까지 전부. 매수·매도는 따로 더한다(상쇄하면 얼마를 사고팔아야 하는지 안 보인다). */}
                <tfoot>
                  <tr>
                    <td style={{ fontWeight: 600, textAlign: 'left' }}>합계 ({stockCount}종목{stockCount < result.rows.length ? ' + 현금' : ''})</td>
                    <td style={{ fontWeight: 600 }}>{won(result.rows.reduce((a, r) => a + r.valueKrw, 0))}</td>
                    <td>{mixed || (targeted.length > 0 && extraCashKrw > 0) ? '-' : '100%'}</td>
                    <td>{draftTargets.length > 0 ? `${result.targetSum.toFixed(1)}%` : '-'}</td>
                    <td>
                      {(() => {
                        const buy = result.rows.reduce((a, r) => a + (r.symbol !== CASH_TARGET_SYMBOL && r.targetPct !== null && r.diffKrw > 0 ? r.diffKrw : 0), 0);
                        const sell = result.rows.reduce((a, r) => a + (r.symbol !== CASH_TARGET_SYMBOL && r.targetPct !== null && r.diffKrw < 0 ? -r.diffKrw : 0), 0);
                        if (buy < 1 && sell < 1) return '-';
                        return (
                          <>
                            매수 {won(buy)}
                            <span className="cell-sub">매도 {won(sell)}</span>
                          </>
                        );
                      })()}
                    </td>
                    <td>{(() => {
                      const extra = result.rows.reduce((a, r) => a + r.buyOnlyKrw, 0);
                      return extra > 0 ? won(extra) : '-';
                    })()}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
        {!result && !error && <p style={{ color: 'var(--text-muted)' }}>불러오는 중...</p>}
      </div>
    </div>
  );
}
