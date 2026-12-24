import { boot } from '../boot';
import { SHEETS_STATE_FILE } from '../sheets/sheetsSync';
import { setSheetReadOverride, sheetsSync } from '../sheets/useSheetsSync';
import { demoSnapshot } from './demoData';
import { memoryFiles, memorySecureStorage } from './memoryDeps';

// **개발 전용** 데모 — `npm run dev -w mobile` 후 데스크톱 브라우저에서 `http://localhost:5173/?demo=1`(키 없이 시트만: `?demo=nokey`).
// 사용자가 쓰는 "예시 데이터로 둘러보기"(demoBoot.ts)와 다르다: 이쪽은 **"PC 기준" 대체 경로를 눈으로 확인**하려는 것 — 가짜 시트에 연결하고,
// 토스 가짜 키 + 늘 실패하는 fetch로 "지금 실시간으로 받지 못함 → PC 기준"을 만든다.
// main.tsx가 `import.meta.env.DEV`일 때만 동적 import 한다 → 배포 번들에는 이 파일이 없다(test/hardening.test.ts가 dist에서 이 파일의 표식 글자를 찾는다).
// 예시 데이터 자체(demoData.ts)는 배포 번들에 들어간다 — 전부 가짜 값. 노트: mobile/notes/모바일-골격.md "개발용 데모"

const DEMO_SPREADSHEET_ID = 'demo-sheet-000000000000';

/** 증권사 HTTP 대신 — 늘 네트워크 오류(실제 서버로 나가지 않는다). */
const offlineFetch: typeof fetch = async () => {
  throw new TypeError('개발용 데모 — 네트워크 없음');
};

export async function devDemoBoot(): Promise<void> {
  const noKey = new URLSearchParams(window.location.search).get('demo') === 'nokey';
  console.info(`[mobile] 개발용 데모${noKey ? '(키 없음)' : ''} — 가짜 데이터, 네트워크 호출 없음`);
  setSheetReadOverride(async () => demoSnapshot());
  await boot({
    files: memoryFiles({
      [SHEETS_STATE_FILE]: { spreadsheetId: DEMO_SPREADSHEET_ID, lastImportAt: null, exportedAt: null, usdKrwRate: null, skipped: [] },
    }),
    // `?demo=nokey` — 증권사 키 없이 시트만 연결한 폰(첫 탭이 대시보드여야 한다, 토스도 키 없음 → PC 기준)
    secureStorage: memorySecureStorage(
      noKey ? {} : { 'cred:toss': JSON.stringify({ clientId: 'demo-client-id', clientSecret: 'demo-client-secret' }) },
    ),
    brokerFetch: offlineFetch,
  });
  // 첫 화면부터 데이터가 보이게 시트를 한 번 반영해 둔다(셸의 시작 자동 읽기는 5분 간격이라 건너뛴다).
  await sheetsSync().syncNow({ interactive: false });
}
