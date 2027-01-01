import type http from 'node:http';
import { getHideAmounts } from '../desktopSettings';
import { createAiListener, MCP_PATH } from './listener';
import { createAiToken, getAiSettings, readAiToken, saveAiSettings } from './settings';

// AI 연결 켜기·끄기 — 켜져 있을 때만 문(listener.ts)이 열려 있다. 노트: backend/notes/AI-연결.md

export type AiConnectionState = 'off' | 'starting' | 'on' | 'error';

let server: http.Server | null = null;
let state: AiConnectionState = 'off';
let error: string | null = null;
/** 멈추거나 다시 시작할 때마다 올린다 — 늦게 끝난 예전 시작이 문을 다시 열지 않게. */
let generation = 0;

// 쓰는 동안의 횟수·시각은 메모리에 두고 가끔만 파일에 적는다(부를 때마다 쓰지 않는다).
const USAGE_FLUSH_MS = 30_000;
let usage: { reads: number; lastAccessAt: string } | null = null;
let usageTimer: NodeJS.Timeout | null = null;

function flushUsage(): void {
  if (usageTimer) clearTimeout(usageTimer);
  usageTimer = null;
  if (!usage) return;
  const { reads, lastAccessAt } = usage;
  usage = null;
  try {
    saveAiSettings({ readCount: getAiSettings().readCount + reads, lastAccessAt });
  } catch (err) {
    console.warn(`[ai-connection] 사용 기록 저장 실패: ${(err as Error)?.name}`);
  }
}

function onAccess(read: boolean): void {
  usage = { reads: (usage?.reads ?? 0) + (read ? 1 : 0), lastAccessAt: new Date().toISOString() };
  usageTimer ??= setTimeout(flushUsage, USAGE_FLUSH_MS);
  usageTimer.unref();
}

/** 바로 멈춘다 — 새 연결을 받지 않고, 열린 연결도 끊는다. 앱을 끝낼 때도 부른다(electron main). */
export function stopAiConnection(): void {
  generation++;
  const old = server;
  server = null;
  state = 'off';
  error = null;
  old?.close();
  old?.closeAllConnections();
  flushUsage();
}

const listenOnce = (s: http.Server, port: number) =>
  new Promise<void>((resolve, reject) => {
    s.once('error', reject);
    s.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      s.off('error', reject);
      resolve();
    });
  });

// 켜고 끄기·포트·토큰 바꾸기는 하나씩 차례로 한다 — 겹치면 늦게 끝난 앞 요청이 마지막 요청을 덮는다.
let queue: Promise<unknown> = Promise.resolve();
/** 차례를 기다리는 끄기 — 있으면 앞 차례의 켜기가 문을 열지 않는다. */
let pendingOff = 0;
function inOrder(work: () => Promise<void>): Promise<void> {
  const run = queue.then(work);
  queue = run.catch(() => {});
  return run;
}

/** 설정대로 문을 다시 연다(꺼져 있으면 닫기만). `retries`는 앱을 다시 띄울 때 옛 프로세스가 포트를 놓기를 기다리는 횟수. */
async function restart(retries = 0): Promise<void> {
  stopAiConnection();
  const mine = generation;
  const { enabled, port } = getAiSettings();
  if (!enabled || pendingOff > 0) return;
  state = 'starting';
  const token = await readAiToken();
  if (mine !== generation) return;
  if (!token) {
    state = 'error';
    error = '저장된 연결 토큰을 읽지 못했습니다. "토큰 다시 만들기"를 누르세요.';
    return;
  }
  for (let attempt = 0; ; attempt++) {
    const next = createAiListener({ port, token, onAccess });
    try {
      await listenOnce(next, port);
      if (mine !== generation) {
        next.close();
        next.closeAllConnections();
        return;
      }
      next.on('error', (err) => console.error(`[ai-connection] 서버 오류: ${(err as NodeJS.ErrnoException).code ?? err.name}`));
      server = next;
      state = 'on';
      console.log('[ai-connection] AI 연결을 시작했습니다.');
      return;
    } catch (err) {
      if (mine !== generation) return;
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && attempt < retries) {
        await new Promise((r) => setTimeout(r, 1_000).unref());
        if (mine !== generation) return;
        continue;
      }
      state = 'error';
      error =
        code === 'EADDRINUSE'
          ? `포트 ${port}을(를) 다른 프로그램이 쓰고 있어 AI 연결을 시작하지 못했습니다. 그 프로그램을 끝낸 뒤 "다시 시도"를 누르거나, 포트를 바꾸고 AI 앱에 다시 연결하세요. 어떤 프로그램인지 모르면 "토큰 다시 만들기"도 누르세요 — MyStock 대신 AI 앱의 토큰을 받았을 수 있습니다.`
          : `AI 연결을 시작하지 못했습니다(${code ?? '알 수 없는 오류'}).`;
      console.error(`[ai-connection] 시작 실패: ${code ?? (err as Error)?.name}`);
      return;
    }
  }
}

/** 앱을 켤 때 — 켜 둔 적이 있을 때만 문을 연다. */
export function startAiConnection(): void {
  void inOrder(() => restart(5)).catch((err: unknown) => console.error(`[ai-connection] 시작 실패: ${(err as Error)?.name}`));
}

export interface AiConnectionStatus {
  enabled: boolean;
  state: AiConnectionState;
  error: string | null;
  weightsOnly: boolean;
  /** 앱의 금액 가리기가 켜져 있어 설정과 상관없이 비중만 나간다. */
  hideAmounts: boolean;
  port: number;
  url: string;
  readCount: number;
  lastAccessAt: string | null;
}

export function aiConnectionStatus(): AiConnectionStatus {
  const s = getAiSettings();
  return {
    enabled: s.enabled,
    state,
    error,
    weightsOnly: s.weightsOnly,
    hideAmounts: getHideAmounts(),
    port: s.port,
    url: `http://127.0.0.1:${s.port}${MCP_PATH}`,
    readCount: s.readCount + (usage?.reads ?? 0),
    lastAccessAt: usage?.lastAccessAt ?? s.lastAccessAt,
  };
}

/** 설정을 바꾸고 문에 반영한다. 끄는 것은 차례도 저장도 기다리지 않고 먼저 닫는다. 겹쳐 부르면 마지막 요청이 남는다. */
export async function updateAiConnection(patch: { enabled?: boolean; weightsOnly?: boolean; port?: number }): Promise<void> {
  if (patch.weightsOnly === true) saveAiSettings({ weightsOnly: true }); // 금액을 막는 것도 차례를 기다리지 않는다
  const off = patch.enabled === false;
  if (off) {
    pendingOff++;
    stopAiConnection();
  }
  await inOrder(async () => {
    if (off) pendingOff--;
    await applyPatch(patch);
  });
}

async function applyPatch(patch: { enabled?: boolean; weightsOnly?: boolean; port?: number }): Promise<void> {
  // 안전하게 저장할 수 없으면(키링 없는 Linux) 여기서 던진다 — 켜지지 않는다
  if (patch.enabled === true && (await readAiToken()) === null) await createAiToken();
  // 구간을 흐리는 씨앗은 켤 때 정해 둔다(saveAiSettings가 지금 값을 함께 적는다)
  saveAiSettings(patch);
  if (patch.enabled !== undefined || patch.port !== undefined) await restart();
}

/** 새 토큰을 만든다 — 예전 토큰은 열린 연결까지 바로 끊긴다. */
export async function regenerateAiToken(): Promise<void> {
  stopAiConnection();
  await inOrder(async () => {
    stopAiConnection();
    try {
      await createAiToken();
    } finally {
      await restart();
    }
  });
}
