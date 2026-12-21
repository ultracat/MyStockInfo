import { Router } from 'express';
import { credentialsResetNotice, listInsecureBrokers } from '../credentials';
import { platform } from '../core/platform';
import { getSecureStorageState, SECURE_STORAGE_UNAVAILABLE_MESSAGE, SecureStorageUnavailableError } from '../secureStorage';
import { hasInsecureTokens } from '../google/store';
import { getSettings, setUsdKrwRate } from '../db/settings';
import { CREDENTIAL_FIELDS as API_CREDENTIAL_FIELDS, type CredentialFieldSpec } from '@ultracat/korea-broker-api';
import { BROKER_IDS } from '../knownBrokers';
import { isApiBrokerId, type BrokerId } from '../brokerIds';

import { clearEximbankAuthKey, hasEximbankAuthKey, setEximbankAuthKey } from '../fx/eximbankKey';
import { checkEximbankAuthKey } from '../fx/eximbankClient';

// 삼성·미래에셋은 API 연동이 없어(CSV 전용) 자격증명 필드가 없다 — 증권사 모듈은 API 증권사만 알아서 앱이 빈 목록을 채운다(응답 키는 그대로).
const CREDENTIAL_FIELDS: Record<BrokerId, CredentialFieldSpec[]> = { ...API_CREDENTIAL_FIELDS, samsung: [], mirae: [] };

function isBrokerId(value: string): value is BrokerId {
  return (BROKER_IDS as string[]).includes(value);
}

// 자격증명은 Platform을 거친다(데스크톱: credentials.ts 그대로). CSV 전용(삼성·미래에셋)은 저장 라우트가 400으로 막아 키가 있을 수 없다 — 늘 "없음".
function hasCredential(broker: BrokerId): boolean {
  return isApiBrokerId(broker) && platform().credentials.has(broker);
}

export const settingsRouter = Router();

settingsRouter.get('/credentials', (_req, res) => {
  const status = Object.fromEntries(BROKER_IDS.map((b) => [b, hasCredential(b)]));
  res.json(status);
});

// 설정 화면 경고 배너용 — 키링 없는 Linux 등에서는 자격증명/Google 연결 저장을
// 거부하므로(secureStorage.ts) 화면이 먼저 이유와 해결 방법을 보여준다.
// ⚠ 키체인을 거치는 함수는 전부 비동기다(safeStorage 비동기 API) — express 4는 async 핸들러의 예외를 잡지 못하므로
// 실패는 next(err)로 넘긴다(server.ts의 마지막 오류 처리기가 JSON으로 응답).
settingsRouter.get('/secure-storage', async (_req, res, next) => {
  try {
    const state = await getSecureStorageState();
    res.json({
      available: state.kind !== 'unavailable',
      message: state.kind === 'unavailable' ? SECURE_STORAGE_UNAVAILABLE_MESSAGE : null,
      linuxBackend: state.kind === 'unavailable' ? state.linuxBackend : null,
      insecureBrokers: await listInsecureBrokers(),
      insecureGoogle: await hasInsecureTokens().catch(() => false),
      // 손상돼 격리된 키 파일 — 다시 입력하라는 안내(credentials.ts). 없으면 null.
      credentialsResetNotice: credentialsResetNotice(),
    });
  } catch (err) {
    next(err);
  }
});

// ---- 한국수출입은행 환율 API 인증키(사용자 입력, fx/eximbankKey.ts) — 값은 절대 돌려주지 않는다(있는지만).
settingsRouter.get('/eximbank-key', async (_req, res, next) => {
  try {
    res.json({ configured: await hasEximbankAuthKey() });
  } catch (err) {
    next(err);
  }
});

settingsRouter.post('/eximbank-key', async (req, res, next) => {
  const authKey = typeof req.body?.authKey === 'string' ? req.body.authKey.trim() : '';
  // 발급 키는 영문·숫자 32자 안팎 — 붙여 넣다 섞인 공백·따옴표 같은 것만 거른다.
  if (!/^[A-Za-z0-9]{16,64}$/.test(authKey)) {
    return res.status(400).json({ error: '인증키 형식이 올바르지 않습니다. 한국수출입은행에서 발급받은 인증키(영문·숫자)를 그대로 붙여 넣어 주세요.' });
  }
  const check = await checkEximbankAuthKey(authKey);
  if (check === 'invalid') {
    return res.status(400).json({ error: '한국수출입은행이 이 인증키를 거부했습니다. 키를 다시 확인해 주세요(발급 직후엔 사용 가능해지기까지 시간이 걸릴 수 있습니다).' });
  }
  try {
    await setEximbankAuthKey(authKey);
  } catch (err) {
    if (err instanceof SecureStorageUnavailableError) return res.status(409).json({ error: err.message });
    return next(err);
  }
  // 'limit'(오늘 한도 마감)·'unreachable'(확인 실패)은 키 자체가 틀렸다는 뜻이 아니라 저장은 한다.
  res.json({
    configured: true,
    verified: check === 'ok',
    warning:
      check === 'limit'
        ? '오늘 호출 한도가 다 찼다고 응답했습니다. 키는 저장했고, 내일부터 조회됩니다.'
        : check === 'unreachable'
          ? '지금 한국수출입은행에 연결하지 못해 키를 확인하지 못했습니다. 키는 저장했습니다.'
          : null,
  });
});

settingsRouter.delete('/eximbank-key', (_req, res) => {
  clearEximbankAuthKey();
  res.json({ configured: false });
});

settingsRouter.get('/credential-fields', (_req, res) => {
  res.json(CREDENTIAL_FIELDS);
});

// "증권사 연동 상태" 표에 계좌번호 같은 계좌 정보를 보여주기 위한 엔드포인트 —
// `secret: true`인 필드(appSecret 등)뿐 아니라 `kind !== 'account'`인 필드
// (appKey, Client ID 등 — 비밀은 아니지만 계좌 정보도 아님)도 뺀다. 그래서
// KIS의 계좌번호/상품코드, KB의 계좌번호처럼 "API 연동에 계좌 정보를 같이
// 입력해야 하는" 브로커에서만, 그 계좌 정보만 채워지고 나머지는 빈 객체.
settingsRouter.get('/credential-info', async (_req, res) => {
  const info: Partial<Record<BrokerId, Record<string, string>>> = {};
  for (const broker of BROKER_IDS) {
    if (!isApiBrokerId(broker) || !platform().credentials.has(broker)) continue;
    const spec = CREDENTIAL_FIELDS[broker].filter((f) => f.kind === 'account');
    if (spec.length === 0) continue;
    // 한 브로커를 못 풀어도(손상·다른 PC) 나머지는 보여 준다.
    const stored = await platform().credentials.get(broker).catch(() => null);
    if (!stored) continue;
    const nonSecret: Record<string, string> = {};
    for (const f of spec) {
      if (typeof stored[f.key] === 'string' && stored[f.key]) nonSecret[f.key] = stored[f.key];
    }
    if (Object.keys(nonSecret).length > 0) info[broker] = nonSecret;
  }
  res.json(info);
});

settingsRouter.post('/credentials/:broker', async (req, res, next) => {
  const { broker } = req.params;
  if (!isBrokerId(broker)) {
    return res.status(400).json({ error: `지원하지 않는 증권사입니다: ${broker}` });
  }

  const spec = CREDENTIAL_FIELDS[broker];
  if (spec.length === 0 || !isApiBrokerId(broker)) {
    return res.status(400).json({ error: `${broker}는 아직 지원되지 않습니다.` });
  }

  const fields = req.body?.fields ?? {};
  const missing = spec.filter((f) => typeof fields[f.key] !== 'string' || !fields[f.key]);
  if (missing.length > 0) {
    return res.status(400).json({
      error: `다음 항목이 필요합니다: ${missing.map((f) => f.label).join(', ')}`,
    });
  }

  const trimmed = Object.fromEntries(spec.map((f) => [f.key, String(fields[f.key]).trim()]));
  try {
    await platform().credentials.set(broker, trimmed);
  } catch (err) {
    if (err instanceof SecureStorageUnavailableError) return res.status(409).json({ error: err.message });
    return next(err);
  }
  res.status(204).end();
});

settingsRouter.delete('/credentials/:broker', async (req, res, next) => {
  const { broker } = req.params;
  if (!isBrokerId(broker)) {
    return res.status(400).json({ error: `지원하지 않는 증권사입니다: ${broker}` });
  }
  try {
    // CSV 전용은 저장된 키가 없다(저장 라우트가 막는다) — 지울 것 없이 204.
    if (isApiBrokerId(broker)) await platform().credentials.clear(broker);
  } catch (err) {
    return next(err);
  }
  res.status(204).end();
});

settingsRouter.get('/fx-rate', (_req, res) => {
  // 필요한 값만 골라 준다 — settings.json 전체를 그대로 돌려주면, 예전 버전이 평문으로 남긴 필드(eximbankAuthKey 등,
  // fx/eximbankKey.ts가 옮기기 전)까지 화면으로 나간다(2026-11-16 보안 점검).
  res.json({ usdKrwRate: getSettings().usdKrwRate ?? null });
});

settingsRouter.post('/fx-rate', (req, res) => {
  const { usdKrwRate } = req.body ?? {};
  if (usdKrwRate !== null && (typeof usdKrwRate !== 'number' || usdKrwRate <= 0)) {
    return res.status(400).json({ error: 'usdKrwRate는 양수 또는 null이어야 합니다.' });
  }
  res.json({ usdKrwRate: setUsdKrwRate(usdKrwRate).usdKrwRate ?? null });
});
