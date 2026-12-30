import os from 'node:os';
// 숫자열 가리기는 증권사 패키지(@ultracat/korea-broker-api/util)의 것을 그대로 쓴다(규칙을 한 곳에 — 예전엔 두 곳에 정규식이 따로 있어 어긋났다).
// 패키징본에도 backend/dist/**가 node_modules/@mystock/backend로 들어간다(루트 package.json build.files).
import { maskDigitRuns } from '@ultracat/korea-broker-api/util';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 역슬래시 수에 끝을 둔다 — `\\+`면 역슬래시만 긴 줄에서 시간이 제곱으로 는다. 주소로 바뀐 구분자(%5C·%2F)도 본다.
const SEP = String.raw`(?:\\{1,4}|/|%5C|%2F)`;
const UNC_START = String.raw`(?:\\{1,8}|/{1,2}|(?:%5C|%2F){1,2})`;
const SUBFOLDER = String.raw`(?:AppData|Library|Desktop|Documents|Downloads|OneDrive)\b`;
const KNOWN_SUBFOLDER = new RegExp(`${SEP}${SUBFOLDER}`, 'iu');

/** 글자마다 그대로와 %XX 꼴을 모두 받는다 — encodeURI·encodeURIComponent가 바꾸는 글자가 서로 다르다. */
const charPattern = (c: string) => {
  if (/[A-Za-z0-9]/.test(c)) return c;
  const pct = [...Buffer.from(c)].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
  return `(?:${escapeRe(c)}|${pct.toUpperCase()}|${pct})`;
};
/** 한글 이름은 자모가 풀린 꼴(NFD)로도 나온다. */
const segmentPattern = (s: string) =>
  `(?:${[...new Set([s, s.normalize('NFC'), s.normalize('NFD')])].map((v) => [...v].map(charPattern).join('')).join('|')})`;

// 홈 바로 뒤에 붙은 글자 — 공백이 든 더 긴 이름은 흔한 하위 폴더 앞일 때만, 아니면 붙은 낱말까지.
const TAIL = String.raw`([^\\/:*?"<>|\r\n]{0,63}(?=${SEP}${SUBFOLDER})|(?:[\p{L}\p{N}\p{M}_.~$@+&-]|%(?!5C|2F)[0-9a-f]{2})*)`;
const PARTICLES =
  '에서는|에서도|에서|에게|에는|에도|에|을|를|은|는|이라는|라는|이나|나|이|가|의|와|과|으로부터|로부터|으로|로|까지|부터|만|도|처럼|보다|입니다';
const SENTENCE_TAIL = new RegExp(`^(?:${PARTICLES})?[.~_+&-]*$`, 'u');

/** 홈 폴더의 모든 표기 — 같은 폴더가 로그에는 그대로(역슬래시 하나), 역슬래시가 겹친 꼴(객체로 찍힌 오류의 `path`),
 *  `file:///C:/Users/…`(화면 스택), 네트워크 홈(`\\서버\공유\이름`)으로 나온다. Windows 경로는 대소문자를 가리지 않는다.
 *  홈 자체는 뒤에 무엇이 오든 언제나 걸린다 — 뒤 글자(TAIL)는 hideHome이 정한다. 드라이브 뿌리(`C:\`)는 가릴 이름이 없다(null). */
function homePattern(home: string): RegExp | null {
  const drive = /^[a-z]:/i.test(home);
  const unc = /^[\\/]{2}/.test(home);
  const segments = home.split(drive || unc ? /[\\/]+/ : /\/+/).filter(Boolean);
  const names = drive ? segments.slice(1) : segments;
  if (names.length === 0) return null;
  const start = drive ? `${home[0]}(?::|%3A)${SEP}` : unc ? UNC_START : '(?:/|%2F)';
  return new RegExp(start + names.map(segmentPattern).join(SEP) + TAIL, drive || unc ? 'giu' : 'gu');
}

/** 뒤에 붙은 것이 마침표·조사면 문장이라 남기고, 이름이 더 이어진 것이면(hong → hong2, hong-old) 다른 폴더 이름이라 같이 가린다. */
function hideHome(match: string, tail: string, offset: number, text: string): string {
  if (SENTENCE_TAIL.test(tail) && !(tail && KNOWN_SUBFOLDER.test(text.slice(offset + match.length, offset + match.length + 20)))) return `~${tail}`;
  return `~${/\.*$/.exec(tail)?.[0] ?? ''}`;
}

const NAME = String.raw`[^\\/:*?"<>|\s]`;
/** os.homedir()과 글자가 다른 Windows 사용자 폴더 — 짧은 이름(`C:\Users\HONG~1.GIL`), 다른 사용자. 공백이 든 이름은 바로 뒤가 흔한 하위 폴더일
 *  때만 이름으로 본다(아니면 뒤 문장까지 지운다). 공용 폴더(Public·Default)는 이름이 아니라 남긴다. */
const WINDOWS_USER_DIR = new RegExp(
  String.raw`\b[a-z](?::|%3A)${SEP}Users${SEP}(?!(?:Public|Default)(?:[\\/\s]|$))` +
    String.raw`(?:${NAME}[^\\/:*?"<>|\r\n]{0,63}(?=${SEP}${SUBFOLDER})|${NAME}+)`,
  'gi',
);

// 로그 파일 한 줄 가리기(logging.ts가 쓴다). electron을 import하지 않는 별도 파일이라 node:test로 바로 시험할 수 있다(test/redact.test.ts).
// 홈 폴더 경로(→ `~`, 계정 이름), 이메일, `Bearer …`, 영문+숫자가 섞인 24자 이상 덩어리(토큰·키), 6자리 이상 숫자열(계좌번호·금액·날짜·종목코드).
export function redactLogLine(text: string, home: string = os.homedir()): string {
  const pattern = home && home.length > 1 ? homePattern(home) : null;
  const withoutHome = pattern ? text.replace(pattern, hideHome) : text; // 경로 속 계정 이름
  return maskDigitRuns(
    withoutHome
      .replace(WINDOWS_USER_DIR, '~')
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
      .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
      .replace(/[A-Za-z0-9_\-+/=]{24,}/g, (m) => (/[A-Za-z]/.test(m) && /\d/.test(m) ? '<redacted>' : m)),
  );
}
