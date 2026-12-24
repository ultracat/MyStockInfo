import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageActivity } from '@frontend/pageActivity';
import { KeyStatusGate } from '../src/KeyStatusGate';

// 숨은 채(잠금·뒤로 감·다른 탭) 키 상태가 도착해도 안쪽 화면을 처음 띄우지 않는다 — 띄우면 그 순간 증권사를 조회한다.

(globalThis as { React?: unknown }).React = React;

function render(active: boolean): string {
  const status = { keyed: [], kbKey: false, failed: false, retry: () => {} };
  const gate = createElement(KeyStatusGate, { title: '보유', status, children: () => createElement('i', { 'data-inner': '' }) });
  return renderToStaticMarkup(createElement(PageActivity, { active, children: gate }));
}

test('보이면 안쪽 화면을 그리고, 숨은 채면 "불러오는 중"에 머문다', () => {
  assert.match(render(true), /data-inner/);
  assert.doesNotMatch(render(false), /data-inner/);
  assert.match(render(false), /불러오는 중/);
});
