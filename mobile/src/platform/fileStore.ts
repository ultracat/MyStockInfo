import type { KvStore, StoreOptions } from '@mystock/backend/core';

// 모바일 저장소 — 코어의 `Platform.store`는 동기(read/write/update)인데 Capacitor Filesystem은 비동기다. 그래서:
//  - 시작할 때 `loadStores`가 데이터 폴더의 `*.json`을 모두 읽어 메모리에 둔다(읽기는 늘 메모리).
//  - 쓰기는 메모리를 곧바로 바꾸고, 파일은 파일별 직렬 큐로 `<이름>.tmp`에 쓴 뒤 `<이름>`으로 이름을 바꾼다(쓰는 도중 앱이 꺼져도
//    원본이나 새 내용 중 하나만 남는다). 아직 시작 안 한 쓰기는 마지막 값 하나로 합친다.
//  - 손상 JSON은 데스크톱 JsonStore(backend/src/jsonStore.ts "손상된 파일")와 같게: 격리(`<이름>.corrupt-<시각>`, 'reset' 캐시는
//    `.cache-corrupt-`)하고, 'block'(기본)이면 원래 파일이 다시 생기기 전까지 읽기·쓰기를 거부한다 — 다시 켜도 격리본으로 판단해 그대로 막힌다.
// 노트: mobile/notes/ (6단계)

/** Capacitor Filesystem을 감싼 얇은 층 — 이름은 데이터 폴더 안 파일 이름(폴더 없음). 테스트는 메모리 구현을 쓴다. */
export interface FileBackend {
  list(): Promise<string[]>;
  /** 없으면 null. */
  read(name: string): Promise<string | null>;
  write(name: string, data: string): Promise<void>;
  /** 대상이 있으면 덮어쓴다. */
  rename(from: string, to: string): Promise<void>;
}

export interface FileStores {
  /** core `Platform.store`와 같은 모양 — 같은 파일 이름이면 몇 번을 불러도 같은 상태를 본다. */
  store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;
  /** 대기 중인 파일 쓰기를 모두 끝낸다(테스트·앱 일시정지 때). */
  flush(): Promise<void>;
}

/**
 * 데스크톱 `JsonStoreCorruptError`(backend/src/jsonStore.ts)와 같은 이름·문구 — 그쪽은 node:fs를 import해 코어 입구로 닿지 않아 여기 따로 둔다.
 * 문구를 고치면 두 곳을 같이 고친다(화면은 문구를 그대로 보여 준다).
 */
export class MobileStoreCorruptError extends Error {
  constructor(
    readonly fileName: string,
    readonly quarantinedName: string
  ) {
    super(
      `데이터 파일 ${fileName}이(가) 손상되어 읽을 수 없습니다. 손상된 파일은 데이터 폴더에 ${quarantinedName}(으)로 옮겨 두었습니다. ` +
        '설정 → 데이터 백업/복원에서 백업(자동 백업 포함)으로 복원해 주세요 — 복원 전까지는 빈 데이터로 덮어쓰지 않도록 이 데이터의 읽기·쓰기를 멈춥니다. ' +
        `백업 없이 비어 있는 상태로 다시 시작하려면 데이터 폴더의 ${quarantinedName} 파일을 다른 곳으로 옮기세요.`
    );
    this.name = 'JsonStoreCorruptError';
  }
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

const CORRUPT_RE = /^(.+\.json)\.corrupt-/;

export async function loadStores(backend: FileBackend): Promise<FileStores> {
  const names = await backend.list();
  const present = new Set(names);

  /** 파싱한 값 — 없는 키 = 파일 없음(초기값). */
  const values = new Map<string, unknown>();
  /** 불러올 때 파싱에 실패한 파일 — 격리 방식('block'/'reset')은 store()가 처음 불릴 때 정해지므로 그때 처리한다. */
  const corrupt = new Set<string>();
  /** 'block' 저장소의 격리본(원래 파일이 없을 때만) — 이 이름이 있으면 읽기·쓰기 거부. */
  const blocked = new Map<string, string>();
  const queues = new Map<string, FileQueue>();

  for (const name of names) {
    if (!name.endsWith('.json')) continue; // *.tmp·*.corrupt-*·그 밖
    const raw = await backend.read(name);
    if (raw === null) continue;
    try {
      values.set(name, JSON.parse(raw));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      corrupt.add(name);
    }
  }
  for (const name of [...names].sort()) {
    const m = CORRUPT_RE.exec(name);
    if (m && !present.has(m[1])) blocked.set(m[1], name); // 정렬 순서라 마지막(가장 최근) 것이 남는다
  }

  // 이름 바꾸기가 원자적이지 않은 플랫폼(iOS — 플러그인이 대상을 먼저 지우고 옮긴다)에서 그 사이 앱이 죽으면 `.tmp`만 남는다.
  // 원래 파일이 없고 `.tmp`가 온전한 JSON이면 그 값을 되살린다(반쯤 쓴 것은 파싱에 실패하므로 버려 둔다).
  for (const name of names) {
    if (!name.endsWith('.json.tmp')) continue;
    const base = name.slice(0, -'.tmp'.length);
    // 'block' 격리본이 있는 저장소는 막힌 채 둔다. 'reset' 캐시의 남은 격리본(`.cache-corrupt-`)은 되살리기를 막지 않는다.
    if (present.has(base) || blocked.has(base)) continue;
    const raw = await backend.read(name);
    if (raw === null) continue;
    try {
      values.set(base, JSON.parse(raw));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      continue;
    }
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
    corrupt.delete(name);
    const tag = onCorrupt === 'reset' ? 'cache-corrupt' : 'corrupt';
    const qName = `${name}.${tag}-${compactTimestamp(new Date())}`;
    // 파싱 오류 문구는 남기지 않는다 — 요즘 V8은 문구에 파일 내용 일부를 넣는다.
    console.error(`[fileStore] ${name} 파싱 실패 — ${qName}(으)로 격리`);
    queue(name).enqueue('격리', () => backend.rename(name, qName));
    if (onCorrupt === 'block') blocked.set(name, qName);
  }

  function store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T> {
    const onCorrupt = opts?.onCorrupt ?? 'block';
    if (corrupt.has(fileName)) quarantine(fileName, onCorrupt);

    function assertNotBlocked(): void {
      if (onCorrupt !== 'block') return;
      const q = blocked.get(fileName);
      if (q) throw new MobileStoreCorruptError(fileName, q);
    }

    function read(): T {
      assertNotBlocked();
      return values.has(fileName) ? (values.get(fileName) as T) : structuredClone(initial);
    }

    function write(value: T): void {
      assertNotBlocked();
      values.set(fileName, value);
      queue(fileName).write(JSON.stringify(value, null, 2));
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

  return { store, flush };
}

const DIR = 'mystock';

/** 앱 데이터 폴더(Directory.Data — 앱 지우면 같이 지워짐, 백업 제외는 AndroidManifest)의 `mystock/`. 플러그인은 처음 쓸 때 불러온다
 *  (테스트가 이 파일을 불러도 Capacitor 네이티브 층이 필요 없게). */
export function capacitorFileBackend(): FileBackend {
  let fsPromise: Promise<typeof import('@capacitor/filesystem')> | null = null;
  let ready: Promise<void> | null = null;

  async function fs() {
    fsPromise ??= import('@capacitor/filesystem');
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
  };
}
