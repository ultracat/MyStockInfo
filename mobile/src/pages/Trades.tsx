import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@frontend/api';
import { BROKER_LABELS } from '@frontend/brokers';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import type { AccountLabel, BrokerId } from '@frontend/types';
import { readPcTrades } from '../sheets/pcTrades';
import { useSheetApplied } from '../useSheetApplied';
import type { MobileTab } from '../view/shell';
import {
  droppedTradesText,
  filterTrades,
  limitMonths,
  monthTitle,
  monthTotalLines,
  NO_TRADE_FILTER,
  tradeAccounts,
  tradeBrokers,
  tradeCard,
  tradeMonths,
  TRADES_NOTE_TEXT,
  TRADES_REIMPORT_TEXT,
  tradesBasisText,
  type TradeFilter,
} from '../view/trades';

// 모바일 매매내역 — 보기 전용. PC가 내보낸 매매(sheets/pcTrades.ts)를 최근 것부터 달로 묶는다. 증권사는 부르지 않는다. 계산은 view/trades.ts.
// 몇천 건도 끊기지 않게 PAGE건씩 그리고, 목록 끝이 가까워지면 더 그린다(버튼으로도 된다). 거르기를 바꾸면 처음 PAGE건부터.

const PAGE = 60;
const SIDES: { side: TradeFilter['side']; label: string }[] = [
  { side: null, label: '전체' },
  { side: 'BUY', label: '매수' },
  { side: 'SELL', label: '매도' },
];

export function Trades({ goTo }: { goTo: (tab: MobileTab) => void }) {
  const [data, setData] = useState(readPcTrades);
  const [labels, setLabels] = useState<AccountLabel[]>([]);
  const load = useCallback(() => {
    setData(readPcTrades());
    // 별칭을 못 읽으면 증권사 이름만 보인다.
    api.listAccountLabels().then(setLabels).catch(() => {});
  }, []);
  useEffect(load, [load]);
  useResumeRefresh(load, RESUME_REFRESH_MS);
  useSheetApplied(load);

  const [filter, setFilter] = useState<TradeFilter>(NO_TRADE_FILTER);
  const [limit, setLimit] = useState(PAGE);
  const change = (patch: Partial<TradeFilter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setLimit(PAGE);
  };

  const brokers = useMemo(() => tradeBrokers(data.trades), [data]);
  const accounts = useMemo(() => (filter.broker ? tradeAccounts(data.trades, filter.broker, labels) : []), [data, filter.broker, labels]);
  // 다시 가져온 뒤 고른 증권사·계좌가 없어졌으면 전체로 본다.
  const active = useMemo<TradeFilter>(() => {
    const broker = filter.broker && brokers.includes(filter.broker) ? filter.broker : null;
    return { ...filter, broker, accountId: broker && accounts.some((a) => a.id === filter.accountId) ? filter.accountId : null };
  }, [filter, brokers, accounts]);
  const filtered = useMemo(() => filterTrades(data.trades, active), [data, active]);
  const months = useMemo(() => tradeMonths(filtered), [filtered]);
  const shown = useMemo(() => limitMonths(months, limit), [months, limit]);
  const more = filtered.length - limit;

  const dropped = droppedTradesText(data.dropped);

  return (
    <section className="m-page">
      <div className="m-page-head m-sticky">
        <h1 className="m-page-title">매매내역</h1>
        {filtered.length > 0 && <span className="m-note text-muted">{filtered.length}건</span>}
      </div>

      {data.exportedAt === null && (
        <div className="m-card m-empty">
          <p>{TRADES_REIMPORT_TEXT}</p>
          <button type="button" className="primary" onClick={() => goTo('settings')}>
            설정으로
          </button>
        </div>
      )}

      {data.trades.length === 0 ? (
        data.exportedAt !== null && (
          <>
            <p className="text-muted">PC 앱에서 받은 매매내역이 없습니다.</p>
            {dropped && <p className="notice">{dropped}</p>}
            <p className="m-note text-muted">{tradesBasisText(data.exportedAt)}</p>
          </>
        )
      ) : (
        <>
          {data.exportedAt !== null && <p className="m-note text-muted">{tradesBasisText(data.exportedAt)}</p>}
          <p className="m-note text-muted">{TRADES_NOTE_TEXT}</p>
          {dropped && <p className="notice">{dropped}</p>}
          <div className="m-selects">
            {brokers.length > 1 && (
              <label className="m-field">
                증권사
                <select value={active.broker ?? ''} onChange={(e) => change({ broker: (e.target.value || null) as BrokerId | null, accountId: null })}>
                  <option value="">전체</option>
                  {brokers.map((b) => (
                    <option key={b} value={b}>
                      {BROKER_LABELS[b]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {accounts.length > 1 && (
              <label className="m-field">
                계좌
                <select value={active.accountId ?? ''} onChange={(e) => change({ accountId: e.target.value || null })}>
                  <option value="">전체 계좌</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.text}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="m-field">
              종목 검색
              <input
                type="search"
                enterKeyHint="search"
                placeholder="종목명 또는 코드"
                value={filter.query}
                onChange={(e) => change({ query: e.target.value })}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            </label>
          </div>
          <div className="m-sort" role="group" aria-label="매수·매도">
            {SIDES.map((s) => (
              <button
                key={s.label}
                type="button"
                className={`m-chip${s.side === filter.side ? ' active' : ''}`}
                aria-pressed={s.side === filter.side}
                onClick={() => change({ side: s.side })}
              >
                {s.label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <p className="text-muted">조건에 맞는 매매가 없습니다.</p>
          ) : (
            <ul className="m-list">
              {shown.map((m) => (
                <li key={m.month}>
                  <div className="m-group-head">
                    <span>{monthTitle(m.month)}</span>
                    <span className="m-group-totals">
                      {monthTotalLines(m).map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                    </span>
                  </div>
                  <ul className="m-list-inner">
                    {m.trades.map((t) => {
                      const c = tradeCard(t, labels);
                      return (
                        <li key={`${t.broker}|${t.accountId}|${t.id}`} className="m-holding">
                          <div className="m-holding-line">
                            <span className="m-holding-title">{c.name}</span>
                            <span className="m-holding-value">
                              <span className={`m-side m-side-${t.side === 'BUY' ? 'buy' : 'sell'}`}>{c.sideText}</span> {c.amountText}
                            </span>
                          </div>
                          <div className="m-holding-line m-holding-sub text-muted">
                            <span>{c.detailText}</span>
                            <span>{c.priceText}</span>
                          </div>
                          <div className="m-line-extra text-muted">{c.accountText}</div>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {more > 0 && <MoreButton key={limit} remaining={more} onMore={() => setLimit((n) => n + PAGE)} />}
        </>
      )}
    </section>
  );
}

/** 목록 끝 — 화면 가까이 오면 저절로 더 그린다. `key={limit}`로 그릴 때마다 새로 달아, 아직 보이는 채면 한 번 더 부른다. */
function MoreButton({ remaining, onMore }: { remaining: number; onMore: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const latest = useRef(onMore);
  latest.current = onMore;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && latest.current(), {
      root: el.closest('.m-content'),
      rootMargin: '600px 0px',
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <button ref={ref} type="button" className="m-more" onClick={onMore}>
      더 보기 ({remaining}건 남음)
    </button>
  );
}
