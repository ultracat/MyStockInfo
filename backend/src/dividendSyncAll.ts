// 배당 동기화 한 번(키가 있는 증권사 전부) — 배당금 화면(`POST /api/dividends/sync`)과 배당 입금 알림의 백그라운드 동기화(alerts.ts)가 같이 쓴다.
// 증권사별로 따로 돌아 한쪽이 실패해도 나머지는 반영된다. 동기화 전후 기록을 비교해 **새로 생긴 배당 기록**을 돌려준다(알림용) —
// 같은 내용의 기록은 id를 이어받으므로(replaceSyncedDividends) id가 처음 보이는 것만 새 기록이다.
import { isTossConfigured, isKisConfigured, isNhConfigured, isKiwoomConfigured, isLsConfigured, isDbConfigured } from '@ultracat/korea-broker-api';
import { syncTossDividends } from './dividendSync/toss';
import { syncKisDividends } from './dividendSync/kis';
import { syncNhDividends } from './dividendSync/nh';
import { syncKiwoomDividends } from './dividendSync/kiwoom';
import { syncLsDividends } from './dividendSync/ls';
import { syncDbDividends } from './dividendSync/db';
import type { DividendSyncResult } from './dividendSyncTypes';
import type { BrokerId } from './brokerIds';
import { notifyIfTokenRevoked } from './core/errors';
import { userErrorMessage } from './userErrorMessage';
import { allKeysGeneration } from './keyGeneration';
import { listDividends, type DividendRecord } from './db/dividends';
import { redactText } from '@ultracat/korea-broker-api/util';

export interface DividendSyncAllResult {
  results: DividendSyncResult[];
  errors: Array<{ broker: BrokerId; error: string }>;
  /** 이번 동기화로 새로 생긴 기록(알림용). */
  added: DividendRecord[];
}

let running: { generation: number; promise: Promise<DividendSyncAllResult> } | null = null;
const listeners = new Set<(added: DividendRecord[]) => void>();

/** 새 배당 기록이 생길 때마다 불린다(alerts.ts가 알림을 띄운다). 해제 함수를 돌려준다. */
export function onDividendsAdded(fn: (added: DividendRecord[]) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 동시에 두 번 돌지 않게 진행 중인 것을 공유한다(화면 진입 동기화와 백그라운드 동기화가 겹칠 수 있다). 그사이 키가 바뀌었으면 얹히지 않고 새로 돈다. */
export function syncAllDividends(): Promise<DividendSyncAllResult> {
  const generation = allKeysGeneration();
  if (running?.generation === generation) return running.promise;
  const promise = (async () => {
    // "새 배당" = 동기화 전에 없던 (증권사·계좌·종목·지급일·통화). id로 비교하면 세금 정정·계좌 세금 유형 변경처럼 내용만 바뀐 기록도
    // 새 id를 받아 "입금"으로 알려졌다(2026-11-17 점검). 동기화한 증권사의 기록만 본다(그사이 직접 입력한 다른 증권사 기록 제외).
    const contentKey = (d: DividendRecord) => `${d.broker}|${d.accountId ?? ''}|${d.symbol}|${d.paidDate}|${d.currency}`;
    const before = new Set(listDividends().map(contentKey));
    const jobs: Array<{ broker: BrokerId; run: () => Promise<DividendSyncResult> }> = [];
    if (isTossConfigured()) jobs.push({ broker: 'toss', run: syncTossDividends });
    if (isKisConfigured()) jobs.push({ broker: 'kis', run: syncKisDividends });
    if (isNhConfigured()) jobs.push({ broker: 'nh', run: syncNhDividends });
    if (isKiwoomConfigured()) jobs.push({ broker: 'kiwoom', run: syncKiwoomDividends });
    if (isLsConfigured()) jobs.push({ broker: 'ls', run: syncLsDividends });
    if (isDbConfigured()) jobs.push({ broker: 'db', run: syncDbDividends });
    // "연결 끊김"은 그 증권사가 실패한 **순간** 알린다 — 전부 끝난 뒤 알리면 그사이 사용자가 다시 연결했을 때 뒤늦은 알림이 뜨고,
    // "이미 알림" 기록까지 다시 남아 다음 진짜 끊김이 조용해진다. 아래에서 오류가 문자열로 바뀌므로 여기서 해야 한다.
    const settled = await Promise.allSettled(
      jobs.map((j) =>
        j.run().catch((err: unknown) => {
          notifyIfTokenRevoked(err);
          throw err;
        })
      )
    );
    const results: DividendSyncResult[] = [];
    const errors: Array<{ broker: BrokerId; error: string }> = [];
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') results.push(s.value);
      else errors.push({ broker: jobs[i].broker, error: redactText(s.reason instanceof Error ? userErrorMessage(s.reason) : String(s.reason)) });
      // ↑ 화면에 그대로 나간다 — 증권사 오류 본문의 계좌번호 같은 긴 숫자열을 가린다(handleBrokerApiError와 같은 기준).
    });
    const synced = new Set(jobs.map((j) => j.broker));
    const added = listDividends().filter((d) => synced.has(d.broker) && !before.has(contentKey(d)));
    if (added.length) for (const fn of listeners) fn(added);
    return { results, errors, added };
  })().finally(() => {
    if (running?.promise === promise) running = null;
  });
  running = { generation, promise };
  return promise;
}
