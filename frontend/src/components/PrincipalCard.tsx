import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { PortfolioOverview, TossAccountCashFlows } from '../types';
import { krw, localToday, usdFmt } from '../format';
import CollapseToggle from './CollapseToggle';
import { flowsFromMonthlyNet, xirr } from '../calc/xirr';
import Hint from './Hint';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../pageActivity';

// 보유 종목 화면(토스증권·NH투자증권) — 은행에서 넣고 뺀 돈(토스: 거래내역의 입금·출금, 백엔드 tossCashFlows.ts /
// NH: 입출금내역, nhCashFlows.ts)으로
// "실제 투자원금"을 잡고, 지금 계좌 자산(평가금액 + 예수금)과 비교한다. 매입금액 기준 손익과 달리 매도해서
// 확정된 손익·배당·이자·세금·수수료가 전부 반영된다. 타사에서 옮겨 온 주식(입고)은 금액이 없어 원금에
// 못 넣으므로, 입고가 있으면 수익이 그만큼 부풀 수 있다고 알린다.

const won = (v: number) => `${krw.format(Math.round(v))}원`;
const signedWon = (v: number) => `${v >= 0 ? '+' : ''}${won(v)}`;

export default function PrincipalCard({
  broker = 'toss',
  portfolio,
  accountSeqs,
  fxRate,
  refreshCount,
}: {
  broker?: 'toss' | 'nh' | 'kiwoom';
  portfolio: PortfolioOverview;
  /** 대상 계좌(토스 accountSeq / NH 계좌번호) — "전체 계좌"면 실전 계좌 전부. */
  accountSeqs: string[];
  fxRate: number | null;
  /** 화면의 "새로고침"을 누른 횟수 — 바뀌면 입출금도 캐시를 건너뛰고 다시 받는다. 자산만 새로 받으면 방금 넣은 돈이 수익으로 보인다. */
  refreshCount: number;
}) {
  const [flows, setFlows] = useState<TossAccountCashFlows[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(true);

  const lastLoad = useRef(0);
  const forcing = useRef(0); // 진행 중인 "새로고침" 요청 번호 — 그동안 돌아오기 갱신(캐시)이 그 결과를 밀어내지 않게
  const load = (forceRefresh: boolean) => {
    const id = ++lastLoad.current;
    if (forceRefresh) forcing.current = id;
    const opts = { forceRefresh };
    (broker === 'nh' ? api.getNhCashFlows(opts) : broker === 'kiwoom' ? api.getKiwoomCashFlows(opts) : api.getTossCashFlows(opts))
      .then((f) => {
        if (id !== lastLoad.current) return;
        setFlows(f);
        setError(null);
      })
      // 돌아올 때의 갱신이 실패하면 보이던 값을 둔다 — 직접 누른 새로고침과 첫 조회의 실패만 알린다.
      .catch((e) => id === lastLoad.current && (forceRefresh || !flows) && setError((e as Error).message))
      .finally(() => {
        if (forcing.current === id) forcing.current = 0;
      });
  };
  // 증권사가 바뀌면 이 카드를 새로 만든다(Dashboard.tsx의 key) — 처음 한 번은 캐시를 쓰고, 새로고침을 누른 뒤에만 건너뛴다.
  const seenRefresh = useRef(refreshCount);
  useEffect(() => {
    load(seenRefresh.current !== refreshCount);
    seenRefresh.current = refreshCount;
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      lastLoad.current++; // 늦게 온 응답을 버린다
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broker, refreshCount]);
  useResumeRefresh(() => {
    if (!forcing.current) load(false);
  }, RESUME_REFRESH_MS);

  const picked = (flows ?? []).filter((f) => accountSeqs.includes(f.accountSeq));
  const sum = (k: 'depositKrw' | 'withdrawalKrw' | 'depositUsd' | 'withdrawalUsd' | 'transferIn') =>
    picked.reduce((s, f) => s + f[k], 0);
  const principal = picked.some((f) => f.netPrincipalKrw === null)
    ? null
    : picked.reduce((s, f) => s + (f.netPrincipalKrw ?? 0), 0);

  const usdAssets = (portfolio.totalMarketValueUsd ?? 0) + (portfolio.cashBalanceUsd ?? 0);
  const assets =
    usdAssets !== 0 && !fxRate
      ? null
      : portfolio.totalMarketValueKrw + (portfolio.cashBalanceKrw ?? 0) + usdAssets * (fxRate ?? 0);
  const cashKnown = portfolio.cashBalanceKrw !== null;
  const gain = assets !== null && principal !== null ? assets - principal : null;
  const rate = gain !== null && principal && principal > 0 ? (gain / principal) * 100 : null;
  const firstDate = picked.map((f) => f.firstDate).filter(Boolean).sort()[0] ?? null;
  // 연환산 수익률(XIRR) — 입출금 시점까지 반영한다(위 수익률은 시점 무시). 입고 주식이 있으면 원금이 빠져 부풀 수 있는 건 같다.
  // 이분법(최대 200회 × 흐름 수)이라 렌더마다 다시 돌지 않게 입력이 바뀔 때만
  const annualized = useMemo(
    () =>
      assets !== null && principal !== null && picked.every((f) => f.byMonth)
        ? xirr(flowsFromMonthlyNet(picked.flatMap((f) => f.byMonth ?? []), assets, localToday()))
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assets, principal, flows, accountSeqs.join(',')]
  );
  const transferIn = sum('transferIn');

  const years = new Map<string, { dk: number; wk: number; du: number; wu: number }>();
  for (const f of picked)
    for (const y of f.byYear) {
      const r = years.get(y.year) ?? { dk: 0, wk: 0, du: 0, wu: 0 };
      years.set(y.year, { dk: r.dk + y.depositKrw, wk: r.wk + y.withdrawalKrw, du: r.du + y.depositUsd, wu: r.wu + y.withdrawalUsd });
    }
  const hasUsdFlows = sum('depositUsd') + sum('withdrawalUsd') > 0;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h3 style={{ margin: 0 }}>입금 기준 투자원금과 수익</h3>
        <CollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
      </div>
      {error ? (
        <p className="text-critical">{error}</p>
      ) : !flows ? (
        <p style={{ color: 'var(--text-muted)' }}>거래내역을 불러오는 중...</p>
      ) : picked.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>이 계좌의 입출금 내역이 없습니다.</p>
      ) : (
        <>
          <div className="summary-row" style={{ marginTop: 12 }}>
            <div className="stat-tile">
              <div className="label">순입금 (입금 − 출금)</div>
              <div className="value">{principal === null ? '환율 없음' : won(principal)}</div>
              {firstDate && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{firstDate}부터</div>}
            </div>
            <div className="stat-tile">
              <div className="label">지금 계좌 자산 (평가금액 + 예수금)</div>
              <div className="value">{assets === null ? '환율 미적용' : won(assets)}</div>
              {!cashKnown && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>예수금을 못 받아 평가금액만</div>}
            </div>
            <div className="stat-tile">
              <div className="label">입금 기준 수익 · 수익률</div>
              <div className={`value ${gain === null ? '' : gain >= 0 ? 'text-good' : 'text-critical'}`}>
                {gain === null ? '-' : signedWon(gain)}
              </div>
              {rate !== null && <div style={{ fontSize: 12 }}>{`${rate >= 0 ? '+' : ''}${rate.toFixed(2)}%`}</div>}
            </div>
            <div className="stat-tile">
              <div className="label">연환산 수익률 (XIRR)</div>
              <div className={`value ${annualized === null ? '' : annualized >= 0 ? 'text-good' : 'text-critical'}`}>
                {annualized === null ? '-' : `${annualized >= 0 ? '+' : ''}${(annualized * 100).toFixed(2)}%`}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>넣고 뺀 시점을 반영한 연 수익률</div>
            </div>
          </div>
          <Hint>
            은행에서 넣고 뺀 돈만 원금으로 봅니다 — 매도로 확정된 손익, 배당·이자, 세금·수수료가 모두 수익에
            들어갑니다(위 매입금액 기준 손익과 다른 이유). 달러 입출금은 그때 환율, 지금 자산의 달러는 현재 환율로
            환산합니다.
            {transferIn > 0 && (
              <>
                {' '}
                <strong>
                  다른 증권사에서 옮겨 온 주식(입고) {transferIn}건은 금액이 없어 원금에 들어가지 않아, 그만큼 수익이
                  크게 보일 수 있습니다.
                </strong>
              </>
            )}
          </Hint>
          {!collapsed && (
            <div className="table-scroll" style={{ marginTop: 12 }}>
              <table className="num2">
                <thead>
                  <tr>
                    <th>연도</th>
                    <th>입금</th>
                    <th>출금</th>
                    <th>순입금</th>
                    {hasUsdFlows && <th>달러 입금 / 출금</th>}
                  </tr>
                </thead>
                <tbody>
                  {[...years.entries()].map(([y, r]) => (
                    <tr key={y}>
                      <td>{y}년</td>
                      <td>{won(r.dk)}</td>
                      <td>{won(r.wk)}</td>
                      <td>{signedWon(r.dk - r.wk)}</td>
                      {hasUsdFlows && (
                        <td>
                          {usdFmt.format(r.du)} / {usdFmt.format(r.wu)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
