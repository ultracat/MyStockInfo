import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../pageActivity';
import { BROKER_LABELS } from '../brokers';
import { accountLabelKey, TAX_TYPE_LABELS } from '../accountLabels';
import { holdingValue, monthlyAmountRows as monthlyAmountRowsOf, type MonthlyCloses } from '../calc/overview';
import {
  benchmarkTable,
  closesToReturns,
  costByYear,
  diversification,
  holdingRisk,
  monthlyReturns,
  riskSummary,
  type MonthlyReturn,
} from '../calc/analysis';
import { localToday } from '../format';
import { usePlanner } from '../usePlanner';
import type { AccountTaxType, AccountTaxTypeEntry, BrokerId, CheckLimits } from '../types';
import { useOverviewData } from './overview/useOverviewData';
import { errorWithoutStored } from './overview/overviewStore';
import { BenchmarkCard, CostCard, DiversificationCard, RiskCard } from './analysis/AnalysisCards';
import { PortfolioCheckCard } from './analysis/PortfolioCheckCard';
import { ReturnCards } from './analysis/ReturnCards';
import { SimulationCard } from './analysis/SimulationCard';
import SectionNav from '../components/SectionNav';

/**
 * 분석 — 벤치마크 대비 성과, 시간가중 수익률(다 판 종목 포함, calc/timeWeighted.ts), 수익 기여도(calc/contribution.ts), 위험 지표, 포트폴리오 점검(calc/portfolioCheck.ts), 분산 현황, 비용 분석, 은퇴·목표 시뮬레이션(calc/analysis.ts·simulation.ts).
 * 데이터는 대시보드와 같은 `useOverviewData`(모든 증권사·계좌 보유, 매매내역, 배당, 월별 종가, 국내 지수)를 쓰고, 미국 벤치마크(SPY·QQQ)
 * 월말 종가와 계좌 세금 유형만 따로 받는다.
 */
export default function Analysis() {
  const data = useOverviewData();
  const { holdings, trades, dividends, toKrw, dividendFxRateFor } = data;
  const { planner, error: plannerError, update } = usePlanner();
  // null이면 백엔드가 기본값으로 되돌린다(기본값은 backend db/planner.ts 한 곳에만 있다)
  const saveCheckLimits = (checkLimits: CheckLimits | null) => update({ checkLimits });
  const [usBench, setUsBench] = useState<Record<string, MonthlyReturn[]>>({});
  const [taxTypes, setTaxTypes] = useState<AccountTaxTypeEntry[]>([]);
  // 화면은 계속 떠 있으므로 돌아올 때와 새로고침 때도 받는다 — 설정에서 바꾼 세금 유형이 옛 값으로 남고, 한 번 실패한 지수가 돌아오지 않았다.
  const loadExtras = useCallback(() => {
    api
      .getMonthlyClosePrices(['SPY', 'QQQ'], 14)
      .then((r) =>
        setUsBench(Object.fromEntries(Object.entries(r).map(([k, list]) => [k, closesToReturns(list.map((c) => ({ month: c.month, close: c.closePrice })))])))
      )
      .catch(() => {});
    api.listAccountTaxTypes().then(setTaxTypes).catch(() => {});
  }, []);
  useEffect(loadExtras, [loadExtras]);
  useResumeRefresh(loadExtras, RESUME_REFRESH_MS);

  const amountRows = useMemo(() => monthlyAmountRowsOf(holdings, trades, data.monthlyClosePrices, toKrw, undefined, 13), [holdings, trades, data.monthlyClosePrices, toKrw]);
  const mine = useMemo(() => monthlyReturns(amountRows), [amountRows]);
  const benches = useMemo(() => {
    const out: Record<string, MonthlyReturn[]> = {};
    for (const k of ['KOSPI', 'KOSDAQ']) if (data.indexCloses[k]?.length) out[k] = closesToReturns(data.indexCloses[k]);
    for (const [k, v] of Object.entries(usBench)) if (v.length) out[k] = v;
    return out;
  }, [data.indexCloses, usBench]);
  const benchRows = useMemo(() => benchmarkTable(mine, benches, Number(localToday().slice(5, 7))), [mine, benches]);
  const risk = useMemo(() => riskSummary(mine, benches.KOSPI ?? []), [mine, benches]);

  // 평가 상위 6종목 — 종목별 변동성·상관계수
  const top = useMemo(() => {
    const by = new Map<string, { name: string; v: number }>();
    for (const h of holdings) {
      const v = toKrw(holdingValue(h), h.currency);
      if (v === null) continue;
      const cur = by.get(h.symbol) ?? { name: h.name, v: 0 };
      cur.v += v;
      by.set(h.symbol, cur);
    }
    return [...by.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 6).map(([symbol, x]) => ({ symbol, name: x.name }));
  }, [holdings, toKrw]);
  // 대시보드 저장소의 월별 종가는 "보유 + 매매내역이 있는" 종목만이라(매매내역이 없는 CSV 보유는 빠짐) 상위 종목 중 빠진 것만 따로 받는다
  // (12개월 + 기준 달 1개, 토스 일봉 — 백엔드 캐시). 예전엔 그런 종목의 변동성·상관계수가 전부 "-"였다.
  const [extraCloses, setExtraCloses] = useState<MonthlyCloses>({});
  const missingKey = top
    .map((t) => t.symbol)
    .filter((s) => !(data.monthlyClosePrices[s]?.length) && !extraCloses[s])
    .join(',');
  useEffect(() => {
    if (!missingKey || data.loadingClosePrices) return;
    let alive = true;
    api
      .getMonthlyClosePrices(missingKey.split(','), 13)
      .then((r) => alive && setExtraCloses((prev) => ({ ...prev, ...Object.fromEntries(missingKey.split(',').map((s) => [s, r[s] ?? []])) })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [missingKey, data.loadingClosePrices]);
  const closes = useMemo(() => ({ ...extraCloses, ...data.monthlyClosePrices }), [extraCloses, data.monthlyClosePrices]);
  const hRisk = useMemo(() => holdingRisk(top, closes), [top, closes]);

  const taxTypeOf = useMemo(() => {
    const m = new Map(taxTypes.map((t) => [accountLabelKey(t.broker, t.accountId), t.taxType]));
    return (broker: string, accountId: string) => TAX_TYPE_LABELS[(m.get(accountLabelKey(broker as BrokerId, accountId)) ?? 'GENERAL') as AccountTaxType];
  }, [taxTypes]);
  const div = useMemo(
    () => diversification(holdings, toKrw, (b) => BROKER_LABELS[b as BrokerId] ?? b, taxTypeOf),
    [holdings, toKrw, taxTypeOf]
  );
  const costs = useMemo(() => costByYear(trades, dividends, dividendFxRateFor), [trades, dividends, dividendFxRateFor]);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <h2 className="page-title" style={{ margin: 0 }}>분석</h2>
        <button type="button" className="ghost" onClick={() => { loadExtras(); void data.handleRefresh(); }} disabled={data.refreshing}>
          {data.refreshing ? '불러오는 중...' : '새로고침'}
        </button>
      </div>
      {data.error && <p className="text-critical" style={{ whiteSpace: 'pre-wrap' }}>{errorWithoutStored(data)}</p>}
      {data.unconvertedUsdHoldings && !data.storedView && <p className="text-critical">환율을 가져오지 못해 달러 보유가 평가금액에서 빠졌습니다.</p>}
      {/* 보유를 모르면(모두 실패) 오류와 새로고침만 — 0원으로 비중·시뮬레이션을 계산하지 않는다 */}
      {data.error && !data.lastLoadedAt ? null : data.loading ? (
        <div className="card">
          <p style={{ color: 'var(--text-muted)' }}>불러오는 중...</p>
        </div>
      ) : (
        <>
          {/* 카드가 많아 화면이 길다 — 실현손익·배당금처럼 맨 위에 바로가기(2026-12-01 사용자 요청) */}
          <SectionNav
            items={[
              { id: 'an-benchmark', label: '벤치마크 대비 성과' },
              { id: 'an-twr', label: '시간가중 수익률' },
              { id: 'an-contribution', label: '수익 기여도' },
              { id: 'an-risk', label: '위험 지표' },
              { id: 'an-check', label: '포트폴리오 점검' },
              { id: 'an-diversification', label: '분산 현황' },
              { id: 'an-cost', label: '비용 분석' },
              { id: 'an-simulation', label: '은퇴·목표 시뮬레이션' },
            ]}
          />
          {data.loadingClosePrices && <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>월별 종가를 받는 중입니다 — 성과·위험 지표가 곧 채워집니다.</p>}
          <div id="an-benchmark" className="section-anchor" />
          <BenchmarkCard rows={benchRows} benchKeys={Object.keys(benches)} />
          <ReturnCards
            holdings={holdings}
            holdingGaps={data.holdingGaps}
            trades={trades}
            dividends={dividends}
            accountLabels={data.accountLabels}
            toKrw={toKrw}
          />
          <div id="an-risk" className="section-anchor" />
          <RiskCard risk={risk} holdingRows={hRisk.rows} matrix={hRisk.matrix} />
          <div id="an-check" className="section-anchor" />
          <PortfolioCheckCard
            holdings={holdings}
            holdingGaps={data.holdingGaps}
            toKrw={toKrw}
            cash={data.cash}
            fxRate={data.effectiveFxRate}
            limits={planner?.checkLimits ?? null}
            plannerError={plannerError}
            onSave={saveCheckLimits}
          />
          <div id="an-diversification" className="section-anchor" />
          <DiversificationCard d={div} />
          <div id="an-cost" className="section-anchor" />
          <CostCard rows={costs} />
          <div id="an-simulation" className="section-anchor" />
          <SimulationCard currentKrw={div.totalKrw} planner={planner} onSave={update} />
        </>
      )}
    </div>
  );
}
