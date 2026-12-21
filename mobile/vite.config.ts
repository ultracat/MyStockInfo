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

export default defineConfig({
  plugins: [forbidNodeBuiltins(), react()],
  // Capacitor는 앱 안 파일을 https://localhost/ 아래에서 연다 — 상대 경로로 둔다.
  base: './',
  resolve: {
    alias: { '@frontend': fileURLToPath(new URL('../frontend/src', import.meta.url)) },
    conditions: ['@ultracat/source', ...defaultClientConditions],
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
