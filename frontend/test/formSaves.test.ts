import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDrafts } from '../src/calc/drafts';
import { editedName } from '../src/calc/symbolName';
import { createLock } from '../src/saveLock';

test('저장 잠금: 도는 중에 다시 부르면 무시하고, 끝나면(실패해도) 다시 받는다', async () => {
  const lock = createLock();
  let count = 0;
  let release = () => {};
  const first = lock(async () => {
    count++;
    await new Promise<void>((r) => (release = r));
  });
  await lock(async () => void count++);
  assert.equal(count, 1);
  release();
  await first;
  await assert.rejects(lock(async () => Promise.reject(new Error('실패'))));
  await lock(async () => void count++);
  assert.equal(count, 2);
});

test('입력값 합치기: 한 줄을 저장하고 다시 읽어도 다른 줄의 저장하지 않은 입력은 남는다', () => {
  const saved = { a: '', b: '옛 별칭', c: '그대로' };
  const drafts = { a: '새 A', b: '새 B', c: '그대로' };
  assert.deepEqual(mergeDrafts(drafts, saved, { a: '새 A', b: '옛 별칭', c: '다른 곳에서 바뀜', d: '새 계좌' }, 'a'), {
    a: '새 A',
    b: '새 B',
    c: '다른 곳에서 바뀜', // 고치지 않은 칸은 새 저장값을 따라간다
    d: '새 계좌',
  });
});

test('입력값 합치기: 삭제한 줄은 비우고, 지운 채 저장하지 않은 칸은 빈 대로 두고, 사라진 계좌는 버린다', () => {
  assert.deepEqual(mergeDrafts({ a: '고치던 값', b: '', x: '값' }, { a: '별칭', b: '별칭 B', x: '' }, { a: '', b: '별칭 B' }, 'a'), { a: '', b: '' });
  assert.deepEqual(mergeDrafts({}, {}, { a: '별칭' }), { a: '별칭' }); // 처음 읽을 때
});

test('종목코드를 고친 기록의 종목명: 이름을 그대로 두거나 비웠으면 다시 찾는다', () => {
  const original = { symbol: '005930', name: '삼성전자' };
  assert.equal(editedName(original, { symbol: '000660', name: '삼성전자' }), null);
  assert.equal(editedName(original, { symbol: '000660', name: ' ' }), null);
  assert.equal(editedName(original, { symbol: '000660', name: '직접 적은 이름' }), '직접 적은 이름');
  assert.equal(editedName(original, { symbol: ' 005930 ', name: '삼성전자' }), '삼성전자');
  assert.equal(editedName({ symbol: 'AAPL', name: null }, { symbol: 'aapl', name: '' }), '');
});
