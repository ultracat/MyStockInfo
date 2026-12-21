import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig, defaultClientConditions, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// 모바일 앱(Capacitor WebView) 번들 — 화면은 frontend/src를 별칭 `@frontend`로, 백엔드 코어는 `@mystock/backend/core`를 소스로(`@ultracat/source`
// 조건 — 증권사 패키지 `@ultracat/korea-broker-api`도 같은 조건으로 소스) 함께 묶는다. 결과는 mobile/dist(Capacitor webDir).

// WebView에는 Node가 없다 — 코어 그래프에 Node 내장 모듈이 끼어들면 Vite는 경고만 내고 빈 모듈로 바꿔 넣어 실행 때에야 깨진다.
// 그래서 빌드를 실패시킨다(걸리면 코어 쪽 누수 — backend/notes/코어-분리.md "import 그래프 테스트"). 내장 모듈과 이름이 같은 npm 폴리필
// (`buffer`·`events`·`util` 등)도 이름으로 걸러지므로 함께 막힌다 — 폴리필로 메우지 말고 코어에서 Node 의존을 없앤다.
const NODE_BUILTINS = new Set(builtinModules);
function forbidNodeBuiltins(): Plugin {
  return {
    name: 'mystock-forbid-node-builtins',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith('node:') || NODE_BUILTINS.has(source)) {
        this.error(
          `모바일 번들에 Node 내장 모듈 '${source}'이 들어왔습니다 — ${importer ?? '(진입점)'} ` +
            `(같은 이름의 브라우저 폴리필 패키지 — buffer·events·util 등 — 도 함께 막는다: 코어가 Node 없이 돌아야 한다)`
        );
      }
      return null;
    },
  };
}

// WebView CSP — 빌드 결과(mobile/dist/index.html)에만 <meta>로 넣는다. 앱 안 파일은 Capacitor 로컬 서버가 주는데 우리가 응답 헤더를
// 붙일 곳이 없어 <meta>뿐이다. dev(`vite`)에는 넣지 않는다 — React Refresh가 인라인 스크립트를 쓴다(데스크톱 frontend/vite.config.ts와 같은 이유).
// - connect-src 'self': 증권사 호출은 네이티브 HTTP(src/platform/nativeFetch.ts)라 WebView 연결 허용이 필요 없다.
// - Capacitor 브리지 스크립트는 WebView의 문서 시작 스크립트(addDocumentStartJavaScript)로 들어가 CSP와 무관하다. 그 기능이 없는
//   아주 오래된 WebView에선 Capacitor가 HTML에 인라인 <script>로 끼워 넣는데 이 CSP가 막는다 — 노트 "실기기 점검 목록".
// 바꾸면 mobile/notes/모바일-골격.md와 electron/notes/보안-하드닝.md의 CSP 설명을 같이 본다.
const MOBILE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
].join('; ');

function cspMeta(): Plugin {
  return {
    name: 'mystock-mobile-csp-meta',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: MOBILE_CSP }, injectTo: 'head-prepend' }];
    },
  };
}

// 설정 화면 "앱 정보" 줄의 모바일 버전 — mobile/package.json version을 빌드 때 넣는다(데스크톱 version.json과 따로, src/globals.d.ts).
const MOBILE_VERSION = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  plugins: [forbidNodeBuiltins(), react(), cspMeta()],
  define: { __MOBILE_VERSION__: JSON.stringify(MOBILE_VERSION) },
  // Capacitor는 앱 안 파일을 https://localhost/ 아래에서 연다 — 상대 경로로 둔다.
  base: './',
  resolve: {
    alias: { '@frontend': fileURLToPath(new URL('../frontend/src', import.meta.url)) },
    conditions: ['@ultracat/source', ...defaultClientConditions],
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
