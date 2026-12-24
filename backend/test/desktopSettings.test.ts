import { resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server';
import {
  claimTrayHint,
  dismissWelcome,
  effectiveCloseToTray,
  getCloseToTray,
  getHideAmounts,
  getStoredDesktopSettings,
  setCloseToTray,
  setHideAmounts,
  shouldShowWelcome,
  welcomeStatus,
  type DesktopShell,
} from '../src/desktopSettings';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { addDividend, deleteDividend } from '../src/db/dividends';

// 데스크톱 앱 동작 설정(트레이 상주·자동 실행)과 첫 실행 안내 — 값은 지어낸 것.
beforeEach(() => resetDataDir());

const TOKEN = 'test-token';

async function call(method: string, pathname: string, body: unknown, shell?: DesktopShell): Promise<{ status: number; body: Record<string, unknown> }> {
  const server = createApp({ apiToken: TOKEN, desktop: shell }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

function fakeShell(autoStartAvailable = true) {
  const calls: string[] = [];
  let openAtLogin = false;
  const shell: DesktopShell = {
    autoStartAvailable,
    getOpenAtLogin: () => openAtLogin,
    setOpenAtLogin: (on) => {
      openAtLogin = on;
      calls.push(`login:${on}`);
    },
    onCloseToTrayChanged: (on) => calls.push(`tray:${on}`),
    showWindow: () => calls.push('show'),
  };
  return { shell, calls };
}

test('트레이 상주 기본값: Windows만 켬, macOS·Linux는 끔 — 한 번 정하면 그 값', () => {
  assert.equal(effectiveCloseToTray(undefined, 'win32'), true);
  assert.equal(effectiveCloseToTray(undefined, 'darwin'), false);
  assert.equal(effectiveCloseToTray(true, 'darwin'), true);
  assert.equal(effectiveCloseToTray(undefined, 'linux'), false);
  assert.equal(effectiveCloseToTray(true, 'linux'), true);
  assert.equal(effectiveCloseToTray(false, 'win32'), false);
});

test('트레이 상주 설정은 파일에 남는다', () => {
  assert.equal(getStoredDesktopSettings().closeToTray, undefined);
  setCloseToTray(false);
  assert.equal(getCloseToTray('win32'), false);
  setCloseToTray(true);
  assert.equal(getCloseToTray('linux'), true);
  assert.equal(getStoredDesktopSettings().closeToTray, true);
});

test('트레이 안내는 한 번만', () => {
  assert.equal(claimTrayHint(), true);
  assert.equal(claimTrayHint(), false);
  // 다른 설정을 바꿔도 다시 뜨지 않는다
  setCloseToTray(false);
  assert.equal(claimTrayHint(), false);
});

test('첫 실행 안내: 닫지 않았고 키도 기록도 없을 때만', () => {
  assert.equal(shouldShowWelcome({ dismissed: false, hasCredentials: false, hasData: false }), true);
  assert.equal(shouldShowWelcome({ dismissed: true, hasCredentials: false, hasData: false }), false);
  assert.equal(shouldShowWelcome({ dismissed: false, hasCredentials: true, hasData: false }), false);
  assert.equal(shouldShowWelcome({ dismissed: false, hasCredentials: false, hasData: true }), false);
});

test('첫 실행 안내: 빈 상태면 보이고, 닫으면 다시 안 뜬다', () => {
  assert.deepEqual(welcomeStatus(), { show: true });
  assert.deepEqual(welcomeStatus(), { show: true });
  dismissWelcome();
  assert.deepEqual(welcomeStatus(), { show: false });
});

test('첫 실행 안내: 키가 생긴 것을 한 번 보면 키를 지워도 다시 안 뜬다', async () => {
  assert.deepEqual(welcomeStatus(), { show: true });
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '12345678-01' });
  assert.deepEqual(welcomeStatus(), { show: false });
  clearCredential('kis');
  assert.deepEqual(welcomeStatus(), { show: false });
});

test('첫 실행 안내: 기록이 생긴 것을 한 번 보면 기록을 지워도 다시 안 뜬다', () => {
  const d = addDividend({ broker: 'samsung', symbol: '005930', name: '삼성전자', paidDate: '2026-01-15', amount: 1000, currency: 'KRW' });
  assert.deepEqual(welcomeStatus(), { show: false });
  deleteDividend(d.id);
  assert.deepEqual(welcomeStatus(), { show: false });
});

test('라우트: Electron 밖(shell 없음)이면 available: false, 자동 실행 변경은 거절', async () => {
  const r = await call('GET', '/api/desktop-settings', undefined);
  assert.equal(r.status, 200);
  assert.equal(r.body.available, false);
  assert.equal(r.body.autoStartAvailable, false);
  assert.equal(r.body.openAtLogin, false);
  const put = await call('PUT', '/api/desktop-settings', { openAtLogin: true });
  assert.equal(put.status, 409);
});

test('라우트: 트레이 상주를 바꾸면 저장하고 메인에 알린다', async () => {
  const { shell, calls } = fakeShell();
  const r = await call('PUT', '/api/desktop-settings', { closeToTray: false }, shell);
  assert.equal(r.status, 200);
  assert.equal(r.body.available, true);
  assert.equal(r.body.closeToTray, false);
  assert.deepEqual(calls, ['tray:false']);
  assert.equal(getStoredDesktopSettings().closeToTray, false);
});

test('라우트: 자동 실행은 OS에 맡기고 OS가 답한 값을 돌려준다', async () => {
  const { shell, calls } = fakeShell();
  const on = await call('PUT', '/api/desktop-settings', { openAtLogin: true }, shell);
  assert.equal(on.body.openAtLogin, true);
  assert.deepEqual(calls, ['login:true']);
  // 파일에는 적지 않는다 — 진짜 상태는 OS의 로그인 항목
  assert.equal('openAtLogin' in getStoredDesktopSettings(), false);
  // OS가 받아들이지 않으면 꺼진 그대로 보인다
  const refusing: DesktopShell = { ...shell, getOpenAtLogin: () => false };
  const refused = await call('PUT', '/api/desktop-settings', { openAtLogin: true }, refusing);
  assert.equal(refused.body.openAtLogin, false);
});

test('라우트: 자동 실행을 못 쓰는 환경(Linux·개발 실행)은 거절하고, 잘못된 값도 거절', async () => {
  const { shell, calls } = fakeShell(false);
  assert.equal((await call('PUT', '/api/desktop-settings', { openAtLogin: true }, shell)).status, 409);
  assert.equal((await call('PUT', '/api/desktop-settings', { closeToTray: 'yes' }, shell)).status, 400);
  assert.equal((await call('PUT', '/api/desktop-settings', { openAtLogin: 1 }, shell)).status, 400);
  assert.deepEqual(calls, []);
});

test('라우트: 첫 실행 안내 조회·닫기', async () => {
  assert.deepEqual((await call('GET', '/api/desktop-settings/welcome', undefined)).body, { show: true });
  assert.deepEqual((await call('POST', '/api/desktop-settings/welcome/dismiss', undefined)).body, { show: false });
  assert.deepEqual((await call('GET', '/api/desktop-settings/welcome', undefined)).body, { show: false });
});

test('금액 가리기 상태: 기본은 꺼짐, 알려 온 마지막 값이 파일에 남는다', () => {
  assert.equal(getHideAmounts(), false);
  setHideAmounts(true);
  assert.equal(getHideAmounts(), true);
  assert.equal(getStoredDesktopSettings().hideAmounts, true);
  // 다른 설정을 바꿔도 그대로
  setCloseToTray(true);
  assert.equal(getHideAmounts(), true);
  setHideAmounts(false);
  assert.equal(getHideAmounts(), false);
});

test('라우트: 화면이 금액 가리기 상태를 알리면 저장한다 — shell 없이도, 메인에는 알리지 않는다', async () => {
  assert.equal((await call('GET', '/api/desktop-settings', undefined)).body.hideAmounts, false);
  const on = await call('PUT', '/api/desktop-settings', { hideAmounts: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.hideAmounts, true);
  assert.equal(getHideAmounts(), true);
  const { shell, calls } = fakeShell();
  const off = await call('PUT', '/api/desktop-settings', { hideAmounts: false }, shell);
  assert.equal(off.body.hideAmounts, false);
  assert.equal(getHideAmounts(), false);
  assert.deepEqual(calls, []);
  // 트레이 상주 값은 건드리지 않는다
  assert.equal(getStoredDesktopSettings().closeToTray, undefined);
});

test('라우트: hideAmounts가 true/false가 아니면 거절하고 저장하지 않는다', async () => {
  const r = await call('PUT', '/api/desktop-settings', { hideAmounts: '1' });
  assert.equal(r.status, 400);
  assert.equal(getHideAmounts(), false);
});

test('라우트: 토큰 없이는 금액 가리기 상태를 바꿀 수 없다', async () => {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/desktop-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hideAmounts: true }),
    });
    assert.equal(res.status, 401);
    assert.equal(getHideAmounts(), false);
  } finally {
    server.close();
  }
});
