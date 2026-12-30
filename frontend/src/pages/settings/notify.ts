import { useMemo, useState } from 'react';

/** 카드 안 결과 문구 하나 — good(성공)·warn(참고·진행 중)·error(실패). */
export interface CardNoticeValue {
  kind: 'good' | 'warn' | 'error';
  text: string;
}

// 설정 화면의 결과 안내(성공 문구·오류 문구) — **누른 카드 안에** 보인다(components/CardNotice.tsx). 예전엔 화면 맨 위 한 곳에만 나와서,
// 아래쪽 카드(백업 등)에서는 아무 일도 없는 것처럼 보였다(2026-12-31).
export interface Notify {
  /** 이전 안내를 지운다(새 동작을 시작할 때). */
  clear(): void;
  ok(text: string): void;
  /** 진행 중·참고 문구. */
  info(text: string): void;
  fail(text: string): void;
}

/** 안내 하나와 그것을 바꾸는 함수 — `notify`는 렌더마다 같은 객체다. */
export function useCardNotice(): { notice: CardNoticeValue | null; notify: Notify } {
  const [notice, setNotice] = useState<CardNoticeValue | null>(null);
  const notify = useMemo<Notify>(
    () => ({
      clear: () => setNotice(null),
      ok: (text) => setNotice({ kind: 'good', text }),
      info: (text) => setNotice({ kind: 'warn', text }),
      fail: (text) => setNotice({ kind: 'error', text }),
    }),
    []
  );
  return { notice, notify };
}

export type CardNoticeState = ReturnType<typeof useCardNotice>;

export const errorText = (e: unknown) => (e as Error).message;
