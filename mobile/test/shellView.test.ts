import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAB_LABELS, TAB_ORDER, backAction, configuredCount, initialTab } from '../src/view/shell';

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
