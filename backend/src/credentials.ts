import fs from 'node:fs';
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { invalidatesTokensOnSave, invalidateTokensFor, type BrokerId } from './brokerIds';
import { ensureBrokersConfigured } from './brokerSetup';
import { getSecureStorageState, openJson, sealJson, type StoredEnvelope } from './secureStorage';

// 봉투 형식·암호화 가능 여부 판단은 secureStorage.ts가 한다(google/store.ts와 공용).
type CredentialsFile = Partial<Record<BrokerId, StoredEnvelope>>;

const FILE = 'credentials.json';

// 손상되면 'reset'(2026-12-09) — 격리본(`credentials.json.cache-corrupt-<시각>`)은 남기고 "키 없음"으로 계속한다. 예전 기본값 'block'은
// 사용자 데이터용인데, 이 파일엔 맞지 않았다: 격리 뒤 hasCredential까지 던져 대부분의 라우트가 500, 비밀번호 백업 복원도
// listConfiguredBrokers에서 실패, 하루 자동 백업은 영영 멈췄다(정작 credentials.json은 자동 백업에 들어가지도 않는다).
// 키는 사용자가 다시 입력하면 되는 값이고, 빈 상태로 덮어써도 잃는 데이터가 없다(격리본은 그대로) — credentialsResetNotice()가 안내한다.
function store() {
  return new JsonStore<CredentialsFile>(FILE, getDataDir(), {}, { onCorrupt: 'reset' });
}

/** 손상돼 격리된 키 파일이 있고 지금 저장된 키가 하나도 없으면 다시 입력하라는 안내 문구(설정 화면 배너용, routes/settings.ts). 아니면 null.
 *  예전 버전이 'block'으로 남긴 `.corrupt-` 격리본도 같이 본다. */
export function credentialsResetNotice(): string | null {
  if (listConfiguredBrokers().length > 0) return null;
  let names: string[];
  try {
    names = fs.readdirSync(getDataDir());
  } catch {
    return null;
  }
  // 이름 전체로 정렬하면 접두사 때문에 `.cache-corrupt-`가 늘 `.corrupt-`보다 앞서(오래된 것으로) 잡힌다 — 뒤의 시각(compactTimestamp, 사전순 = 시간순)으로 고른다.
  const stamp = (n: string) => n.slice(n.indexOf('corrupt-') + 'corrupt-'.length);
  const quarantined = names
    .filter((n) => n.startsWith(`${FILE}.corrupt-`) || n.startsWith(`${FILE}.cache-corrupt-`))
    .sort((a, b) => stamp(a).localeCompare(stamp(b)))
    .pop();
  if (!quarantined) return null;
  return (
    `저장된 API 키 파일(${FILE})이 손상되어 읽을 수 없어 데이터 폴더에 ${quarantined}(으)로 옮겨 두었습니다. ` +
    '설정 화면에서 증권사 API 키를 다시 입력해주세요.'
  );
}

/**
 * Each broker needs a different set of credential fields (Toss: client
 * ID/secret; KIS: app key/secret + account number/product code — see
 * brokers/credentialFields.ts), so this stores an arbitrary field map per
 * broker rather than a fixed shape.
 */
export async function setCredentialFields(broker: BrokerId, fields: Record<string, string>): Promise<{ changed: boolean }> {
  // 키링 없는 Linux 등 안전하게 암호화할 수 없으면 여기서 던진다
  // (SecureStorageUnavailableError — core/routes/marketSettings.ts가 409로 바꾼다).
  const stored = await sealJson(JSON.stringify(fields));
  const changed = await changedFromStored(broker, fields);
  store().update((current) => ({ ...current, [broker]: stored }));
  // 값이 바뀌었으면 이전 키로 받은 접속 토큰(메모리·<브로커>-token.json)을 버린다 — brokers/tokenManager.ts.
  // 같은 값을 다시 저장한 것뿐이면 그대로 둔다(NH는 재발급마다 계좌주에게 보안 알림, KIS·DB는 발급 빈도 제한).
  // 저장된 값이 없던 경우(처음 입력)도 그대로 둔다 — 지울 때(clearCredential) 이미 무효화했고, 남은 토큰이 있어도
  // 토큰 관리자가 앱키 해시로 다른 키의 토큰을 거른다.
  // 토스만 예외 — 저장하면 늘 버린다(규칙: brokerIds.ts invalidatesTokensOnSave — 모바일 CredentialsPort도 같은 함수를 쓴다).
  if (invalidatesTokensOnSave(broker, changed)) {
    ensureBrokersConfigured();
    invalidateTokensFor(broker);
  }
  return { changed };
}

async function changedFromStored(broker: BrokerId, fields: Record<string, string>): Promise<boolean> {
  if (!hasCredential(broker)) return false;
  try {
    const prev = await getCredentialFields(broker);
    if (!prev) return false;
    const keys = new Set([...Object.keys(prev), ...Object.keys(fields)]);
    for (const k of keys) if (prev[k] !== fields[k]) return true;
    return false;
  } catch {
    return true; // 풀 수 없으면 바뀐 것으로 본다
  }
}

/** 안전하지 않게 저장돼 있을 수 있는 브로커 — 설정 화면 경고용(routes/settings.ts).
 *  평문 봉투는 항상 포함하고, 지금 암호화가 안전하지 않으면(Linux `basic_text` 등)
 *  "암호화됨" 표시 항목도 그 약한 키로 쓰였을 수 있어 전부 포함한다. */
export async function listInsecureBrokers(): Promise<BrokerId[]> {
  const file = store().read();
  const weak = (await getSecureStorageState()).kind === 'unavailable';
  return (Object.keys(file) as BrokerId[]).filter((b) => file[b] && (weak || !file[b]!.encrypted));
}

// 복호화 결과 캐시 — KIS/KB는 API 요청 하나마다 requireCredentials()로 이
// 함수를 부르는데, 복호화는 OS 키체인을 거친다. 저장된 암호문(`data`)이 그대로면
// 결과도 같으므로 암호문 문자열을 키로 재사용한다 — 설정 화면에서 다시 저장하거나
// 지우면 암호문이 바뀌거나 사라져 자연히 다시 복호화된다(별도 무효화 불필요).
const decryptedCache = new Map<BrokerId, { data: string; fields: Record<string, string> }>();

export async function getCredentialFields(broker: BrokerId): Promise<Record<string, string> | null> {
  const stored = store().read()[broker];
  if (!stored) return null;

  const cached = decryptedCache.get(broker);
  if (cached && cached.data === stored.data) return { ...cached.fields };

  if (typeof stored.data !== 'string') {
    // Guards against a credentials.json entry written by an older/broken
    // schema (e.g. fields stored flat instead of the {data, encrypted}
    // envelope) — without this check, Buffer.from(undefined, 'base64')
    // throws a cryptic native TypeError instead of telling the user what
    // to do about it.
    throw new Error(
      `[credentials] "${broker}" 자격증명 데이터가 손상되었습니다. 설정 화면에서 자격증명을 다시 입력해주세요.`
    );
  }
  // 암호문인데 Electron 밖이면 openJson이 던진다(풀 방법이 없음).
  const { json, reseal } = await openJson(stored);
  const fields = JSON.parse(json) as Record<string, string>;
  // 평문으로 저장된 항목(키링이 없던 때)을 지금 암호화할 수 있게 됐거나, 키체인이 다시 암호화하라고 하면
  // 그 자리에서 다시 쓴다 — 평문이 디스크에 계속 남지 않게.
  if (reseal) {
    const resealed = await sealJson(json);
    // 다시 봉하는 사이 사용자가 키를 지우거나 바꿨으면 쓰지 않는다 — 지운 키가 되살아난다.
    if (store().read()[broker]?.data !== stored.data) return getCredentialFields(broker);
    store().update((current) => ({ ...current, [broker]: resealed }));
    decryptedCache.set(broker, { data: resealed.data, fields });
    return { ...fields };
  }
  decryptedCache.set(broker, { data: stored.data, fields });
  return { ...fields };
}

export function hasCredential(broker: BrokerId): boolean {
  return Boolean(store().read()[broker]);
}

export function clearCredential(broker: BrokerId): void {
  store().update((current) => {
    const next = { ...current };
    delete next[broker];
    return next;
  });
  // 키를 지우면 그 키로 받은 접속 토큰도 메모리·디스크에서 지운다(brokers/tokenManager.ts).
  ensureBrokersConfigured();
  invalidateTokensFor(broker);
}

export function listConfiguredBrokers(): BrokerId[] {
  return Object.keys(store().read()) as BrokerId[];
}
