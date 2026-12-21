import type { ApiBrokerId } from '@ultracat/korea-broker-api';

// 플랫폼 주입점 — 코어(백엔드 라우트 로직)가 저장소·종목명 캐시·자격증명·비밀값·알림을 이 인터페이스로만 쓴다.
// 데스크톱은 desktopPlatform.ts(JsonStore·SQLite·키체인·OS 알림), 모바일은 앱 안 구현을 꽂는다.
// ⚠ 이 파일(과 core/** 전체)은 node:*·electron·express를 import하지 않는다 — 모바일 WebView에서도 돌아야 한다.

/** 동기 키-값 저장소. `read()`가 돌려준 객체는 캐시와 공유될 수 있다 — 제자리 수정 금지, 새 값으로 write/update. */
export interface KvStore<T> {
  read(): T;
  write(value: T): void;
  update(fn: (v: T) => T): T;
}

export interface StoreOptions {
  /** 파일이 손상됐을 때: 'block'(기본, 사용자 데이터 — 복원 전까지 거부) / 'reset'(다시 받으면 되는 캐시 — 기본값으로 계속). */
  onCorrupt?: 'block' | 'reset';
}

/** 종목명 캐시 한 항목 — db/stockNames.ts와 같은 모양. */
export interface StockNameEntry {
  symbol: string;
  name: string;
  market: string | null;
  currency: string | null;
  cachedAt: string;
}

/** 증권사 자격증명 — 이 모양은 Task 3에서 확정한다(지금은 데스크톱 credentials.ts를 그대로 감싼 임시 구현). */
export interface CredentialsPort {
  has(broker: ApiBrokerId): boolean;
  list(): ApiBrokerId[];
  get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
  set(broker: ApiBrokerId, fields: Record<string, string>): Promise<unknown>;
  clear(broker: ApiBrokerId): Promise<void>;
}

/** 사용자가 입력한 비밀값(수출입은행 키 등) — 이름별. 모양은 Task 3에서 확정한다. */
export interface SecretsPort {
  get(name: string): Promise<string | null>;
  set(name: string, value: string | null): Promise<void>;
}

export interface Platform {
  /** 부를 때마다 새로 만들어도 된다(데스크톱은 그렇게 한다 — 데이터 폴더를 늦게 정하려고). */
  store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;
  stockNames: { get(symbol: string): StockNameEntry | null; put(entry: StockNameEntry): void };
  credentials: CredentialsPort;
  secrets: SecretsPort;
  /** OS 알림 그대로(가리기 없음) — "알림에 종목·금액 숨기기"는 부르는 쪽이 판단한다. */
  notify(title: string, body: string): void;
}

export class PlatformNotConfiguredError extends Error {
  constructor() {
    super('Platform이 설정되지 않았습니다 — 데스크톱은 ensureDesktopPlatform()(createApp이 부름), 모바일은 setPlatform()을 먼저 부르세요.');
    this.name = 'PlatformNotConfiguredError';
  }
}

let current: Platform | null = null;

export function setPlatform(p: Platform): void {
  current = p;
}

export function platform(): Platform {
  if (!current) throw new PlatformNotConfiguredError();
  return current;
}

export function isPlatformConfigured(): boolean {
  return current !== null;
}

/** `platform().store(...)` 줄임 — db 모듈은 이것만 쓴다. */
export function appStore<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T> {
  return platform().store(fileName, initial, opts);
}
