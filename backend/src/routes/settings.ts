import { Router } from 'express';
import { credentialsResetNotice, listInsecureBrokers } from '../credentials';
import { SECURE_STORAGE_UNAVAILABLE_MESSAGE, getSecureStorageState, SecureStorageUnavailableError } from '../secureStorage';
import { hasInsecureTokens } from '../google/store';
import { clearEximbankAuthKey, hasEximbankAuthKey, setEximbankAuthKey } from '../fx/eximbankKey';
import { checkEximbankAuthKey } from '../fx/eximbankClient';

// 1단계(환율 설정·자격증명 상태/정보/필드·저장·삭제)는 코어로 옮겼다 — core/routes/marketSettings.ts. 여기는 보안 저장 상태·수출입은행 키만.

export const settingsRouter = Router();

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
