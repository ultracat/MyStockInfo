import fs from 'node:fs';
import path from 'node:path';

/** 파일 이름 하나만 받는다 — 경로가 섞이면 저장 폴더 밖에 쓸 수 있다. */
export function assertPlainFileName(fileName: string): void {
  if (typeof fileName !== 'string' || !fileName || fileName === '.' || fileName === '..' || /[\\/]/.test(fileName) || path.basename(fileName) !== fileName) {
    throw new TypeError(`저장소 파일 이름은 경로 없는 이름 하나여야 합니다: ${JSON.stringify(fileName)}`);
  }
}

/** 폴더(0700)를 만들고 임시 파일 → rename으로 원자적으로 쓴다(0600). */
export function writeFileAtomic(dir: string, fileName: string, text: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, fileName);
  const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** 없으면 null. */
export function readFileOrNull(dir: string, fileName: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, fileName), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function removeFile(dir: string, fileName: string): void {
  fs.rmSync(path.join(dir, fileName), { force: true });
}
