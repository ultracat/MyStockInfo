import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageActivity, usePageActive } from '../src/pageActivity';

// PageActivity를 겹쳐 쓰면 바깥 값을 곱한다 — 모바일 앱 잠금이 셸 전체를 비활성으로 감쌀 때 안쪽 탭이 다시 활성으로 덮어쓰지 않게.

function Probe() {
  return createElement('span', null, usePageActive() ? 'active' : 'inactive');
}

const nest = (outer: boolean, inner: boolean): string =>
  renderToStaticMarkup(
    createElement(PageActivity, { active: outer, children: createElement(PageActivity, { active: inner, children: createElement(Probe) }) as ReactNode }),
  );

test('PageActivity 밖에서는 활성(기본값)', () => {
  assert.equal(renderToStaticMarkup(createElement(Probe)), '<span>active</span>');
});

test('한 겹: active 그대로(데스크톱 — 변화 없음)', () => {
  assert.equal(renderToStaticMarkup(createElement(PageActivity, { active: true, children: createElement(Probe) })), '<span>active</span>');
  assert.equal(renderToStaticMarkup(createElement(PageActivity, { active: false, children: createElement(Probe) })), '<span>inactive</span>');
});

test('두 겹: 바깥이 비활성이면 안쪽이 active여도 비활성, 둘 다 active일 때만 활성', () => {
  assert.equal(nest(false, true), '<span>inactive</span>');
  assert.equal(nest(true, false), '<span>inactive</span>');
  assert.equal(nest(false, false), '<span>inactive</span>');
  assert.equal(nest(true, true), '<span>active</span>');
});
