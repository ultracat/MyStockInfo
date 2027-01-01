import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { monthlyRateOr } from '../../fx';
import { useFxRatesState } from '../../useFxRates';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../../pageActivity';
import { usePlanner } from '../../usePlanner';
import type { AccountLabel, AccountTaxTypeEntry, DividendRecord, StoredHolding, StoredTrade } from '../../types';

/**
 * 실현손익 화면이 받는 데이터 전부(2026-11-26 RealizedGains.tsx에서 뺐다) — 매매내역·배당·계좌 별칭·세금 유형·보유 종목·planner,
 * 수동/실시간 환율과 달러 거래·배당이 걸친 달의 월평균 환율. 다시 보일 때는 화면을 비우지 않고 뒤에서 다시 받는다(실패하면 이전 값).
 */
export function useRealizedGainsData() {
  const [allTrades, setAllTrades] = useState<StoredTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { rate: effectiveFxRate, settled: fxSettled } = useFxRatesState();
  const [monthlyAvgFxRates, setMonthlyAvgFxRates] = useState<
    Record<string, { rate: number; sampleCount: number } | null>
  >({});

  const [allDividends, setAllDividends] = useState<DividendRecord[]>([]);
  const [accountLabels, setAccountLabels] = useState<AccountLabel[]>([]);
  const [taxTypes, setTaxTypes] = useState<AccountTaxTypeEntry[]>([]);
  const [holdings, setHoldings] = useState<StoredHolding[]>([]);
  // 신고 자료는 "못 받음"과 "없음"을 구분해야 한다 — 세금 유형을 모르면 ISA 매도가 섞이고, 보유를 모르면 수량을 맞춰 볼 수 없다.
  const [taxTypesLoaded, setTaxTypesLoaded] = useState(false);
  const [holdingsLoaded, setHoldingsLoaded] = useState(false);
  const plannerState = usePlanner();

  useEffect(() => {
    void (async () => {
      try {
        setAllTrades(await api.listTradesStore());
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
    api
      .listDividends()
      .then(setAllDividends)
      .catch(() => {});
    api
      .listAccountLabels()
      .then(setAccountLabels)
      .catch(() => {});
    api
      .listAccountTaxTypes()
      .then((v) => {
        setTaxTypes(v);
        setTaxTypesLoaded(true);
      })
      .catch(() => {});
    api
      .listCurrentHoldings()
      .then((v) => {
        setHoldings(v);
        setHoldingsLoaded(true);
      })
      .catch(() => {});
  }, []);

  // 메뉴를 옮겼다 돌아오면 지금 화면을 그대로 둔 채 뒤에서 다시 받는다(pageActivity.tsx) — 실패하면 이전 값 유지.
  useResumeRefresh(() => {
    api
      .listTradesStore()
      .then((v) => {
        setAllTrades(v);
        setError(null);
      })
      .catch(() => {});
    api.listDividends().then(setAllDividends).catch(() => {});
    api.listAccountLabels().then(setAccountLabels).catch(() => {});
    api
      .listAccountTaxTypes()
      .then((v) => {
        setTaxTypes(v);
        setTaxTypesLoaded(true);
      })
      .catch(() => {});
    api
      .listCurrentHoldings()
      .then((v) => {
        setHoldings(v);
        setHoldingsLoaded(true);
      })
      .catch(() => {});
    plannerState.reload();
  }, RESUME_REFRESH_MS);

  // 달러 거래/배당이 걸쳐 있는 달들의 평균 환율을 한 번에 조회한다(Dividends.tsx와
  // 동일한 effect 패턴) — 백엔드가 달마다 강하게 캐싱해서 반복 호출이 비싸지 않다.
  useEffect(() => {
    let cancelled = false;
    const months = [
      ...new Set([
        ...allTrades.filter((t) => t.currency === 'USD').map((t) => t.executedAt.slice(0, 7)),
        ...allDividends.filter((d) => d.currency === 'USD').map((d) => d.paidDate.slice(0, 7)),
      ]),
    ];
    if (months.length === 0) {
      setMonthlyAvgFxRates({});
      return;
    }
    api
      .getMonthlyAvgUsdKrwRates(months)
      .then((rates) => {
        if (!cancelled) setMonthlyAvgFxRates(rates);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [allTrades, allDividends]);

  const monthlyRateFor = useCallback(
    (month: string): number | null => monthlyRateOr(monthlyAvgFxRates, month, effectiveFxRate),
    [monthlyAvgFxRates, effectiveFxRate]
  );

  return {
    allTrades,
    loading,
    error,
    effectiveFxRate,
    fxSettled,
    monthlyRateFor,
    allDividends,
    accountLabels,
    taxTypes,
    holdings,
    taxTypesLoaded,
    holdingsLoaded,
    plannerState,
  };
}
