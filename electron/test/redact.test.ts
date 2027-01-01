import { test } from 'node:test';
import assert from 'node:assert/strict';
import { format } from 'node:util';
import { pathToFileURL } from 'node:url';
import { redactLogLine } from '../src/redact';

// 증권사 패키지(@ultracat/korea-broker-api/util)를 쓴다 — 테스트는 개발용 조건(@ultracat/source)으로 소스를 본다.

test('redactLogLine: 홈 폴더를 ~로 바꾼다', () => {
  assert.equal(redactLogLine('열기 실패: /Users/someone/Library/x.json', '/Users/someone'), '열기 실패: ~/Library/x.json');
});

test('redactLogLine: Windows 홈 폴더의 모든 표기를 가린다 — 그대로·겹친 역슬래시·file URL·대소문자·짧은 이름', () => {
  const home = 'C:\\Users\\hong.gildong';
  assert.equal(redactLogLine("open 'C:\\Users\\hong.gildong\\AppData\\x.json'", home), "open '~\\AppData\\x.json'");
  // util.format은 오류 객체의 path를 역슬래시를 겹쳐 찍는다.
  const err = Object.assign(new Error('x'), { path: `${home}\\AppData\\x.json` });
  const printed = redactLogLine(format('실패', err), home);
  assert.ok(format('실패', err).includes('C:\\\\Users\\\\hong.gildong'), '전제: 역슬래시가 겹친 꼴로 찍힌다');
  assert.doesNotMatch(printed, /gildong/i);
  assert.equal(redactLogLine('at file:///C:/Users/hong.gildong/AppData/Local/a.js:1:2', home), 'at file:///~/AppData/Local/a.js:1:2');
  assert.equal(redactLogLine('c:\\users\\Hong.Gildong\\x', home), '~\\x');
  assert.equal(redactLogLine('C:\\Users\\HONG~1.GIL\\AppData\\Local\\Temp\\a', home), '~\\AppData\\Local\\Temp\\a');
});

test('redactLogLine: 이 PC의 홈이 아닌 Windows 사용자 폴더 — 이름만 가리고 뒤 문장은 남긴다, 줄 끝의 짧은 이름도', () => {
  const home = 'C:\\Users\\hong.gildong';
  const cases: [string, string][] = [
    ['C:\\Users\\other 읽기 실패, 재시도 1/3 했습니다', '~ 읽기 실패, 재시도 1/3 했습니다'],
    ['cwd C:\\Users\\HONG~1.GIL', 'cwd ~'],
    ['cwd C:\\Users\\HONG~1.GIL\n next', 'cwd ~\n next'],
    ['C:\\Users\\kim minsu\\AppData\\x', '~\\AppData\\x'],
    ['C:\\Users\\hong.gildong2\\x', '~\\x'],
    ['C:\\Users\\Public\\Documents\\a', 'C:\\Users\\Public\\Documents\\a'],
    ['file:///c%3A/Users/hong.gildong/x', 'file:///~/x'],
    ['"C:\\\\Users\\\\hong.gildong"', '"~"'],
  ];
  for (const [line, expected] of cases) assert.equal(redactLogLine(line, home), expected);
  // 홈이 드라이브 뿌리면 가릴 이름이 없다.
  assert.equal(redactLogLine('abc: hi C:\\x', 'C:\\'), 'abc: hi C:\\x');
});

test('redactLogLine: 홈은 바로 뒤에 무엇이 붙어도 가린다 — 마침표·조사는 남기고, 이름이 더 이어지면 그것까지', () => {
  const cases: [home: string, line: string, expected: string][] = [
    ['C:\\Users\\Hong Gildong', 'cannot open C:\\Users\\Hong Gildong.', 'cannot open ~.'],
    ['C:\\Users\\Hong Gildong', 'cannot open C:\\Users\\Hong Gildong. 다시 시도', 'cannot open ~. 다시 시도'],
    ['C:\\Users\\Hong Gildong', 'C:\\Users\\Hong Gildong-old\\x', '~\\x'],
    ['C:\\Users\\Hong Gildong', 'C:\\Users\\Hong Gildong- 실패', '~- 실패'],
    ['C:\\Users\\Hong Gildong', 'C:\\Users\\Hong Gildong2\\AppData\\x', '~\\AppData\\x'],
    ['C:\\Users\\홍 길동', 'C:\\Users\\홍 길동에서 실패', '~에서 실패'],
    ['C:\\Users\\홍 길동', 'C:\\Users\\홍 길동.', '~.'],
    ['C:\\Users\\홍 길동', 'C:\\Users\\홍 길동순\\x', '~\\x'],
    ['C:\\Users\\Hong', 'C:\\Users\\Hong Gildong\\AppData\\x', '~\\AppData\\x'],
    ['C:\\Users\\Hong', 'file:///C:/Users/Hong%20Gildong/x', 'file:///~/x'],
    ['C:\\Users\\hong', 'C%3A%5CUsers%5Chong%5CAppData', '~%5CAppData'],
    ['D:\\Profiles\\gildong', 'open D:\\Profiles\\gildong.', 'open ~.'],
    ['D:\\Profiles\\gildong', 'open D:\\Profiles\\gildong\\AppData', 'open ~\\AppData'],
    ['\\\\srv\\home\\gildong', 'open \\\\srv\\home\\gildong\\AppData\\x', 'open ~\\AppData\\x'],
    ['\\\\srv\\home\\gildong', "path: '\\\\\\\\srv\\\\home\\\\gildong\\\\x'", "path: '~\\\\x'"],
    ['\\\\srv\\home\\gildong', 'at file://srv/home/gildong/a.js', 'at file:~/a.js'],
    ['\\\\srv\\home\\gildong', '\\\\SRV\\home\\Gildong에서 실패', '~에서 실패'],
    ['/Users/hong', '/Users/hong. 끝', '~. 끝'],
    ['/Users/hong', '/Users/hong2/x', '~/x'],
    ['/Users/hong', '/Users/hong 읽기 실패, 재시도 1/3', '~ 읽기 실패, 재시도 1/3'],
    ['/Users/a@b', '/Users/a%40b/x /Users/a@b/x', '~/x ~/x'],
    ['/Users/홍길동', `${'/Users/홍길동'.normalize('NFD')}/x`, '~/x'],
  ];
  for (const [home, line, expected] of cases) assert.equal(redactLogLine(line, home), expected, line);
});

test('redactLogLine: 역슬래시·경로가 아주 긴 줄도 금방 끝난다(시간이 제곱으로 늘지 않는다)', () => {
  for (const home of ['C:\\Users\\a', 'C:\\Users\\hong.gildong', '\\\\srv\\home\\a', '/Users/x']) {
    for (const line of ['\\'.repeat(200_000), ('C:' + '\\'.repeat(100_000)).repeat(2), 'C:\\Users\\a '.repeat(20_000), '\\\\srv\\home\\a '.repeat(20_000), 'C:\\Users\\a' + 'b'.repeat(200_000), '/'.repeat(200_000)]) {
      const start = performance.now();
      redactLogLine(line, home);
      assert.ok(performance.now() - start < 1000, `${home} ${line.slice(0, 12)}…`);
    }
  }
});

test('redactLogLine: 한글·공백이 든 홈 폴더는 주소로 바뀐(%XX) 꼴도 가린다', () => {
  for (const [home, url] of [
    ['C:\\Users\\홍 길동', pathToFileURL('/Users/홍 길동/a.js').href.replace('file:///', 'file:///C:/')],
    ['/Users/홍 길동', pathToFileURL('/Users/홍 길동/a.js').href],
  ]) {
    const out = redactLogLine(`at ${url}:1:2`, home);
    assert.ok(url.includes('%'), '전제: 이름이 %XX로 바뀐다');
    assert.match(out, /~\/a\.js:1:2$/);
    assert.doesNotMatch(out, /%/);
  }
});

test('redactLogLine: 이메일·Bearer·긴 토큰을 가린다', () => {
  assert.equal(redactLogLine('user a.b+c@example.co.kr 로그인', '/home/x'), 'user <email> 로그인');
  assert.equal(redactLogLine('Authorization: Bearer abc.def.ghi', '/home/x'), 'Authorization: Bearer <redacted>');
  assert.equal(redactLogLine('key: Ab12Cd34Ef56Gh78Ij90Kl12Mn', '/home/x'), 'key: <redacted>');
  // 글자만인 긴 단어는 토큰이 아니다
  assert.equal(redactLogLine('abcdefghijklmnopqrstuvwxyzabc', '/home/x'), 'abcdefghijklmnopqrstuvwxyzabc');
});

test('redactLogLine: 6자리 이상 숫자열(계좌번호·금액·날짜·소수)을 가린다', () => {
  assert.equal(redactLogLine('계좌 12345678-01 평가 1,234,567원 단가 12345.67 기준일 2026-11-26', '/home/x'),
    '계좌 ########### 평가 #########원 단가 ######## 기준일 ##########');
  assert.equal(redactLogLine('잔고 123456', '/home/x'), '잔고 ######');
});

test('redactLogLine: 시작 줄의 버전·포트·주소는 남긴다', () => {
  const line = '[logging] MyStock 1.6.0 시작 — darwin arm64, Electron 45.5.0 / listening on http://127.0.0.1:4317';
  assert.equal(redactLogLine(line, '/home/x'), line);
});

test('redactLogLine: AI 연결 토큰(backend/src/aiConnection/settings.ts 형식)을 가린다', () => {
  const token = `mystock-ai1-${'aB-_'.repeat(10)}xyz`; // 숫자가 하나도 없는 난수여도 머리글의 1 덕분에 걸린다
  assert.equal(redactLogLine(`token ${token} end`, '/Users/someone'), 'token <redacted> end');
  assert.equal(redactLogLine(`Authorization: Bearer ${token}`, '/Users/someone'), 'Authorization: Bearer <redacted>');
});
