import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CardNotice from '../src/components/CardNotice';
import { warningPeriod } from '../src/components/warningPeriod';
import { nextFocusIndex, useDialog } from '../src/useDialog';

const SRC = path.join(import.meta.dirname, '..', 'src');
const files = fs.readdirSync(SRC, { recursive: true, encoding: 'utf-8' }).filter((f) => f.endsWith('.tsx'));

test('이름표(<label>)는 입력칸을 감싸거나 htmlFor로 묶는다 — 그 id를 가진 칸이 같은 파일에 있고 앱 전체에서 하나뿐이다', () => {
  const seen = new Map<string, string>();
  for (const f of files) {
    const s = fs.readFileSync(path.join(SRC, f), 'utf-8');
    for (const m of s.matchAll(/<label\b([\s\S]*?)<\/label>/g)) {
      const id = /htmlFor=("[^"]+"|\{`[^`]+`\})/.exec(m[1])?.[1];
      if (!id) {
        assert.match(m[1], /<(input|select|textarea|\w+Input)\b/, `${f}: 입력칸과 묶이지 않은 이름표 — ${m[0].slice(0, 80)}`);
        continue;
      }
      assert.ok(s.includes(` id=${id}`), `${f}: ${id} 칸이 없다`);
      assert.ok(!seen.has(id), `${id}: ${seen.get(id)}와 ${f}에서 겹친다(연 화면은 숨겨진 채 남아 있어 id가 겹치면 안 된다)`);
      seen.set(id, f);
    }
  }
  assert.ok(seen.size > 30);
});

test('CardNotice: 오류는 alert, 나머지는 status — 문구가 없어도 status 자리는 남는다', () => {
  const html = (notice: Parameters<typeof CardNotice>[0]['notice']) => renderToStaticMarkup(createElement(CardNotice, { notice }));
  assert.equal(html(null), '<div role="status"></div>');
  assert.match(html({ kind: 'good', text: '저장' }), /<div role="status"><p class="card-notice text-good">저장<\/p><\/div>/);
  assert.match(html({ kind: 'error', text: '틀림' }), /<p role="alert" class="card-notice text-critical">틀림<\/p>/);
});

test('nextFocusIndex: 창 안에서 돈다, 목록 밖이면 앞은 처음·뒤는 끝', () => {
  assert.equal(nextFocusIndex(3, 0, false), 1);
  assert.equal(nextFocusIndex(3, 2, false), 0);
  assert.equal(nextFocusIndex(3, 0, true), 2);
  assert.equal(nextFocusIndex(3, -1, false), 0);
  assert.equal(nextFocusIndex(3, -1, true), 2);
  assert.equal(nextFocusIndex(1, 0, false), 0);
});

test('warningPeriod: 올해는 월.일, 다른 해는 연도까지, 끝이 없으면 열어 둔다', () => {
  const w = (startDate: string | null, endDate: string | null, label = '투자경고') => ({ type: 'T', label, startDate, endDate });
  assert.equal(warningPeriod([w('2026-12-01', '2026-12-31')], '투자경고', '2026-12-31'), '12.01~12.31');
  assert.equal(warningPeriod([w('2026-12-20', '2027-01-10')], '투자경고', '2027-01-02'), '2026.12.20~01.10');
  assert.equal(warningPeriod([w('2026-12-01', null), w('2026-12-05', null, 'VI')], '투자경고', '2026-12-31'), '12.01~');
  assert.equal(warningPeriod([w(null, null)], '투자경고', '2026-12-31'), '');
});

test('useDialog: Esc는 닫되 한글 조합 중에는 무시한다', () => {
  let closed = 0;
  let onKeyDown!: ReturnType<typeof useDialog>['onKeyDown'];
  renderToStaticMarkup(
    createElement(function Probe() {
      ({ onKeyDown } = useDialog({ open: true, onEscape: () => closed++ }));
      return null;
    })
  );
  const key = (k: string, isComposing: boolean) => ({ key: k, nativeEvent: { isComposing }, preventDefault() {} }) as unknown as React.KeyboardEvent;
  assert.equal(onKeyDown(key('Escape', true)), true);
  assert.equal(onKeyDown(key('Enter', true)), true, '조합을 끝내는 Enter가 결과를 고르지 않게');
  assert.equal(closed, 0);
  assert.equal(onKeyDown(key('Enter', false)), false);
  assert.equal(onKeyDown(key('Escape', false)), true);
  assert.equal(closed, 1);
});
