import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import type { BrokerId } from '../brokers/src/types';
import { ensureBrokersConfigured } from './brokerSetup';
import { invalidateBrokerTokens } from '../brokers/src/tokenManager';
import { getSecureStorageState, openJson, sealJson, type StoredEnvelope } from './secureStorage';

// 봉투 형식·암호화 가능 여부 판단은 secureStorage.ts가 한다(google/store.ts와 공용).
type CredentialsFile = Partial<Record<BrokerId, StoredEnvelope>>;

function store() {
  return new JsonStore<CredentialsFile>('credentials.json', getDataDir(), {});
}

/**
 * Each broker needs a different set of credential fields (Toss: client
 * ID/secret; KIS: app key/secret + account number/product code — see
 * brokers/credentialFields.ts), so this stores an arbitrary field map per
 * broker rather than a fixed shape.
 */
export async function setCredentialFields(broker: BrokerId, fields: Record<string, string>): Promise<void> {
  // 키링 없는 Linux 등 안전하게 암호화할 수 없으면 여기서 던진다
  // (SecureStorageUnavailableError — routes/settings.ts가 409로 바꾼다).
  const stored = await sealJson(JSON.stringify(fields));
  const changed = await changedFromStored(broker, fields);
  store().update((current) => ({ ...current, [broker]: stored }));
  // 값이 바뀌었으면 이전 키로 받은 접속 토큰(메모리·<브로커>-token.json)을 버린다 — brokers/tokenManager.ts.
  // 같은 값을 다시 저장한 것뿐이면 그대로 둔다(NH는 재발급마다 계좌주에게 보안 알림, KIS·DB는 발급 빈도 제한).
  // 저장된 값이 없던 경우(처음 입력)도 그대로 둔다 — 지울 때(clearCredential) 이미 무효화했고, 남은 토큰이 있어도
  // 토큰 관리자가 앱키 해시로 다른 키의 토큰을 거른다.
  if (changed) {
    ensureBrokersConfigured();
    invalidateBrokerTokens(broker);
  }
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
  invalidateBrokerTokens(broker);
}

export function listConfiguredBrokers(): BrokerId[] {
  return Object.keys(store().read()) as BrokerId[];
}
