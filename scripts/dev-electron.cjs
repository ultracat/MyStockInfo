#!/usr/bin/env node
// `npm run dev`의 Electron 쪽(2026-11-17) — 백엔드를 고치면 **다시 빌드하고 Electron을 다시 띄운다**.
//
// 왜: 백엔드는 Electron 메인 프로세스 안에서 `@mystock/backend`(= backend/dist)를 require해서 돈다(Vite HMR 대상이 아님).
// 예전엔 `npm run build:backend` 후 앱을 손으로 껐다 켜야 했다.
//
// 동작:
// - 증권사 패키지·백엔드: `tsc -w` 두 개(backend/brokers/tsconfig.json·backend/tsconfig.json)를 띄우고, 출력의 "Found N errors" 줄로 컴파일이 끝났음을 안다.
//   첫 컴파일이 끝나면 Electron을 띄우고, 그 뒤 **오류 0건**으로 끝난 컴파일마다 Electron을 다시 띄운다(오류가 있으면 안 띄우고 알림만 —
//   반쯤 깨진 dist로 앱이 뜨지 않게).
// - Electron 메인(`electron/src/*.ts`, tsx로 바로 실행): 파일이 바뀌면 다시 띄운다.
// - 다시 띄울 땐 이전 프로세스가 **완전히 끝난 뒤** 띄운다 — 단일 인스턴스 락·백엔드 포트를 이전 프로세스가 들고 있으면 새 것이 바로 종료된다.
// - 사용자가 창을 닫아 Electron이 스스로 끝나면 이 스크립트도 끝난다 → `concurrently -k`가 Vite까지 내린다(예전과 같음).
// ⚠ 다시 띄울 때마다 토스 토큰을 새로 받는다(메모리 토큰) — KIS·NH는 파일 토큰을 재사용해 재발급 없음.
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const electronDir = path.join(root, 'electron');
const electronBin = require(require.resolve('electron', { paths: [electronDir] }));
const tscBin = require.resolve('typescript/bin/tsc', { paths: [path.join(root, 'backend')] });

let child = null;
let restarting = false;
// 다시 띄우는 중(이전 프로세스 종료를 기다리는 동안)에 또 바뀐 것. 예전엔 그냥 버렸다(`if (restarting) return`).
// 새 프로세스는 그 대기가 끝난 **뒤에** 뜨므로 그때 디스크에 있는 변경은 자동으로 실린다 — 그래서 한 번 더 끄고 켜지 않고
// (토스 토큰을 또 받게 된다) 기록만 남긴다. 새 프로세스를 띄운 뒤 들어온 변경은 restarting=false라 평소처럼 다시 띄운다.
let pendingReason = null;
let started = false;

function log(msg) {
  console.log(`[dev-electron] ${msg}`);
}

function startElectron() {
  child = spawn(electronBin, ['./src/index.cjs'], { cwd: electronDir, stdio: 'inherit', env: process.env });
  child.on('exit', (code, signal) => {
    child = null;
    if (restarting) return; // 우리가 끈 것 — restart()가 다시 띄운다
    log(`Electron이 끝났습니다(${signal ?? code}) — 개발 실행을 마칩니다.`);
    // Ubuntu 23.10+의 user namespace 제한으로 샌드박스가 못 뜨면 Chromium이 SIGTRAP으로 죽는다(start.sh는 미리 감지한다).
    if (signal === 'SIGTRAP' && process.platform === 'linux') {
      log('샌드박스 오류("SUID sandbox helper ...")였다면 ./scripts/setup-linux-sandbox.sh 를 한 번 실행하세요.');
    }
    shutdown(code ?? 0);
  });
}

async function restart(reason) {
  if (!started) return;
  if (restarting) {
    pendingReason = reason; // 여러 번 와도 한 번만 더 — 마지막 이유로
    return;
  }
  restarting = true;
  log(`${reason} → Electron을 다시 띄웁니다.`);
  if (child) {
    const old = child;
    await new Promise((resolve) => {
      old.once('exit', resolve);
      old.kill('SIGTERM');
      setTimeout(() => old.exitCode === null && old.kill('SIGKILL'), 5000).unref();
    });
  }
  restarting = false;
  if (pendingReason !== null) {
    // 기다리는 동안 들어온 변경 — 지금 띄우는 프로세스가 그 파일을 읽는다(위 pendingReason 주석).
    log(`다시 띄우는 동안 들어온 변경(${pendingReason})도 함께 반영합니다.`);
    pendingReason = null;
  }
  startElectron();
}

// ---- tsc -w 두 개: 증권사 패키지(backend/brokers → brokers/dist)와 백엔드(backend → backend/dist).
// 백엔드는 증권사 패키지를 dist(.d.ts·.js)로 보므로 증권사 소스를 고치면 brokers가 먼저 다시 빌드되고, 그 .d.ts 변화로 백엔드도 다시 돈다.
// 둘 다 첫 컴파일을 마치면 Electron을 띄우고, 그 뒤엔 둘 다 마지막 결과가 오류 0건일 때만 다시 띄운다.
// ⚠ 증권사 소스 한 번 고치면 brokers → backend 순으로 두 번 컴파일이 끝난다(시작할 때도 brokers가 dist를 쓰면 backend가 한 번 더 돈다).
//   그때마다 다시 띄우면 토스 토큰을 연달아 받는다 — 그래서 컴파일 중인 감시자가 없고 RELOAD_QUIET_MS 동안 조용할 때 한 번만 띄운다.
const RELOAD_QUIET_MS = 2000; // backend 감시자가 brokers/dist 변화를 알아채기까지 1초 남짓 걸린다(실측)
const watchers = [];
let reloadTimer = null;
let reloadReason = null;
function scheduleReload(reason) {
  reloadReason = reason;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (watchers.length < 2 || watchers.some((x) => x.busy || !x.started)) return; // 둘 다 컴파일을 마치면 다시 부른다
    if (watchers.some((x) => x.errors > 0)) {
      const bad = watchers.filter((x) => x.errors > 0).map((x) => `${x.name} ${x.errors}건`).join(', ');
      if (started) log(`컴파일 오류(${bad}) — 고칠 때까지 지금 앱을 그대로 둡니다.`);
      else {
        // 첫 컴파일은 오류가 있어도 띄운다(npm run dev가 이미 build:backend를 거쳤다)
        started = true;
        startElectron();
      }
      return;
    }
    if (!started) {
      started = true;
      startElectron();
    } else void restart(reloadReason);
  }, RELOAD_QUIET_MS);
}
function watchTsc(name, cwd, onFirstCompile) {
  const w = { name, started: false, busy: true, errors: 0 };
  watchers.push(w);
  const proc = spawn(process.execPath, [tscBin, '-w', '-p', 'tsconfig.json', '--preserveWatchOutput'], {
    cwd,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  w.proc = proc;
  let buf = '';
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\x1b\[[0-9;]*m/g, '');
      buf = buf.slice(i + 1);
      if (line.trim()) console.log(`[${name}] ${line}`);
      if (/File change detected|Starting compilation/.test(line)) {
        w.busy = true;
        clearTimeout(reloadTimer);
        continue;
      }
      const m = /Found (\d+) errors?/.exec(line);
      if (!m) continue;
      w.errors = Number(m[1]);
      if (!w.started && onFirstCompile) onFirstCompile();
      w.started = true;
      w.busy = false;
      scheduleReload(`${name}이(가) 다시 빌드됐습니다`);
    }
  });
  proc.on('exit', (code) => {
    log(`${name} tsc -w가 끝났습니다(${code}).`);
    shutdown(code ?? 1);
  });
}
// backend 감시자는 brokers 첫 컴파일(dist 다시 씀)이 끝난 뒤 시작한다 — 같이 시작하면 backend가 그 출력을 보고 한 번 더 돌아 Electron이 두 번 뜬다.
watchTsc('brokers', path.join(root, 'backend', 'brokers'), () => watchTsc('backend', path.join(root, 'backend')));

// ---- Electron 메인 소스(tsx로 바로 실행)
let mainTimer = null;
fs.watch(path.join(electronDir, 'src'), { recursive: true }, (_event, file) => {
  if (!file || !/\.(ts|cjs|js)$/.test(String(file))) return;
  clearTimeout(mainTimer);
  mainTimer = setTimeout(() => void restart(`electron/src/${file} 변경`), 300);
});

function shutdown(code) {
  if (child) child.kill('SIGTERM');
  for (const w of watchers) w.proc.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
