import { useMemo, useSyncExternalStore } from 'react';
import { api } from './api';
import type { EtfComponents, EtfState } from './domesticEtf';
import { localToday } from './format';
import { createFreshStore, expireOnCredentialChange, type FreshEntry } from './freshStore';

// 국내 ETF의 구성 종목(한국투자증권, 상위 30, 종류는 domesticEtf.ts) — 대시보드 "ETF 포함 실질 보유 비중"을 펼쳤을 때만 받는다(ETF마다 API 호출).
// 받은 것은 이 실행 동안 여기 남겨, 분석 화면의 포트폴리오 점검이 **새로 부르지 않고** 쓴다.
export interface EtfReply {
  etfs: EtfComponents;
  /** 받지 못한 종목 — "구성 종목이 없음(주식)"과 다르다. */
  failed: string[];
}
export async function fetchEtfComponents(symbols: string[]): Promise<EtfReply> {
  // 백엔드가 한 번에 60종목까지만 받으므로 나눠 부른다(넘으면 뒤쪽 ETF가 말없이 빠졌다)
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 60) chunks.push(symbols.slice(i, i + 60));
  const replies = await Promise.all(chunks.map((c) => api.getEtfLookThrough(c)));
  return { etfs: Object.assign({}, ...replies.map((r) => r.etfs)), failed: replies.flatMap((r) => r.failed) };
}

/** 백엔드가 6시간 캐시한다 — 그보다 자주 물을 까닭이 없다(날짜가 바뀌면 다시). */
export const etfStore = createFreshStore<EtfReply>({
  fetch: (key) => fetchEtfComponents(key.split(',')),
  maxAgeMs: 6 * 3600_000,
  incomplete: (r) => r.failed.length > 0,
});
expireOnCredentialChange(etfStore);

/** 이 종목들을 **모두** 물어본 가장 최근 결과로 — 목록이 다르면(물어보지 않은 종목은 ETF인지 모른다) not-loaded. */
export function etfStateFor(symbols: string[], entries: Array<[string, FreshEntry<EtfReply>]>, isToday: (e: FreshEntry<EtfReply>) => boolean): EtfState {
  const covering = entries.filter(([key]) => {
    const asked = new Set(key.split(','));
    return symbols.every((s) => asked.has(s));
  });
  const good = covering.filter(([, e]) => e.value && isToday(e)).pop()?.[1].value;
  if (good) return { kind: 'loaded', etfs: good.etfs, failed: good.failed.filter((s) => symbols.includes(s)) };
  return covering.some(([, e]) => e.error) ? { kind: 'failed' } : { kind: 'not-loaded' };
}

/** 이미 받아 둔 구성 종목 — 새로 부르지 않는다. */
export function useEtfState(symbols: string[]): EtfState {
  const version = useSyncExternalStore(etfStore.subscribe, etfStore.version, etfStore.version);
  const key = symbols.join(',');
  const today = localToday();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => etfStateFor(symbols, etfStore.entries(), etfStore.isToday), [version, key, today]);
}
