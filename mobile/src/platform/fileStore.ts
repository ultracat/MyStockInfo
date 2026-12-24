import type { KvStore, StoreOptions } from '@mystock/backend/core';

// 모바일 저장소 — 코어의 `Platform.store`는 동기(read/write/update)인데 Capacitor Filesystem은 비동기다. 그래서:
//  - 시작할 때 `loadStores`가 데이터 폴더의 `*.json`을 모두 읽어 메모리에 둔다(읽기는 늘 메모리).
//  - 쓰기는 메모리를 곧바로 바꾸고, 파일은 파일별 직렬 큐로 `<이름>.tmp`에 쓴 뒤 `<이름>`으로 이름을 바꾼다(쓰는 도중 앱이 꺼져도
//    원본이나 새 내용 중 하나만 남는다). 아직 시작 안 한 쓰기는 마지막 값 하나로 합친다.
//  - 손상됐거나(JSON 파싱 실패 — 전원이 꺼져 0바이트로 남은 파일 포함) 읽을 수 없는 파일은 **그 파일만** 격리(`<이름>.corrupt-<시각>`, 'reset' 캐시는
//    `.cache-corrupt-`)하고 빈 값으로 시작한다. 데스크톱 JsonStore는 'block'이면 복원 전까지 읽기·쓰기를 거부하지만, 폰에는 백업 복원이 없고
//    폰의 데이터는 전부 다시 받을 수 있어(시트 가져오기·증권사 조회) 막지 않는다 — 대신 `recovered()`로 알려 화면이 안내를 띄운다(2026-12-24).
//  - `freeze()` 뒤에는 파일을 더 쓰지 않는다 — "이 기기 데이터 초기화"(deviceReset.ts)가 지운 파일이 대기 중이던 쓰기로 되살아나지 않게.
// 노트: mobile/notes/ (6단계, "복구 출구")

/** Capacitor Filesystem을 감싼 얇은 층 — 이름은 데이터 폴더 안 파일 이름(폴더 없음). 테스트는 메모리 구현을 쓴다. */
export interface FileBackend {
  list(): Promise<string[]>;
  /** 없으면 null. */
  read(name: string): Promise<string | null>;
  write(name: string, data: string): Promise<void>;
  /** 대상이 있으면 덮어쓴다. */
  rename(from: string, to: string): Promise<void>;
  /** 데이터 폴더의 파일을 모두 지운다 — 목록을 못 읽는 상태에서도 되게 폴더째 지우고 다시 만든다. 끝났을 때 폴더가 비어 있지 않으면 던진다. */
  clear(): Promise<void>;
}

export interface FileStores {
  /** core `Platform.store`와 같은 모양 — 같은 파일 이름이면 몇 번을 불러도 같은 상태를 본다. */
  store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;
  /** 대기 중인 파일 쓰기를 모두 끝낸다(테스트·앱 일시정지 때). */
  flush(): Promise<void>;
  /** 이번 실행에서 읽지 못해 비운 저장소의 파일 이름(다시 받으면 되는 'reset' 캐시는 빼고). 바뀌기 전까지 같은 배열을 돌려준다. */
  recovered(): readonly string[];
  /** 이번 실행에서 읽지 못해 비운 'reset' 캐시의 파일 이름 — 보통은 알릴 것이 없지만, 다시 채울 길이 사용자뿐일 때가 있다(view/recovery.ts filesToReport). */
  recoveredCaches(): readonly string[];
  /** `recovered()`·`recoveredCaches()`가 바뀔 때 부른다 — 돌려준 함수로 해제. */
  onRecovered(fn: () => void): () => void;
  /** 진행 중인 쓰기를 끝내고, 그 뒤로는 파일을 쓰지 않는다(메모리만 바뀐다). 데이터 초기화 직전에 부른다. */
  freeze(): Promise<void>;
  /**
   * `freeze()`를 되돌린다 — 데이터 초기화가 실패했을 때. 파일 일부가 이미 지워졌을 수 있으므로 메모리의 값을 모두 다시 써서 화면이 보이는 값과 파일을 맞춘다.
   * 안 되돌리면 그 뒤의 저장이 말없이 메모리에만 남는다.
   */
  thaw(): Promise<void>;
}

/** 데스크톱 jsonStore.ts의 compactTimestamp와 같은 모양(`20261222T093000123Z`) — 격리본 이름이 두 플랫폼에서 같게. */
function compactTimestamp(d: Date): string {
  return d.toISOString().replace(/[-:.]/g, '');
}

/**
 * 파일 하나의 직렬 쓰기 큐. 아직 시작 안 한 쓰기는 마지막 값으로 합친다. 실패는 기록만 하고 다음 작업을 막지 않는다
 * (백엔드가 동기로 던져도 — 작업을 then 안에서 부른다). 실패한 쓰기는 그 값을 기억해 두고, 그 뒤 새 쓰기가 없으면 다음 flush()에서 다시 쓴다.
 */
class FileQueue {
  tail: Promise<void> = Promise.resolve();
  private queuedWrite: { data: string } | null = null;
  /** 마지막으로 실패한 쓰기의 값 — 새 쓰기가 오면 버린다(그 값이 더 새롭다). */
  private failedData: string | null = null;

  constructor(
    private readonly backend: FileBackend,
    private readonly name: string
  ) {}

  enqueue(what: string, op: () => Promise<void>): void {
    this.tail = this.tail.then(op).catch((err: unknown) => {
      // 내용·경로는 남기지 않는다(금액·계좌가 들어 있을 수 있다) — 파일 이름과 오류 종류만.
      console.error(`[fileStore] ${this.name} ${what} 실패:`, err instanceof Error ? err.name : typeof err);
    });
  }

  write(data: string): void {
    this.failedData = null;
    if (this.queuedWrite) {
      this.queuedWrite.data = data;
      return;
    }
    const job = { data };
    this.queuedWrite = job;
    this.enqueue('쓰기', async () => {
      if (this.queuedWrite === job) this.queuedWrite = null;
      const tmp = `${this.name}.tmp`;
      try {
        await this.backend.write(tmp, job.data);
        await this.backend.rename(tmp, this.name);
      } catch (err) {
        if (this.queuedWrite === null) this.failedData = job.data;
        throw err;
      }
    });
  }

  /** 실패한 채 남은 쓰기가 있으면 다시 큐에 넣는다(flush()가 부른다). */
  retryFailed(): void {
    if (this.failedData !== null && this.queuedWrite === null) this.write(this.failedData);
  }
}

/** 읽기 실패 뒤 한 번 더 읽기 전에 기다리는 시간 — 잠깐의 실패(다른 쓰기·잠금 직후)로 멀쩡한 파일을 격리하지 않게. */
export const READ_RETRY_DELAY_MS = 200;

export async function loadStores(backend: FileBackend, opts: { readRetryDelayMs?: number } = {}): Promise<FileStores> {
  const readRetryDelayMs = opts.readRetryDelayMs ?? READ_RETRY_DELAY_MS;
  const names = await backend.list();
  const present = new Set(names);

  /** 파싱한 값 — 없는 키 = 파일 없음(초기값). */
  const values = new Map<string, unknown>();
  /** 불러올 때 파싱에 실패했거나 읽지 못한 파일 — 격리본 이름('reset' 캐시인지)과 안내 여부는 store()가 처음 불릴 때 정해지므로 그때 처리한다. */
  const damaged = new Set<string>();
  const queues = new Map<string, FileQueue>();
  let recoveredNames: readonly string[] = [];
  let recoveredCacheNames: readonly string[] = [];
  const recoveredListeners = new Set<() => void>();
  let frozen = false;

  /** 잠깐 기다렸다 한 번 더 읽어 본다(잠깐의 실패) — 그래도 안 되면 던진다. */
  async function readTwice(name: string): Promise<string | null> {
    try {
      return await backend.read(name);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, readRetryDelayMs));
      return await backend.read(name);
    }
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue; // *.tmp·*.corrupt-*·그 밖
    let raw: string | null;
    try {
      raw = await readTwice(name);
    } catch (err) {
      // 읽을 수 없는 파일 하나가 시작 전체를 막지 않게 — 그 파일만 비운 것으로 다룬다(내용·경로는 남기지 않는다).
      console.error(`[fileStore] ${name} 읽기 실패:`, err instanceof Error ? err.name : typeof err);
      damaged.add(name);
      continue;
    }
    if (raw === null) continue;
    try {
      values.set(name, JSON.parse(raw));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      damaged.add(name);
    }
  }

  // 이름 바꾸기가 원자적이지 않은 플랫폼(iOS — 플러그인이 대상을 먼저 지우고 옮긴다)에서 그 사이 앱이 죽으면 `.tmp`만 남는다.
  // 원래 파일이 없고 `.tmp`가 온전한 JSON이면 그 값을 되살린다(반쯤 쓴 것은 파싱에 실패하므로 버려 둔다). 지난 격리본이 남아 있어도 상관없다.
  // 원래 파일이 있어도 읽지 못한 것(손상·0바이트)이면 온전한 `.tmp`가 더 낫다 — 그 값으로 덮어쓴다(비우지 않으니 알릴 것도 없다).
  for (const name of names) {
    if (!name.endsWith('.json.tmp')) continue;
    const base = name.slice(0, -'.tmp'.length);
    if (present.has(base) && !damaged.has(base)) continue;
    let raw: string | null;
    try {
      raw = await backend.read(name);
    } catch {
      continue;
    }
    if (raw === null) continue;
    try {
      values.set(base, JSON.parse(raw));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      continue;
    }
    damaged.delete(base);
    queue(base).enqueue('복구', () => backend.rename(name, base));
  }

  function queue(name: string): FileQueue {
    let q = queues.get(name);
    if (!q) {
      q = new FileQueue(backend, name);
      queues.set(name, q);
    }
    return q;
  }

  function quarantine(name: string, onCorrupt: 'block' | 'reset'): void {
    damaged.delete(name);
    const tag = onCorrupt === 'reset' ? 'cache-corrupt' : 'corrupt';
    const qName = `${name}.${tag}-${compactTimestamp(new Date())}`;
    // 파싱 오류 문구는 남기지 않는다 — 요즘 V8은 문구에 파일 내용 일부를 넣는다.
    console.error(`[fileStore] ${name} 읽지 못함 — ${qName}(으)로 격리`);
    if (!frozen) queue(name).enqueue('격리', () => backend.rename(name, qName));
    if (onCorrupt === 'reset') recoveredCacheNames = [...recoveredCacheNames, name];
    else recoveredNames = [...recoveredNames, name];
    for (const l of recoveredListeners) l();
  }

  function store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T> {
    if (damaged.has(fileName)) quarantine(fileName, opts?.onCorrupt ?? 'block');

    function read(): T {
      return values.has(fileName) ? (values.get(fileName) as T) : structuredClone(initial);
    }

    function write(value: T): void {
      values.set(fileName, value);
      if (!frozen) queue(fileName).write(JSON.stringify(value, null, 2));
    }

    return {
      read,
      write,
      update(fn) {
        const next = fn(read());
        write(next);
        return next;
      },
    };
  }

  /** 실패한 쓰기는 한 번 다시 시도한다 — 또 실패해도 던지지 않고 기록만 남는다(다음 flush()에서 또 시도). */
  async function flush(): Promise<void> {
    for (const q of queues.values()) q.retryFailed();
    // 기다리는 동안 새 쓰기가 붙을 수 있다 — 큐 끝이 더 바뀌지 않을 때까지.
    for (;;) {
      const tails = [...queues.values()].map((q) => q.tail);
      await Promise.all(tails);
      if ([...queues.values()].every((q, i) => q.tail === tails[i]) && tails.length === queues.size) return;
    }
  }

  return {
    store,
    flush,
    recovered: () => recoveredNames,
    recoveredCaches: () => recoveredCacheNames,
    onRecovered(fn) {
      recoveredListeners.add(fn);
      return () => recoveredListeners.delete(fn);
    },
    async freeze() {
      frozen = true;
      await flush();
    },
    async thaw() {
      frozen = false;
      for (const [name, value] of values) queue(name).write(JSON.stringify(value, null, 2));
      await flush();
    },
  };
}

const DIR = 'mystock';

/** 앱 데이터 폴더(Directory.Data — 앱 지우면 같이 지워짐, 백업 제외는 AndroidManifest)의 `mystock/`. 플러그인은 처음 쓸 때 불러온다
 *  (테스트가 이 파일을 불러도 Capacitor 네이티브 층이 필요 없게). */
type FilesystemModule = Pick<typeof import('@capacitor/filesystem'), 'Filesystem' | 'Directory' | 'Encoding'>;

/** `load`는 테스트가 가짜 플러그인을 넣을 때만 준다. */
export function capacitorFileBackend(load: () => Promise<FilesystemModule> = () => import('@capacitor/filesystem')): FileBackend {
  let fsPromise: Promise<FilesystemModule> | null = null;
  let ready: Promise<void> | null = null;

  async function fs() {
    fsPromise ??= load();
    const mod = await fsPromise;
    ready ??= (async () => {
      try {
        await mod.Filesystem.readdir({ path: DIR, directory: mod.Directory.Data });
      } catch {
        await mod.Filesystem.mkdir({ path: DIR, directory: mod.Directory.Data, recursive: true });
      }
    })();
    try {
      await ready;
    } catch (err) {
      ready = null; // 다음 호출에서 다시 시도
      throw err;
    }
    return mod;
  }

  async function list(): Promise<string[]> {
    const { Filesystem, Directory } = await fs();
    const res = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
    return res.files.filter((f) => f.type !== 'directory').map((f) => f.name);
  }

  return {
    list,
    async read(name) {
      const { Filesystem, Directory, Encoding } = await fs();
      try {
        const res = await Filesystem.readFile({ path: `${DIR}/${name}`, directory: Directory.Data, encoding: Encoding.UTF8 });
        return typeof res.data === 'string' ? res.data : await res.data.text();
      } catch (err) {
        // 오류 코드에 기대지 않고, 정말 없는 파일인지 목록으로 확인한다(있는데 못 읽으면 던져서 빈 값으로 덮어쓰지 않게).
        if (!(await list()).includes(name)) return null;
        throw err;
      }
    },
    async write(name, data) {
      const { Filesystem, Directory, Encoding } = await fs();
      await Filesystem.writeFile({ path: `${DIR}/${name}`, data, directory: Directory.Data, encoding: Encoding.UTF8 });
    },
    async rename(from, to) {
      const { Filesystem, Directory } = await fs();
      await Filesystem.rename({ from: `${DIR}/${from}`, to: `${DIR}/${to}`, directory: Directory.Data, toDirectory: Directory.Data });
    },
    async clear() {
      // fs()의 폴더 확인(readdir → mkdir)을 거치지 않는다 — 그 확인이 실패해 시작이 막힌 상태에서도 지울 수 있어야 한다(시작 실패 화면의 [기록만 초기화]).
      fsPromise ??= load();
      const { Filesystem, Directory } = await fsPromise;
      ready = null;
      // 폴더가 없어서 실패한 것인지 오류 문구로 가리지 않는다 — 지우기·만들기는 해 보고, 마지막에 "비어 있는 폴더가 읽히는가"로 판단한다.
      await Filesystem.rmdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {});
      await Filesystem.mkdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {});
      const left = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
      if (left.files.length > 0) throw new Error('데이터 폴더를 비우지 못했습니다.');
    },
  };
}
