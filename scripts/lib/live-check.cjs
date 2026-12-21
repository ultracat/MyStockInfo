/* eslint-disable */
// 실서버 점검 스크립트(scripts/*-live-check.cjs) 공용 — Electron 준비, 앱 자격증명으로 증권사 패키지의 점검 본체 실행.
// 원칙: 계좌번호·금액·종목은 출력하지 않는다(필드 이름·건수·적요 같은 비개인 정보와 비율만).
const path = require('node:path');
const { execSync } = require('node:child_process');

const DIST = path.join(__dirname, '..', '..', 'backend', 'dist');
const BROKERS_DIST = path.join(__dirname, '..', '..', 'backend', 'brokers', 'dist');

/**
 * 점검 스크립트의 dist 경로 해석 — 'brokers/src/x.js'는 증권사 패키지 dist(backend/brokers/dist/x.js), 'src/x.js'는 backend/dist/src/x.js.
 * ⚠ 백엔드는 @ultracat/korea-broker-api(= backend/brokers/dist)를 쓴다 — 다른 사본을 부르면 모듈이 두 벌 생겨 configureBrokers 설정이 갈린다.
 */
function resolveBrokersDist(rel) {
  const prefix = 'brokers/src/';
  return rel.startsWith(prefix) ? path.join(BROKERS_DIST, rel.slice(prefix.length)) : path.join(DIST, rel);
}
/** `-- --record`: 점검하면서 실제 응답의 모양(값 없음)을 기록한다 — 기록·요약은 증권사 패키지의 core.cjs가 한다. */
const RECORD = process.argv.includes('--record');

/** MyStock 앱(개발 실행 또는 설치본)이 떠 있는지 — 토스처럼 토큰이 하나뿐인 증권사 점검 전에 확인한다. */
function isAppRunning() {
  try {
    const out = execSync('ps -axo pid=,command=', { encoding: 'utf8' });
    return out
      .split('\n')
      .filter((l) => !l.includes('live-check'))
      .some((l) => /electron\S*\s+\.\/src\/index\.cjs|MyStock\.app\/Contents\/MacOS\/MyStock\b/i.test(l));
  } catch {
    return false;
  }
}

/**
 * 증권사 점검 본체(backend/brokers/scripts/live-check/<broker>.cjs — 라이브러리와 같은 파일)를 앱 자격증명·토큰 저장소로 돌린다.
 * Electron을 앱과 같은 이름으로 띄워(같은 userData·키체인 항목) 앱 토큰을 그대로 쓴다 — 재발급 없음.
 * `extra(ctx)`: 앱 모듈까지 보는 점검(앱 전용)을 같은 기록·요약에 덧붙인다(앱 모듈은 ctx.appRequire로 — backend dist).
 */
function runBrokerCheck(broker, { extra } = {}) {
  const { app } = require('electron');
  app.setName('@mystock/electron'); // electron/src/main.ts와 같은 이름
  app.whenReady().then(async () => {
    let code = 1;
    try {
      require(resolveBrokersDist('src/desktopPlatform.js')).ensureDesktopPlatform(); // 앱 저장소·종목명 캐시를 쓰는 앱 모듈(ctx.appRequire)용 데스크톱 Platform
      require(resolveBrokersDist('src/brokerSetup.js')).ensureBrokersConfigured(); // 증권사 모듈에 자격증명·저장소 주입(브로커 모듈 require 전)
      const core = require(path.join(__dirname, '..', '..', 'backend', 'brokers', 'scripts', 'live-check', 'core.cjs'));
      const result = await core.runLiveCheck(broker, {
        record: RECORD,
        extra: extra && ((ctx) => extra({ ...ctx, appRequire: (p) => require(resolveBrokersDist(p)) })),
      });
      code = result.fail ? 1 : 0;
    } catch (e) {
      console.log(`✖ [FAIL] 점검 중단 — ${e && e.message}`);
    }
    app.exit(code);
  });
}

module.exports = { runBrokerCheck, isAppRunning, resolveBrokersDist, DIST, RECORD };
