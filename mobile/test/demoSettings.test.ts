import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DemoBanner } from '../src/demo/DemoBanner';
import { setDemoRun } from '../src/demo/demoSession';
import { DemoSettings } from '../src/demo/DemoSettings';
import { DEMO_BANNER_TEXT, DEMO_EXIT_LABEL, DEMO_EXIT_LONG_LABEL } from '../src/view/onboarding';

// 예시 중의 설정 화면과 띠를 실제로 그려 본다 — 입력칸·키·Google·파일·초기화가 없고 끝내는 버튼만 있다.

(globalThis as { __MOBILE_VERSION__?: string }).__MOBILE_VERSION__ = '0.0.0-test';

test('DemoSettings: 끝내기 버튼 하나뿐 — 입력칸과 실제 설정 항목이 없다', () => {
  const html = renderToStaticMarkup(createElement(DemoSettings));
  assert.equal([...html.matchAll(/<button\b/g)].length, 1);
  assert.ok(html.includes(DEMO_EXIT_LONG_LABEL));
  assert.doesNotMatch(html, /<(input|form|select|textarea)\b/);
  for (const word of ['증권사 연동', 'Google Sheets', '파일에서 가져오기', '초기화', '앱 잠금']) assert.ok(!html.includes(word), word);
});

test('DemoBanner: 예시로 시작한 실행에서만 띠를 그린다', () => {
  setDemoRun(false);
  assert.equal(renderToStaticMarkup(createElement(DemoBanner)), '');
  setDemoRun(true);
  const html = renderToStaticMarkup(createElement(DemoBanner));
  assert.ok(html.includes(DEMO_BANNER_TEXT));
  assert.ok(html.includes(DEMO_EXIT_LABEL));
  setDemoRun(false);
});
