#!/usr/bin/env node
// 모바일 출시 버전 검사 — .github/workflows/mobile-release.yml이 빌드 전에 부른다(로컬: `node scripts/mobile-version-check.cjs`).
// - mobile/package.json `version` = android/app/build.gradle `versionName` = iOS project.pbxproj `MARKETING_VERSION`, 태그 빌드면 태그 = `mobile-v<version>`.
// - **직전 `mobile-v*` 태그보다 올라갔는지**: Play는 `versionCode`(정수)가 지난 업로드보다 커야 받는다. 올리는 것을 잊으면 서명·빌드가
//   다 끝난 뒤 Play 업로드에서야 알게 되므로 여기서 먼저 막는다. 직전 값은 그 태그의 build.gradle(`git show <tag>:…`)에서 읽는다.
//   태그 빌드: versionCode·versionName 둘 다 커야 한다. 손으로 실행한 빌드(태그 아님): 버전이 직전 태그와 같으면 통과(같은 출시의 재빌드),
//   versionName만 올리고 versionCode를 안 올린 경우만 막는다.
// - 판단은 순수 함수 `checkMobileVersion`(mobile/test/releaseVersion.test.ts가 검사), 파일·git 읽기는 아래 main.
// 데스크톱 버전(루트 version.json, scripts/release.cjs)과는 따로다.
const { execFileSync } = require('node:child_process');
const { readFileSync, appendFileSync } = require('node:fs');
const path = require('node:path');

const GRADLE_PATH = 'mobile/android/app/build.gradle';
const PBXPROJ_PATH = 'mobile/ios/App/App.xcodeproj/project.pbxproj';
const TAG_PREFIX = 'mobile-v';

/** "1.2.3" → [1, 2, 3]. 그 밖의 모양은 null(프리릴리스 꼬리표는 쓰지 않는다). */
function parseVersion(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(text));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** a > b → 양수, 같으면 0, 작으면 음수. */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** build.gradle 글자에서 versionName·versionCode를 꺼낸다. 없거나 모양이 다르면 null. */
function readGradleVersion(gradleText) {
  const name = /^\s*versionName\s+"([^"]+)"/m.exec(gradleText);
  const code = /^\s*versionCode\s+(\d+)\s*$/m.exec(gradleText);
  return { versionName: name ? name[1] : null, versionCode: code ? Number(code[1]) : null };
}

/** project.pbxproj의 `MARKETING_VERSION` 값들(Debug·Release 구성마다 하나씩). */
function readIosVersions(pbxprojText) {
  return [...pbxprojText.matchAll(/^\s*MARKETING_VERSION = "?([^";]+)"?;/gm)].map((m) => m[1]);
}

/** 태그 이름들 중 `current`를 뺀 가장 높은 `mobile-vX.Y.Z`. 없으면 null. */
function latestPreviousTag(tags, current) {
  let best = null;
  for (const tag of tags) {
    if (tag === current || !tag.startsWith(TAG_PREFIX)) continue;
    const v = parseVersion(tag.slice(TAG_PREFIX.length));
    if (v && (!best || compareVersions(v, best.version) > 0)) best = { tag, version: v };
  }
  return best ? best.tag : null;
}

/**
 * @param {{ pkgVersion: string, versionName: string | null, versionCode: number | null, iosVersions: string[], refType: string, refName: string,
 *           previous: { tag: string, versionName: string | null, versionCode: number | null } | null }} input
 * @returns {{ errors: string[], notes: string[] }}
 */
function checkMobileVersion(input) {
  const { pkgVersion, versionName, versionCode, iosVersions, refType, refName, previous } = input;
  const errors = [];
  const notes = [];
  const isTag = refType === 'tag';

  const current = parseVersion(pkgVersion);
  if (!current) errors.push(`mobile/package.json version(${pkgVersion})이 X.Y.Z 모양이 아닙니다`);
  if (versionName === null) errors.push('build.gradle에서 versionName을 찾지 못했습니다');
  else if (versionName !== pkgVersion) errors.push(`mobile/package.json version(${pkgVersion})과 build.gradle versionName(${versionName})이 다릅니다`);
  if (iosVersions.length === 0) errors.push('project.pbxproj에서 MARKETING_VERSION을 찾지 못했습니다');
  for (const ios of new Set(iosVersions)) {
    if (ios !== pkgVersion) errors.push(`mobile/package.json version(${pkgVersion})과 iOS MARKETING_VERSION(${ios})이 다릅니다`);
  }
  if (versionCode === null || !Number.isSafeInteger(versionCode) || versionCode < 1) {
    errors.push('build.gradle에서 versionCode(1 이상의 정수)를 찾지 못했습니다');
  }
  if (isTag && refName !== `${TAG_PREFIX}${pkgVersion}`) errors.push(`태그 ${refName} 가 버전 ${TAG_PREFIX}${pkgVersion} 와 다릅니다`);
  if (errors.length > 0) return { errors, notes };

  if (!previous) {
    notes.push('직전 mobile-v* 태그가 없습니다 — 첫 출시로 보고 증가 검사를 건너뜁니다');
    return { errors, notes };
  }
  const prevVersion = parseVersion(String(previous.tag).slice(TAG_PREFIX.length));
  if (!prevVersion || previous.versionCode === null) {
    errors.push(`직전 태그 ${previous.tag}의 버전을 읽지 못했습니다 — versionCode 증가를 확인할 수 없습니다`);
    return { errors, notes };
  }
  const nameOrder = compareVersions(current, prevVersion);
  const codeOrder = versionCode - previous.versionCode;
  notes.push(`직전 ${previous.tag}: versionCode ${previous.versionCode} → 지금 ${pkgVersion}: versionCode ${versionCode}`);

  if (isTag) {
    if (nameOrder <= 0) errors.push(`버전 ${pkgVersion}이 직전 태그 ${previous.tag}보다 높지 않습니다`);
    if (codeOrder <= 0) {
      errors.push(`versionCode ${versionCode}가 직전 태그 ${previous.tag}의 ${previous.versionCode}보다 크지 않습니다 — Play가 받지 않습니다. ${GRADLE_PATH}에서 올리세요`);
    }
    return { errors, notes };
  }
  // 손으로 실행한 빌드
  if (nameOrder < 0 || codeOrder < 0) {
    errors.push(`버전(${pkgVersion}, versionCode ${versionCode})이 직전 태그 ${previous.tag}(versionCode ${previous.versionCode})보다 낮습니다`);
  } else if (nameOrder > 0 && codeOrder === 0) {
    errors.push(`버전은 ${pkgVersion}으로 올렸는데 versionCode가 직전 태그 ${previous.tag}와 같은 ${versionCode}입니다 — ${GRADLE_PATH}에서 함께 올리세요`);
  } else if (nameOrder === 0 && codeOrder === 0) {
    notes.push('직전 태그와 같은 버전입니다(재빌드) — 다음 출시 전에 version·versionName·versionCode를 올리세요');
  }
  return { errors, notes };
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function main() {
  const root = path.resolve(__dirname, '..');
  const pkgVersion = JSON.parse(readFileSync(path.join(root, 'mobile/package.json'), 'utf8')).version;
  const gradle = readGradleVersion(readFileSync(path.join(root, GRADLE_PATH), 'utf8'));
  const iosVersions = readIosVersions(readFileSync(path.join(root, PBXPROJ_PATH), 'utf8'));
  const refType = process.env.REF_TYPE || '';
  const refName = process.env.REF_NAME || '';

  const tags = git(root, ['tag', '--list', `${TAG_PREFIX}*`]).split('\n').map((t) => t.trim()).filter(Boolean);
  const prevTag = latestPreviousTag(tags, refType === 'tag' ? refName : null);
  let previous = null;
  if (prevTag) {
    let prevGradle = { versionName: null, versionCode: null };
    try {
      prevGradle = readGradleVersion(git(root, ['show', `${prevTag}:${GRADLE_PATH}`]));
    } catch {
      // 아래 검사가 "읽지 못했습니다"로 실패시킨다.
    }
    previous = { tag: prevTag, ...prevGradle };
  }

  const { errors, notes } = checkMobileVersion({ pkgVersion, ...gradle, iosVersions, refType, refName, previous });
  console.log(`package.json=${pkgVersion} versionName=${gradle.versionName} versionCode=${gradle.versionCode} MARKETING_VERSION=${iosVersions.join(',')}`);
  for (const note of notes) console.log(note);
  if (errors.length > 0) {
    for (const error of errors) console.error(process.env.GITHUB_ACTIONS ? `::error::${error}` : `오류: ${error}`);
    process.exit(1);
  }
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `MOBILE_VERSION=${pkgVersion}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${pkgVersion}\n`);
}

if (require.main === module) main();

module.exports = { checkMobileVersion, compareVersions, latestPreviousTag, parseVersion, readGradleVersion, readIosVersions };
