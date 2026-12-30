import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import type { PlannerState } from './types';

// 계획·목표 값(backend db/planner.ts) — **화면들이 하나의 저장소를 공유한다**(2026-11-17 UI 점검: 화면마다 따로 받아서, 설정에서 알림을 켜도
// 관심종목 화면엔 "꺼져 있습니다"가 남는 식으로 어긋났다). 처음 쓰는 화면이 한 번 받고, `update`는 서버가 돌려준 값으로 모두에게 알린다.
let state: PlannerState | null = null;
let error: string | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load(force = false): Promise<void> {
  if (inflight) return inflight;
  if (state && !force) return Promise.resolve();
  inflight = api
    .getPlanner()
    .then((p) => {
      state = p;
      error = null;
    })
    .catch((e) => {
      error = (e as Error).message;
    })
    .finally(() => {
      inflight = null;
      emit();
    });
  return inflight;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export type PlannerPatch = Partial<PlannerState> | ((latest: PlannerState) => Partial<PlannerState>);

let queue: Promise<unknown> = Promise.resolve();

/**
 * 한 번에 하나씩 저장한다. 목록(`taxAccounts` 등)은 통째로 바뀌므로, 함수로 넘기면 앞 저장이 끝난 뒤의 최신 값에서 만든다 —
 * 화면이 다시 그려지기 전에 연달아 고쳐도 앞의 것이 지워지지 않는다.
 */
export function updatePlanner(patch: PlannerPatch): Promise<PlannerState> {
  const run = async () => {
    if (typeof patch === 'function' && !state) await load();
    if (typeof patch === 'function' && !state) throw new Error(error ?? '계획 값을 불러오지 못했습니다.');
    const next = await api.updatePlanner(typeof patch === 'function' ? patch(state!) : patch);
    state = next;
    emit();
    return next;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

export function usePlanner() {
  const planner = useSyncExternalStore(subscribe, () => state);
  const err = useSyncExternalStore(subscribe, () => error);
  useEffect(() => void load(), []);
  const reload = useCallback(() => void load(true), []);
  return { planner, error: err, reload, update: updatePlanner };
}
