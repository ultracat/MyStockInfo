import { SealedValueStore } from '../sealedValueStore';

// OpenDART(금융감독원 전자공시) 인증키 — **사용자가 직접 발급받아 설정에 넣는다**. 이용약관 제19조가 인증키를 남이 쓰게 하는 것을 금지하므로
// 앱에 넣어 배포하지 않는다. 저장·백업은 한국수출입은행 키와 같다(fx/eximbankKey.ts): OS 키체인 봉투, 비밀번호 백업에만 포함.

export const DART_KEY_FILE = 'dart-key.json';

const store = new SealedValueStore<string>(
  DART_KEY_FILE,
  (raw) => {
    const key = (raw as { authKey?: unknown } | null)?.authKey;
    return typeof key === 'string' && key ? key : null;
  },
  (authKey) => ({ authKey })
);

export const hasDartKey = (): boolean => store.exists();
/** 저장된 키(복호화). 없거나 풀 수 없으면 null. */
export const getDartKey = (): Promise<string | null> => store.read();
/** 안전하게 암호화할 수 없으면 SecureStorageUnavailableError를 던진다. */
export const setDartKey = (authKey: string): Promise<void> => store.write(authKey);
export const clearDartKey = (): void => store.clear();
