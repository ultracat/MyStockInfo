import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStartup } from '../src/startup';

// 앱 시작 상태 — 시작 실패 뒤의 출구(다시 시도 / 기록만 초기화). boot·reset은 가짜.

async function quiet<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}

function fakes(opts: { bootFailures: number; resetFails?: boolean }) {
  const calls: string[] = [];
  let failures = opts.bootFailures;
  const startup = createStartup({
    async boot() {
      calls.push('boot');
      if (failures-- > 0) throw new Error('secret-file-content 123-45-678901');
    },
    async reset() {
      calls.push('reset');
      if (opts.resetFails) throw new Error('rmdir failed 123-45-678901');
    },
  });
  return { startup, calls };
}

test('시작 성공 → ready', async () => {
  const { startup, calls } = fakes({ bootFailures: 0 });
  assert.deepEqual(startup.getState(), { phase: 'starting', busy: false, resetFailed: false });
  let notified = 0;
  startup.subscribe(() => notified++);
  await startup.start();
  assert.deepEqual(startup.getState(), { phase: 'ready', busy: false, resetFailed: false });
  assert.deepEqual(calls, ['boot']);
  assert.equal(notified, 1);
});

test('시작 실패 → failed(오류 원문은 로그에 없다) → [다시 시도]가 성공하면 ready', async () => {
  const { startup, calls } = fakes({ bootFailures: 1 });
  const { lines } = await quiet(() => startup.start());
  assert.deepEqual(startup.getState(), { phase: 'failed', busy: false, resetFailed: false });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /secret-file-content|123-45/);

  const seen: boolean[] = [];
  startup.subscribe(() => seen.push(startup.getState().busy));
  await startup.retry();
  assert.deepEqual(seen, [true, false]); // 도는 동안 busy
  assert.equal(startup.getState().phase, 'ready');
  assert.deepEqual(calls, ['boot', 'boot']);
});

test('다시 시도해도 실패하면 실패 화면에 머문다', async () => {
  const { startup } = fakes({ bootFailures: 2 });
  await quiet(async () => {
    await startup.start();
    await startup.retry();
  });
  assert.deepEqual(startup.getState(), { phase: 'failed', busy: false, resetFailed: false });
});

test('[기록만 초기화] — 지운 뒤 다시 시작한다', async () => {
  const { startup, calls } = fakes({ bootFailures: 1 });
  await quiet(() => startup.start());
  await startup.resetAndRetry();
  assert.deepEqual(calls, ['boot', 'reset', 'boot']);
  assert.equal(startup.getState().phase, 'ready');
});

test('초기화가 실패하면 다시 시작하지 않고 그렇게 알린다 — 그 뒤 다시 시도할 수 있다', async () => {
  const { startup, calls } = fakes({ bootFailures: 1, resetFails: true });
  const { lines } = await quiet(async () => {
    await startup.start();
    await startup.resetAndRetry();
  });
  assert.deepEqual(startup.getState(), { phase: 'failed', busy: false, resetFailed: true });
  assert.deepEqual(calls, ['boot', 'reset']);
  assert.doesNotMatch(lines.join('\n'), /rmdir|123-45/);
  await startup.retry();
  assert.equal(startup.getState().phase, 'ready');
});

test('실패 상태가 아니거나 이미 도는 중이면 다시 시도·초기화는 아무것도 하지 않는다', async () => {
  const { startup, calls } = fakes({ bootFailures: 1 });
  await startup.retry();
  await startup.resetAndRetry();
  assert.deepEqual(calls, []);
  await quiet(() => startup.start());
  const first = startup.retry();
  await startup.retry(); // 도는 중 — 무시
  await startup.resetAndRetry();
  await first;
  assert.deepEqual(calls, ['boot', 'boot']);
  await startup.retry(); // 이미 ready
  assert.deepEqual(calls, ['boot', 'boot']);
});
