import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getUpdateStatus, isNewerVersion, pickDesktopRelease } from '../src/updateCheck';

test('새 버전 비교: 숫자 단위로 비교하고 형식이 다르면 알리지 않는다', () => {
  assert.equal(isNewerVersion('1.3.1', '1.3.0'), true);
  assert.equal(isNewerVersion('v1.10.0', '1.9.9'), true);
  assert.equal(isNewerVersion('1.3.0', '1.3.0'), false);
  assert.equal(isNewerVersion('1.2.9', '1.3.0'), false);
  assert.equal(isNewerVersion('2.0.0-beta', '1.3.0'), false);
  assert.equal(isNewerVersion('garbage', '1.3.0'), false);
});

// 릴리스 목록에서 데스크톱 최신을 고른다 — 모바일 릴리스(mobile-v*)가 더 새로워도 무시(2026-12-22). 값은 가짜.
const REL = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/ultracat/MyStockInfo/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  ...extra,
});

test('pickDesktopRelease: 더 새 mobile-v 릴리스·초안·프리릴리스·형식이 다른 태그를 건너뛰고 가장 높은 vX.Y.Z', () => {
  const list = [
    REL('mobile-v0.2.0'),
    REL('v9.0.0', { draft: true }),
    REL('v8.0.0', { prerelease: true }),
    REL('v1.9.0-beta'),
    REL('v1.8.0'),
    REL('v1.10.0'),
    REL('v1.7.0'),
  ];
  assert.deepEqual(pickDesktopRelease(list), {
    latest: '1.10.0',
    url: 'https://github.com/ultracat/MyStockInfo/releases/tag/v1.10.0',
  });
});

test('pickDesktopRelease: 데스크톱 릴리스가 없거나 목록이 아니면 null, 다른 주소 링크는 릴리스 목록 주소로', () => {
  assert.equal(pickDesktopRelease([REL('mobile-v0.1.0')]), null);
  assert.equal(pickDesktopRelease({ message: 'rate limited' }), null);
  assert.equal(pickDesktopRelease([null, 'x', REL('v1.2.3', { html_url: 'https://evil.example/x' })])?.url, 'https://github.com/ultracat/MyStockInfo/releases/latest');
});

test('getUpdateStatus: 목록 API를 부르고 mobile-v 릴리스가 맨 앞이어도 데스크톱 버전으로 알린다', async () => {
  const orig = globalThis.fetch;
  let calledUrl = '';
  globalThis.fetch = (async (url: string | URL) => {
    calledUrl = String(url);
    return new Response(JSON.stringify([REL('mobile-v0.1.0'), REL('v99.0.0')]), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const s = await getUpdateStatus({ force: true });
    assert.match(calledUrl, /\/repos\/ultracat\/MyStockInfo\/releases\?per_page=/);
    assert.equal(s.latest, '99.0.0');
    assert.equal(s.newer, true);
  } finally {
    globalThis.fetch = orig;
  }
});
