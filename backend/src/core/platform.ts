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

/** 증권사 자격증명(API 증권사만 — CSV 전용 삼성·미래에셋은 키가 없다). 값은 필드 이름 → 문자열(증권사마다 필드가 다르다 — credentialFields).
 *  데스크톱 구현은 credentials.ts를 그대로 감싼다 — 저장·삭제 때 접속 토큰 무효화·"밀려남" 알림 기록 지우기 같은 부작용은 구현 쪽 몫이다. */
export interface CredentialsPort {
  has(broker: ApiBrokerId): boolean;
  /** 키가 저장된 API 증권사. */
  list(): ApiBrokerId[];
  /** 저장된 필드(복호화). 없으면 null — 풀 수 없으면 던진다. */
  get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
  /** `changed`: 이미 저장된 값과 달랐는가(처음 저장은 false). 안전하게 암호화할 수 없으면 던진다(데스크톱: SecureStorageUnavailableError). */
  set(broker: ApiBrokerId, fields: Record<string, string>): Promise<{ changed: boolean }>;
  clear(broker: ApiBrokerId): Promise<void>;
}

/** 사용자가 설정에서 입력한 비밀값 이름 — 지금은 한국수출입은행 환율 API 인증키뿐(데스크톱: `eximbank-key.json` 키체인 봉투). */
export type SecretName = 'eximbank-key';

/** 사용자가 입력한 비밀값 — 이름별. `get`은 없거나 풀 수 없으면 null, `set(name, null)`은 지운다. */
export interface SecretsPort {
  get(name: SecretName): Promise<string | null>;
  set(name: SecretName, value: string | null): Promise<void>;
}

export interface Platform {
  /** 부를 때마다 새로 만들어도 된다(데스크톱은 그렇게 한다 — 데이터 폴더를 늦게 정하려고).
   *  ⚠ 데스크톱 구현은 **파일 이름을 보고** 한 번만 도는 이관·정리를 붙인다(`trades.json` KIS 체결 id 이관, 월말 종가 캐시 옛 파일 삭제 —
   *  desktopPlatform.ts). 다른 구현은 그 데이터를 새로 만들므로 필요 없지만, 저장소 파일 이름을 바꾸면 그쪽 훅도 같이 고친다. */
  store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;
  stockNames: { get(symbol: string): StockNameEntry | null; put(entry: StockNameEntry): void };
  credentials: CredentialsPort;
  secrets: SecretsPort;
  /** OS 알림 그대로(가리기 없음) — "알림에 종목·금액 숨기기"는 부르는 쪽이 판단한다. */
  notify(title: string, body: string): void;
}

/** 자격증명·비밀값을 안전하게 암호화할 수 없어 저장을 거부했다(데스크톱: 키링 없는 Linux 등 — secureStorage.ts가 문구를 정해 던진다).
 *  설정 라우트가 409 + 이 문구로 바꾼다. 코어가 secureStorage.ts(electron·process)를 import하지 않게 여기 둔다. */
export class SecureStorageUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecureStorageUnavailableError';
  }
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
