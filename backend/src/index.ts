import { randomBytes } from 'node:crypto';
import { createApp } from './server';
import { startAutoBackupSchedule } from './autoBackup';
import { setNotificationClickHandler, startAlertSchedule } from './alerts';
import { startDailyNetWorthSchedule } from './dailyNetWorth';
import { startAutoExport } from './google/autoExport';
import { startAiConnection } from './aiConnection';
import type { DesktopShell } from './desktopSettings';

// Electron 메인이 같은 프로세스에서 직접 읽는 데스크톱 설정(트레이 상주 등, desktopSettings.ts).
export { claimTrayHint, getCloseToTray } from './desktopSettings';
export type { DesktopShell } from './desktopSettings';
// 앱을 끝낼 때 Electron 메인이 부른다(aiConnection/index.ts).
export { stopAiConnection } from './aiConnection';

/** apiToken은 `/api/*` 요청마다 요구하는 `Authorization: Bearer` 값이다
 *  (server.ts 참고). Electron은 실행할 때마다 새로 만들어 넘긴다. 안 주면
 *  (백엔드 단독 실행) 여기서 만들어 콘솔에 찍는다 — curl 등으로 확인할 때 쓴다. */
/** requestRestart는 백업 복원 직후 앱을 다시 띄울 때 쓴다(routes/backup.ts) — Electron
 *  메인만 넘긴다. */
/** extraOrigins는 CORS 허용 origin 추가분 — dev Vite가 5173이 아닌 포트로 떴을 때
 *  Electron 메인이 그 origin을 넘긴다(server.ts의 DEFAULT_ALLOWED_ORIGINS 참고). */
/** desktop은 트레이·로그인 항목처럼 OS 쪽에서 해야 하는 일의 손잡이 — Electron 메인만 넘긴다(routes/desktopSettings.ts). */
export function startServer(
  port = 4317,
  apiToken?: string,
  options: { requestRestart?: () => void; extraOrigins?: string[]; desktop?: DesktopShell } = {}
) {
  const token = apiToken ?? randomBytes(32).toString('base64url');
  if (!apiToken) console.log(`[backend] API token: ${token}`);
  const app = createApp({ apiToken: token, requestRestart: options.requestRestart, extraOrigins: options.extraOrigins, desktop: options.desktop });
  // Express 5의 app.listen은 'error'(포트 사용 중 등)에서도 이 콜백을 오류와 함께 부른다 — 그땐 시작하지 않은 것이니
  // 일정(백업·알림)을 걸지 않고, 안내는 아래 'error' 리스너가 한다.
  const server = app.listen(port, '127.0.0.1', (err?: Error) => {
    if (err) return;
    console.log(`[backend] listening on http://127.0.0.1:${port}`);
    // 하루 한 번 자동 로컬 백업(autoBackup.ts) — 실제 앱 실행에서만(테스트는 createApp만 쓴다).
    startAutoBackupSchedule();
    // OS 알림(목표가·배당 입금·매수 유의사항, alerts.ts) — 마찬가지로 실제 앱 실행에서만.
    if (options.desktop) setNotificationClickHandler(options.desktop.showWindow);
    startAlertSchedule();
    // 오늘 순자산 기록이 없으면 평일 장 마감 뒤 한 번(dailyNetWorth.ts) — 실제 앱 실행에서만.
    startDailyNetWorthSchedule();
    // 데이터가 바뀌면 Google Sheets로 자동 내보내기(연결돼 있을 때만, google/autoExport.ts).
    startAutoExport();
    // AI 연결(읽기 전용 MCP 서버) — 사용자가 켜 둔 경우에만 문을 연다.
    startAiConnection();
  });

  // http.Server emits 'error' instead of throwing — without this listener,
  // Node treats it as an uncaught exception. In Electron that surfaces as
  // the generic "A JavaScript error occurred in the main process" popup
  // instead of a message that explains what actually happened (e.g. a
  // leftover process from a previous run still holding the port).
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[backend] 포트 ${port}이 이미 사용 중입니다. 이전 실행이 남아있는지 확인해주세요 ` +
          `(예: lsof -nP -iTCP:${port} -sTCP:LISTEN).`
      );
    } else {
      console.error('[backend] 서버 시작 실패:', err);
    }
  });

  return server;
}

// Allow running standalone: `npm run dev --workspace backend`.
if (require.main === module) {
  startServer();
}
