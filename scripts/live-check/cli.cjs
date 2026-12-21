#!/usr/bin/env node
/* eslint-disable */
// 실서버 점검 단독 실행 — `npm run build` 뒤 `npm run check:<증권사>` (`-- --record`로 응답 모양 기록).
//
// 자격증명(둘 중 하나, 환경변수가 우선):
//   - 환경변수 KBA_<증권사>_<필드>  예: KBA_KIS_APPKEY, KBA_KIS_APPSECRET, KBA_KIS_ACCOUNTNUMBER, KBA_KIS_ACCOUNTPRODUCTCODE
//     (필드 이름은 CREDENTIAL_FIELDS의 key를 대문자로)
//   - 패키지 루트의 live-check.credentials.json  예: { "kis": { "appKey": "...", "appSecret": "...", "accountNumber": "12345678", "accountProductCode": "01" } }
//     (gitignore됨 — 커밋하지 말 것)
// 토큰: .live-check/tokens/에 암호화 저장(createEncryptedFileStore). 키는 환경변수 KBA_TOKEN_KEY(32바이트 base64,
//   만들기: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"). 키를 토큰 파일 옆에 두지 말 것.
//
// ⚠ 토큰 충돌: 같은 계정·앱키를 다른 프로그램과 번갈아 쓰면 토큰이 갈린다 — 토스는 계정당 토큰 1개라 서로 끊고, KIS는 하루 발급 제한,
//   NH는 재발급마다 계좌주에게 보안 알림. 가능하면 다른 프로그램과 **다른 앱키**를 쓴다. 토스는 시작 전에 확인을 받는다.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');

const PKG = path.join(__dirname, '..', '..');
const DIST = path.join(PKG, 'dist');

async function main() {
  const broker = process.argv[2];
  const record = process.argv.includes('--record');
  if (!fs.existsSync(path.join(DIST, 'index.js'))) throw new Error('dist가 없습니다 — 먼저 npm run build');
  const lib = require(DIST);
  const stores = require(path.join(DIST, 'stores'));
  if (!broker || !lib.CREDENTIAL_FIELDS[broker]) throw new Error(`증권사를 주세요: ${Object.keys(lib.CREDENTIAL_FIELDS).join('|')}`);
  if (!fs.existsSync(path.join(__dirname, `${broker}.cjs`))) throw new Error(`${broker} 점검은 아직 없습니다`);

  const fileCreds = (() => {
    const f = path.join(PKG, 'live-check.credentials.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  })();
  const credsFor = (b) => {
    const fields = lib.CREDENTIAL_FIELDS[b] || [];
    const fromEnv = Object.fromEntries(
      fields.map((f) => [f.key, process.env[`KBA_${b.toUpperCase()}_${f.key.toUpperCase()}`]]).filter(([, v]) => v)
    );
    const merged = { ...(fileCreds[b] || {}), ...fromEnv };
    return fields.every((f) => f.optional || merged[f.key]) && Object.keys(merged).length ? merged : null;
  };

  if (!process.env.KBA_TOKEN_KEY) throw new Error('KBA_TOKEN_KEY(32바이트 base64)를 환경변수로 주세요 — 토큰을 암호화해 저장합니다');
  if (broker === 'toss') {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('토스는 계정당 토큰이 1개입니다 — 진행하면 이 계정의 다른 연결(다른 프로그램)이 끊깁니다. 계속할까요? (y/N) ');
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return 0;
  }

  const work = path.join(PKG, '.live-check');
  const deps = {
    credentials: { get: async (b) => credsFor(b), has: (b) => credsFor(b) !== null },
    secretStore: stores.createEncryptedFileStore({ dir: path.join(work, 'tokens'), key: process.env.KBA_TOKEN_KEY }),
    cacheStore: stores.createPlainFileStore({ dir: path.join(work, 'cache') }).cacheStore,
  };
  const { runLiveCheck } = require('./core.cjs');
  const result = await runLiveCheck(broker, { deps, record });
  return result.fail ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`✖ ${e && e.message}`);
    process.exit(1);
  }
);
