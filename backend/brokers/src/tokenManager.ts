// 증권사 접속 토큰 공용 관리자(2026-11-26) — 예전엔 토스·KIS·KB·키움·NH·LS/DB(xingFamily)가 각자 같은 일을 따로 구현해
// 401 재발급 경쟁·자격증명 변경 감지가 브로커마다 달랐다(리뷰). 여기 한 곳에서:
//
// 1. **동시 발급 공유** — 캐시가 없거나 만료일 때 동시에 들어온 요청은 발급 한 번을 같이 기다린다.
// 2. **무효 토큰 비교(`getToken(staleToken)`)** — 401 등으로 "이 토큰은 죽었다"고 본 요청은 그 토큰을 넘긴다. 캐시가 이미
//    다른 토큰으로 바뀌었으면(다른 요청이 먼저 재발급) 또 발급하지 않고 그걸 쓴다. 예전 토스·KIS·KB·키움은 401마다 무조건
//    재발급해서, 동시에 401을 받은 요청들이 서로의 새 토큰을 무효화했다(토스는 재발급하면 이전 토큰이 바로 죽는다,
//    KIS는 발급 빈도 제한 EGW00133, NH는 재발급마다 계좌주에게 보안 알림, DB는 1분 1건).
// 3. **자격증명 키 해시(`keyHash`)** — 토큰과 함께 앱키(토스는 Client ID)의 sha256 앞 16자를 저장하고 지금 키와 다르면 쓰지
//    않는다(원문은 저장하지 않는다). 해시 형식은 예전 NH·키움·xingFamily와 같아서 그 파일들은 그대로 이어 쓴다.
//    해시가 없는 예전 파일(KIS·KB)은 한 번 받아들이고 지금 키 해시를 붙여 다시 쓴다 — 업그레이드만으로 재발급하지 않게.
//    (예전 버전에서 키를 바꿨다면 그때 401 → 재발급으로 이미 새 파일이 됐을 것이고, 그 뒤 변경은 아래 4가 지운다.)
// 4. **자격증명 저장·삭제 훅(`invalidateBrokerTokens`)** — 쓰는 쪽이 자격증명을 저장·삭제할 때 부른다.
//    그 브로커의 메모리 캐시·진행 중 발급 결과를 버리고 `<브로커>-token.json`을 지운다(키를 지운 뒤 디스크에 토큰이 남지 않게,
//    앱키는 같고 시크릿만 바꾼 경우도 새로 받게). 클라이언트 모듈이 아직 로드되지 않았어도 파일은 이름 규칙으로 지운다.
//    발급 도중에 무효화되면(세대 번호 `generation`이 바뀜) 그 결과는 캐시·파일에 남기지 않는다. 세대는 `getToken`을 시작할 때
//    잡는다 — 자격증명을 읽은 뒤·발급을 시작하기 전에 무효화돼도 이전 키로 받은 토큰이 새 세대에 남지 않게.
// 5. **토큰 무효화 정책(`BrokerDeps.tokenRevocation`)** — 증권사별 `'reissue'`(기본, 위 2대로 다시 발급) 또는 `'throw'`.
//    `throw`면 아직 만료 전인 지금 토큰이 무효라는 보고(`getToken(staleToken)`)를 "다른 곳(다른 기기·프로세스)이 같은 키로
//    새로 발급해 밀려났다"로 보고 `BrokerTokenRevokedError`를 던진다 — 다시 발급하면 그쪽 토큰을 죽여 서로 밀어내는 핑퐁이
//    되기 때문이다(토스는 재발급하면 이전 토큰이 바로 죽는다). 그 뒤 호출도 자격증명 읽기·발급·네트워크 없이 같은 오류로
//    끊고, 쓰는 쪽이 `invalidateBrokerTokens`를 부르면(= 다시 연결) 풀린다. 우리 만료 시각이 이미 지난 토큰의 401은 진짜 만료라
//    정책과 관계없이 다시 발급한다. 정책은 호출마다 `brokerDeps()`에서 읽는다(`configureBrokers`를 다시 부르면 바로 반영).
//    밀려남 상태는 토큰 관리자마다 따로 들고 있고, 증권사마다 관리자는 정확히 하나다 — 그래서 증권사별로 풀리고 막힌다.
//
// 브로커별 차이는 호출부가 넘긴다: 발급 요청 모양·만료 계산(버퍼 포함)·리미터는 `issue`, 파일 저장 여부는 `persist`
// (토스는 메모리만 — 실행마다 새로 받는다, KIS·KB·NH·키움·LS·DB는 파일), 어떤 응답을 "토큰 무효"로 볼지는 각 요청 함수.
import { brokerDeps } from './config';
import { BrokerTokenRevokedError } from './errors';
import { invalidateCacheByPrefix } from './responseCache';
import type { ApiBrokerId } from './types';

export interface IssuedToken {
  accessToken: string;
  /** epoch ms — 안전 여유(보통 60초)를 이미 뺀 값. */
  expiresAt: number;
}

interface StoredToken extends IssuedToken {
  /** 예전 KIS·KB 파일엔 없다(위 3). */
  keyHash?: string;
}

export interface TokenManagerOptions<C> {
  broker: ApiBrokerId;
  /** 자격증명 읽기 — 없으면 던진다(각 브로커의 "API 키가 설정되지 않았습니다" 메시지). */
  loadCreds: () => Promise<C>;
  /** 토큰이 묶이는 자격증명 값(앱키·Client ID). 해시해서 비교한다. */
  keyOf: (creds: C) => string;
  /** 실제 발급(HTTP). loadCreds가 돌려준 같은 자격증명을 받는다. */
  issue: (creds: C) => Promise<IssuedToken>;
  /** true면 `<broker>-token.json`(주입한 secretStore)에 저장해 재시작 뒤에도 쓴다. */
  persist: boolean;
}

export interface TokenManager<C> {
  /** 유효한 토큰. `staleToken`을 주면 그 토큰은 쓰지 않는다(이미 바뀌었으면 바뀐 걸, 아니면 새로 발급). */
  getToken(staleToken?: string): Promise<string>;
  /**
   * 지금 키의 토큰이 메모리에 있고 `minRemainingMs`보다 오래 남았는가 — 발급도 네트워크도 하지 않는다(밀려남이면 false).
   * 토큰 파일은 보지 않으므로 파일에 저장하는 증권사는 재시작 직후 false일 수 있다.
   */
  hasCachedToken(minRemainingMs?: number): Promise<boolean>;
  /** 자격증명 읽기(요청 헤더에 앱키를 싣는 브로커용) — loadCreds 그대로. */
  creds(): Promise<C>;
}

/** 앱키의 sha256 hex 앞 16자 — Web Crypto라 브라우저·모바일 WebView에서도 돈다(node:crypto 없음). */
export async function credentialKeyHash(key: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export function tokenFileName(broker: ApiBrokerId): string {
  return `${broker}-token.json`;
}

const resetters = new Map<ApiBrokerId, Set<() => void>>();

/**
 * Call when the consumer saves or deletes a broker's credentials: discards that broker's in-memory token and any
 * in-flight issuance and drops its cached responses (`'<broker>:'`) first, then deletes `<broker>-token.json` from the
 * secret store and waits for that. If the store's `remove` throws or rejects, the in-memory state is already cleared and
 * the error is passed on to the caller — await the returned promise. Requires `configureBrokers` to have been called.
 *
 * 자격증명을 저장·삭제했을 때 — 그 브로커의 메모리 토큰·진행 중 발급 결과와 응답 캐시를 먼저 버리고, 토큰 파일을 지운 뒤 끝날 때까지 기다린다.
 * 저장소의 `remove`가 던지거나 거부해도 메모리 쪽은 이미 비워졌고, 오류는 호출부로 올린다(돌려준 Promise를 await할 것).
 * API 증권사 id(`ApiBrokerId`)만 받는다 — 쓰는 쪽이 다른 id를 쓴다면 걸러서 부른다.
 */
export async function invalidateBrokerTokens(broker: ApiBrokerId): Promise<void> {
  for (const reset of resetters.get(broker) ?? []) reset();
  // 이전 키로 받은 응답 캐시도 버린다(보유·잔고 30초 등) — 키 이름이 전부 '<브로커>:'로 시작한다.
  // 파일 삭제보다 먼저 — remove가 실패해도 메모리에 이전 키의 응답이 남지 않게.
  invalidateCacheByPrefix(`${broker}:`);
  await brokerDeps().secretStore(tokenFileName(broker)).remove();
}

export function createTokenManager<C>(opts: TokenManagerOptions<C>): TokenManager<C> {
  const store = () => brokerDeps().secretStore<StoredToken>(tokenFileName(opts.broker));
  let cached: (IssuedToken & { keyHash: string }) | null = null;
  let inFlight: { hash: string; gen: number; promise: Promise<string> } | null = null;
  let generation = 0;
  /** 다른 곳의 새 발급으로 밀려났다(위 5) — `invalidateBrokerTokens`가 풀 때까지 getToken은 바로 던진다. */
  let revoked = false;

  const set = resetters.get(opts.broker) ?? new Set<() => void>();
  resetters.set(opts.broker, set);
  set.add(() => {
    generation++;
    cached = null;
    inFlight = null;
    revoked = false;
  });

  async function readPersisted(hash: string, gen: number): Promise<(IssuedToken & { keyHash: string }) | null> {
    if (!opts.persist) return null;
    const p = await store().read();
    if (gen !== generation || !p || typeof p.accessToken !== 'string' || !(p.expiresAt > Date.now())) return null;
    if (p.keyHash !== undefined && p.keyHash !== hash) return null;
    const token = { accessToken: p.accessToken, expiresAt: p.expiresAt, keyHash: hash };
    if (p.keyHash === undefined) await store().write(token); // 해시 없는 예전 파일 — 지금 키로 표시해 둔다
    return token;
  }

  function startIssue(creds: C, hash: string, gen: number): Promise<string> {
    const promise = (async () => {
      const t = await opts.issue(creds);
      if (gen === generation) {
        cached = { accessToken: t.accessToken, expiresAt: t.expiresAt, keyHash: hash };
        // 저장 실패로 호출을 실패시키면 받은 토큰을 버리고 다시 발급하게 된다(토스는 이전 토큰 무효, NH는 발급마다 보안 알림).
        // 메모리 토큰으로 계속 쓰고 경고만 남긴다 — 다음 실행 때 한 번 더 발급될 뿐이다.
        if (opts.persist) {
          try {
            await store().write(cached);
          } catch (err) {
            console.warn(`[${opts.broker}] 토큰 파일 저장 실패 — 이번 실행 동안은 메모리 토큰을 씁니다:`, (err as Error).message);
          }
        }
      }
      return t.accessToken;
    })();
    const entry = { hash, gen, promise };
    inFlight = entry;
    promise
      .finally(() => {
        if (inFlight === entry) inFlight = null;
      })
      .catch(() => {
        /* 오류는 promise를 기다리는 호출부가 받는다 */
      });
    return promise;
  }

  async function getToken(staleToken?: string): Promise<string> {
    // 밀려난 동안은 자격증명 읽기·발급·네트워크 없이 끊는다(위 5).
    if (revoked) throw new BrokerTokenRevokedError(opts.broker);
    // 세대는 맨 앞에서 잡는다 — 아래 await 사이에 무효화되면 이전 키로 받은 토큰을 캐시·파일에 남기지 않게(위 4).
    const gen = generation;
    const creds = await opts.loadCreds();
    const hash = await credentialKeyHash(opts.keyOf(creds));
    if (!cached || cached.keyHash !== hash || !(cached.expiresAt > Date.now())) {
      cached = null;
      const persisted = await readPersisted(hash, gen);
      // 파일을 읽는 사이 다른 요청의 발급이 끝나 cached가 채워졌으면 그쪽(더 새 것)을 둔다.
      if (!cached) cached = persisted;
    }
    // 그사이 무효화됐다 — 읽은 자격증명이 이전 것일 수 있으니 처음부터 다시(새 키로 읽고, 이전 키로 발급하지 않게).
    if (gen !== generation) return getToken(staleToken);
    // 기다리는 사이 다른 요청이 밀려남을 확인했다 — 발급하지 않는다.
    if (revoked) throw new BrokerTokenRevokedError(opts.broker);
    if (cached && cached.accessToken !== staleToken) return cached.accessToken;
    // 만료 전인 지금 토큰이 무효라는 보고 — 정책이 throw면 다시 발급하지 않고 밀려남으로 끊는다(위 5).
    if (
      staleToken !== undefined &&
      cached?.accessToken === staleToken &&
      cached.expiresAt > Date.now() &&
      brokerDeps().tokenRevocation?.[opts.broker] === 'throw'
    ) {
      revoked = true;
      throw new BrokerTokenRevokedError(opts.broker);
    }
    // 진행 중인 발급이 같은 키·같은 세대면 같이 기다린다 — 그 결과는 staleToken과 다른 새 토큰이다.
    if (inFlight && inFlight.hash === hash && inFlight.gen === gen) return inFlight.promise;
    return startIssue(creds, hash, gen);
  }

  async function hasCachedToken(minRemainingMs = 0): Promise<boolean> {
    if (revoked || !cached) return false;
    const hash = await credentialKeyHash(opts.keyOf(await opts.loadCreds()));
    // 기다리는 사이 무효화되거나 밀려났을 수 있어 지금 값을 다시 본다
    return !revoked && cached !== null && cached.keyHash === hash && cached.expiresAt - Date.now() > minRemainingMs;
  }

  return { creds: opts.loadCreds, getToken, hasCachedToken };
}
