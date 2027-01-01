import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@frontend/api';
import { effectiveRate } from '@frontend/fx';
import { fxFallbackOf, loadUsdKrwRates, type UsdKrwRates } from '@frontend/fxLoader';
import { currentYear, localToday } from '@frontend/format';
import { useAmountMemo } from '@frontend/hideAmounts';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import { upcomingLoadNotice } from '@frontend/calc/dividends';
import { useUpcomingDividends } from '@frontend/pages/dividends/useUpcomingDividends';
import type { AccountLabel, BrokerId, DividendRecord } from '@frontend/types';
import { groupRecordsByMonth, monthTotals, recordRows, recordsEmptyText, upcomingCards, visibleUpcoming, yearTotal } from '../view/dividends';
import { DividendMonthsCard } from '../components/DividendMonthsCard';
import { KeyStatusGate } from '../KeyStatusGate';
import { latestOnly } from '../latestOnly';
import { expectedGroups, pendingDividends, viewTitle, type DividendView } from '../view/dividendMonths';
import { useSheetApplied } from '../useSheetApplied';
import { dividendsPcFxNote } from '../view/pcBasis';
import { useKeyedBrokers } from '../useKeyedBrokers';
import { emptyReason } from '../view/holdings';
import type { MobileTab } from '../view/shell';

// 모바일 배당 화면 — 조회 전용. 받은 배당은 로컬 배당 기록(`api.listDividends` — 모바일은 배당 동기화를 하지 않아 Sheets로 PC 기록을 받기 전엔
// 보통 비어 있다), 다가오는 배당은 데스크톱 useUpcomingDividends 그대로(한국투자증권 키가 있어야 `available`). 계산은 view/dividends.ts.
// 데스크톱의 동기화(useDividendSync)·입력·가져오기·투자금·수익률 카드는 넣지 않는다(1단계 — 설계 5-1).

/**
 * 바깥 — 대시보드와 같다: 키 있는 증권사(useKeyedBrokers)를 알아낸 뒤 안쪽을 그린다(조회 실패는 "키 없음"이 아니라 KeyStatusGate의 오류 + 다시 시도).
 * 키가 하나도 없어도 안쪽은 그린다 — 받은 배당 기록이 있으면(Sheets로 받은 뒤) 그것은 키 없이도 보여야 하므로, 설정 안내는 안쪽이
 * "키 없음 + 기록 없음"일 때만 낸다. 다가오는 배당은 한국투자증권 키 하나만 있어도 보인다(그 밖의 키만 있으면 데스크톱 안내 문구).
 */
export function Dividends({ goTo }: { goTo: (tab: MobileTab) => void }) {
  const status = useKeyedBrokers();
  return (
    <KeyStatusGate title="배당" status={status}>
      {({ keyed }) => <DividendsBody keyed={keyed} goTo={goTo} />}
    </KeyStatusGate>
  );
}

const NO_RATES: UsdKrwRates = { manual: null, live: null, liveFallback: null };

function DividendsBody({ keyed, goTo }: { keyed: BrokerId[]; goTo: (tab: MobileTab) => void }) {
  // null = 받는 중
  const [records, setRecords] = useState<DividendRecord[] | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  // 토스 배당 기록의 계좌는 표시용 번호다 — 다가오는 배당(내부 id)과 맞추려면 별칭이 필요하다.
  const [accountLabels, setAccountLabels] = useState<AccountLabel[]>([]);
  const loadRecords = useCallback(() => {
    api.listAccountLabels().then(setAccountLabels).catch(() => {});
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
  const notice = upcomingLoadNotice(upcoming);

  // 환율 — 데스크톱 배당 화면과 같은 규칙: 달러 배당은 지급월 평균 환율(한국수출입은행), 그 달을 못 구하면 오늘 환율(수동 > 실시간).
  // 실시간이 없으면 대체 환율(PC 기준·마지막 조회)이고 그 시각·출처를 아래에 표시한다. 다시 볼 때·시트나 파일을 반영한 뒤에도 다시 받는다.
  const [fx, setFx] = useState<UsdKrwRates>(NO_RATES);
  const loadFx = useMemo(() => latestOnly(loadUsdKrwRates, setFx), []);
  useEffect(() => void loadFx(), [loadFx]);
  const todayFx = effectiveRate(fx.manual, fx.live);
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

  // 다시 볼 때 — 배당 기록·오늘 환율·다가오는 배당을 뒤에서 다시 받는다(데스크톱과 같은 간격).
  useResumeRefresh(() => {
    loadRecords();
    void loadFx();
    if (!upcoming.refreshing) loadUpcoming();
  }, RESUME_REFRESH_MS);
  // 시트를 다시 가져오면(시작·재개) 보이는 화면도 바로 — 배당은 시트가 원본이고, 대체 환율도 새로 왔을 수 있다.
  useSheetApplied(() => {
    loadRecords();
    void loadFx();
    loadUpcoming(); // 예상은 시트의 보유 수량으로 계산한다
  });

  const [view, setView] = useState<DividendView>(currentYear);
  const year = view === 'next12' ? null : view; // 받은 기록 목록은 연도 보기에만
  const today = localToday();
  const months = useAmountMemo(() => (year === null ? [] : monthTotals(records ?? [], year, rateFor)), [records, year, rateFor]);
  const total = useAmountMemo(
    () => (year === null ? null : yearTotal(records ?? [], year, rateFor, (m) => monthlyFx[m]?.rate != null)),
    [records, year, rateFor, monthlyFx],
  );
  const rows = useAmountMemo(() => (year === null ? [] : recordRows(records ?? [], year)), [records, year]);
  const groups = useMemo(() => groupRecordsByMonth(rows, months), [rows, months]);
  const pending = useMemo(() => pendingDividends(upcoming, records, accountLabels), [upcoming, records, accountLabels]);
  const expected = useAmountMemo(() => (pending ? expectedGroups(view, pending, rateFor, today) : []), [view, pending, rateFor, today]);
  const pcFxNote = year === null ? null : dividendsPcFxNote(records ?? [], year, (m) => monthlyFx[m]?.rate != null, fxFallbackOf(fx));
  const cards = useAmountMemo(
    () => (upcoming.items ? upcomingCards(visibleUpcoming(upcoming.items, records ?? [], today, accountLabels)) : null),
    [upcoming.items, records, today, accountLabels],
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
      <div className="m-page-head m-sticky">
        <h1 className="m-page-title">배당</h1>
      </div>

      <h2 className="m-section-title">월별 배당</h2>
      {reason === 'loading' && <p className="text-muted">불러오는 중…</p>}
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
      {records !== null && (records.length > 0 || upcoming.available) && (
        <>
          <DividendMonthsCard
            records={records}
            pending={pending}
            upcoming={upcoming}
            rateFor={rateFor}
            view={view}
            onView={setView}
            notes={[total?.note ?? null, pcFxNote]}
          />
          {expected.length > 0 && (
            <>
              <h2 className="m-section-title">달마다 예상 배당 (세후)</h2>
              {/* 달을 누르면 종목별 — 처음에는 접어 둔다(주간 분배 종목이 많으면 길다) */}
              <ul className="m-list">
                {expected.map((g) => (
                  <li key={g.month}>
                    <details className="m-expected">
                      <summary>
                        <span>{g.title}</span>
                        <span className="m-holding-value">{g.totalText}</span>
                      </summary>
                      <ul className="m-list-inner">
                        {g.rows.map((r) => (
                          <li key={r.key} className="m-holding">
                            <div className="m-holding-line">
                              <span className="m-holding-title">{r.name}</span>
                              <span className="m-holding-value">{r.amountText}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </>
          )}
          {year === null ? null : rows.length === 0 ? (
            records.length > 0 && <p className="text-muted">{viewTitle(year)}에 받은 배당이 없습니다.</p>
          ) : (
            <>
              <h2 className="m-section-title">배당 기록</h2>
              {/* 달마다 머리 줄(그 달 합계 — 위 월별 합계와 같은 글자) + 그 달 기록 */}
              <ul className="m-list">
                {groups.map((g) => (
                  <li key={g.month}>
                    <div className="m-group-head">
                      <span>{g.title}</span>
                      <span>{g.totalText}</span>
                    </div>
                    <ul className="m-list-inner">
                      {g.rows.map((r) => (
                        <li key={r.key} className="m-holding">
                          <div className="m-holding-line">
                            <span className="m-holding-title">{r.name}</span>
                            <span className="m-holding-value">{r.amountText}</span>
                          </div>
                          <div className="m-holding-line m-holding-sub">
                            <span className="text-muted">
                              {r.dateText} · {r.brokerText}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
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
            {upcoming.refreshing ? '갱신 중…' : '새로고침'}
          </button>
        )}
      </div>
      {!upcoming.available ? (
        <div className="m-card m-empty">
          {/* 데스크톱 UpcomingDividends의 available=false 문구 — 메뉴 이름만 모바일 설정 화면의 "증권사 연동" */}
          <p>
            한국투자증권 API 키가 등록되어 있지 않아 다가오는 배당을 보여 줄 수 없습니다. 배당 일정(국내 예탁결제원 · 미국 ICE)과 주당
            배당금을 한국투자증권 API로 조회하기 때문입니다 — 한국투자증권 계좌가 없어도 키만 있으면 다른 증권사의 보유 종목까지 보입니다.{' '}
            <strong>설정 → 증권사 연동</strong>에서 한국투자증권 키를 등록해주세요.
          </p>
          <button type="button" className="ghost" onClick={() => goTo('settings')}>
            설정으로
          </button>
        </div>
      ) : (
        <>
          {/* 새로고침만 실패했으면 받아 둔 카드는 두고 오류 한 줄을 위에(보유 화면과 같은 규칙) */}
          {upcoming.error && (
            <p className="notice text-critical" role="alert">
              {upcoming.error}
            </p>
          )}
          {notice && !upcoming.error && <p className="notice text-critical">{notice}</p>}
          {cards === null || (cards.length === 0 && !upcoming.builtAt && upcoming.refreshing) ? (
            !upcoming.error && <p className="text-muted">불러오는 중…</p>
          ) : cards.length === 0 ? (
            !!upcoming.builtAt && <p className="text-muted">예정된 배당이 없습니다(확정 120일 · 예상·추정 이번 달).</p>
          ) : (
            <>
              <p className="m-note text-muted">
                확정은 한국투자증권 계좌에 배정된 지급 예정 배당, 예상·추정은 배당 일정 × 지금 보유 수량입니다. 금액은 세전입니다.
              </p>
              <ul className="m-list">
                {cards.map((c) => (
                  <li key={c.key} className="m-holding">
                    <div className="m-holding-line">
                      <span className="m-holding-title">{c.name}</span>
                      <span className="m-holding-value">{c.amountText}</span>
                    </div>
                    <div className="m-holding-line m-holding-sub">
                      <span className="text-muted">
                        {c.dateText} · {c.brokerText} ·{' '}
                        <span className={c.statusText === '확정' ? 'text-good' : undefined}>{c.statusText}</span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
