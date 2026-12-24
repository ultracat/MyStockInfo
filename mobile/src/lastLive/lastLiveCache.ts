import type { Transport } from '@frontend/api';
import { API_BROKER_IDS } from '@frontend/brokers';
import type { BrokerId, HoldingPosition, StoredHolding } from '@frontend/types';

// "마지막 조회 값 보관" — 증권사에서 실시간 보유를 받을 때마다 그 값을 데이터 폴더의 `lastLive.json`에 남겨 두고,
// 나중에 그 증권사 조회가 통째로 안 될 때(허용 IP 밖의 토스·네트워크 없음·다른 기기에 밀려남 — 앱을 새로 켠 뒤에도)
// "마지막 조회 14:05 (3시간 전)"으로 대신 보인다. 무엇을 보일지(실시간 > 마지막 조회 > PC 기준)는 sheets/fallbackProvider.ts가 정한다.
//  - 증권사 + 계좌 단위로 저장, **성공한 조회만** 쓴다(실패·일부 시장 실패 응답은 쓰지 않아 앞의 온전한 값이 남는다).
//  - 모의투자 계좌는 남기지 않는다(합계에 넣지 않는 계좌). 계좌 목록을 받으면 목록에 없는 계좌의 값은 지운다.
//  - 계좌 목록(모의투자 제외)도 같이 적어 두고, **그 계좌가 모두 남아 있을 때만** 증권사 값을 내준다 — 계좌 일부만 남은 값을 증권사 전체처럼 보이면
//    빠진 계좌가 합계에서 조용히 사라진다(계좌 하나만 실패한 조회·보유 화면에서 계좌 하나만 본 첫 사용·새로 생긴 계좌).
//  - 그 증권사 키를 바꾸거나 지우면 그 증권사 값을 지운다(다른 사람·다른 계좌의 값일 수 있다).
//  - 데이터 폴더 안이라 "이 기기 데이터 초기화(키 유지)"가 함께 지우고, 백업 제외도 그대로 적용된다. 평문이다(보유·계좌 id — sheetFallback.json과 같은 수준).
// 노트: mobile/notes/모바일-골격.md "마지막 조회 값 보관"

export const LAST_LIVE_FILE = 'lastLive.json';

export interface LastLiveAccount {
  /** 이 계좌 보유를 증권사에서 받은 시각(ISO). */
  fetchedAt: string;
  positions: HoldingPosition[];
}

export interface LastLiveFile {
  version: 1;
  /** 증권사 → 마지막으로 받은 계좌 목록의 계좌 id(모의투자 제외). 없으면 그 증권사 값은 쓰지 않는다(무엇이 빠졌는지 알 수 없다). */
  expected?: Partial<Record<BrokerId, string[]>>;
  brokers: Partial<Record<BrokerId, Record<string, LastLiveAccount>>>;
}

export const EMPTY_LAST_LIVE: LastLiveFile = { version: 1, expected: {}, brokers: {} };

/** 증권사 하나의 마지막 조회 값 — 계좌들의 행을 모으고, 시각은 **가장 오래된** 계좌의 것(표시·PC 값과의 비교를 보수적으로). */
export interface LastLiveBroker {
  fetchedAt: string;
  rows: StoredHolding[];
}

export interface LastLiveCache {
  /** 계좌 하나의 성공한 조회를 남긴다. */
  record(broker: BrokerId, accountId: string, positions: HoldingPosition[], fetchedAt: string): void;
  /** 계좌 목록을 받았다 — `accountIds`(모의투자 제외)를 그 증권사의 계좌 목록으로 적고, 거기 없는 계좌의 값을 지운다(없어진 계좌·모의투자). */
  setAccounts(broker: BrokerId, accountIds: string[]): void;
  /** 그 증권사 값을 모두 지운다(키 변경·삭제). */
  clearBroker(broker: BrokerId): void;
  /**
   * 남겨 둔 값 — 계좌 목록을 모르거나, 목록의 계좌 중 하나라도 받은 적이 없거나, 파일 모양이 틀리면 null(증권사 전체가 온전할 때만).
   * 계좌는 다 있는데 보유가 없었으면 빈 `rows`.
   */
  read(broker: BrokerId): LastLiveBroker | null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function validPosition(p: unknown): p is HoldingPosition {
  const r = p as Partial<HoldingPosition> | null;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.symbol === 'string' &&
    typeof r.name === 'string' &&
    isNum(r.quantity) &&
    isNum(r.lastPrice) &&
    isNum(r.purchaseAmount) &&
    isNum(r.marketValue) &&
    isNum(r.profitLossAmount)
  );
}

function validAccount(a: unknown): a is LastLiveAccount {
  const r = a as Partial<LastLiveAccount> | null;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.fetchedAt === 'string' &&
    !Number.isNaN(new Date(r.fetchedAt).getTime()) &&
    Array.isArray(r.positions) &&
    r.positions.every(validPosition)
  );
}

function brokersOf(file: LastLiveFile | null): LastLiveFile['brokers'] {
  const b = file?.brokers;
  return file?.version === 1 && b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}

function expectedOf(file: LastLiveFile | null): Partial<Record<BrokerId, string[]>> {
  const e = file?.expected;
  if (file?.version !== 1 || !e || typeof e !== 'object' || Array.isArray(e)) return {};
  return Object.fromEntries(
    Object.entries(e).filter(([, ids]) => Array.isArray(ids) && ids.every((id) => typeof id === 'string')),
  ) as Partial<Record<BrokerId, string[]>>;
}

function accountsOf(file: LastLiveFile | null, broker: BrokerId): Record<string, LastLiveAccount> {
  const a = brokersOf(file)[broker];
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {};
}

/** `store`는 저장소 하나(`stores.store(LAST_LIVE_FILE, EMPTY_LAST_LIVE, { onCorrupt: 'reset' })`) — 읽은 객체는 고치지 않고 새로 만들어 쓴다. */
export function createLastLiveCache(store: { read(): LastLiveFile | null; write(value: LastLiveFile): void }): LastLiveCache {
  /** `expected`: undefined = 그대로, null = 지움. */
  const writeBroker = (broker: BrokerId, accounts: Record<string, LastLiveAccount> | null, expected?: string[] | null) => {
    const file = store.read();
    const brokers = { ...brokersOf(file) };
    if (accounts && Object.keys(accounts).length > 0) brokers[broker] = accounts;
    else delete brokers[broker];
    const exp = { ...expectedOf(file) };
    if (expected === null) delete exp[broker];
    else if (expected !== undefined) exp[broker] = expected;
    store.write({ version: 1, expected: exp, brokers });
  };
  return {
    record(broker, accountId, positions, fetchedAt) {
      writeBroker(broker, { ...accountsOf(store.read(), broker), [accountId]: { fetchedAt, positions } });
    },
    setAccounts(broker, accountIds) {
      const file = store.read();
      const cur = accountsOf(file, broker);
      const kept = Object.fromEntries(Object.entries(cur).filter(([id]) => accountIds.includes(id)));
      const prev = expectedOf(file)[broker];
      const sameList = prev !== undefined && prev.length === accountIds.length && prev.every((id, i) => id === accountIds[i]);
      if (!sameList || Object.keys(kept).length !== Object.keys(cur).length) writeBroker(broker, kept, [...accountIds]);
    },
    clearBroker(broker) {
      const file = store.read();
      if (brokersOf(file)[broker] !== undefined || expectedOf(file)[broker] !== undefined) writeBroker(broker, null, null);
    },
    read(broker) {
      const file = store.read();
      const expected = expectedOf(file)[broker];
      const all = accountsOf(file, broker);
      // 계좌 목록을 모르거나(무엇이 빠졌는지 모름) 목록의 계좌가 하나라도 없거나 모양이 틀리면 그 증권사 값은 쓰지 않는다(일부 계좌만으로 합계를 내지 않게).
      if (!expected || expected.length === 0) return null;
      if (!expected.every((id) => Object.prototype.hasOwnProperty.call(all, id) && validAccount(all[id]))) return null;
      const entries = expected.map((id) => [id, all[id]] as const);
      let oldest = entries[0][1].fetchedAt;
      const rows: StoredHolding[] = [];
      for (const [accountId, a] of entries) {
        if (new Date(a.fetchedAt).getTime() < new Date(oldest).getTime()) oldest = a.fetchedAt;
        for (const p of a.positions) {
          rows.push({
            broker,
            accountId,
            symbol: p.symbol,
            name: p.name,
            market: p.market ?? null,
            currency: p.currency ?? null,
            quantity: p.quantity,
            lastPrice: p.lastPrice,
            averagePurchasePrice: isNum(p.averagePurchasePrice) ? p.averagePurchasePrice : 0,
            purchaseAmount: p.purchaseAmount,
            marketValue: p.marketValue,
            profitLossAmount: p.profitLossAmount,
            profitLossRate: isNum(p.profitLossRate) ? p.profitLossRate : 0,
            commission: p.commission ?? null,
            tax: p.tax ?? null,
            memo: p.memo ?? null,
            updatedAt: a.fetchedAt,
          });
        }
      }
      return { fetchedAt: oldest, rows };
    },
  };
}

type Target =
  | { kind: 'portfolio'; broker: BrokerId; accountId: string }
  | { kind: 'accounts'; broker: BrokerId }
  | { kind: 'credentials'; broker: BrokerId };

const isApiBroker = (b: string): b is BrokerId => (API_BROKER_IDS as readonly string[]).includes(b);

/** 이 요청이 보관과 관련 있는지 — 보유 조회·계좌 목록·키 저장/삭제. 경로는 frontend/src/api.ts가 만드는 모양 그대로. */
function classify(method: string, path: string): Target | null {
  let seg: string[];
  try {
    seg = path.split(/[?#]/, 1)[0].split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (method === 'GET' && seg.length === 3 && seg[0] === 'holdings' && isApiBroker(seg[1])) return { kind: 'portfolio', broker: seg[1], accountId: seg[2] };
  if (method === 'GET' && seg.length === 2 && seg[0] === 'accounts' && isApiBroker(seg[1])) return { kind: 'accounts', broker: seg[1] };
  if ((method === 'POST' || method === 'DELETE') && seg.length === 3 && seg[0] === 'settings' && seg[1] === 'credentials' && isApiBroker(seg[2])) {
    return { kind: 'credentials', broker: seg[2] };
  }
  return null;
}

/**
 * 전송을 감싸 지나가는 응답으로 보관을 맞춘다(응답은 그대로 돌려준다 — 화면 동작은 바뀌지 않는다):
 *  - `GET /holdings/:broker/:accountId` 200 → 그 계좌 값을 남긴다. 일부 시장만 받은 응답(`failedMarkets`)과 모의투자 계좌는 남기지 않는다.
 *  - `GET /accounts/:broker` 200 → 계좌 목록(모의투자 제외)을 적고, 목록에 없는 계좌·모의투자 계좌의 값을 지운다.
 *  - `POST`·`DELETE /settings/credentials/:broker` 성공 → 그 증권사 값을 지운다. 세대 번호를 요청 **시작**과 **성공으로 끝난 때** 두 번 올려,
 *    그 전에 시작한 조회도 요청이 진행되는 동안 시작한 조회도(둘 다 옛 키일 수 있다) 응답을 남기지 않는다.
 * 보관 쪽 오류는 삼킨다(조회 자체는 성공이다) — 오류 종류만 남긴다.
 */
export function withLastLiveCache(inner: Transport, cache: LastLiveCache, now: () => number = Date.now): Transport {
  const generation = new Map<BrokerId, number>();
  const paper = new Map<BrokerId, Set<string>>();
  const genOf = (b: BrokerId) => generation.get(b) ?? 0;
  return async (method, path, body) => {
    const target = classify(method, path);
    if (!target) return inner(method, path, body);
    if (target.kind === 'credentials') generation.set(target.broker, genOf(target.broker) + 1);
    const gen = genOf(target.broker);
    const res = await inner(method, path, body);
    try {
      const ok = res.status >= 200 && res.status < 300;
      if (target.kind === 'credentials') {
        if (ok) {
          // 저장이 진행되는 동안 옛 키로 시작한 조회가 지운 뒤에 끝나도 다시 남지 않게 한 번 더 올린다
          generation.set(target.broker, genOf(target.broker) + 1);
          cache.clearBroker(target.broker);
          paper.delete(target.broker);
        }
      } else if (ok && gen === genOf(target.broker)) {
        if (target.kind === 'accounts' && Array.isArray(res.json)) {
          const list = res.json as { id?: unknown; paper?: unknown }[];
          const ids = list.filter((a) => typeof a?.id === 'string').map((a) => a.id as string);
          const paperIds = list.filter((a) => a?.paper === true && typeof a.id === 'string').map((a) => a.id as string);
          // 모의투자를 뺀 목록(?paper 없음)은 모의투자 계좌를 모른다 — 알던 것을 잊지 않게 더하기만 한다.
          if (paperIds.length > 0) paper.set(target.broker, new Set([...(paper.get(target.broker) ?? []), ...paperIds]));
          // 모의투자를 뺀 목록에도, 전에 모의투자로 알게 된 계좌가 섞여 올 일은 없지만 한 번 더 걸러 둔다
          const known = paper.get(target.broker);
          cache.setAccounts(target.broker, ids.filter((id) => !paperIds.includes(id) && !known?.has(id)));
        } else if (target.kind === 'portfolio' && !paper.get(target.broker)?.has(target.accountId)) {
          const p = res.json as { positions?: unknown; failedMarkets?: unknown } | null;
          const partial = Array.isArray(p?.failedMarkets) && p.failedMarkets.length > 0;
          if (p && Array.isArray(p.positions) && !partial) {
            if (p.positions.every(validPosition)) {
              cache.record(target.broker, target.accountId, p.positions, new Date(now()).toISOString());
            } else {
              // 모양이 틀린 행이 있으면 그 계좌는 남기지 않는다 — 증권사·내용은 적지 않고 사실만(기기 로그는 다른 도구가 볼 수 있다)
              console.warn('[lastLive] 보유 응답 모양이 예상과 달라 남기지 않았습니다.');
            }
          }
        }
      }
    } catch (err) {
      console.error('[lastLive] 마지막 조회 값을 남기지 못했습니다:', err instanceof Error ? err.name : typeof err);
    }
    return res;
  };
}
