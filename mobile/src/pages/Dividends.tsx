import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@frontend/api';
import { effectiveRate } from '@frontend/fx';
import { loadUsdKrwRates } from '@frontend/fxLoader';
import { currentYear, localToday } from '@frontend/format';
import { getKbLinkStatus } from '@frontend/kbSync';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import { useUpcomingDividends } from '@frontend/pages/dividends/useUpcomingDividends';
import type { BrokerId, DividendRecord } from '@frontend/types';
import { monthTotals, recordRows, recordsEmptyText, upcomingCards, visibleUpcoming, yearOptions, yearTotal } from '../view/dividends';
import { emptyReason, keyedBrokers } from '../view/holdings';
import type { MobileTab } from '../view/shell';

// 모바일 배당 화면 — 조회 전용. 받은 배당은 로컬 배당 기록(`api.listDividends` — 모바일은 배당 동기화를 하지 않아 Sheets로 PC 기록을 받기 전엔
// 보통 비어 있다), 다가오는 배당은 데스크톱 useUpcomingDividends 그대로(한국투자증권 키가 있어야 `available`). 계산은 view/dividends.ts.
// 데스크톱의 동기화(useDividendSync)·입력·가져오기·투자금·수익률 카드는 넣지 않는다(1단계 — 설계 5-1).

/**
 * 바깥 — 대시보드와 같다: 키 있는 증권사(`keyedBrokers`)를 알아낸 뒤 안쪽을 그린다(조회 실패는 "키 없음"이 아니라 오류 + 다시 시도).
 * 키가 하나도 없어도 안쪽은 그린다 — 받은 배당 기록이 있으면(Sheets로 받은 뒤) 그것은 키 없이도 보여야 하므로, 설정 안내는 안쪽이
 * "키 없음 + 기록 없음"일 때만 낸다. 다가오는 배당은 한국투자증권 키 하나만 있어도 보인다(그 밖의 키만 있으면 데스크톱 안내 문구).
 */
export function Dividends({ goTo }: { goTo: (tab: MobileTab) => void }) {
  // null = 아직 모름(첫 조회 중 또는 실패)
  const [keyed, setKeyed] = useState<BrokerId[] | null>(null);
  const [failed, setFailed] = useState(false);
  const fetchKeyed = useCallback(
    () => Promise.all([api.listBrokers(), getKbLinkStatus()]).then(([brokers, kb]) => keyedBrokers(brokers, kb.configured)),
    [],
  );
  const load = useCallback(() => {
    setFailed(false);
    fetchKeyed()
      .then(setKeyed)
      .catch(() => setFailed(true)); // "키 없음"으로 보지 않는다 — 키가 있는 사용자에게 설정 안내가 뜨면 안 된다
  }, [fetchKeyed]);
  useEffect(load, [load]);
  // 다시 볼 때 — 실패하면 이전 값을 둔다.
  useResumeRefresh(
    () =>
      fetchKeyed()
        .then((k) => {
          setFailed(false);
          setKeyed(k);
        })
        .catch(() => {}),
    RESUME_REFRESH_MS,
  );

  if (keyed === null) {
    return (
      <section className="m-page">
        <h1 className="m-page-title">배당</h1>
        {failed ? (
          <div className="m-card m-empty">
            <p className="text-critical" role="alert">
              증권사 연결 상태를 불러오지 못했습니다.
            </p>
            <button type="button" className="ghost" onClick={load}>
              다시 시도
            </button>
          </div>
        ) : (
          <p className="text-muted">불러오는 중...</p>
        )}
      </section>
    );
  }
  return <DividendsBody keyed={keyed} goTo={goTo} />;
}

function DividendsBody({ keyed, goTo }: { keyed: BrokerId[]; goTo: (tab: MobileTab) => void }) {
  // null = 받는 중
  const [records, setRecords] = useState<DividendRecord[] | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const loadRecords = useCallback(() => {
    api
      .listDividends()
      .then((r) => {
        setRecordsError(null);
        setRecords(r);
      })
      .catch((e: unknown) => setRecordsError((e as Error).message));
  }, []);
  useEffect(loadRecords, [loadRecords]);

  const { upcoming, loadUpcoming } = useUpcomingDividends();

  // 환율 — 데스크톱 배당 화면과 같은 규칙: 달러 배당은 지급월 평균 환율(한국수출입은행), 그 달을 못 구하면 오늘 환율(수동 > 실시간).
  const [manualFx, setManualFx] = useState<number | null>(null);
  const [liveFx, setLiveFx] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadUsdKrwRates().then(({ manual, live }) => {
      if (cancelled) return;
      setManualFx(manual);
      if (live !== null) setLiveFx(live);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const todayFx = effectiveRate(manualFx, liveFx);
  const [monthlyFx, setMonthlyFx] = useState<Record<string, { rate: number; sampleCount: number } | null>>({});
  useEffect(() => {
    const months = [...new Set((records ?? []).filter((r) => r.currency === 'USD').map((r) => r.paidDate.slice(0, 7)))];
    if (months.length === 0) {
      setMonthlyFx({});
      return;
    }
    let cancelled = false;
    api
      .getMonthlyAvgUsdKrwRates(months)
      .then((rates) => {
        if (!cancelled) setMonthlyFx(rates);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [records]);
  const rateFor = useCallback((month: string): number | null => monthlyFx[month]?.rate ?? todayFx, [monthlyFx, todayFx]);

  // 다시 볼 때 — 배당 기록·다가오는 배당을 뒤에서 다시 받는다(데스크톱과 같은 간격).
  useResumeRefresh(() => {
    loadRecords();
    if (!upcoming.refreshing) loadUpcoming();
  }, RESUME_REFRESH_MS);

  const [year, setYear] = useState(currentYear);
  const today = localToday();
  const years = useMemo(() => yearOptions(records ?? [], today), [records, today]);
  const months = useMemo(() => monthTotals(records ?? [], year, rateFor), [records, year, rateFor]);
  const total = useMemo(() => yearTotal(records ?? [], year, rateFor), [records, year, rateFor]);
  const rows = useMemo(() => recordRows(records ?? [], year), [records, year]);
  const cards = useMemo(
    () => (upcoming.items ? upcomingCards(visibleUpcoming(upcoming.items, records ?? [], today)) : null),
    [upcoming.items, records, today],
  );

  const reason = emptyReason(keyed, records === null && recordsError === null, recordsError, records?.length ?? 0);
  if (reason === 'noKeys') {
    return (
      <section className="m-page">
        <h1 className="m-page-title">배당</h1>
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
      <h1 className="m-page-title">배당</h1>

      <h2 className="m-section-title">받은 배당</h2>
      {reason === 'loading' && <p className="text-muted">불러오는 중...</p>}
      {recordsError && (
        <p className="notice text-critical" role="alert">
          {recordsError}
        </p>
      )}
      {reason === 'noHoldings' && (
        <div className="m-card">
          <p className="m-note text-muted">{recordsEmptyText}</p>
        </div>
      )}
      {reason === null && (
        <>
          {years.length > 1 && (
            <div className="m-selects">
              <label className="m-field">
                연도
                <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}년
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="m-card">
            <div className="m-tile-line">
              <span className="text-muted">{year}년 합계</span>
              <span className="m-tile-value">{total.text}</span>
            </div>
            {total.note && <div className="m-tile-sub text-muted">{total.note}</div>}
          </div>
          {rows.length === 0 ? (
            <p className="text-muted">{year}년에 받은 배당이 없습니다.</p>
          ) : (
            <>
              <h2 className="m-section-title">월별 합계</h2>
              <ul className="m-list">
                {months.map((m) => (
                  <li key={m.month} className="m-row">
                    <span>{m.month}월</span>
                    <span>{m.text}</span>
                  </li>
                ))}
              </ul>
              <h2 className="m-section-title">배당 기록</h2>
              <ul className="m-list">
                {rows.map((r) => (
                  <li key={r.key} className="m-holding">
                    <div className="m-holding-line">
                      <span className="m-holding-name">
                        <span className="cell-name-truncate">{r.name}</span>
                        <span className="cell-sub">
                          {r.dateText} · {r.brokerText}
                        </span>
                      </span>
                      <span className="m-holding-value">{r.amountText}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <div className="m-page-head m-section-head">
        <h2 className="m-section-title">다가오는 배당</h2>
        {upcoming.available && (
          <button
            type="button"
            className="ghost"
            onClick={() => loadUpcoming(true)}
            disabled={upcoming.refreshing || upcoming.items === null}
          >
            {upcoming.refreshing ? '갱신 중...' : '새로고침'}
          </button>
        )}
      </div>
      {!upcoming.available ? (
        <div className="m-card m-empty">
          {/* 데스크톱 UpcomingDividends의 available=false 문구 그대로 */}
          <p>
            한국투자증권 API 키가 등록되어 있지 않아 다가오는 배당을 보여 줄 수 없습니다. 배당 일정(국내 예탁결제원 · 미국 ICE)과 주당
            배당금을 한국투자증권 API로 조회하기 때문입니다 — 한국투자증권 계좌가 없어도 키만 있으면 다른 증권사의 보유 종목까지 보입니다.{' '}
            <strong>설정 → API 키 등록</strong>에서 한국투자증권 키를 등록해주세요.
          </p>
          <button type="button" className="ghost" onClick={() => goTo('settings')}>
            설정으로
          </button>
        </div>
      ) : upcoming.error ? (
        <p className="notice text-critical" role="alert">
          {upcoming.error}
        </p>
      ) : cards === null ? (
        <p className="text-muted">불러오는 중...</p>
      ) : cards.length === 0 ? (
        <p className="text-muted">예정된 배당이 없습니다(확정 120일 · 예상·추정 이번 달).</p>
      ) : (
        <>
          <p className="m-note text-muted">
            확정은 한국투자증권 계좌에 배정된 지급 예정 배당, 예상·추정은 배당 일정 × 지금 보유 수량입니다. 금액은 세전입니다.
          </p>
          <ul className="m-list">
            {cards.map((c) => (
              <li key={c.key} className="m-holding">
                <div className="m-holding-line">
                  <span className="m-holding-name">
                    <span className="cell-name-truncate">{c.name}</span>
                    <span className="cell-sub">
                      {c.dateText} · {c.brokerText} ·{' '}
                      <span className={c.statusText === '확정' ? 'text-good' : undefined}>{c.statusText}</span>
                    </span>
                  </span>
                  <span className="m-holding-value">{c.amountText}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
