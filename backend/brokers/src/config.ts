// 이 패키지가 쓰는 쪽에서 받아야 하는 것(자격증명·토큰 저장소·캐시 저장소)을 한 곳에서 주입받는다 — 패키지가 쓰는 쪽 코드를 직접
// import하지 않게(나중에 따로 떼어낼 수 있게). 쓰는 쪽은 시작할 때 `configureBrokers`를 한 번 부른다.
// ⚠ `brokerDeps()`는 **함수 안에서** 부른다 — 모듈 로드 시점엔 아직 설정 전이다(import가 먼저 일어난다).
import type { ApiBrokerId } from './types';

/**
 * Supplies each broker's API credentials (app key, secret, account number, ...) to the adapters. The field names per broker
 * are listed in `CREDENTIAL_FIELDS`.
 *
 * 증권사별 API 자격증명(앱키·시크릿·계좌번호 등)을 어댑터에 넘겨주는 쪽. 증권사마다 필드 이름은 `CREDENTIAL_FIELDS`에 있다.
 */
export interface CredentialProvider {
  /**
   * Returns the stored credentials for `broker` as a field-name → value map, or `null` when none are stored
   * (callers then throw `BrokerCredentialsMissingError`).
   *
   * 저장된 자격증명(필드 이름 → 값) — 없으면 `null`(호출하는 쪽이 `BrokerCredentialsMissingError`를 던진다).
   */
  get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
  /**
   * Cheap synchronous existence check (no decryption) — used to tell whether a broker is set up.
   *
   * 자격증명이 있는지만 동기로 확인한다(복호화 없이) — 증권사가 설정됐는지 볼 때 쓴다.
   */
  has(broker: ApiBrokerId): boolean;
}

/**
 * Async secret store for one value (used for access tokens). Reads and writes are async so an implementation can encrypt
 * or call a secure storage service; how it is stored is up to the consumer. `remove` deletes the stored value.
 *
 * 값 하나를 담는 비동기 비밀 저장소(접근 토큰용). 읽기·쓰기가 비동기라 구현이 암호화하거나 보안 저장소를 거칠 수 있다 —
 * 어떻게 저장할지는 쓰는 쪽이 정한다. `remove`는 저장된 값을 지운다.
 */
export interface AsyncKeyValueStore<T> {
  /** Returns the stored value, or `null` if nothing is stored. / 저장된 값 — 없으면 `null`. */
  read(): Promise<T | null>;
  /** Replaces the stored value. / 값을 덮어쓴다. */
  write(value: T): Promise<void>;
  /** Deletes the stored value; may be synchronous or return a promise. / 저장된 값을 지운다(동기여도, Promise를 돌려줘도 된다). */
  remove(): void | Promise<void>;
}

/**
 * Synchronous cache store for one value that can always be re-fetched (e.g. market holidays). Losing it is harmless.
 *
 * 동기 캐시 저장소 — 다시 받으면 되는 값(휴장일 등).
 */
export interface KeyValueStore<T> {
  /** Returns the stored value, or the initial value if nothing is stored. / 저장된 값 — 없으면 처음 값. */
  read(): T;
  /** Replaces the stored value. / 값을 덮어쓴다. */
  write(value: T): void;
}

/**
 * Everything the package needs from the consumer, injected once via `configureBrokers`: credentials, a secret store for
 * tokens and a cache store for re-fetchable data. The package never imports the consumer's code.
 *
 * 이 패키지가 쓰는 쪽에서 받아야 하는 것(자격증명·토큰 저장소·캐시 저장소) — `configureBrokers`로 한 번 주입한다.
 */
export interface BrokerDeps {
  /** Source of each broker's API credentials. / 증권사별 자격증명을 주는 쪽. */
  credentials: CredentialProvider;
  /**
   * Returns a secret store for the given file name (e.g. `<broker>-token.json`) — used to persist access tokens across
   * restarts. `createEncryptedFileStore` fits here.
   *
   * 파일 이름(`<broker>-token.json` 등)별 비밀 저장소 — 토큰을 재시작 뒤에도 쓰려고 저장한다. `createEncryptedFileStore`를 그대로 넣으면 된다.
   */
  secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>;
  /**
   * Returns a cache store for the given file name, starting at `initial` — for re-fetchable data such as holiday
   * calendars. `createPlainFileStore` fits here.
   *
   * 파일 이름별 캐시 저장소(처음 값 `initial`) — 휴장일처럼 다시 받으면 되는 값. `createPlainFileStore`를 넣으면 된다.
   */
  cacheStore<T>(fileName: string, initial: T): KeyValueStore<T>;
  /**
   * Per-broker policy for an access token that the broker rejects (e.g. HTTP 401) before its expiry time. Brokers not
   * listed — and every broker when this option is absent — use `'reissue'`: issue a new token and retry (the default
   * behaviour). `'throw'` treats it as "a new token for the same key was issued elsewhere" and throws
   * `BrokerTokenRevokedError` instead of issuing, so two places sharing one key do not keep revoking each other's tokens.
   * Later calls for that broker throw the same error without reading credentials or touching the network until
   * `invalidateBrokerTokens(broker)` is called (= reconnect). A rejection after the token's expiry is always reissued.
   * Read on every call, so calling `configureBrokers` again takes effect immediately.
   *
   * 만료 전인 토큰을 증권사가 거절했을 때(401 등)의 증권사별 정책. 적지 않은 증권사와 이 옵션이 없을 때는 `'reissue'` —
   * 새로 발급해 다시 시도한다(기본 동작). `'throw'`는 "같은 키로 다른 곳에서 새로 발급했다"로 보고 발급하는 대신
   * `BrokerTokenRevokedError`를 던진다 — 한 키를 두 곳이 쓸 때 서로의 토큰을 계속 죽이지 않게. 그 뒤 그 증권사 호출은
   * `invalidateBrokerTokens(broker)`를 부를 때까지(= 다시 연결) 자격증명 읽기·네트워크 없이 같은 오류를 던진다.
   * 만료 시각이 지난 뒤의 거절은 정책과 관계없이 다시 발급한다. 호출마다 읽으므로 `configureBrokers`를 다시 부르면 바로 반영된다.
   */
  tokenRevocation?: Partial<Record<ApiBrokerId, 'reissue' | 'throw'>>;
  /**
   * HTTP implementation used for every request the package makes (e.g. a native HTTP client inside a WebView). When absent,
   * `globalThis.fetch` is used. Read on every request, so calling `configureBrokers` again takes effect immediately.
   * The `signal` (time limit) is passed through, but an implementation that ignores it loses the time limit.
   *
   * 패키지가 보내는 모든 HTTP 요청에 쓸 구현(WebView의 네이티브 HTTP 등). 없으면 `globalThis.fetch`. 요청마다 읽으므로
   * `configureBrokers`를 다시 부르면 바로 반영된다. 제한 시간용 `signal`을 그대로 넘기지만, 이를 무시하는 구현이면 제한 시간이 듣지 않는다.
   */
  fetch?: typeof fetch;
}

/**
 * Thrown when a broker function runs before `configureBrokers(deps)` has been called.
 *
 * `configureBrokers(deps)`를 부르기 전에 증권사 함수를 쓰면 던진다.
 */
export class BrokersNotConfiguredError extends Error {
  constructor() {
    super('증권사 모듈이 설정되지 않았습니다. 먼저 configureBrokers(deps)를 불러야 합니다.');
    this.name = 'BrokersNotConfiguredError';
  }
}

let current: BrokerDeps | null = null;

/**
 * Injects the consumer's dependencies (credentials, token store, cache store). Call it once at startup before using any
 * adapter; calling it again is allowed and the last value wins.
 *
 * 쓰는 쪽의 의존성(자격증명·토큰 저장소·캐시 저장소)을 넣는다. 시작할 때 어댑터를 쓰기 전에 한 번 부른다 —
 * 다시 불러도 되고 마지막 값이 쓰인다.
 */
export function configureBrokers(deps: BrokerDeps): void {
  current = deps;
}

/**
 * Returns `true` once `configureBrokers` has been called.
 *
 * `configureBrokers`가 불렸는지.
 */
export function isBrokersConfigured(): boolean {
  return current !== null;
}

/**
 * Returns the injected dependencies. Call it inside functions, not at module load time.
 *
 * 주입받은 의존성 — 모듈 로드 시점이 아니라 함수 안에서 부른다.
 *
 * @throws {BrokersNotConfiguredError} when `configureBrokers` has not been called yet.
 */
export function brokerDeps(): BrokerDeps {
  if (!current) throw new BrokersNotConfiguredError();
  return current;
}

/**
 * Test helper: clears the injected dependencies so the package is unconfigured again.
 *
 * 테스트용 — 주입한 의존성을 지워 설정 전 상태로 되돌린다.
 */
export function resetBrokersConfigForTest(): void {
  current = null;
}
