import { useSyncExternalStore } from 'react';
import { api } from './api';

// 국내 ETF의 구성 종목(한국투자증권, 상위 30) — 대시보드 "ETF 포함 실질 보유 비중"을 펼쳤을 때만 받는다(ETF마다 API 호출).
// 받은 것은 이 실행 동안 여기 남겨, 분석 화면의 포트폴리오 점검이 **새로 부르지 않고** 쓴다.
export type EtfComponents = Record<string, Array<{ symbol: string; name: string; weight: number }>>;

/** `asked` = 물어본 국내 종목 — 여기 없는 종목은 ETF인지 모른다. */
let loaded: { asked: string[]; etfs: EtfComponents } | null = null;
const listeners = new Set<() => void>();

/** ETF일 수 있는 국내 종목코드. */
export const domesticSymbols = (holdings: Array<{ symbol: string; currency: string | null }>): string[] =>
  [...new Set(holdings.filter((h) => h.currency === 'KRW' && /^[0-9A-Z]{6}$/.test(h.symbol)).map((h) => h.symbol))].sort();

export async function loadEtfComponents(symbols: string[]): Promise<EtfComponents> {
  // 백엔드가 한 번에 60종목까지만 받으므로 나눠 부른다(넘으면 뒤쪽 ETF가 말없이 빠졌다)
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 60) chunks.push(symbols.slice(i, i + 60));
  const etfs: EtfComponents = Object.assign({}, ...(await Promise.all(chunks.map((c) => api.getEtfLookThrough(c)))).map((r) => r.etfs));
  loaded = { asked: symbols, etfs };
  listeners.forEach((l) => l());
  return etfs;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** 이미 받아 둔 구성 종목 — 지금 국내 보유를 모두 물어본 적이 없으면 null. */
export function useLoadedEtfComponents(symbols: string[]): EtfComponents | null {
  const now = useSyncExternalStore(subscribe, () => loaded);
  return now && symbols.every((s) => now.asked.includes(s)) ? now.etfs : null;
}
