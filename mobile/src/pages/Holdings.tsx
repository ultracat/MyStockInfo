import { useEffect, useMemo, useState } from 'react';
import { findAccountLabel, formatAccountOption } from '@frontend/accountLabels';
import { ALL_ACCOUNTS, failedMarketsNotice, holdingRows, sortHoldingRows, type HoldingSortKey } from '@frontend/calc/portfolio';
import { useHoldings } from '@frontend/pages/holdings/useHoldings';
import type { BrokerId } from '@frontend/types';
import { ipNotAllowedHint, isIpNotAllowed } from '@frontend/brokerErrors';
import { KeyStatusGate } from '../KeyStatusGate';
import { useKeyedBrokers } from '../useKeyedBrokers';
import { useSheetApplied } from '../useSheetApplied';
import { droppedHoldings } from '../sheets/sheetImport';
import { holdingsFallbackLines, pcBasisFxNote } from '../view/pcBasis';
import { droppedHoldingsText } from '../view/sheets';
import { brokerOptions, brokerToSelect, emptyReason, holdingCard, rowsMatchSelection, staleRefreshLines, summaryLine } from '../view/holdings';
import type { MobileTab } from '../view/shell';

// 모바일 보유 화면 — 데이터는 데스크톱 useHoldings 그대로(1분 자동 새로고침·수동 새로고침 쿨다운·KB 동기화·다시 연결 후 갱신),
// 배치만 좁은 화면용: 증권사·계좌 선택 → 요약 한 줄 → 정렬 → 종목 카드. 계산 문구는 view/holdings.ts.
// 조회 전용이라 CSV·Sheets 가져오기 버튼은 없다(설계 5-1). 종목 링크는 열지 않는다(WebView에서 target="_blank" 불가).
// 종목 줄은 휴대폰용 두 줄(이름이 먼저, 코드는 아래 줄 — 데스크톱 표의 StockCell 규칙과 다르다: 좁은 화면에선 이름이 더 잘 읽히고 긴 이름은 말줄임).

const SORTS: { key: HoldingSortKey; label: string; asc: boolean }[] = [
  { key: 'market', label: '평가액', asc: false },
  { key: 'profitRate', label: '손익률', asc: false },
  { key: 'name', label: '이름', asc: true },
];

/**
 * 바깥 — KB 키 여부(useKeyedBrokers의 `kbKey`)를 갖고, 안쪽(useHoldings를 부르는 화면)을 `key={String(kbKey)}`로 그린다.
 * useHoldings는 KB 연동 상태(kbLink)를 마운트 때 한 번만 읽으므로, 설정에서 KB 키를 넣고·지우고 돌아오면 안쪽을 다시 마운트해
 * 훅이 새 상태로 처음부터 받게 한다(데스크톱 훅은 고치지 않는다). 다른 증권사 키 변경은 훅의 다시 볼 때 갱신이 반영한다.
 */
export function Holdings({ goTo }: { goTo: (tab: MobileTab) => void }) {
  const status = useKeyedBrokers();
  return (
    <KeyStatusGate title="보유" status={status}>
      {({ kbKey, keyed }) => <HoldingsBody key={String(kbKey)} keyed={keyed} goTo={goTo} />}
    </KeyStatusGate>
  );
}

function HoldingsBody({ keyed, goTo }: { keyed: BrokerId[]; goTo: (tab: MobileTab) => void }) {
  const {
    loading,
    error,
    brokers,
    selectedBroker,
    setSelectedBroker,
    accounts,
    accountId,
    setAccountId,
    userPickedAccountRef,
    portfolio,
    effectiveFxRate,
    accountLabels,
    dividends,
    isCurrentBrokerApi,
    isKbSyncable,
    kbSyncing,
    kbSyncNotice,
    triggerKbSync,
    refreshing,
    refreshNotice,
    handleRefresh,
    fallback,
    fxFallback,
    lastFetchedAt,
    fetchedFor,
    refreshAfterSheetImport,
  } = useHoldings();
  // 시트를 다시 가져오면(시작·재개) 보이는 화면도 바로 — PC 행·CSV 전용 증권사·별칭·배당(4단계 작업 5).
  useSheetApplied(() => void refreshAfterSheetImport());
  const [sortKey, setSortKey] = useState<HoldingSortKey>('market');

  // 보여 줄 증권사는 바깥(useKeyedBrokers)이 정한 목록 그대로 — 키 있는 증권사 + 시트에서 받은 증권사(키 없는 API 증권사의 PC 행, 로컬 행이 있는 CSV 전용).
  // 여기서 다시 계산하면 시트 증권사가 빠져 고를 수 없고 선택이 되돌아간다(작업 5 리뷰).
  // 키가 없을 때 useHoldings는 늘 configured인 CSV 전용 증권사를 골라 둔다 — 그 선택이 목록 밖이면 첫 증권사로 옮긴다(증권사 바꾸기 규칙대로 계좌도 같은 때 비움).
  useEffect(() => {
    const next = brokerToSelect(keyed, selectedBroker);
    if (next !== null) {
      setSelectedBroker(next);
      setAccountId(null);
    }
  }, [keyed, selectedBroker, setSelectedBroker, setAccountId]);

  // 계좌를 바꾼 직후·새 계좌 조회 실패 때 남은 옛 계좌 행은 보이지 않는다(불러오는 중·오류로) — 새 계좌 것처럼 보이면 안 된다.
  const current = rowsMatchSelection(fetchedFor, selectedBroker, accountId);
  const rows = useMemo(() => {
    if (!portfolio || !current) return [];
    const base = holdingRows(portfolio, {
      broker: selectedBroker,
      selectedAccountId: accountId,
      soleAccountId: accounts.length === 1 ? accounts[0].id : null,
      dividends,
      accountLabels,
      fxRate: effectiveFxRate,
    });
    const sort = SORTS.find((s) => s.key === sortKey)!;
    return sortHoldingRows(base, sort.key, sort.asc, effectiveFxRate);
  }, [portfolio, current, selectedBroker, accountId, accounts, dividends, accountLabels, effectiveFxRate, sortKey]);

  const reason = emptyReason(keyed, loading, error, rows.length);
  const summary = portfolio && rows.length > 0 ? summaryLine(portfolio, effectiveFxRate) : null; // rows가 비면(옛 계좌 값) 요약도 없음
  const unconvertedUsd = !effectiveFxRate && rows.some((r) => r.currency === 'USD');
  const failedNotice = failedMarketsNotice(portfolio?.failedMarkets);
  // 고른 증권사를 시트의 PC 행으로 보이는 중(키 없음·실시간 실패) — 증권사 단위로 "PC 기준 · 시각"(공급자는 boot.ts).
  const fallbackLines = fallback && selectedBroker ? holdingsFallbackLines(selectedBroker, fallback) : null;
  const droppedText = fallback && selectedBroker && fallback.source !== 'last-live' ? droppedHoldingsText(droppedHoldings({ broker: selectedBroker })) : null;
  const fxNote = pcBasisFxNote(fxFallback);
  // 실시간 행을 보던 중 새로고침이 통째로 실패 — 옛 행은 두고(PC 값보다 새롭다) 짧은 안내 + 언제 받은 값인지. 원문 오류는 "자세히" 안에.
  const stale = staleRefreshLines({
    broker: selectedBroker,
    accountId,
    fetchedFor,
    error,
    rows: rows.length,
    isApiBroker: isCurrentBrokerApi,
    fallback: fallback !== null,
    lastFetchedAt,
  });

  if (reason === 'noKeys') {
    return (
      <section className="m-page">
        <h1 className="m-page-title">보유</h1>
        <div className="m-card m-empty">
          <p>설정에서 증권사 키를 넣어 주세요</p>
          <button type="button" className="primary" onClick={() => goTo('settings')}>
            설정으로
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="m-page">
      <div className="m-page-head m-sticky">
        <h1 className="m-page-title">보유</h1>
        {isCurrentBrokerApi && (
          <button type="button" className="ghost" onClick={() => void handleRefresh()} disabled={refreshing}>
            {refreshing ? '새로고침 중…' : '새로고침'}
          </button>
        )}
        {isKbSyncable && (
          <button type="button" className="ghost" onClick={() => void triggerKbSync()} disabled={kbSyncing}>
            {kbSyncing ? '동기화 중…' : '새로고침'}
          </button>
        )}
      </div>

      {(keyed.length > 1 || accounts.length > 1) && (
        <div className="m-selects">
          {keyed.length > 1 && (
            <label className="m-field">
              증권사
              <select
                value={selectedBroker ?? ''}
                onChange={(e) => {
                  // 증권사와 계좌를 같은 커밋에 바꾼다 — 새 증권사 + 옛 계좌 id 조합으로 조회가 나가지 않게(frontend/CLAUDE.md).
                  setSelectedBroker(e.target.value as BrokerId);
                  setAccountId(null);
                }}
              >
                {brokerOptions(brokers, keyed).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.displayName}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {accounts.length > 1 && (
            <label className="m-field">
              계좌
              <select
                value={accountId ?? ''}
                onChange={(e) => {
                  userPickedAccountRef.current = true;
                  setAccountId(e.target.value);
                }}
              >
                <option value={ALL_ACCOUNTS}>{accounts.some((a) => a.paper) ? '전체 계좌 (모의투자 제외)' : '전체 계좌'}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAccountOption(a, selectedBroker ? findAccountLabel(accountLabels, selectedBroker, a.id) : undefined)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {accounts.find((a) => a.id === accountId)?.paper && (
        <p className="notice">모의투자 계좌입니다 — 가상 자산이라 대시보드·배당 합계에는 넣지 않고 이 화면에서만 보여줍니다.</p>
      )}
      {fallbackLines && <p className="notice">{fallbackLines.notice}</p>}
      {droppedText && <p className="notice">{droppedText}</p>}
      {fallbackLines?.ipHint && <p className="notice">{fallbackLines.ipHint}</p>}
      {refreshNotice && <p className="notice">{refreshNotice}</p>}
      {kbSyncing && <p className="notice">KB증권 최신 데이터를 백그라운드에서 가져오는 중…</p>}
      {kbSyncNotice && <p className="notice text-critical">{kbSyncNotice}</p>}
      {failedNotice && <p className="notice text-critical">{failedNotice}</p>}
      {/* 목록이 있는데 새로고침만 실패했으면 목록은 두고 짧은 안내만 — 증권사 원문 오류(JSON)는 "자세히" 안에 */}
      {stale && (
        <div className="notice m-stale" role="alert">
          <p>{stale.message}</p>
          <details className="m-detail">
            <summary>자세히</summary>
            <p className="text-muted">{stale.detail}</p>
          </details>
        </div>
      )}
      {!stale && error && rows.length > 0 && (
        <p className="notice text-critical" role="alert">
          {error}
        </p>
      )}
      {!stale && error && rows.length > 0 && selectedBroker && isIpNotAllowed(error) && <p className="notice">{ipNotAllowedHint(selectedBroker)}</p>}

      {summary && (
        <div className="m-card m-summary">
          <div className="m-hero-label text-muted">평가액</div>
          <div className="m-summary-value">{summary.valueText}</div>
          <div className={`m-hero-pl ${toneClass(summary.tone)}`}>
            <span className="text-muted">평가손익</span> {summary.plText} <span className="m-hero-rate">{summary.rateText}</span>
          </div>
          {fallbackLines && <p className="m-note text-muted">{fallbackLines.basisNote}</p>}
          {stale?.fetchedText && <p className="m-note text-muted">{stale.fetchedText}</p>}
          {fxNote && rows.some((r) => r.currency === 'USD') && <p className="m-note text-muted">{fxNote}</p>}
          {(summary.fxMissing || unconvertedUsd) && <p className="m-note text-muted">환율 미적용 — 환율을 가져오지 못해 합계를 내지 않습니다(달러 종목은 달러로 보여줍니다).</p>}
        </div>
      )}

      {reason === 'loading' && <p className="text-muted">불러오는 중…</p>}
      {reason === 'error' && (
        <p className="notice text-critical" role="alert">
          {error}
        </p>
      )}
      {reason === 'error' && error && selectedBroker && isIpNotAllowed(error) && <p className="notice">{ipNotAllowedHint(selectedBroker)}</p>}
      {reason === 'noHoldings' && <p className="text-muted">표시할 데이터가 없습니다.</p>}

      {rows.length > 0 && (
        <>
          <div className="m-sort" role="group" aria-label="정렬">
            {SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`m-chip${s.key === sortKey ? ' active' : ''}`}
                aria-pressed={s.key === sortKey}
                onClick={() => setSortKey(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <ul className="m-list">
            {rows.map((r, i) => {
              const c = holdingCard(r, effectiveFxRate);
              return (
                <li key={`${r.accountId ?? ''}|${r.symbol}|${i}`} className="m-holding">
                  {/* 두 줄 — 위: 종목명 | 평가액, 아래: 코드 · 수량 · 계좌 | 손익. 달러는 원화 환산을 평가액 아래 작게. 긴 이름은 말줄임. */}
                  <div className="m-holding-line">
                    <span className="m-holding-title">{c.name}</span>
                    <span className="m-holding-value">{c.amountText}</span>
                  </div>
                  <div className="m-holding-line m-holding-sub">
                    <span className="text-muted">
                      {c.symbol} · {c.quantityText}
                      {r.account && ` · ${r.account.label ?? r.account.number}`}
                    </span>
                    <span className={toneClass(c.tone)}>
                      {c.plText} {c.plRateText}
                    </span>
                  </div>
                  {c.approxKrwText && <div className="m-holding-approx text-muted">{c.approxKrwText}</div>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function toneClass(tone: 'good' | 'critical' | 'flat'): string {
  return tone === 'good' ? 'text-good' : tone === 'critical' ? 'text-critical' : 'text-muted';
}
