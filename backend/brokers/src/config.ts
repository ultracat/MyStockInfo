// 증권사 모듈이 앱에서 받아야 하는 것(자격증명·토큰 저장소·캐시 저장소)을 한 곳에서 주입받는다 — brokers가 앱 코드를 직접
// import하지 않게(나중에 따로 떼어낼 수 있게). 앱은 시작할 때 `configureBrokers`를 한 번 부른다(backend/src/brokerSetup.ts).
// ⚠ `brokerDeps()`는 **함수 안에서** 부른다 — 모듈 로드 시점엔 아직 설정 전이다(import가 먼저 일어난다).
import type { ApiBrokerId } from './types';

export interface CredentialProvider {
  get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
  has(broker: ApiBrokerId): boolean;
}

/** 비동기 비밀 저장소(토큰) — 읽기·쓰기가 OS 키체인을 거친다. `remove`는 파일을 지운다. */
export interface AsyncKeyValueStore<T> {
  read(): Promise<T | null>;
  write(value: T): Promise<void>;
  remove(): void;
}

/** 동기 캐시 저장소 — 다시 받으면 되는 값(휴장일 등). */
export interface KeyValueStore<T> {
  read(): T;
  write(value: T): void;
}

export interface BrokerDeps {
  credentials: CredentialProvider;
  secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>;
  cacheStore<T>(fileName: string, initial: T): KeyValueStore<T>;
}

export class BrokersNotConfiguredError extends Error {
  constructor() {
    super('증권사 모듈이 설정되지 않았습니다. 먼저 configureBrokers(deps)를 불러야 합니다.');
    this.name = 'BrokersNotConfiguredError';
  }
}

let current: BrokerDeps | null = null;

/** 다시 불러도 된다(마지막 값이 쓰인다). */
export function configureBrokers(deps: BrokerDeps): void {
  current = deps;
}

export function isBrokersConfigured(): boolean {
  return current !== null;
}

export function brokerDeps(): BrokerDeps {
  if (!current) throw new BrokersNotConfiguredError();
  return current;
}

export function resetBrokersConfigForTest(): void {
  current = null;
}
