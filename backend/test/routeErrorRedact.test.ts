import { DATA_DIR, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server';
import { createBackupZip } from '../src/backup';
import { getBackupDir } from '../src/autoBackup';
import * as googleStore from '../src/google/store';

// Google Sheets·백업 복원·보고서 PDF 라우트의 500 응답 문구는 화면에 그대로 나간다 — 바깥 오류 본문에 계좌번호 같은 긴 숫자열이
// 섞여 와도 redactText로 가린다(증권사 라우트의 handleBrokerApiError와 같은 규칙). 숫자는 가짜 값.
const FAKE_ACCOUNT = '1234567890';
const TOKEN = 'test-token';

// 이 앱 서버(127.0.0.1)는 진짜 fetch로, 그 밖(Google API)은 가짜 응답으로 — 바깥으로는 절대 나가지 않는다.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  return new Response(JSON.stringify({ error: { message: `계좌 ${FAKE_ACCOUNT} 접근 거부` } }), {
    status: 500,
    headers: { 'content-type': 'application/json' },
  });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

async function post(pathname: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

function assertRedacted(r: { status: number; body: Record<string, unknown> }): void {
  assert.equal(r.status, 500);
  const error = String(r.body.error);
  assert.ok(!error.includes(FAKE_ACCOUNT), error);
  assert.match(error, /#{10}/);
}

beforeEach(() => {
  resetDataDir();
  fs.rmSync(getBackupDir(), { recursive: true, force: true });
});

test('Google Sheets 내보내기: Sheets API 오류 문구의 긴 숫자열은 가린다', async () => {
  // OAuth 없이 — 만료 전 액세스 토큰을 넣어 두면 토큰 갱신(네트워크) 없이 바로 Sheets API를 부른다
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: Date.now() + 3600_000 });
  await googleStore.setSpreadsheetInfo('fake-sheet-id', 'https://example.invalid/sheet');
  assertRedacted(await post('/api/google/sync/holdings/export', {}));
});

test('백업 복원: 쓰기 중 예기치 못한 오류(500) 문구의 긴 숫자열은 가린다', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), '[]');
  const { buffer } = await createBackupZip();
  const realRename = fs.renameSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (path.basename(String(from)) === 'holdings.json.tmp') throw new Error(`디스크 오류 ${FAKE_ACCOUNT}`);
    return realRename(from, to);
  }) as typeof fs.renameSync;
  try {
    assertRedacted(await post('/api/backup/restore', { zipBase64: buffer.toString('base64') }));
  } finally {
    fs.renameSync = realRename;
  }
});

test('보고서 PDF: printToPDF 오류 문구의 긴 숫자열은 가린다', async () => {
  // Electron 창을 흉내 낸다 — routes/report.ts가 요청 때 require('electron')을 본다
  const Module = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
  const realLoad = Module._load;
  const win = {
    isDestroyed: () => false,
    webContents: { printToPDF: async () => { throw new Error(`인쇄 실패 ${FAKE_ACCOUNT}`); } },
  };
  Module._load = (request: string, ...rest: unknown[]) =>
    request === 'electron' ? { BrowserWindow: { getAllWindows: () => [win] }, dialog: {} } : realLoad(request, ...rest);
  try {
    assertRedacted(await post('/api/report/pdf', { fileName: 'x.pdf' }));
  } finally {
    Module._load = realLoad;
  }
});
