import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@frontend/api';
import { useOnReconnected } from '@frontend/brokerSession';
import { sortWatchRows, type WatchSortKey } from '@frontend/calc/watchlist';
import { RESUME_REFRESH_MS, usePageActive, useResumeRefresh } from '@frontend/pageActivity';
import type { CredentialStatus, WatchlistQuotes } from '@frontend/types';
import { PullIndicator } from '../components/PullIndicator';
import { readSheetWatchlist } from '../sheets/sheetImport';
import { useSheetApplied } from '../useSheetApplied';
import type { MobileTab } from '../view/shell';
import { carryQuotes, markStale, mergeQuotes, watchBasisText, watchCard, watchEmptyText, watchNotice, watchPriceNote, type WatchRow } from '../view/watchlist';

// 모바일 관심종목 — 보기 전용. 목록·목표가는 PC가 내보낸 것, 현재가·등락률은 이 휴대폰의 키로(코어 `/watchlist?quotes=1` — 토스가 안 되면 국내는 한국투자증권으로).
// 토스는 계정에 토큰이 하나라 여기서 주기적으로 부르지 않는다: 열 때·다시 볼 때(30초 간격)·새로고침 때만, 끊겼으면 배너로 다시 연결한다.
// 목록을 먼저 그리고 가격은 뒤에 채운다. 다시 받지 못한 종목은 받아 둔 시세를 시각과 함께 둔다(view/watchlist.ts mergeQuotes).

const SORTS: { key: WatchSortKey; label: string; asc: boolean }[] = [
  { key: 'added', label: '등록순', asc: true },
  { key: 'change', label: '등락률', asc: false },
  { key: 'target', label: '목표가 가까운 순', asc: true },
];

export function Watchlist({ goTo }: { goTo: (tab: MobileTab) => void }) {
  const [entries, setEntries] = useState<WatchRow[] | null>(null);
  const [source, setSource] = useState(readSheetWatchlist);
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [tossError, setTossError] = useState<WatchlistQuotes['tossError']>(null);
  const [priced, setPriced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<WatchSortKey>('added');
  // 겹쳐 부르면 마지막 것만 반영한다(새 목록을 받은 뒤 늦게 온 옛 목록이 덮지 않게).
  const run = useRef(0);

  /** `relist`: 목록이 바뀌었을 수 있다 — 저장된 목록부터 다시 그린다. */
  const load = useCallback(async (relist: boolean) => {
    const id = ++run.current;
    const current = () => id === run.current;
    setBusy(true);
    try {
      if (relist) {
        const list = await api.listWatchlistEntries();
        if (!current()) return;
        setSource(readSheetWatchlist());
        setEntries((shown) => carryQuotes(list, shown ?? []));
        setPriced(false);
      }
      const [quotes, keys] = await Promise.all([api.listWatchlistQuotes(), api.getCredentialStatus().catch(() => null)]);
      if (!current()) return;
      const at = new Date().toISOString();
      setEntries((shown) => mergeQuotes(quotes.entries, shown ?? [], at));
      setTossError(quotes.tossError);
      setStatus(keys);
      setPriced(true);
      setError(null);
    } catch (err) {
      if (!current()) return;
      setEntries((shown) => shown && markStale(shown));
      setError((err as Error).message);
    } finally {
      if (current()) setBusy(false);
    }
  }, []);
  useEffect(() => void load(true), [load]);
  useResumeRefresh(({ dataChanged }) => load(dataChanged), RESUME_REFRESH_MS);
  useSheetApplied(() => void load(true));
  // 토스를 다시 연결하면 보이는 화면은 그 자리에서 다시 받는다. 숨은 화면은 다음에 보일 때 useResumeRefresh가 받는다.
  const active = usePageActive();
  useOnReconnected(() => {
    if (active) void load(false);
  });

  const targets = useMemo(() => new Map((source?.targets ?? []).map((t) => [t.symbol, t])), [source]);
  const rows = useMemo(() => {
    const sort = SORTS.find((s) => s.key === sortKey)!;
    return sortWatchRows(entries ?? [], sort.key, sort.asc, (s) => targets.get(s));
  }, [entries, sortKey, targets]);
  const refresh = useCallback(() => load(false), [load]);

  const notice = watchNotice(source);
  const basis = watchBasisText(source);
  const priceNote = priced ? watchPriceNote(rows, status, tossError) : null;

  return (
    <section className="m-page">
      <div className="m-page-head m-sticky">
        <h1 className="m-page-title">관심종목</h1>
        {rows.length > 0 && (
          <button type="button" className="ghost" onClick={() => void refresh()} disabled={busy}>
            {busy ? '새로고침 중…' : '새로고침'}
          </button>
        )}
      </div>
      <PullIndicator onRefresh={refresh} busy={busy} />

      {notice && <p className="notice">{notice}</p>}
      {error && (
        <p className="notice text-critical" role="alert">
          {error}
        </p>
      )}
      {entries === null && !error && <p className="text-muted">불러오는 중…</p>}
      {entries !== null && rows.length === 0 && !notice && (
        <div className="m-card m-empty">
          <p>{watchEmptyText(source)}</p>
          {!source?.exportedAt && (
            <button type="button" className="primary" onClick={() => goTo('settings')}>
              설정으로
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <>
          {priceNote && <p className="notice">{priceNote}</p>}
          <div className="m-sort m-sort-wrap" role="group" aria-label="정렬">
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
            {rows.map((e) => {
              const c = watchCard(e, targets.get(e.symbol));
              return (
                <li key={c.symbol} className="m-holding">
                  <div className="m-holding-line">
                    <span className="m-holding-title">{c.name}</span>
                    <span className="m-holding-value">{c.priceText}</span>
                  </div>
                  <div className="m-holding-line m-holding-sub">
                    <span className="text-muted">{c.subText}</span>
                    <span className={c.tone === 'good' ? 'text-good' : c.tone === 'critical' ? 'text-critical' : 'text-muted'}>{c.changeText ?? '-'}</span>
                  </div>
                  {c.targetText && (
                    <div className="m-line-extra text-muted">
                      {c.targetText}
                      {c.gapText && <> · <span className="m-nowrap">{c.reached ? <strong>{c.gapText}</strong> : c.gapText}</span></>}
                    </div>
                  )}
                  {c.staleText && <div className="m-line-extra text-muted">{c.staleText}</div>}
                </li>
              );
            })}
          </ul>
          {basis && <p className="m-note text-muted">{basis}</p>}
          <p className="m-note text-muted">등락률은 직전 거래일 종가 대비입니다. 추가·삭제와 목표가는 PC 앱에서 바꿉니다.</p>
        </>
      )}
    </section>
  );
}
