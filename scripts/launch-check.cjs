// 설치용 앱이 실제로 켜지는지 확인한다 — `node scripts/launch-check.cjs <실행 파일>`.
// 빈 임시 데이터 폴더로 띄우고, 화면이 그려졌다는 로그 줄(electron/src/main.ts logWhenDrawn)을 기다린 뒤 끝낸다. 0 = 켜짐, 1 = 실패.
// 릴리스 빌드의 Linux 잡이 xvfb로 부른다(.github/workflows/release.yml). 원격 디버깅은 설치본에서 막혀 있어 로그로 판단한다.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DRAWN = '[electron] 화면이 그려졌습니다.';
const TIMEOUT_MS = 60_000;

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) {
  console.error(`실행 파일이 없습니다: ${exe ?? '(인자 없음)'}`);
  process.exit(1);
}

// 홈·설정 폴더까지 임시 폴더로 — 이 PC에 설치된 앱의 데이터·로그를 건드리지 않는다(mac은 CFFIXED_USER_HOME, 키체인은 가짜로).
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mystock-launch-'));
const args = [`--user-data-dir=${path.join(home, 'data')}`];
if (process.platform === 'linux') args.push('--no-sandbox', '--password-store=basic'); // CI 러너는 사용자 네임스페이스 샌드박스를 막는다
if (process.platform === 'darwin') args.push('--use-mock-keychain');
const child = spawn(path.resolve(exe), args, {
  env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), CFFIXED_USER_HOME: home },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let output = '';
let finished = false;
function finish(ok, message) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  console.log(message);
  child.kill('SIGKILL');
  setTimeout(() => {
    try {
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // 임시 폴더를 못 지워도 결과는 그대로다
    }
    process.exit(ok ? 0 : 1);
  }, 500);
}
const timer = setTimeout(() => finish(false, `실패: ${TIMEOUT_MS / 1000}초 안에 화면이 그려지지 않았습니다.`), TIMEOUT_MS);
for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding('utf8');
  stream.on('data', (text) => {
    process.stdout.write(text);
    output += text;
    if (output.includes(DRAWN)) finish(true, '확인: 설치용 앱이 켜지고 화면이 그려졌습니다.');
  });
}
child.on('error', (err) => finish(false, `실패: 실행하지 못했습니다(${err.message}).`));
child.on('exit', (code, signal) => finish(false, `실패: 화면이 그려지기 전에 끝났습니다(code=${code} signal=${signal}).`));
