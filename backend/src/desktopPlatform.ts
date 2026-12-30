import fs from 'node:fs';
import path from 'node:path';
import { isPlatformConfigured, setPlatform, type KvStore, type Platform, type SecretName, type StoreOptions } from './core/platform';
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { cacheStockName, getCachedStockName } from './db/stockNames';
import { DIVIDENDS_FILE, migrateKrwDividendSymbols, type DividendRecord } from './db/dividends';
import { migrateKisDomesticTradeIds, migrateKrwTradeSymbols, splitSharedTradeIds, TRADES_FILE, type StoredTrade } from './db/tradesStore';
import { MONTHLY_CLOSE_CACHE_FILE } from './db/monthlyCloseCache';
import { clearCredential, getCredentialFields, hasCredential, listConfiguredBrokers, setCredentialFields } from './credentials';
import { isApiBrokerId } from './brokerIds';
import { clearEximbankAuthKey, getEximbankAuthKey, setEximbankAuthKey } from './fx/eximbankKey';
import { sendNotification } from './alerts';
import { keepAccountListsOnDisk } from './savedAccountLists';

// 데스크톱(Electron 메인·단독 dev 실행·테스트)의 Platform — 코어가 쓰는 저장소·종목명 캐시·자격증명·알림을 지금 구현 그대로 잇는다.
// 데스크톱 전용 부작용(옛 데이터 이관·옛 파일 정리)도 여기서 한다 — 코어 db 모듈이 node:fs를 모르게.

// ─── trades.json·dividends.json: 옛 행 한 번만 이관(KIS 국내 체결 id, 앞자리 0이 빠진 원화 종목코드, 한 id를 나눠 가진 거래 — 변환은 db/*.ts의 migrate…) ─────
// 백업을 복원해도 파일을 새로 읽으므로 옛 백업의 행도 다시 이관된다.
// 저장소를 열 때마다 검사하되 같은 배열(JsonStore 캐시가 돌려준 같은 참조)은 다시 검사하지 않는다 — 바뀐 게 있을 때만 한 번 쓴다.
const migrationChecked = new WeakSet<object>();

function migrateTradesOnOpen(s: JsonStore<StoredTrade[]>): void {
  const current = s.read();
  if (migrationChecked.has(current)) return;
  const withIds = migrateKisDomesticTradeIds(current) ?? current;
  const withSymbols = migrateKrwTradeSymbols(withIds) ?? withIds;
  const migrated = splitSharedTradeIds(withSymbols) ?? withSymbols;
  if (migrated !== current) {
    s.write(migrated);
    migrationChecked.add(migrated);
    console.log(`[trades-store] 옛 매매내역의 체결 id·종목코드를 고쳤습니다(${current.length - migrated.length}건 중복 정리).`);
  } else {
    migrationChecked.add(current);
  }
}

function migrateDividendsOnOpen(s: JsonStore<DividendRecord[]>): void {
  const current = s.read();
  if (migrationChecked.has(current)) return;
  const migrated = migrateKrwDividendSymbols(current);
  if (migrated) s.write(migrated);
  migrationChecked.add(migrated ?? current);
}

// ─── 월말 종가 캐시: 옛 파일 지우기 ─────────────────────────────────────────────────────────────────────
// v2(2026-11-19): **실제 가격(`adjusted=false`)** 종가. 예전 `monthly-close-cache.json`은 토스 기본값(수정주가)이라 분배금 많은 ETF의 지난 달
// 종가가 낮게 들어 있다 — 새 파일로 다시 받고 옛 파일은 처음 열 때 지운다(그대로 두면 백업에 쓸모없는 사본이 따라간다).
const MONTHLY_CLOSE_LEGACY_FILE = 'monthly-close-cache.json';
let monthlyCloseLegacyRemoved = false;

function removeLegacyMonthlyCloseOnce(): void {
  if (monthlyCloseLegacyRemoved) return;
  monthlyCloseLegacyRemoved = true;
  try {
    fs.rmSync(path.join(getDataDir(), MONTHLY_CLOSE_LEGACY_FILE), { force: true });
  } catch {
    // 못 지워도 안 읽으니 상관없다
  }
}

// ─── 사용자 비밀값: 이름별로 지금 저장 파일을 그대로 잇는다 ───────────────────────────────────────────────────────
// 'eximbank-key' → fx/eximbankKey.ts(`eximbank-key.json` 키체인 봉투 — 처음 읽을 때 옛 평문 settings.json 키 이관도 그쪽이 한다).
async function getSecret(name: SecretName): Promise<string | null> {
  switch (name) {
    case 'eximbank-key':
      return getEximbankAuthKey();
  }
}

async function setSecret(name: SecretName, value: string | null): Promise<void> {
  switch (name) {
    case 'eximbank-key':
      if (value === null) clearEximbankAuthKey();
      else await setEximbankAuthKey(value);
      return;
  }
}

function createDesktopPlatform(): Platform {
  return {
    // 부를 때마다 새로 만든다 — getDataDir()를 늦게 부르게(테스트가 MYSTOCK_DATA_DIR를 먼저 정한다). 파싱 결과는 JsonStore가 경로별로 캐시한다.
    store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T> {
      if (fileName === MONTHLY_CLOSE_CACHE_FILE) removeLegacyMonthlyCloseOnce();
      const s = new JsonStore<T>(fileName, getDataDir(), initial, opts);
      if (fileName === TRADES_FILE) migrateTradesOnOpen(s as unknown as JsonStore<StoredTrade[]>);
      if (fileName === DIVIDENDS_FILE) migrateDividendsOnOpen(s as unknown as JsonStore<DividendRecord[]>);
      return s;
    },
    stockNames: { get: getCachedStockName, put: cacheStockName },
    credentials: {
      has: hasCredential,
      list: () => listConfiguredBrokers().filter(isApiBrokerId),
      get: getCredentialFields,
      set: setCredentialFields,
      clear: async (broker) => clearCredential(broker),
    },
    secrets: { get: getSecret, set: setSecret },
    notify: (title, body) => sendNotification(title, body),
  };
}

/** 데스크톱 Platform을 설치한다 — 이미 설정됐으면 아무것도 안 한다. createApp()·test/setup.ts·실서버 점검 스크립트가 부른다. */
export function ensureDesktopPlatform(): void {
  if (isPlatformConfigured()) return;
  setPlatform(createDesktopPlatform());
  keepAccountListsOnDisk();
}
