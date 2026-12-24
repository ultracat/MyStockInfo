import type { Transport } from '@frontend/api';
import { pickLiveRate } from '@frontend/fx';

// "마지막 조회 환율" — 실시간 달러 환율을 받을 때마다 그 값과 받은 시각을 데이터 폴더의 `lastLiveRate.json`에 남긴다. 보유는 마지막 조회 값으로
// 보이는데 환율이 없으면 달러 보유가 합계에서 통째로 빠지기 때문이다. 언제 쓸지(실시간 > 마지막 조회·PC 기준 중 새로운 쪽)는
// sheets/fallbackProvider.ts가 정하고, 화면은 늘 "마지막 조회"라고 시각과 함께 표시한다.
//  - 실시간 환율 응답만 남긴다. 설정의 수동 환율·시트의 PC 환율·월평균 환율은 다른 경로라 섞이지 않는다.
//  - 계좌와 무관한 공개 값이라 증권사 키를 바꾸거나 지워도 그대로 둔다. "이 기기 데이터 초기화"는 폴더째 지운다.
// 노트: mobile/notes/모바일-골격.md "마지막 조회 값 보관"

export const LAST_LIVE_RATE_FILE = 'lastLiveRate.json';
const RATE_PATH = '/market-info/exchange-rate/usd-krw';

export interface LastLiveRateFile {
  rate: number;
  /** 받은 시각(ISO). */
  fetchedAt: string;
}

export interface LastLiveRate {
  record(rate: number, fetchedAt: string): void;
  /** 남긴 값 — 없거나 모양이 틀리면 null. */
  read(): LastLiveRateFile | null;
}

export function createLastLiveRate(store: { read(): LastLiveRateFile | null; write(value: LastLiveRateFile): void }): LastLiveRate {
  return {
    record: (rate, fetchedAt) => store.write({ rate, fetchedAt }),
    read() {
      const v = store.read();
      if (!v || typeof v.rate !== 'number' || !Number.isFinite(v.rate) || v.rate <= 0) return null;
      if (typeof v.fetchedAt !== 'string' || Number.isNaN(Date.parse(v.fetchedAt))) return null;
      return { rate: v.rate, fetchedAt: v.fetchedAt };
    },
  };
}

/** 전송을 감싸 지나가는 실시간 환율 응답을 남긴다(응답은 그대로). 저장 오류는 삼킨다 — 조회 자체는 성공이다. */
export function withLastLiveRate(inner: Transport, rate: LastLiveRate, now: () => number = Date.now): Transport {
  return async (method, path, body) => {
    const res = await inner(method, path, body);
    if (method !== 'GET' || path.split('?', 1)[0] !== RATE_PATH || res.status !== 200) return res;
    try {
      const value = res.json ? pickLiveRate(res.json as Parameters<typeof pickLiveRate>[0]) : null;
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) rate.record(value, new Date(now()).toISOString());
    } catch (err) {
      console.error('[lastLive] 마지막 조회 환율을 남기지 못했습니다:', err instanceof Error ? err.name : typeof err);
    }
    return res;
  };
}
