import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// 모바일 출시 버전 검사(scripts/mobile-version-check.cjs — mobile-release.yml이 빌드 전에 부른다)의 판단 함수.
// Play는 versionCode가 지난 업로드보다 커야 받는다 — 직전 mobile-v* 태그와 비교해 빌드 전에 막는다.

interface Previous {
  tag: string;
  versionName: string | null;
  versionCode: number | null;
}
interface Input {
  pkgVersion: string;
  versionName: string | null;
  versionCode: number | null;
  iosVersions: string[];
  refType: string;
  refName: string;
  previous: Previous | null;
}
interface VersionCheck {
  checkMobileVersion(input: Input): { errors: string[]; notes: string[] };
  latestPreviousTag(tags: string[], current: string | null): string | null;
  readIosVersions(text: string): string[];
  readGradleVersion(text: string): { versionName: string | null; versionCode: number | null };
}

const require = createRequire(import.meta.url);
const { checkMobileVersion, latestPreviousTag, readGradleVersion, readIosVersions } = require('../../scripts/mobile-version-check.cjs') as VersionCheck;

const prev: Previous = { tag: 'mobile-v0.1.0', versionName: '0.1.0', versionCode: 1 };
const tagBuild = (over: Partial<Input> = {}): Input => ({
  pkgVersion: '0.2.0',
  versionName: '0.2.0',
  versionCode: 2,
  iosVersions: ['0.2.0', '0.2.0'],
  refType: 'tag',
  refName: 'mobile-v0.2.0',
  previous: prev,
  ...over,
});

test('태그 빌드: 버전·versionCode가 직전 태그보다 올라갔으면 통과', () => {
  assert.deepEqual(checkMobileVersion(tagBuild()).errors, []);
});

test('태그 빌드: versionCode를 안 올렸으면 실패(Play가 받지 않는다)', () => {
  const { errors } = checkMobileVersion(tagBuild({ versionCode: 1 }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /versionCode 1가 직전 태그 mobile-v0\.1\.0의 1보다 크지 않습니다/);
});

test('태그 빌드: versionCode가 낮아졌거나 버전이 직전 태그보다 높지 않으면 실패', () => {
  assert.equal(checkMobileVersion(tagBuild({ previous: { ...prev, versionCode: 5 } })).errors.length, 1);
  const older = checkMobileVersion(tagBuild({ previous: { tag: 'mobile-v0.3.0', versionName: '0.3.0', versionCode: 1 } }));
  assert.match(older.errors.join('\n'), /버전 0\.2\.0이 직전 태그 mobile-v0\.3\.0보다 높지 않습니다/);
});

test('버전 비교는 숫자로 한다(0.10.0 > 0.9.0)', () => {
  const r = checkMobileVersion(
    tagBuild({ pkgVersion: '0.10.0', versionName: '0.10.0', iosVersions: ['0.10.0'], refName: 'mobile-v0.10.0', versionCode: 10, previous: { tag: 'mobile-v0.9.0', versionName: '0.9.0', versionCode: 9 } }),
  );
  assert.deepEqual(r.errors, []);
});

test('package.json·versionName·태그가 서로 다르면 실패(증가 검사보다 먼저)', () => {
  assert.match(checkMobileVersion(tagBuild({ versionName: '0.1.9' })).errors[0], /versionName\(0\.1\.9\)이 다릅니다/);
  assert.match(checkMobileVersion(tagBuild({ refName: 'mobile-v0.2.1' })).errors[0], /태그 mobile-v0\.2\.1 가 버전 mobile-v0\.2\.0 와 다릅니다/);
  assert.equal(checkMobileVersion(tagBuild({ versionCode: null })).errors.length, 1);
  assert.equal(checkMobileVersion(tagBuild({ versionName: null })).errors.length, 1);
  assert.equal(checkMobileVersion(tagBuild({ pkgVersion: '0.2', versionName: '0.2', iosVersions: ['0.2'], refName: 'mobile-v0.2' })).errors.length, 1);
});

test('iOS MARKETING_VERSION이 다르거나(구성 하나만이라도) 없으면 실패', () => {
  const one = checkMobileVersion(tagBuild({ iosVersions: ['0.2.0', '0.1.0'] })).errors;
  assert.equal(one.length, 1);
  assert.match(one[0], /iOS MARKETING_VERSION\(0\.1\.0\)이 다릅니다/);
  assert.equal(checkMobileVersion(tagBuild({ iosVersions: [] })).errors.length, 1);
});

test('project.pbxproj 읽기: Debug·Release 둘 다 꺼내고, package.json 버전과 같다', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const pkg = JSON.parse(readFileSync(`${root}mobile/package.json`, 'utf8')) as { version: string };
  assert.deepEqual(readIosVersions(readFileSync(`${root}mobile/ios/App/App.xcodeproj/project.pbxproj`, 'utf8')), [pkg.version, pkg.version]);
});

test('mobile-release.yml: iOS 빌드가 실패해도 Android 초안은 만들고, 릴리스는 태그 push에서만 만든다', () => {
  const workflow = readFileSync(fileURLToPath(new URL('../../.github/workflows/mobile-release.yml', import.meta.url)), 'utf8');
  const publish = workflow.slice(workflow.indexOf('\n  publish:'));
  assert.match(publish, /if: \$\{\{ !cancelled\(\) && needs\.bundle-release\.result == 'success' && github\.event_name == 'push' && github\.ref_type == 'tag' \}\}/);
  assert.match(publish, /--draft --prerelease --latest=false/);
});

test('첫 출시(직전 태그 없음)는 증가 검사를 건너뛴다', () => {
  const r = checkMobileVersion(tagBuild({ pkgVersion: '0.1.0', versionName: '0.1.0', iosVersions: ['0.1.0'], versionCode: 1, refName: 'mobile-v0.1.0', previous: null }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.notes.length, 1);
});

test('직전 태그의 versionCode를 못 읽으면 통과시키지 않는다', () => {
  assert.equal(checkMobileVersion(tagBuild({ previous: { ...prev, versionCode: null } })).errors.length, 1);
});

test('손으로 실행한 빌드: 직전 태그와 같은 버전은 통과(재빌드), versionName만 올렸으면 실패, 낮아졌으면 실패', () => {
  const manual = (over: Partial<Input>) => checkMobileVersion(tagBuild({ refType: 'branch', refName: 'main', ...over }));
  assert.deepEqual(manual({ pkgVersion: '0.1.0', versionName: '0.1.0', iosVersions: ['0.1.0'], versionCode: 1 }).errors, []);
  assert.deepEqual(manual({}).errors, []);
  assert.match(manual({ versionCode: 1 }).errors[0], /versionCode가 직전 태그 mobile-v0\.1\.0와 같은 1입니다/);
  assert.equal(manual({ previous: { ...prev, versionCode: 3 } }).errors.length, 1);
});

test('직전 태그 고르기: 지금 태그를 빼고 가장 높은 mobile-vX.Y.Z(숫자 비교), 다른 모양은 무시', () => {
  const tags = ['mobile-v0.9.0', 'mobile-v0.10.0', 'mobile-v0.2.0', 'mobile-vtest', 'v1.7.0'];
  assert.equal(latestPreviousTag(tags, 'mobile-v0.10.0'), 'mobile-v0.9.0');
  assert.equal(latestPreviousTag(tags, null), 'mobile-v0.10.0');
  assert.equal(latestPreviousTag(['v1.7.0'], null), null);
});

test('build.gradle 읽기: 지금 저장소 파일에서 versionName·versionCode를 꺼내고, package.json 버전과 같다', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const gradle = readGradleVersion(readFileSync(`${root}mobile/android/app/build.gradle`, 'utf8'));
  const pkg = JSON.parse(readFileSync(`${root}mobile/package.json`, 'utf8')) as { version: string };
  assert.equal(gradle.versionName, pkg.version);
  assert.ok(gradle.versionCode !== null && gradle.versionCode >= 1);
  assert.deepEqual(readGradleVersion('android {\n}\n'), { versionName: null, versionCode: null });
});

test('mobile-release.yml이 빌드 전에 이 검사를 부르고, 비교할 태그를 가져온다(태그가 없으면 가져오기를 건너뛴다)', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const workflow = readFileSync(`${root}.github/workflows/mobile-release.yml`, 'utf8');
  const checkAt = workflow.indexOf('node scripts/mobile-version-check.cjs');
  const fetchAt = workflow.indexOf("git fetch --no-tags --depth=1 origin '+refs/tags/mobile-v*:refs/tags/mobile-v*'");
  const buildAt = workflow.indexOf('./gradlew bundleRelease');
  assert.ok(fetchAt >= 0 && checkAt > fetchAt && buildAt > checkAt);
  // 맞는 태그가 없는 `fetch --depth=1`은 exit 1 — 원격에 태그가 있을 때만 가져온다(없으면 스크립트가 "첫 출시"로 건너뛴다).
  // 조회는 따로 대입한다(조회 실패가 "태그 없음"으로 넘어가지 않게 — 단계가 실패한다).
  const guard = `remote_tags=$(git ls-remote --tags origin 'refs/tags/mobile-v*')\n          if [ -n "$remote_tags" ]; then`;
  const guardAt = workflow.indexOf(guard);
  assert.ok(guardAt >= 0 && guardAt < fetchAt, 'fetch가 ls-remote 확인 안에 있어야 한다');
  assert.match(workflow.slice(guardAt, checkAt), /then\n\s+git fetch [^\n]+\n\s+else\n[^\n]+\n\s+fi\n\s+$/);
});
