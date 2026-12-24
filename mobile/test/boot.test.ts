import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type BootDeps, type BootWiring } from '../src/boot';
import type { FileBackend } from '../src/platform/fileStore';
import type { SecureStorage } from '../src/platform/secureCredentials';

// 시작 순서(boot.ts 머리 주석 "이 순서를 바꾸지 않는다")와 실패 경로 — 바깥 자원(파일·보안 저장소)은 메모리 가짜,
// 코어·화면 연결 지점(BootWiring)은 부른 순서만 적는 가짜. 실제 boot() 본문을 그대로 탄다. 값은 모두 가짜.

function memoryFiles(log: string[], opts: { failList?: boolean; failWritesOf?: { name: string; times: number } } = {}): FileBackend {
  const files = new Map<string, string>();
  return {
    list: async () => {
      log.push('files.list');
      if (opts.failList) throw new Error('disk');
      return [...files.keys()];
    },
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => {
      const failing = opts.failWritesOf;
      if (failing && name.startsWith(failing.name) && failing.times > 0) {
        failing.times -= 1;
        log.push(`files.write-failed ${name}`);
        throw new Error('disk full');
      }
      log.push(`files.write ${name}`);
      files.set(name, data);
    },
    rename: async (from, to) => {
      const v = files.get(from);
      if (v === undefined) throw new Error('no such file');
      files.set(to, v);
      files.delete(from);
    },
  };
}

function memorySecureStorage(log: string[], seed: Record<string, string> = {}): SecureStorage {
  const values = new Map(Object.entries(seed));
  return {
    get: async (k) => values.get(k) ?? null,
    set: async (k, v) => {
      values.set(k, v);
    },
    remove: async (k) => {
      values.delete(k);
    },
    keys: async () => {
      log.push('secure.keys');
      return [...values.keys()];
    },
  };
}

const neverFetch: typeof fetch = async () => {
  throw new TypeError('offline');
};

function recordingWiring(log: string[], opts: { pauseFails?: boolean } = {}) {
  const captured: { flush?: () => void; brokers?: Parameters<BootWiring['configureBrokers']>[0] } = {};
  const wiring: BootWiring = {
    setPlatform: () => void log.push('setPlatform'),
    configureBrokers: (config) => {
      captured.brokers = config;
      log.push('configureBrokers');
    },
    setTransport: () => void log.push('setTransport'),
    setHoldingsFallback: () => void log.push('setHoldingsFallback'),
    setFallbackUsdKrwRate: () => void log.push('setFallbackUsdKrwRate'),
    onPause: async (flush) => {
      log.push('onPause');
      captured.flush = flush;
      if (opts.pauseFails) throw new Error('no plugin');
    },
  };
  return { wiring, captured };
}

function deps(log: string[], over: Partial<BootDeps> = {}): BootDeps {
  return { files: memoryFiles(log), secureStorage: memorySecureStorage(log), brokerFetch: neverFetch, ...over };
}

test('시작 순서: 저장 파일 → 보안 저장소 목록 → setPlatform → configureBrokers → setTransport → PC 기준 공급자 → pause 리스너', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  await boot(deps(log), wiring);
  assert.deepEqual(log, [
    'files.list',
    'secure.keys',
    'setPlatform',
    'configureBrokers',
    'setTransport',
    'setHoldingsFallback',
    'setFallbackUsdKrwRate',
    'onPause',
  ]);
});

test('증권사 모듈에는 주입한 fetch(네이티브)가 그대로 들어간다 — 전역 fetch를 쓰지 않는다', async () => {
  const log: string[] = [];
  const { wiring, captured } = recordingWiring(log);
  await boot(deps(log), wiring);
  assert.equal(captured.brokers?.fetch, neverFetch);
});

test('저장 파일 목록을 못 읽으면 시작이 실패하고 아무것도 연결하지 않는다(화면은 짧은 실패 문구만)', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  await assert.rejects(boot(deps(log, { files: memoryFiles(log, { failList: true }) }), wiring));
  assert.deepEqual(log, ['files.list']);
});

test('보안 저장소 목록 읽기가 실패해도 시작은 끝난다(자격증명 없이) — 오류 원문은 로그에 남기지 않는다', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  const secureStorage = memorySecureStorage(log);
  secureStorage.keys = async () => {
    throw new Error('SECRET-TEXT-123');
  };
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    await boot(deps(log, { secureStorage }), wiring);
  } finally {
    console.error = original;
  }
  assert.deepEqual(log.slice(-6), ['setPlatform', 'configureBrokers', 'setTransport', 'setHoldingsFallback', 'setFallbackUsdKrwRate', 'onPause']);
  assert.equal(lines.length, 1);
  assert.ok(!lines.join('\n').includes('SECRET-TEXT-123'));
});

test('pause 리스너 등록이 실패해도 시작은 성공한다(오류 종류만 로그)', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log, { pauseFails: true });
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    await boot(deps(log), wiring);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = original;
  }
  assert.equal(log.at(-1), 'onPause');
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('no plugin'));
});

test('pause 때 넘긴 함수가 저장소 flush다 — 실패한 채 남은 쓰기를 다시 쓴다', async () => {
  // 쓰기는 큐에 바로 들어가므로 "쓰였다"만 보면 flush 없이도 통과한다. 첫 쓰기를 실패시켜, flush(= 실패한 쓰기 재시도)가 불려야만 파일이 생기게 한다.
  const log: string[] = [];
  const { wiring, captured } = recordingWiring(log);
  const name = 'boot-test-cache.json';
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  try {
    await boot(deps(log, { files: memoryFiles(log, { failWritesOf: { name, times: 1 } }) }), wiring);
    const cache = captured.brokers!.cacheStore<{ n: number }>(name, { n: 0 });
    cache.write({ n: 1 });
    await settle();
    assert.ok(log.some((line) => line.startsWith(`files.write-failed ${name}`)));
    assert.ok(!log.some((line) => line.startsWith(`files.write ${name}`)), 'flush 전에는 다시 쓰지 않는다');
    captured.flush!();
    await settle();
  } finally {
    console.error = original;
  }
  assert.ok(log.some((line) => line.startsWith(`files.write ${name}`)), 'pause 때 실패한 쓰기를 다시 썼어야 한다');
  assert.equal(lines.length, 1);
});
