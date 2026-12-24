import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageActivity, usePageActive } from '@frontend/pageActivity';
import type { LockPhase } from '../src/appLock';
import { LockGateView } from '../src/LockGate';

// 잠금 문이 그리는 것 — 잠긴 채 시작하면 앱 화면이 없고, 열려 있다가 뒤로 가거나 잠기면 숨긴 채 비활성이다.
// 셸은 탭마다 자기 PageActivity(active=보이는 탭)로 다시 감싼다 — 그 안쪽에서도 비활성이어야 재개 갱신(useResumeRefresh, usePageActive가 참이 될 때만 돈다)이 나가지 않는다.

// tsx는 mobile/tsconfig.json(`include: src`) 밖의 파일(@frontend의 .tsx)을 옛 JSX 변환(React.createElement)으로 옮긴다 — 테스트에서만 전역에 둔다.
(globalThis as { React?: unknown }).React = React;

function Probe() {
  return createElement('span', { 'data-probe': usePageActive() ? 'active' : 'inactive' });
}

function render(phase: LockPhase, message: string | null = null, shown = phase === 'unlocked' || phase === 'away'): string {
  return renderToStaticMarkup(
    createElement(LockGateView, {
      phase,
      shown,
      busy: false,
      message,
      onUnlock: () => {},
      // 셸의 탭 래퍼처럼 "보이는 탭"으로 한 번 더 감싼다.
      children: createElement(PageActivity, { active: true, children: createElement(Probe) }),
    }),
  );
}

test('열림: 앱 화면을 그리고 활성이다, 잠금 화면은 없다', () => {
  const html = render('unlocked');
  assert.match(html, /data-probe="active"/);
  assert.match(html, /display:contents/);
  assert.doesNotMatch(html, /m-lock/);
});

test('뒤에 가 있는 동안(away): 화면은 숨긴 채 두되 안쪽 탭까지 비활성 — 재개 갱신이 나가지 않는다. 버튼 없는 가림 화면', () => {
  const html = render('away');
  assert.match(html, /data-probe="inactive"/);
  assert.doesNotMatch(html, /data-probe="active"/);
  assert.match(html, /display:none/);
  assert.match(html, /m-lock/);
  assert.doesNotMatch(html, /<button/);
});

test('쓰다가 잠김: 화면을 내리지 않고 숨긴다 — 고르던 파일·입력하던 키가 남는다. 안쪽 탭까지 비활성이고 inert라 조회·포커스·읽기가 안 된다', () => {
  const html = render('locked', null, true);
  assert.match(html, /<div[^>]*(?:inert[^>]*display:none|display:none[^>]*inert)[^>]*><span data-probe="inactive"/);
  assert.match(html, /잠겨 있습니다\./);
  assert.doesNotMatch(render('unlocked'), /inert/);
});

test('잠긴 채 시작: 앱 화면을 그리지 않는다 — 잠금 문구와 [잠금 해제]만, 실패 문구는 있을 때만', () => {
  const html = render('locked');
  assert.doesNotMatch(html, /data-probe/);
  assert.match(html, /잠겨 있습니다\./);
  assert.match(html, /<button[^>]*>잠금 해제<\/button>/);
  assert.doesNotMatch(html, /role="alert"/);
  assert.match(render('locked', '기기 인증을 하지 못했습니다.'), /role="alert"[^>]*>기기 인증을 하지 못했습니다\./);
});

test('설정 읽는 중(loading): 아무것도 그리지 않는다', () => {
  assert.equal(render('loading'), '');
});
