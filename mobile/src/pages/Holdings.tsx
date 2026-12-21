import { useCallback, useEffect, useMemo, useState } from 'react';
import { findAccountLabel, formatAccountOption } from '@frontend/accountLabels';
import { ALL_ACCOUNTS, failedMarketsNotice, holdingRows, sortHoldingRows, type HoldingSortKey } from '@frontend/calc/portfolio';
import StockCell from '@frontend/components/StockCell';
import { getKbLinkStatus } from '@frontend/kbSync';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import { useHoldings } from '@frontend/pages/holdings/useHoldings';
import type { BrokerId } from '@frontend/types';
import { emptyReason, holdingCard, keyedBrokers, summaryLine } from '../view/holdings';
import type { MobileTab } from '../view/shell';

// 모바일 보유 화면 — 데이터는 데스크톱 useHoldings 그대로(1분 자동 새로고침·수동 새로고침 쿨다운·KB 동기화·다시 연결 후 갱신),
// 배치만 좁은 화면용: 증권사·계좌 선택 → 요약 한 줄 → 정렬 → 종목 카드. 계산 문구는 view/holdings.ts.
// 조회 전용이라 CSV·Sheets 가져오기 버튼은 없다(설계 5-1). 종목 링크는 열지 않는다(WebView에서 target="_blank" 불가 → url={null}).

const SORTS: { key: HoldingSortKey; label: string; asc: boolean }[] = [
  { key: 'market', label: '평가액', asc: false },
  { key: 'profitRate', label: '손익률', asc: false },
  { key: 'name', label: '이름', asc: true },
];

/**
 * 바깥 — KB 키 여부(`kbKey`)를 갖고, 안쪽(useHoldings를 부르는 화면)을 `key={String(kbKey)}`로 그린다.
 * useHoldings는 KB 연동 상태(kbLink)를 마운트 때 한 번만 읽으므로, 설정에서 KB 키를 넣고·지우고 돌아오면 안쪽을 다시 마운트해
 * 훅이 새 상태로 처음부터 받게 한다(데스크톱 훅은 고치지 않는다). 다른 증권사 키 변경은 훅의 다시 볼 때 갱신이 반영한다.
 */
export function Holdings({ goTo }: { goTo: (tab: MobileTab) => void }) {
  // `/accounts`는 KB를 CSV 전용이라 늘 configured로 주므로 KB 키는 따로 본다. null = 아직 모름(첫 조회 중 또는 실패).
  const [kbKey, setKbKey] = useState<boolean | null>(null);
  const [kbFailed, setKbFailed] = useState(false);
  const loadKb = useCallback(() => {
    setKbFailed(false);
    getKbLinkStatus()
      .then((s) => setKbKey(s.configured))
      .catch(() => setKbFailed(true)); // "키 없음"으로 보지 않는다 — KB 키만 있는 사용자에게 설정 안내가 뜨면 안 된다
  }, []);
  useEffect(loadKb, [loadKb]);
  // 다시 볼 때 — 실패하면 이전 값을 둔다(이미 아는 값이 있으면 화면은 그대로).
  useResumeRefresh(
    () =>
      getKbLinkStatus()
        .then((s) => {
          setKbFailed(false);
          setKbKey(s.configured);
        })
        .catch(() => {}),
    RESUME_REFRESH_MS,
  );

  if (kbKey === null) {
    return (
      <section className="m-page">
        <h1 className="m-page-title">보유</h1>
        {kbFailed ? (
          <div className="m-card m-empty">
            <p className="text-critical" role="alert">
              증권사 연결 상태를 불러오지 못했습니다.
            </p>
            <button type="button" className="ghost" onClick={loadKb}>
              다시 시도
            </button>
          </div>
        ) : (
          <p className="text-muted">불러오는 중...</p>
        )}
      </section>
    );
  }
  return <HoldingsBody key={String(kbKey)} kbKey={kbKey} goTo={goTo} />;
}

function HoldingsBody({ kbKey, goTo }: { kbKey: boolean; goTo: (tab: MobileTab) => void }) {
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
  } = useHoldings();
  const [sortKey, setSortKey] = useState<HoldingSortKey>('market');

  const keyed = useMemo(() => keyedBrokers(brokers, kbKey), [brokers, kbKey]);

  // 키가 없을 때 useHoldings는 늘 configured인 CSV 전용 증권사를 골라 둔다 — 그 뒤 설정에서 키를 넣고 돌아오면
  // 훅은 지금 선택을 그대로 두므로, 키 있는 첫 증권사로 옮긴다(증권사 바꾸기 규칙대로 계좌도 같은 때 비움).
  useEffect(() => {
    if (keyed.length > 0 && (selectedBroker === null || !keyed.includes(selectedBroker))) {
      setSelectedBroker(keyed[0]);
      setAccountId(null);
    }
  }, [keyed, selectedBroker, setSelectedBroker, setAccountId]);

  const rows = useMemo(() => {
    if (!portfolio) return [];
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
  }, [portfolio, selectedBroker, accountId, accounts, dividends, accountLabels, effectiveFxRate, sortKey]);

  const reason = emptyReason(keyed, loading, error, rows.length);
  const summary = portfolio && rows.length > 0 ? summaryLine(portfolio, effectiveFxRate) : null;
  const unconvertedUsd = !effectiveFxRate && rows.some((r) => r.currency === 'USD');
  const failedNotice = failedMarketsNotice(portfolio?.failedMarkets);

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
      <div className="m-page-head">
        <h1 className="m-page-title">보유</h1>
        {isCurrentBrokerApi && (
          <button type="button" className="ghost" onClick={() => void handleRefresh()} disabled={refreshing}>
            {refreshing ? '새로고침 중...' : '새로고침'}
          </button>
        )}
        {isKbSyncable && (
          <button type="button" className="ghost" onClick={() => void triggerKbSync()} disabled={kbSyncing}>
            {kbSyncing ? '동기화 중...' : '새로고침'}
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
                {brokers
                  .filter((b) => keyed.includes(b.id))
                  .map((b) => (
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
      {refreshNotice && <p className="notice">{refreshNotice}</p>}
      {kbSyncing && <p className="notice">KB증권 최신 데이터를 백그라운드에서 가져오는 중...</p>}
      {kbSyncNotice && <p className="notice text-critical">{kbSyncNotice}</p>}
      {failedNotice && <p className="notice text-critical">{failedNotice}</p>}
      {/* 목록이 있는데 새로고침만 실패했으면 목록은 두고 오류 한 줄만 */}
      {error && rows.length > 0 && (
        <p className="notice text-critical" role="alert">
          {error}
        </p>
      )}

      {summary && (
        <div className="m-card m-summary">
          <div className="m-summary-value">{summary.valueText}</div>
          <div className={toneClass(summary.tone)}>
            {summary.plText} <span>{summary.rateText}</span>
          </div>
          {unconvertedUsd && <p className="m-note text-muted">환율 미적용 — 환율을 가져오지 못해 합계를 내지 않습니다(달러 종목은 달러로 보여줍니다).</p>}
        </div>
      )}

      {reason === 'loading' && <p className="text-muted">불러오는 중...</p>}
      {reason === 'error' && (
        <p className="notice text-critical" role="alert">
          {error}
        </p>
      )}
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
                  <div className="m-holding-line">
                    <span className="m-holding-name">
                      <StockCell symbol={c.symbol} name={c.name} url={null} />
                    </span>
                    <span className="m-holding-value">{c.valueText}</span>
                  </div>
                  <div className="m-holding-line m-holding-sub">
                    <span className="text-muted">
                      {c.quantityText}
                      {r.account && ` · ${r.account.label ?? r.account.number}`}
                    </span>
                    <span className={toneClass(c.tone)}>
                      {c.plText} {c.plRateText}
                    </span>
                  </div>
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
