import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEGMENT_ORDER,
  TAB_LABELS,
  TAB_ORDER,
  backAction,
  centerScrollDelta,
  configuredCount,
  initialTab,
  isTextEntry,
  keyboardInset,
  keyboardOpen,
  scrollKey,
} from '../src/view/shell';

// 모바일 앱 셸 계산 — 하단 탭·첫 탭·Android 뒤로 가기.

test('TAB_LABELS: 데스크톱과 같은 낱말, 탭 순서는 대시보드·보유·배당·설정', () => {
  assert.deepEqual(TAB_LABELS, { overview: '대시보드', holdings: '보유', dividends: '배당', settings: '설정' });
  assert.deepEqual(TAB_ORDER, ['overview', 'holdings', 'dividends', 'settings']);
});

test('initialTab: 키를 넣은 증권사가 없으면 설정, 있으면 대시보드', () => {
  assert.equal(initialTab(0), 'settings');
  assert.equal(initialTab(1), 'overview');
  assert.equal(initialTab(3), 'overview');
});

test('initialTab: 키가 없어도 시트에서 받은 데이터가 있으면 — 보일 증권사가 있으면 대시보드, 배당 기록만 있으면 배당', () => {
  assert.equal(initialTab(0, { shownBrokers: 2, records: 0 }), 'overview');
  assert.equal(initialTab(0, { shownBrokers: 1, records: 5 }), 'overview');
  assert.equal(initialTab(0, { shownBrokers: 0, records: 5 }), 'dividends');
  assert.equal(initialTab(0, { shownBrokers: 0, records: 0 }), 'settings');
  assert.equal(initialTab(1, { shownBrokers: 0, records: 0 }), 'overview');
});

test('configuredCount: 연결됨(true)인 증권사만 센다, 상태를 못 받았으면 0', () => {
  assert.equal(configuredCount({ toss: true, kis: false, nh: true }), 2);
  assert.equal(configuredCount({}), 0);
  assert.equal(configuredCount(null), 0);
});

test('backAction: 설정 폼이 열려 있으면 닫고, 대시보드가 아니면 대시보드로, 대시보드면 최소화', () => {
  assert.equal(backAction('settings', true), 'closeForm');
  assert.equal(backAction('settings', false), 'toOverview');
  assert.equal(backAction('holdings', false), 'toOverview');
  assert.equal(backAction('dividends', false), 'toOverview');
  assert.equal(backAction('overview', false), 'minimize');
});

test('backAction: 설정 폼이 숨은 탭에 열려 있어도(다른 탭을 보는 중) 폼은 건드리지 않는다', () => {
  assert.equal(backAction('holdings', true), 'toOverview');
  assert.equal(backAction('overview', true), 'minimize');
});

test('backAction: 보유 탭의 매매내역·관심종목이면 보유종목으로 먼저 — 다른 탭을 보는 중이면 칸은 상관없다', () => {
  assert.equal(backAction('holdings', false, 'trades'), 'toHoldingsList');
  assert.equal(backAction('holdings', true, 'watchlist'), 'toHoldingsList');
  assert.equal(backAction('holdings', false, 'holdings'), 'toOverview');
  assert.equal(backAction('dividends', false, 'trades'), 'toOverview');
  assert.equal(backAction('overview', false, 'watchlist'), 'minimize');
  assert.equal(backAction('settings', true, 'trades'), 'closeForm');
});

test('scrollKey: 보유 탭은 칸마다 스크롤 위치를 따로 적는다', () => {
  assert.equal(new Set(SEGMENT_ORDER.map((s) => scrollKey('holdings', s))).size, 3);
  assert.equal(scrollKey('overview', 'trades'), scrollKey('overview', 'holdings'));
});

test('keyboardOpen: 화면 높이가 기준(가장 컸던 높이)의 3/4 아래로 줄면 키보드가 열린 것으로 본다', () => {
  assert.equal(keyboardOpen(832, 832), false);
  assert.equal(keyboardOpen(800, 832), false); // 주소창·작은 변화
  assert.equal(keyboardOpen(473, 832), true); // 실기기에서 키보드가 열렸을 때 잰 값
  assert.equal(keyboardOpen(473, 0), false); // 기준을 아직 모름
});

test('isTextEntry: 키보드가 뜨는 input·textarea만, 막힌 칸·버튼류·select는 아니다', () => {
  assert.equal(isTextEntry('INPUT', 'text'), true);
  assert.equal(isTextEntry('INPUT', 'password'), true);
  assert.equal(isTextEntry('TEXTAREA'), true);
  assert.equal(isTextEntry('INPUT', 'checkbox'), false);
  assert.equal(isTextEntry('INPUT', 'submit'), false);
  assert.equal(isTextEntry('SELECT'), false);
  assert.equal(isTextEntry('BUTTON'), false);
  assert.equal(isTextEntry('INPUT', 'text', true), false);
});

test('keyboardInset: 가려진 높이, 음수는 0', () => {
  assert.equal(keyboardInset(852, 508), 344);
  assert.equal(keyboardInset(852, 797), 55); // 하드웨어 키보드 — 보조 막대만
  assert.equal(keyboardInset(852, 852), 0);
  assert.equal(keyboardInset(800, 852), 0);
});

test('centerScrollDelta: 입력칸 가운데를 보이는 영역 가운데로', () => {
  assert.equal(centerScrollDelta({ top: 600, bottom: 644 }, { top: 50, bottom: 450 }), 372);
  assert.equal(centerScrollDelta({ top: 100, bottom: 144 }, { top: 50, bottom: 450 }), -128);
});
