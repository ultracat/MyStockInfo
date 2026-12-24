import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoStartAvailable, HIDDEN_ARG, loginItemSettings, relaunchArgs, shouldQuitWhenAllWindowsClosed, shouldStartHidden, trayIconFile } from '../src/trayPolicy';

test('창이 전부 닫혔을 때: macOS는 설정과 무관하게 끝내지 않는다', () => {
  for (const closeToTray of [true, false]) {
    for (const trayReady of [true, false]) {
      assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'darwin', closeToTray, trayReady }), false);
    }
  }
});

test('창이 전부 닫혔을 때: Windows·Linux는 설정이 켜져 있고 트레이 아이콘이 있을 때만 남는다', () => {
  for (const platform of ['win32', 'linux']) {
    assert.equal(shouldQuitWhenAllWindowsClosed({ platform, closeToTray: true, trayReady: true }), false);
    assert.equal(shouldQuitWhenAllWindowsClosed({ platform, closeToTray: false, trayReady: true }), true);
    // 아이콘을 못 만들었으면(트레이 없는 데스크톱 등) 보이지 않는 채로 남지 않게 끝낸다.
    assert.equal(shouldQuitWhenAllWindowsClosed({ platform, closeToTray: true, trayReady: false }), true);
  }
});

test('창 없이 시작: 로그인 항목 인자 + 트레이 상주 + 아이콘이 모두 있어야 한다', () => {
  const argv = ['MyStock.exe', HIDDEN_ARG];
  assert.equal(shouldStartHidden({ argv, closeToTray: true, trayReady: true }), true);
  assert.equal(shouldStartHidden({ argv: ['MyStock.exe'], closeToTray: true, trayReady: true }), false);
  assert.equal(shouldStartHidden({ argv, closeToTray: false, trayReady: true }), false);
  assert.equal(shouldStartHidden({ argv, closeToTray: true, trayReady: false }), false);
});

test('다시 띄울 때: 실행 파일과 --hidden을 빼고 나머지 인자는 그대로 — 다시 뜬 앱은 창을 연다', () => {
  assert.deepEqual(relaunchArgs(['MyStock.exe', HIDDEN_ARG]), []);
  assert.deepEqual(relaunchArgs(['MyStock.exe', '--user-data-dir=x', HIDDEN_ARG, '--foo']), ['--user-data-dir=x', '--foo']);
  assert.deepEqual(relaunchArgs(['MyStock.exe']), []);
  const args = relaunchArgs(['MyStock.exe', HIDDEN_ARG]);
  assert.equal(shouldStartHidden({ argv: ['MyStock.exe', ...args], closeToTray: true, trayReady: true }), false);
});

test('자동 실행 설정: 배포본의 macOS·Windows만', () => {
  assert.equal(autoStartAvailable({ platform: 'darwin', isPackaged: true }), true);
  assert.equal(autoStartAvailable({ platform: 'win32', isPackaged: true }), true);
  assert.equal(autoStartAvailable({ platform: 'linux', isPackaged: true }), false);
  assert.equal(autoStartAvailable({ platform: 'darwin', isPackaged: false }), false);
});

test('로그인 항목: Windows는 켤 때도 끌 때도 같은 인자를 붙인다', () => {
  assert.deepEqual(loginItemSettings('win32', true), { openAtLogin: true, args: [HIDDEN_ARG] });
  assert.deepEqual(loginItemSettings('win32', false), { openAtLogin: false, args: [HIDDEN_ARG] });
  assert.deepEqual(loginItemSettings('darwin', true), { openAtLogin: true });
});

test('트레이 아이콘: macOS는 템플릿 이미지', () => {
  assert.equal(trayIconFile('darwin'), 'trayTemplate.png');
  assert.equal(trayIconFile('win32'), 'tray.png');
  assert.equal(trayIconFile('linux'), 'tray.png');
});
