import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import capacitorConfig from '../capacitor.config';
import { SHEETS_READONLY_SCOPE } from '../src/platform/googleAuth';
import { LOCK_AFTER_OPTIONS } from '../src/view/appLock';

// 보안 핵심 설정을 파일에서 읽어 고정한다 — `cap sync`·템플릿 갱신·다른 수정으로 한 줄이 되돌아가도 CI가 통과하던 것을 막는다.
// 파일을 글자로 읽는 검사뿐이다(빌드·기기 없음). 값이 정말 기기에서 동작하는지는 노트의 실기기 점검 목록.
// 여기서 실패하면 "테스트를 고치기" 전에 mobile/CLAUDE.md의 함정 항목을 먼저 읽는다.

const MOBILE = fileURLToPath(new URL('..', import.meta.url));
const read = (rel: string) => readFileSync(join(MOBILE, rel), 'utf8');
/** XML·HTML 주석을 뺀다 — 주석 속 설명 문구가 검사에 걸리지 않게. */
const stripXmlComments = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '');
/** `//`·`///` 줄 주석과 블록 주석을 뺀다(Swift·Java·Gradle) — 문자열 안 `//`(URL)는 건드리지 않게 줄 머리 주석만. */
const stripLineComments = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

const ANDROID_MAIN = 'android/app/src/main';
const IOS_APP = 'ios/App/App';

// ---------- Capacitor 설정 ----------

test('capacitor.config: 플러그인 호출 로그를 끄고(loggingBehavior none) CapacitorHttp 전역 패치를 끈다', () => {
  assert.equal(capacitorConfig.loggingBehavior, 'none');
  assert.equal(capacitorConfig.plugins?.CapacitorHttp?.enabled, false);
  // enabled: false만으로는 Android가 응답 쿠키를 디스크에 남긴다 — 플러그인 등록 자체를 끈다.
  assert.equal(capacitorConfig.plugins?.CapacitorCookies?.disabled, true);
  assert.equal(capacitorConfig.android?.allowMixedContent, false);
  assert.equal(capacitorConfig.appId, 'io.github.ultracat.mystock');
  assert.equal(capacitorConfig.webDir, 'dist');
});

test('capacitor.config: 원격 주소를 여는 설정·WebView 디버깅 켜기가 없다', () => {
  assert.equal(capacitorConfig.server, undefined);
  assert.notEqual(capacitorConfig.android?.webContentsDebuggingEnabled, true);
  assert.notEqual(capacitorConfig.ios?.webContentsDebuggingEnabled, true);
});

// ---------- Android ----------

test('AndroidManifest: 백업·기기 이전·평문 HTTP를 모두 끈다', () => {
  const manifest = stripXmlComments(read(`${ANDROID_MAIN}/AndroidManifest.xml`));
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:fullBackupContent="false"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.doesNotMatch(manifest, /android:debuggable/);
  assert.doesNotMatch(manifest, /networkSecurityConfig/);
});

test('AndroidManifest: 권한은 INTERNET과 USE_BIOMETRIC(앱 잠금의 기기 인증 창, 일반 권한) 둘, 밖으로 여는 구성요소는 시작 액티비티 하나, FileProvider 없음', () => {
  const manifest = stripXmlComments(read(`${ANDROID_MAIN}/AndroidManifest.xml`));
  const permissions = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(permissions, ['android.permission.INTERNET', 'android.permission.USE_BIOMETRIC']);
  assert.equal([...manifest.matchAll(/android:exported="true"/g)].length, 1);
  assert.doesNotMatch(manifest, /<provider\b/);
  assert.doesNotMatch(manifest, /<service\b/);
  assert.doesNotMatch(manifest, /<receiver\b/);
  // 딥링크·파일 열기 진입점 없음 — 시작(MAIN/LAUNCHER) 인텐트 필터만.
  assert.equal([...manifest.matchAll(/<intent-filter\b/g)].length, 1);
  assert.doesNotMatch(manifest, /<data\b/);
});

test('data_extraction_rules: 클라우드 백업·기기 이전 둘 다 모든 도메인을 통째로 뺀다(include 없음)', () => {
  const rules = stripXmlComments(read(`${ANDROID_MAIN}/res/xml/data_extraction_rules.xml`));
  const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
  for (const section of ['cloud-backup', 'device-transfer']) {
    const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(rules)?.[1];
    assert.ok(body, `${section} 절이 없다`);
    const excluded = [...body.matchAll(/<exclude\s+domain="([^"]+)"\s+path="([^"]+)"\s*\/>/g)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(excluded.sort(), domains.map((d) => `${d}:.`).sort(), section);
  }
  assert.doesNotMatch(rules, /<include\b/);
});

test('Android Google 권한 플러그인: 시트 읽기 scope 하나만 허용하고 JS가 준 값으로 Scope를 만들지 않는다', () => {
  const java = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/GoogleAuthPlugin.java`));
  const allowed = /ALLOWED_SCOPE\s*=\s*"([^"]+)"/.exec(java)?.[1];
  assert.equal(allowed, SHEETS_READONLY_SCOPE);
  // Scope 객체는 상수로만 만든다.
  const scopeCtors = [...java.matchAll(/new Scope\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(scopeCtors, ['ALLOWED_SCOPE']);
  // 개수 1 + 값 일치가 아니면 INVALID로 거부.
  assert.match(java, /raw == null \|\| raw\.length\(\) != 1 \|\| !ALLOWED_SCOPE\.equals\(raw\.optString\(0, ""\)\)/);
  // 리프레시 토큰·서버 인증 코드를 요청하지 않는다.
  assert.doesNotMatch(java, /requestOfflineAccess/);
});

test('Android 쿠키: 예전 버전이 남긴 쿠키를 한 번 지운다', () => {
  const activity = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/MainActivity.java`));
  assert.match(activity, /cookies\.removeAllCookies\(/);
  assert.match(activity, /putBoolean\("cookies_cleared", true\)/);
});

// Java는 이 테스트 환경(Node)에서 실행할 수 없다 — 소스의 핵심 줄을 글자로 고정한다. 동작 확인은 노트 "앱 잠금·화면 가리기"의 점검 목록(기기).

test('화면 가리기(Android): 웹 화면을 만들기 전에 FLAG_SECURE를 걸고, 설정이 없으면 켠다(끄면 플래그를 내린다)', () => {
  const activity = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/MainActivity.java`));
  const apply = activity.indexOf('AppLockPlugin.applyScreenSecurity(this);');
  const register = activity.indexOf('registerPlugin(AppLockPlugin.class);');
  const superCreate = activity.indexOf('super.onCreate(savedInstanceState);');
  assert.ok(register >= 0 && apply >= 0 && superCreate >= 0);
  assert.ok(register < superCreate, '플러그인 등록은 super.onCreate 전');
  assert.ok(apply < superCreate, 'FLAG_SECURE는 super.onCreate(웹 화면 생성) 전');

  const plugin = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/AppLockPlugin.java`));
  const body = /static void applyScreenSecurity\(Activity activity\) \{([\s\S]*?)\n    \}/.exec(plugin)?.[1] ?? '';
  assert.match(body, /getBoolean\(KEY_HIDE_SCREEN, true\)/); // 기본 켜짐
  assert.match(body, /if \(hide\) \{\s*activity\.getWindow\(\)\.addFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\);/);
  assert.match(body, /else \{\s*activity\.getWindow\(\)\.clearFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\);/);
  // 설정을 바꾸면 저장한 뒤 같은 함수로 창에 바로 반영한다.
  const setter = /public void setHideScreen\(PluginCall call\) \{([\s\S]*?)\n    \}/.exec(plugin)?.[1] ?? '';
  assert.match(setter, /putBoolean\(KEY_HIDE_SCREEN, enabled\)\.commit\(\)/);
  assert.match(setter, /applyScreenSecurity\(activity\);/);
  assert.equal([...plugin.matchAll(/FLAG_SECURE/g)].length, 2, 'FLAG_SECURE를 만지는 곳은 applyScreenSecurity뿐');
});

test('앱 잠금(Android): 기본 꺼짐, 기기 인증에 성공해야만 켜고, 강한 생체 인증 또는 기기 암호만 받는다', () => {
  const plugin = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/AppLockPlugin.java`));
  assert.match(plugin, /getBoolean\(KEY_LOCK_ENABLED, false\)/);
  // 잠금을 켜는 저장은 enableLock의 인증 성공 콜백 안 한 곳뿐.
  assert.equal([...plugin.matchAll(/putBoolean\(KEY_LOCK_ENABLED, true\)/g)].length, 1);
  const enable = /public void enableLock\(PluginCall call\) \{([\s\S]*?)\n    \}/.exec(plugin)?.[1] ?? '';
  assert.match(enable, /runAuth\(call, \(\) -> \{\s*boolean saved = prefs\(getContext\(\)\)\.edit\(\)\.putBoolean\(KEY_LOCK_ENABLED, true\)/);
  // 기기 잠금이 없으면 인증을 시작하지 않고 거부한다.
  assert.match(plugin, /!keyguard\.isDeviceSecure\(\)\) \{\s*call\.reject\("[^"]+", "NO_DEVICE_LOCK"\);/);
  assert.match(plugin, /setAllowedAuthenticators\(\s*BiometricManager\.Authenticators\.BIOMETRIC_STRONG \| BiometricManager\.Authenticators\.DEVICE_CREDENTIAL\s*\)/);
  assert.doesNotMatch(plugin, /BIOMETRIC_WEAK/);
  assert.match(plugin, /setDeviceCredentialAllowed\(true\)/);
  assert.match(plugin, /createConfirmDeviceCredentialIntent/);
  // 시스템 오류 문구(errString)는 JS로 넘기지 않는다.
  assert.equal([...plugin.matchAll(/errString/g)].length, 1);
});

test('앱 잠금: Capacitor resume·pause는 앱 잠금(useAppLock.ts)만 듣는다 — 셸이 직접 들으면 잠긴 채 증권사를 부른다', () => {
  const listeners: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(MOBILE, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name) && /addListener\(\s*['"](resume|pause)['"]/.test(stripLineComments(read(rel)))) listeners.push(rel);
    }
  };
  walk('src');
  // boot.ts의 pause는 저장 대기분을 쓰는 일(증권사 호출 아님).
  assert.deepEqual(listeners.sort(), ['src/boot.ts', 'src/useAppLock.ts']);
  assert.doesNotMatch(stripLineComments(read('src/boot.ts')), /addListener\(\s*['"]resume['"]/);
  assert.match(read('src/Shell.tsx'), /appLock\(\)\.onResumed\(/);
});

// 규칙의 흐름은 appLock.test.ts `clockNative`(같은 규칙의 가짜)가 본다 — 두 네이티브가 그 규칙과 같은지 글자로 고정한다.
test('앱 잠금: 뒤로 간 시각은 가장 이른 것을 두고, 꺼내기와 인증 성공만 지운다(Android·iOS)', () => {
  const java = stripLineComments(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/AppLockPlugin.java`));
  assert.doesNotMatch(java, /handleOnPause/);
  assert.match(java, /void handleOnStop\(\) \{\s*synchronized \(awayLock\) \{\s*stopped = true;\s*if \(authenticating\) return;\s*stampedByAuth = false;\s*if \(awayStart < 0\) awayStart = SystemClock\.elapsedRealtime\(\);/);
  assert.match(java, /void handleOnStart\(\) \{\s*synchronized \(awayLock\) \{\s*stopped = false;/);
  assert.match(java, /start = awayStart;\s*if \(!stopped\) awayStart = -1;/);
  assert.equal([...java.matchAll(/awayStart = -1;/g)].length, 2, '선언·꺼내기');
  // 성공 답이 뒤에서 왔으면 지금부터 센다 — 인증 창이 다른 액티비티인 Android 10 이하는 늘 뒤에서 오므로 뺀다("즉시"가 고리가 된다).
  assert.match(java, /stampedByAuth = stopped && Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.R;\s*awayStart = stampedByAuth \? SystemClock\.elapsedRealtime\(\) : -1;/);
  // 11 이상에서도 인증 화면을 액티비티로 띄우는 기기가 있을 수 있다 — 성공하고 곧바로 돌아온 것은 외출이 아니다("즉시"가 끝없이 묻지 않게).
  assert.match(java, /AUTH_RETURN_GRACE_MS = 2000;/);
  assert.match(java, /returning = stampedByAuth && start >= 0 && now - start < AUTH_RETURN_GRACE_MS;\s*if \(!stopped\) stampedByAuth = false;/);
  assert.match(java, /if \(start < 0 \|\| returning\) \{\s*ret\.put\("awayMs", JSONObject\.NULL\);/);
  assert.equal([...java.matchAll(/authSucceeded\(onSuccess\);/g)].length, 2, '두 인증 길 모두');

  const swift = stripLineComments(read(`${IOS_APP}/AppLockPlugin.swift`));
  assert.match(swift, /func didEnterBackground\(\) \{\s*inBackground = true\s*if authenticating \{ leftDuringAuth = true \}\s*if !authenticating && awayStart == nil \{ awayStart = clock_gettime_nsec_np\(CLOCK_MONOTONIC_RAW\) \}/);
  assert.match(swift, /func willEnterForeground\(\) \{\s*inBackground = false/);
  assert.match(swift, /selector: #selector\(willEnterForeground\), name: UIApplication\.willEnterForegroundNotification/);
  assert.match(swift, /let start = self\.awayStart\s*if !self\.inBackground \{ self\.awayStart = nil \}/);
  assert.match(swift, /self\.awayStart = self\.inBackground \? clock_gettime_nsec_np\(CLOCK_MONOTONIC_RAW\) : nil\s*onSuccess\(\)/);
  assert.equal([...swift.matchAll(/awayStart = nil/g)].length, 1, '꺼내기');
  // 인증하다 나갔다 온 뒤에야 도착한 성공은 받지 않는다(iOS 인증 창은 앱을 뒤로 보내지 않는다).
  assert.match(swift, /if self\.leftDuringAuth && !self\.inBackground \{\s*call\.reject\("[^"]+", "CANCELED"\)\s*return/);
  assert.match(swift, /self\.whenActive \{\s*self\.leftDuringAuth = false/);
});

test('숨은 채로는 증권사를 조회하는 화면을 처음 띄우지 않는다 — 준비된 뒤 한 번 보여야 띄운다(셸, 탭 안쪽)', () => {
  assert.match(read('src/useShownOnce.ts'), /if \(active && ready\) shown\.current = true;/);
  assert.match(read('src/App.tsx'), /const loading = !useShownOnce\(first !== null\)/);
  assert.match(read('src/KeyStatusGate.tsx'), /useShownOnce\(known\)/);
});

test('Android 뒤로 가기: 리스너는 useBackButton.ts와 LockGate뿐 — 잠긴 동안 숨어 있는 화면은 반응하지 않는다. 안내·시작 실패 화면은 앱을 내린다', () => {
  const listeners: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(MOBILE, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name) && /addListener\(\s*['"]backButton['"]/.test(stripLineComments(read(rel)))) listeners.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(listeners.sort(), ['src/LockGate.tsx', 'src/useBackButton.ts']);
  assert.match(read('src/useBackButton.ts'), /if \(appLock\(\)\.getState\(\)\.phase !== 'unlocked'\) return;/);
  assert.match(read('src/App.tsx'), /useMinimizeOnBack\(/);
  assert.match(read('src/StartupGate.tsx'), /useMinimizeOnBack\(/);
});

test('앱 잠금: 잠그기까지 시간 선택지가 JS·Android·iOS에서 같다', () => {
  assert.deepEqual([...LOCK_AFTER_OPTIONS], [0, 30, 300]);
  assert.match(read(`${ANDROID_MAIN}/java/io/github/ultracat/mystock/AppLockPlugin.java`), /seconds == 0 \|\| seconds == 30 \|\| seconds == 300/);
  assert.match(read(`${IOS_APP}/AppLockPlugin.swift`), /\[0, 30, 300\]\.contains\(seconds\)/);
});

test('build.gradle: 배포 서명 키는 환경변수로만 받고 release는 축소(R8)한다', () => {
  const gradle = stripLineComments(read('android/app/build.gradle'));
  assert.match(gradle, /System\.getenv\('MYSTOCK_RELEASE_KEYSTORE'\)/);
  assert.match(gradle, /storePassword System\.getenv\('MYSTOCK_RELEASE_STORE_PASSWORD'\)/);
  assert.match(gradle, /keyPassword System\.getenv\('MYSTOCK_RELEASE_KEY_PASSWORD'\)/);
  assert.match(gradle, /release \{\s*minifyEnabled true/);
  assert.doesNotMatch(gradle, /debuggable\s+true/);
});

// ---------- 웹 번들(CSP·데모) ----------

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
];

test('vite.config: 빌드에 넣는 CSP가 정해진 지시문 그대로다(느슨한 값 없음)', () => {
  const source = read('vite.config.ts');
  const block = /const MOBILE_CSP = \[([\s\S]*?)\]\.join\('; '\)/.exec(source)?.[1];
  assert.ok(block, 'MOBILE_CSP를 찾지 못했다');
  const directives = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(directives, CSP_DIRECTIVES);
  assert.match(source, /'http-equiv': 'Content-Security-Policy', content: MOBILE_CSP/);
  assert.match(source, /injectTo: 'head-prepend'/);
});

test('index.html: 인라인 스크립트·외부 자원이 없다(CSP가 막을 것을 소스에 두지 않는다)', () => {
  const html = stripXmlComments(read('index.html'));
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.match(scripts[0][1], /src="\/src\/main\.tsx"/);
  assert.equal(scripts[0][2].trim(), '');
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

// 예시 데이터 판정(2026-12-24): "예시 데이터로 둘러보기"는 사용자 기능이라 **src/demo/의 예시 데이터·예시 시작 코드는 배포 번들에 들어간다**(전부 가짜 값).
// 배포 번들에 없어야 하는 것은 **개발 전용 데모 하나**(src/demo/devDemo.ts — 가짜 키·가짜 시트 연결로 "PC 기준" 경로를 확인하는 `?demo=1`)뿐이다.
const DEV_ONLY_DEMO = 'src/demo/devDemo.ts';

test('개발 전용 데모(devDemo.ts)는 main.tsx만 import.meta.env.DEV 뒤에서 동적으로 부른다', () => {
  const main = read('src/main.tsx');
  assert.match(main, /import\.meta\.env\.DEV && [^\n]*\n\s*\? import\('\.\/demo\/devDemo'\)/);
  assert.doesNotMatch(main, /^import .*devDemo/m);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(MOBILE, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name) && rel !== 'src/main.tsx') {
        if (/from\s+['"][^'"]*devDemo['"]|import\(\s*['"][^'"]*devDemo['"]/.test(read(rel))) offenders.push(rel);
      }
    }
  };
  walk('src');
  assert.deepEqual(offenders, []);
});

test('src/demo는 기기 플러그인(Filesystem·보안 저장소·네이티브 HTTP·App)을 직접 부르지 않는다 — 예시는 메모리 자원만 쓴다', () => {
  for (const name of readdirSync(join(MOBILE, 'src/demo'))) {
    const source = read(`src/demo/${name}`);
    assert.doesNotMatch(source, /from\s+['"](@capacitor\/|capacitor-secure-storage-plugin)/, name);
    assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/, name);
  }
});

test('예시 중에는 셸이 설정 화면 대신 DemoSettings를 그리고 띠를 단다 — 키 입력·Google 연결·파일 가져오기·잠금 설정에 닿는 길이 없다', () => {
  // 전송 층(demoTransport)이 못 막는 것들(네이티브 Google 로그인, 파일에서 바로 저장소로 가는 가져오기)은 이 분기 하나가 막는다.
  const shell = read('src/Shell.tsx');
  assert.match(shell, /<DemoBanner \/>/);
  assert.match(shell, /id === 'settings' && isDemoRun\(\) \? \(\s*<DemoSettings \/>\s*\) : id === 'settings' \? \(\s*<Settings\b/);
  assert.equal([...shell.matchAll(/<Settings\b/g)].length, 1, 'Settings를 그리는 곳은 그 분기 하나');
  // 화면은 저장소 표시가 아니라 시작이 정한 값(isDemoRun)만 본다
  for (const file of ['src/Shell.tsx', 'src/App.tsx', 'src/demo/DemoBanner.tsx']) {
    assert.doesNotMatch(read(file), /\.isDemo\(\)/, file);
  }
  const demoSettings = read('src/demo/DemoSettings.tsx');
  assert.doesNotMatch(demoSettings, /from\s+['"]\.\.\/pages\//);
  assert.doesNotMatch(demoSettings, /<(input|form|select|textarea)\b/);
});

/** 빌드 결과에 있으면 안 되는 개발 전용 글자 — devDemo.ts 안에만 있는 값들. */
const DEV_DEMO_MARKERS = ['demo-sheet-000000000000', 'demo-client-id', 'demo-client-secret', '개발용 데모', 'devDemoBoot'];
/** 빌드 결과에 **있어야** 하는 예시 모드 글자(띠 문구) — 예시 기능이 빌드에서 빠지지 않았는지. */
const DEMO_BANNER_MARKER = '예시 데이터 — 실제 계좌가 아닙니다';

test('개발 전용 표식 글자가 실제로 devDemo.ts 안에만 있다(아래 dist 검사가 헛돌지 않게)', () => {
  const devSource = read(DEV_ONLY_DEMO);
  for (const marker of DEV_DEMO_MARKERS) assert.ok(devSource.includes(marker), marker);
  // 표식이 배포되는 소스에 있으면 dist 검사가 늘 실패한다 — 주석도 빌드에서 빠지긴 하지만 문자열로 쓰지 않게 여기서 막는다.
  for (const name of readdirSync(join(MOBILE, 'src/demo'))) {
    if (`src/demo/${name}` === DEV_ONLY_DEMO) continue;
    const code = read(`src/demo/${name}`).replace(/^\s*\/\/.*$/gm, '');
    for (const marker of DEV_DEMO_MARKERS) assert.ok(!code.includes(marker), `${name}: ${marker}`);
  }
  assert.ok(read('src/view/onboarding.ts').includes(DEMO_BANNER_MARKER));
});

// dist는 `npm run build:mobile`의 결과 — CI(ci.yml)는 테스트 전에 빌드하므로 늘 검사한다. 로컬에서 빌드한 적이 없으면 건너뛴다.
const distIndex = join(MOBILE, 'dist/index.html');
const hasDist = existsSync(distIndex);

test('CI에서는 dist가 있어야 한다(빌드 결과 검사를 건너뛰지 않게)', { skip: !process.env.CI }, () => {
  assert.ok(hasDist, 'mobile/dist/index.html이 없다 — ci.yml에서 build:mobile이 테스트보다 먼저 돌아야 한다');
});

test('dist/index.html: 첫 요소가 CSP <meta>이고 인라인 스크립트가 없다', { skip: !hasDist }, () => {
  const html = readFileSync(distIndex, 'utf8');
  const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/g)];
  assert.equal(metas.length, 1);
  // Vite는 속성 값의 작은따옴표를 &#39;로 적는다 — 브라우저가 읽는 값으로 되돌려 비교한다.
  assert.equal(metas[0][1].replaceAll('&#39;', "'"), CSP_DIRECTIVES.join('; '));
  // <head> 바로 뒤(다른 요소보다 먼저) — 그 앞에 놓인 요소에는 CSP가 걸리지 않는다.
  assert.match(html.replace(/<!--[\s\S]*?-->/g, ''), /<head>\s*<meta http-equiv="Content-Security-Policy"/);
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /\ssrc="\.\//, '스크립트는 상대 경로 파일이어야 한다');
    assert.equal(m[2].trim(), '');
  }
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
});

test('dist: 개발 전용 데모의 글자가 없고(가짜 키·가짜 시트 연결 코드는 배포하지 않는다), 예시 모드 띠 문구는 있다', { skip: !hasDist }, () => {
  const found: string[] = [];
  let banner = false;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(js|css|html|json|map)$/.test(entry.name)) {
        const text = readFileSync(path, 'utf8');
        for (const marker of DEV_DEMO_MARKERS) if (text.includes(marker)) found.push(`${entry.name}: ${marker}`);
        if (text.includes(DEMO_BANNER_MARKER)) banner = true;
      }
    }
  };
  walk(join(MOBILE, 'dist'));
  assert.deepEqual(found, []);
  assert.ok(banner, '예시 모드 띠 문구가 dist에 없다 — 예시 기능이 빌드에서 빠졌다');
});

// ---------- iOS ----------

test('Info.plist: ATS 예외·파일 공유·URL 스킴이 없고 수출 규정 키가 false다', () => {
  const plist = stripXmlComments(read(`${IOS_APP}/Info.plist`));
  for (const key of ['NSAppTransportSecurity', 'NSAllowsArbitraryLoads', 'UIFileSharingEnabled', 'LSSupportsOpeningDocumentsInPlace', 'CFBundleURLTypes', 'UIBackgroundModes']) {
    assert.ok(!plist.includes(`<key>${key}</key>`), key);
  }
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
});

test('Info.plist: Face ID 사용 설명(NSFaceIDUsageDescription)이 한국어로 있고, 다른 권한 설명 키는 없다', () => {
  const plist = stripXmlComments(read(`${IOS_APP}/Info.plist`));
  // 이 키가 없으면 Face ID 기기에서 LAContext.evaluatePolicy가 앱을 죽인다.
  const text = /<key>NSFaceIDUsageDescription<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1] ?? '';
  assert.match(text, /[가-힣]/);
  assert.match(text, /Face ID/);
  const usageKeys = [...plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>/g)].map((m) => m[1]);
  assert.deepEqual(usageKeys, ['NSFaceIDUsageDescription']);
});

test('앱 잠금·화면 가리기(iOS): 비활성이 되는 순간 덮고 활성이 되면 걷는다, 기본 켜짐, 기기 암호까지 허용하는 정책, 프로젝트에 등록', () => {
  const swift = stripLineComments(read(`${IOS_APP}/AppLockPlugin.swift`));
  assert.match(swift, /UserDefaults\.standard\.object\(forKey: hideScreenKey\) as\? Bool \?\? true/);
  assert.match(swift, /selector: #selector\(willResignActive\), name: UIApplication\.willResignActiveNotification/);
  assert.match(swift, /selector: #selector\(didBecomeActive\), name: UIApplication\.didBecomeActiveNotification/);
  assert.match(swift, /@objc private func willResignActive\(\) \{[\s\S]*?if MyStockAppLockPlugin\.hideScreen \{ showCover\(\) \}\s*\}/);
  assert.match(swift, /@objc private func didBecomeActive\(\) \{\s*hideCover\(\)\s*\}/);
  // 덮개는 불투명(시작 화면 색) — 반투명·블러는 금액 자릿수가 비칠 수 있다.
  assert.match(swift, /view\.backgroundColor = UIColor\(named: "AppBackground"\) \?\? \.systemBackground/);
  assert.doesNotMatch(swift, /UIVisualEffectView|\.alpha\b/);
  // 정책은 기기 암호까지(생체 인증만 받는 .deviceOwnerAuthenticationWithBiometrics 아님).
  assert.equal([...swift.matchAll(/\.deviceOwnerAuthentication\b/g)].length, 2);
  assert.doesNotMatch(swift, /deviceOwnerAuthenticationWithBiometrics/);
  // 잠금을 켜는 저장은 인증 성공 콜백 안 한 곳뿐.
  assert.equal([...swift.matchAll(/set\(true, forKey: MyStockAppLockPlugin\.lockEnabledKey\)/g)].length, 1);
  assert.match(swift, /runAuth\(call\) \{\s*UserDefaults\.standard\.set\(true, forKey: MyStockAppLockPlugin\.lockEnabledKey\)/);

  assert.match(read(`${IOS_APP}/CapacitorView.swift`), /registerPluginInstance\(MyStockAppLockPlugin\(\)\)/);
  const project = read('ios/App/App.xcodeproj/project.pbxproj');
  const sources = /\/\* Begin PBXSourcesBuildPhase section \*\/([\s\S]*?)\/\* End PBXSourcesBuildPhase section \*\//.exec(project)?.[1] ?? '';
  assert.match(sources, /AppLockPlugin\.swift in Sources/);
});

test('PrivacyInfo.xcprivacy: 추적 없음·수집 없음, 이유 필요한 API는 파일 시각(C617.1)·UserDefaults(CA92.1) 둘이고 앱 타깃 리소스에 들어 있다', () => {
  const privacy = stripXmlComments(read(`${IOS_APP}/PrivacyInfo.xcprivacy`));
  assert.match(privacy, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(privacy, /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
  assert.match(privacy, /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/);
  // 분류 → 이유 목록. 파일 시각은 앱 코드가 아니라 @capacitor/filesystem이 끌어오는 소스 SPM 라이브러리가 쓴다(readdir가 ctime·mtime을 돌려준다) —
  // 그 패키지들에 자기 매니페스트가 없어 앱 매니페스트가 선언한다. UserDefaults는 KeychainPlugin.swift의 정리 표시.
  const declared = [
    ...privacy.matchAll(
      /<dict>\s*<key>NSPrivacyAccessedAPIType<\/key>\s*<string>([^<]+)<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>([\s\S]*?)<\/array>\s*<\/dict>/g,
    ),
  ].map((m) => [m[1], [...m[2].matchAll(/<string>([^<]+)<\/string>/g)].map((r) => r[1])]);
  assert.deepEqual(declared, [
    ['NSPrivacyAccessedAPICategoryFileTimestamp', ['C617.1']],
    ['NSPrivacyAccessedAPICategoryUserDefaults', ['CA92.1']],
  ]);
  assert.equal([...privacy.matchAll(/<key>NSPrivacyAccessedAPIType<\/key>/g)].length, declared.length);

  const project = read('ios/App/App.xcodeproj/project.pbxproj');
  const resources = /\/\* Begin PBXResourcesBuildPhase section \*\/([\s\S]*?)\/\* End PBXResourcesBuildPhase section \*\//.exec(project)?.[1] ?? '';
  assert.match(resources, /PrivacyInfo\.xcprivacy in Resources/);
});

test('iOS 앱 Swift 코드가 직접 쓰는 "이유 필요한 API"는 UserDefaults뿐이다(새 분류를 쓰면 매니페스트에 추가 — 플러그인 쪽은 이 검사가 못 본다)', () => {
  const swift = readdirSync(join(MOBILE, IOS_APP))
    .filter((name) => name.endsWith('.swift'))
    .map((name) => stripLineComments(read(`${IOS_APP}/${name}`)))
    .join('\n');
  assert.match(swift, /UserDefaults\.standard/);
  // 파일 시각·부팅 시각·디스크 용량·활성 키보드의 대표 API — 앱 코드는 쓰지 않는다(파일 시각은 Filesystem 플러그인 몫으로만 선언).
  for (const api of ['creationDate', 'modificationDate', 'contentModificationDateKey', 'systemUptime', 'mach_absolute_time', 'volumeAvailableCapacity', 'systemFreeSize', 'activeInputModes']) {
    assert.ok(!swift.includes(api), api);
  }
});

test('AppDelegate: 쿠키·URLSession 캐시를 끄고 저장 폴더를 백업에서 뺀다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/AppDelegate.swift`));
  assert.match(swift, /HTTPCookieStorage\.shared\.cookieAcceptPolicy = \.never/);
  assert.match(swift, /URLCache\.shared = URLCache\(memoryCapacity: 0, diskCapacity: 0\)/);
  assert.match(swift, /isExcludedFromBackup = true/);
});

// ---------- iOS 키체인(재설치 정리·표시 로직) ----------
// Swift는 이 테스트 환경(Node)에서 실행할 수 없다 — 소스의 핵심 줄을 글자로 고정한다. 동작 확인은 노트 "iOS 점검 목록"(시뮬레이터·실기기).

test('키체인: 이 기기 전용(ThisDeviceOnly)·동기화 안 함, 더 느슨한 접근 등급을 쓰지 않는다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/KeychainPlugin.swift`));
  assert.match(swift, /kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
  const accessible = [...swift.matchAll(/kSecAttrAccessible[A-Za-z]+/g)].map((m) => m[0]);
  assert.deepEqual([...new Set(accessible)], ['kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly']);
  // 읽기·쓰기 쿼리는 동기화 안 하는 항목만.
  assert.match(swift, /func serviceQuery\(\)[\s\S]*?kSecAttrSynchronizable as String: false/);
});

test('키체인 정리 표시: 지우기 성공·항목 없음일 때만 표시하고, 잠긴 기기에서는 지우지 않는다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/KeychainPlugin.swift`));
  const wipe = /func wipeStaleItemsIfNeeded\(\) \{([\s\S]*?)\n    \}\n/.exec(swift)?.[1];
  assert.ok(wipe, 'wipeStaleItemsIfNeeded를 찾지 못했다');
  // 표시 없는 서비스만 돈다.
  assert.match(wipe, /for name in staleServices where !defaults\.bool\(forKey: DeviceKeychain\.wipedFlag\(name\)\)/);
  // 보호 데이터가 안 풀렸으면 그만둔다 — 지우기보다 앞.
  const guardAt = wipe.indexOf('guard DeviceKeychain.protectedDataAvailable() else { return }');
  const deleteAt = wipe.indexOf('SecItemDelete(');
  const flagAt = wipe.indexOf('defaults.set(true, forKey: DeviceKeychain.wipedFlag(name))');
  assert.ok(guardAt >= 0 && deleteAt > guardAt && flagAt > deleteAt, '순서: 잠금 확인 → 지우기 → 표시');
  assert.match(wipe, /if status == errSecSuccess \|\| status == errSecItemNotFound \{\s*defaults\.set\(true/);
  // 표시는 그 한 곳뿐(실패 가지에서는 남기지 않는다).
  assert.equal([...wipe.matchAll(/defaults\.set\(/g)].length, 1);
  // 예전 설치 항목은 동기화 여부와 상관없이 지운다.
  assert.match(wipe, /kSecAttrSynchronizable as String: kSecAttrSynchronizableAny/);
});

test('키체인 정리 표시: set 성공 뒤에만 우리 서비스에 표시하고, 표시 없는 동안 get·keys는 없는 것으로 답한다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/KeychainPlugin.swift`));
  const body = (name: string) => new RegExp(`func ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n    \\}\\n`).exec(swift)?.[1] ?? '';
  const set = body('set');
  const guardAt = set.indexOf('guard status == errSecSuccess else { throw Failure(status: status) }');
  const flagAt = set.indexOf('UserDefaults.standard.set(true, forKey: DeviceKeychain.wipedFlag(name))');
  assert.ok(guardAt >= 0 && flagAt > guardAt, 'set: 성공 확인 뒤에 표시');
  assert.match(body('get').trimStart(), /^guard ownServiceIsClean else \{ return nil \}/);
  assert.match(body('keys').trimStart(), /^guard ownServiceIsClean else \{ return \[\] \}/);
  // 지우는 쪽(remove)은 표시를 건드리지 않는다(본문을 못 찾으면 헛도는 검사가 되므로 먼저 확인).
  assert.match(body('remove'), /SecItemDelete\(/);
  assert.doesNotMatch(body('remove'), /UserDefaults/);
  // "표시 있음"의 뜻 자체 — 이 인스턴스 서비스의 UserDefaults 표시(늘 true 같은 값으로 바뀌면 이전 설치의 키가 읽힌다).
  assert.match(
    swift,
    /private var ownServiceIsClean: Bool \{\s*UserDefaults\.standard\.bool\(forKey: DeviceKeychain\.wipedFlag\(name\)\)\s*\}/,
  );
  assert.match(swift, /private static func wipedFlag\(_ service: String\) -> String \{\s*"mystock\.keychainWiped\.\\\(service\)"\s*\}/);
});

test('키체인 플러그인: 모든 호출이 본문보다 먼저 정리를 부르고, 오류에는 상태 코드만 싣는다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/KeychainPlugin.swift`));
  const run = /private func run\([\s\S]*?\{([\s\S]*?)\n    \}\n/.exec(swift)?.[1] ?? '';
  const wipeAt = run.indexOf('keychain.wipeStaleItemsIfNeeded()');
  const bodyAt = run.indexOf('call.resolve(try body(key))');
  assert.ok(wipeAt >= 0 && bodyAt > wipeAt);
  // get·set·remove·keys 모두 run을 거친다.
  for (const method of ['get', 'set', 'remove', 'keys']) {
    assert.match(swift, new RegExp(`@objc func ${method}\\(_ call: CAPPluginCall\\) \\{\\s*run\\(call,`), method);
  }
  // 로그에는 숫자 상태만 — 키 이름·값을 넣는 서식(%@)이 없다.
  for (const log of swift.matchAll(/NSLog\(([^\n]*)\)/g)) assert.doesNotMatch(log[1], /%@/);
});

test('키체인 서비스 소유: 증권사 키 인스턴스는 자기 것과 옛 플러그인 것만, Google 토큰 인스턴스는 자기 것만 비운다', () => {
  const keychain = stripLineComments(read(`${IOS_APP}/KeychainPlugin.swift`));
  assert.match(keychain, /staleServices: \[String\] = \[DeviceKeychain\.service, DeviceKeychain\.pluginService\]/);
  const google = stripLineComments(read(`${IOS_APP}/GoogleAuthPlugin.swift`));
  assert.match(google, /DeviceKeychain\(name: DeviceKeychain\.googleService, staleServices: \[DeviceKeychain\.googleService\]\)/);
  // 서비스 이름 셋은 서로 달라야 한다(JS가 MyStockKeychain으로 리프레시 토큰을 읽지 못하게).
  const names = ['service', 'pluginService', 'googleService'].map((n) => new RegExp(`static let ${n} = "([^"]+)"`).exec(keychain)?.[1]);
  assert.ok(names.every(Boolean));
  assert.equal(new Set(names).size, 3);
});

test('iOS Google 로그인: PKCE S256·state 확인·scope 허용 목록이 그대로 있다', () => {
  const swift = stripLineComments(read(`${IOS_APP}/GoogleAuthPlugin.swift`));
  assert.equal(/static let allowedScope = "([^"]+)"/.exec(swift)?.[1], SHEETS_READONLY_SCOPE);
  assert.match(swift, /guard scopes == \[GoogleOAuth\.allowedScope\] else/);
  assert.match(swift, /URLQueryItem\(name: "code_challenge_method", value: "S256"\)/);
  assert.match(swift, /guard value\("state"\) == state else/);
  assert.doesNotMatch(swift, /client_secret/);
});

// ---------- 입력칸 ----------

test('키·시트 ID·파일 암호 입력칸: 자동 완성·자동 고침·자동 대문자·맞춤법 검사를 끈다(키보드 학습·추천에 남지 않게)', () => {
  for (const file of ['src/pages/Settings.tsx', 'src/pages/GoogleSheetsCard.tsx', 'src/pages/PhoneFileCard.tsx']) {
    const inputs = [...read(file).matchAll(/<input\b([\s\S]*?)\/>/g)].map((m) => m[1]).filter((attrs) => !/type="(checkbox|radio|file)"/.test(attrs));
    assert.ok(inputs.length > 0, file);
    for (const attrs of inputs) {
      for (const attr of ['autoComplete="off"', 'autoCorrect="off"', 'autoCapitalize="off"', 'spellCheck={false}']) {
        assert.ok(attrs.includes(attr), `${file}: ${attr}`);
      }
    }
  }
});
