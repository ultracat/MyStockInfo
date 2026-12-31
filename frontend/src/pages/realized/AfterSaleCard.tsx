import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { BROKER_LABELS } from '../../brokers';
import { afterSale, saleGroups } from '../../calc/afterSale';
import CollapseToggle from '../../components/CollapseToggle';
import Hint from '../../components/Hint';
import { RESUME_REFRESH_MS, useResumeRefresh } from '../../pageActivity';
import type { BrokerId, StoredTrade } from '../../types';
import { keepsPrevious, loadAfterSaleData, type AfterSaleData } from './afterSaleData';
import { AfterSaleView } from './AfterSaleView';

type Loaded = { key: string; at: number } & ({ data: AfterSaleData; error: null } | { data: null; error: string });

/**
 * 판 뒤 주가 — 그해 판 종목의 판 평균가와 지금 주가(계산 calc/afterSale.ts, 받기 afterSaleData.ts). 처음엔 접혀 있고 펼칠 때만 시세를 받는다.
 */
export function AfterSaleCard({
  year,
  broker,
  trades,
  usdRate,
  fxSettled,
}: {
  year: number;
  broker: 'ALL' | BrokerId;
  trades: StoredTrade[];
  usdRate: number | null;
  fxSettled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const forced = useRef(0);

  const groups = useMemo(() => (open ? saleGroups(trades, year, broker) : []), [open, trades, year, broker]);
  // 매매내역을 다시 읽어 배열만 바뀐 때는 시세를 다시 받지 않는다
  const key = JSON.stringify([attempt, groups.map((g) => [g.key, g.firstDate])]);
  const latestGroups = useRef(groups);
  useEffect(() => {
    latestGroups.current = groups;
  });

  // 받는 중인 것 가운데 마지막만 — 접거나 연도를 바꾸면 앞의 것은 더 묻지 않고 버린다
  const runId = useRef(0);
  const cancel = useCallback(() => void runId.current++, []);
  const run = useCallback((runKey: string, opts: { force?: boolean; quiet?: boolean }) => {
    const id = ++runId.current;
    const isCurrent = () => id === runId.current;
    return loadAfterSaleData(latestGroups.current, api, { isCurrent, onProgress: (done, total) => !opts.quiet && setProgress({ done, total }), force: opts.force }).then(
      (data) => {
        if (!data || !isCurrent()) return;
        setLoaded((prev) => (opts.quiet && prev?.key === runKey && prev.data && keepsPrevious(prev.data, data) ? prev : { key: runKey, at: Date.now(), data, error: null }));
      },
      (e: unknown) => {
        if (isCurrent() && !opts.quiet) setLoaded({ key: runKey, at: Date.now(), data: null, error: (e as Error).message });
      }
    );
  }, []);

  useEffect(() => {
    if (!open || latestGroups.current.length === 0) return;
    const force = forced.current !== attempt;
    forced.current = attempt;
    setProgress(null);
    void run(key, { force });
    return cancel;
  }, [open, key, attempt, run, cancel]);

  const current = loaded?.key === key ? loaded : null;
  // 펼쳐 둔 채 다른 화면에 다녀오면 — 저장해 둔 시간(5분)이 지난 시세만 다시 받는다. 처음 받는 중이면 그대로 둔다.
  useResumeRefresh(() => {
    if (open && current && latestGroups.current.length > 0) return run(key, { quiet: true });
  }, RESUME_REFRESH_MS);

  const data = current?.data ?? null;
  const at = current?.at ?? 0;
  const result = useMemo(() => (data ? afterSale(groups, data.quotes, data.candles, usdRate, at, data.incomplete) : null), [data, groups, usdRate, at]);
  const noKey = data !== null && data.hasToss === false && data.hasKis === false;

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: open ? 8 : 0 }}>
        <h3 style={{ margin: 0 }}>판 뒤 주가 ({year}년)</h3>
        <CollapseToggle collapsed={!open} onClick={() => setOpen((v) => !v)} />
      </div>
      {open && (
        <>
          <Hint>
            {year}년에 {broker === 'ALL' ? '모든 증권사' : BROKER_LABELS[broker]}에서 판 종목의 판 가격과 지금 주가를 비교합니다. 연도와 증권사는 위 해외 양도소득 카드에서 고릅니다. 차이는 <strong>(지금
            주가 − 판 평균가) × 판 수량</strong>입니다. 판 뒤에 받지 못한 배당, 수수료와 세금, 판 돈을 다시 투자한 결과는 넣지 않습니다. 다시 산 종목도 판 수량만 봅니다. 가격은
            실제 거래 가격이라 액면분할이나 병합이 있으면 비교할 수 없습니다. 토스증권 일봉에서 하루 사이 가격이 크게 뛴 종목은 <strong>액면분할이 있었는지 확인</strong>으로
            표시하고 차이를 내지 않습니다. 작은 비율의 분할이나 무상증자는 놓칠 수 있습니다.
          </Hint>
          {groups.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>{year}년에 판 종목이 매매내역에 없습니다.</p>
          ) : !current ? (
            <p style={{ color: 'var(--text-muted)' }} role="status">
              {progress ? `액면분할이 있었는지 확인하는 중… (${progress.done}/${progress.total}종목)` : '지금 주가를 받는 중…'}
            </p>
          ) : (
            <>
              {current.error !== null && <p className="text-critical">지금 주가를 받지 못했습니다: {current.error}</p>}
              {noKey && (
                <div className="notice">
                  <strong>토스증권이나 한국투자증권 API 키가 필요합니다.</strong> 지금 주가를 두 증권사에서 받습니다. 설정에서 키를 하나라도 등록한 뒤 다시 받아 주세요.
                </div>
              )}
              {data?.tossError && (
                <div className="notice">
                  <strong>토스증권에서 시세를 받지 못했습니다.</strong> {data.tossError.error}
                  {data.hasKis && ' 한국투자증권에서 받은 종목은 비교합니다.'} 액면분할을 새로 확인하지 못한 종목은 따로 표시합니다.
                </div>
              )}
              {data?.kisError && (
                <div className="notice">
                  <strong>한국투자증권 시세 조회가 중간에 멈췄습니다.</strong> {data.kisError.error}
                </div>
              )}
              {result && !noKey && <AfterSaleView result={result} usdRate={usdRate} fxSettled={fxSettled} at={at} fetchedAt={data?.fetchedAt ?? null} />}
              <button type="button" className="ghost-button" onClick={() => setAttempt((n) => n + 1)}>
                시세 다시 받기
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
