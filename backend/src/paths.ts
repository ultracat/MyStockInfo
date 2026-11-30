import path from 'node:path';
import fs from 'node:fs';

/**
 * Resolves where local data (encrypted credentials, dividend records) is
 * stored. Uses Electron's userData directory when running inside Electron
 * (main process), otherwise falls back to ./data for standalone/dev runs.
 */
// 경로는 프로세스가 사는 동안 바뀌지 않는다 — 모든 저장소 접근마다
// require('electron') + mkdirSync를 반복하지 않도록 한 번만 계산한다.
let resolvedDir: string | null = null;

// 단독 실행(Electron 밖) 기본 폴더 — 백엔드 패키지 루트(backend/)의 data. 빌드 출력이 dist/src/라서 __dirname 기준 '..'로는
// 소스(src/)와 빌드(dist/src/)에서 결과가 달라진다 → package.json(@mystock/backend)을 찾아 올라가서 정한다.
export function standaloneDataDir(): string {
  let dir = __dirname;
  for (;;) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        if (JSON.parse(fs.readFileSync(pkg, 'utf8')).name === '@mystock/backend') return path.join(dir, 'data');
      } catch {
        // 읽을 수 없는 package.json은 건너뛰고 위로 계속 올라간다
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('@mystock/backend 패키지 루트를 찾지 못했습니다');
    dir = parent;
  }
}

export function getDataDir(): string {
  if (resolvedDir) return resolvedDir;
  let dir: string;
  // 테스트(backend/test/)가 임시 폴더를 쓰게 하는 탈출구 — 없으면 backend/data/의
  // 실제 dev 데이터를 건드린다. Electron 안에서는 쓰지 않는다(userData가 항상 이긴다).
  const override = process.env.MYSTOCK_DATA_DIR;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as typeof import('electron');
    if (electron && typeof electron.app?.getPath === 'function') {
      dir = path.join(electron.app.getPath('userData'), 'data');
    } else if (override) {
      dir = override;
    } else {
      // Standalone (non-Electron) dev/test run — keep it inside the backend
      // package regardless of the shell's cwd, matching .gitignore's `backend/data/`.
      dir = standaloneDataDir();
    }
  } catch {
    dir = override || standaloneDataDir();
  }

  // 보유 내역·거래·토큰 봉투가 들어 있는 폴더 — 같은 PC의 다른 사용자가 못 읽게 소유자 전용(0700)으로.
  // Mac은 ~/Library가 이미 막혀 있지만 Linux는 ~/.config가 755인 배포판이 있다. 이미 있는 폴더도
  // 맞춘다(예전 버전이 기본 권한으로 만든 것). Windows는 POSIX 권한이 없어 무시된다.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // 남이 만든 폴더 등 — 권한을 못 바꿔도 앱은 계속 동작해야 한다.
    }
  }
  resolvedDir = dir;
  return dir;
}
