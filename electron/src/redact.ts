import os from 'node:os';
// 숫자열 가리기는 증권사 패키지(@ultracat/korea-broker-api/util)의 것을 그대로 쓴다(규칙을 한 곳에 — 예전엔 두 곳에 정규식이 따로 있어 어긋났다).
// 패키징본에도 backend/dist/**가 node_modules/@mystock/backend로 들어간다(루트 package.json build.files).
import { maskDigitRuns } from '@ultracat/korea-broker-api/util';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const encodeSegment = (s: string) => encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');

/** 홈 폴더의 모든 표기 — 같은 폴더가 로그에는 그대로(역슬래시 하나), 역슬래시가 겹친 꼴(객체로 찍힌 오류의 `path`),
 *  `file:///C:/Users/…`(화면 스택 — 한글·공백은 %XX, 콜론이 %3A인 것도)로 나온다. Windows 경로는 대소문자를 가리지 않는다.
 *  드라이브 뿌리(`C:\`)처럼 이름이 없는 홈은 가릴 것이 없다(null). */
function homePattern(home: string): RegExp | null {
  const windows = /^[a-z]:/i.test(home);
  const segments = home.replace(/[\\/]+$/, '').split(/[\\/]+/);
  if (segments.length < 2) return null;
  const parts = segments.map((s, i) =>
    windows && i === 0
      ? `${s[0]}(?::|%3A)`
      : encodeSegment(s) === s ? escapeRe(s) : `(?:${escapeRe(s)}|${escapeRe(encodeSegment(s))})`,
  );
  // 이름이 더 이어지면(hong → hong2) 다른 사람이다 — 아래 WINDOWS_USER_DIR가 통째로 가린다.
  return windows ? new RegExp(`${parts.join(SEP)}(?![\\p{L}\\p{N}_.~-])`, 'giu') : new RegExp(parts.join('/'), 'g');
}
// 역슬래시 수에 끝을 둔다 — `\\+`면 역슬래시만 긴 줄에서 시간이 제곱으로 는다.
const SEP = String.raw`(?:\\{1,4}|/)`;
const NAME = String.raw`[^\\/:*?"<>|\s]`;
/** os.homedir()과 글자가 다른 Windows 사용자 폴더 — 짧은 이름(`C:\Users\HONG~1.GIL`), 다른 사용자. 공백이 든 이름은 바로 뒤가 흔한 하위 폴더일
 *  때만 이름으로 본다(아니면 뒤 문장까지 지운다). 공용 폴더(Public·Default)는 이름이 아니라 남긴다. */
const WINDOWS_USER_DIR = new RegExp(
  String.raw`\b[a-z](?::|%3A)${SEP}Users${SEP}(?!(?:Public|Default)(?:[\\/\s]|$))` +
    String.raw`(?:${NAME}[^\\/:*?"<>|\r\n]{0,63}(?=${SEP}(?:AppData|Desktop|Documents|Downloads|OneDrive)\b)|${NAME}+)`,
  'gi',
);

// 로그 파일 한 줄 가리기(logging.ts가 쓴다). electron을 import하지 않는 별도 파일이라 node:test로 바로 시험할 수 있다(test/redact.test.ts).
// 홈 폴더 경로(→ `~`, 계정 이름), 이메일, `Bearer …`, 영문+숫자가 섞인 24자 이상 덩어리(토큰·키), 6자리 이상 숫자열(계좌번호·금액·날짜·종목코드).
export function redactLogLine(text: string, home: string = os.homedir()): string {
  const pattern = home && home.length > 1 ? homePattern(home) : null;
  const withoutHome = pattern ? text.replace(pattern, '~') : text; // 경로 속 계정 이름
  return maskDigitRuns(
    withoutHome
      .replace(WINDOWS_USER_DIR, '~')
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
      .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
      .replace(/[A-Za-z0-9_\-+/=]{24,}/g, (m) => (/[A-Za-z]/.test(m) && /\d/.test(m) ? '<redacted>' : m)),
  );
}
