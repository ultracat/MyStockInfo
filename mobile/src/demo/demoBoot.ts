import { boot } from '../boot';
import type { FileBackend } from '../platform/fileStore';
import type { SecureStorage } from '../platform/secureCredentials';
import { SHEETS_STATE_FILE } from '../sheets/sheetsSync';
import { setSheetReadForDemo, sheetsSync } from '../sheets/useSheetsSync';
import { DEMO_SPREADSHEET_ID, demoSnapshot } from './demoData';

// 개발용 데모 시작 — `npm run dev -w mobile` 후 데스크톱 브라우저에서 `http://localhost:5173/?demo=1`(키 없이 시트만: `?demo=nokey`).
// main.tsx가 `import.meta.env.DEV`일 때만 동적 import 한다 → 배포 번들(`npm run build:mobile`)에는 이 파일·가짜 데이터가 없다(빌드 결과 grep으로 확인).
// 실제 boot() 순서를 그대로 타되 바깥 자원만 바꾼다: 메모리 파일(시작 때 googleSheets.json에 데모 시트 ID), 메모리 보안 저장소(토스 가짜 키 하나),
// 늘 실패하는 증권사 fetch(네트워크 호출 없음 — 토스는 "지금 실시간으로 받지 못함" → PC 기준 대체), 가짜 시트 읽기(실제 가져오기 경로로 반영).
// 새로고침하면 메모리가 비워져 처음 상태로 돌아간다. 노트: mobile/notes/모바일-골격.md "개발용 데모"

function memoryFiles(seed: Record<string, unknown>): FileBackend {
  const files = new Map<string, string>(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    list: async () => [...files.keys()],
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => {
      files.set(name, data);
    },
    rename: async (from, to) => {
      const v = files.get(from);
      if (v === undefined) throw new Error(`없는 파일: ${from}`);
      files.set(to, v);
      files.delete(from);
    },
    clear: async () => files.clear(),
  };
}

function memorySecureStorage(seed: Record<string, string>): SecureStorage {
  const values = new Map(Object.entries(seed));
  return {
    get: async (k) => values.get(k) ?? null,
    set: async (k, v) => {
      values.set(k, v);
    },
    remove: async (k) => {
      values.delete(k);
    },
    keys: async () => [...values.keys()],
  };
}

/** 증권사 HTTP 대신 — 늘 네트워크 오류(실제 서버로 나가지 않는다). */
const offlineFetch: typeof fetch = async () => {
  throw new TypeError('데모 모드 — 네트워크 없음');
};

export async function demoBoot(): Promise<void> {
  const noKey = new URLSearchParams(window.location.search).get('demo') === 'nokey';
  console.info(`[mobile] 데모 모드${noKey ? '(키 없음)' : ''} — 가짜 데이터, 네트워크 호출 없음`);
  setSheetReadForDemo(async () => demoSnapshot());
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
