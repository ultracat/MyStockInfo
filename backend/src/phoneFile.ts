import { SHEET_SCHEMA_VERSION, SHEET_TAB_TITLES, type SheetTab } from './google/sheetSchemas';

// 휴대폰용 파일(`mystock-phone-YYYYMMDD.mystock`) — Google 없이 PC 데이터를 폰으로 옮기는 길. 내용은 휴대폰용 시트와 같은 탭별 행
// (google/sheetsSync.ts buildExportPayload)이고, 폰은 시트 가져오기와 같은 함수로 반영한다(mobile/src/sheets/sheetImport.ts).
// 파일에는 보유·매매·배당·계좌번호가 들어 있어 **항상** 사용자가 정한 암호로 잠근다(평문 내보내기는 없다):
//   암호 → PBKDF2-SHA256(반복 600,000회, 무작위 16바이트 salt) → AES-256-GCM(무작위 12바이트 IV).
// 헤더(v·kdf·iter·salt·iv)는 평문으로 같이 적고 GCM 추가 인증 데이터(AAD)로 묶는다 — 헤더를 고치면 복호화가 실패한다.
// PC(Node)와 폰(WebView) 양쪽에서 돌아야 하므로 **WebCrypto(`globalThis.crypto.subtle`)만** 쓴다 — `node:crypto`·`Buffer` 금지
// (코어 진입점에서 닿는 파일이다, test/coreNeutral.test.ts). 암호는 어디에도 저장하지 않는다.
// 노트: backend/notes/Google-Sheets.md "휴대폰용 파일", mobile/notes/모바일-골격.md "파일에서 가져오기"

export const PHONE_FILE_FORMAT = 'mystock-phone';
export const PHONE_FILE_VERSION = 1;
export const PHONE_FILE_KDF = 'PBKDF2-SHA256';
export const PHONE_FILE_EXTENSION = 'mystock';
export const MIN_PHONE_FILE_PASSPHRASE_LENGTH = 8;

/** 새 파일을 만들 때 쓰는 반복 횟수(OWASP 2023 PBKDF2-HMAC-SHA256 권고값). */
export const PHONE_FILE_ITERATIONS = 600_000;
/** 받는 쪽 하한 — 이보다 낮게 적힌 파일은 열지 않는다(조작된 헤더로 약한 키를 쓰게 하는 것을 막는다). */
export const PHONE_FILE_MIN_ITERATIONS = 310_000;
/** 받는 쪽 상한 — 파일은 밖에서 오므로, 조작된 값으로 폰이 몇 분씩 멈추지 않게 키를 만들기 전에 거른다. */
export const PHONE_FILE_MAX_ITERATIONS = 5_000_000;
/** 읽는 파일 크기 상한(글자 수) — 이보다 크면 우리 파일이 아니다. 인증 전에 글자 → JSON → base64 → 바이트로 여러 벌이 메모리에 올라가므로 폰에 맞춰 낮게 잡는다(실제 파일은 수 MB 이하). */
export const PHONE_FILE_MAX_LENGTH = 16 * 1024 * 1024;

const SALT_BYTES = 16;
const IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

export interface PhoneFileEnvelope {
  format: typeof PHONE_FILE_FORMAT;
  v: number;
  kdf: string;
  iter: number;
  /** base64(16바이트) */
  salt: string;
  /** base64(12바이트) */
  iv: string;
  /** base64(AES-256-GCM 암호문 + 인증 태그 16바이트) */
  data: string;
}

/** 파일 안(복호화한 뒤)의 내용 — 탭별 셀(헤더 행 포함). Meta 탭에 schemaVersion·exportedAt이 있다. */
export interface PhoneFileContent {
  tabs: Partial<Record<SheetTab, string[][]>>;
}

export type PhoneFileErrorCode =
  /** MyStock 휴대폰용 파일이 아니다(JSON이 아님·필드 없음·너무 큼). */
  | 'format'
  /** 이 앱이 모르는 버전·KDF — 앱을 업데이트해야 한다. */
  | 'version'
  /** 반복 횟수·salt·IV가 허용 범위 밖. */
  | 'params'
  /** 암호가 틀렸거나 파일이 바뀌었다(GCM은 둘을 구별하지 못한다). */
  | 'passphrase'
  /** 풀었지만 내용 모양이 맞지 않는다. */
  | 'content';

const MESSAGES: Record<PhoneFileErrorCode, string> = {
  format: 'MyStock 휴대폰용 파일이 아닙니다. PC 앱 설정의 [휴대폰용 파일로 내보내기]로 만든 파일을 골라 주세요.',
  version: '이 앱 버전이 읽을 수 없는 파일입니다. 앱을 최신 버전으로 업데이트해 주세요.',
  params: '파일의 암호화 정보가 허용 범위를 벗어났습니다. PC에서 파일을 다시 내보내 주세요.',
  passphrase: '암호가 맞지 않거나 파일이 손상되었습니다. 아무것도 바꾸지 않았습니다.',
  content: '파일 내용의 형식이 맞지 않습니다. PC에서 파일을 다시 내보내 주세요.',
};

export class PhoneFileError extends Error {
  constructor(readonly code: PhoneFileErrorCode) {
    super(MESSAGES[code]);
    this.name = 'PhoneFileError';
  }
}

/** 암호 규칙 — 틀리면 사용자에게 보일 문구, 맞으면 null. PC 화면과 라우트가 같이 쓴다. */
export function phoneFilePassphraseProblem(passphrase: string, confirm?: string): string | null {
  if (passphrase.length < MIN_PHONE_FILE_PASSPHRASE_LENGTH) return `파일 암호는 ${MIN_PHONE_FILE_PASSPHRASE_LENGTH}자 이상이어야 합니다.`;
  if (confirm !== undefined && passphrase !== confirm) return '파일 암호 확인이 일치하지 않습니다.';
  return null;
}

/** `mystock-phone-YYYYMMDD.mystock` — `localDate`는 그 기기 날짜 'YYYY-MM-DD'. */
export function phoneFileName(localDate: string): string {
  return `mystock-phone-${localDate.replaceAll('-', '')}.${PHONE_FILE_EXTENSION}`;
}

// ---- base64(Buffer 없이 — WebView에도 있는 btoa/atob)

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // 한 번에 spread하면 인자 개수 한도에 걸린다 — 32KB씩.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  if (text.length % 4 !== 0 || !BASE64_RE.test(text)) return null;
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const out = new Uint8Array(encoded.length);
  out.set(encoded);
  return out;
}

/** 헤더를 암호문에 묶는 값(AAD) — 필드 순서를 고정한 문자열. */
function headerAad(h: { v: number; kdf: string; iter: number; salt: string; iv: string }): Uint8Array<ArrayBuffer> {
  return utf8([PHONE_FILE_FORMAT, h.v, h.kdf, h.iter, h.salt, h.iv].join('|'));
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number, usage: 'encrypt' | 'decrypt') {
  const subtle = globalThis.crypto.subtle;
  const material = await subtle.importKey('raw', utf8(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

export interface SealPhoneFileOptions {
  /** 테스트 전용 — 반복 횟수(기본 `PHONE_FILE_ITERATIONS`). 하한보다 낮으면 던진다. */
  iterations?: number;
}

/** 내용을 암호로 잠가 파일 글자(JSON 한 덩어리)로 만든다. 암호가 규칙에 안 맞으면 던진다. */
export async function sealPhoneFile(content: PhoneFileContent, passphrase: string, options: SealPhoneFileOptions = {}): Promise<string> {
  const problem = phoneFilePassphraseProblem(passphrase);
  if (problem) throw new Error(problem);
  const iter = options.iterations ?? PHONE_FILE_ITERATIONS;
  if (!iterationsInBounds(iter)) throw new PhoneFileError('params');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const header = { v: PHONE_FILE_VERSION, kdf: PHONE_FILE_KDF, iter, salt: toBase64(salt), iv: toBase64(iv) };
  const key = await deriveKey(passphrase, salt, iter, 'encrypt');
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: headerAad(header), tagLength: GCM_TAG_BYTES * 8 },
    key,
    utf8(JSON.stringify(content)),
  );
  const envelope: PhoneFileEnvelope = { format: PHONE_FILE_FORMAT, ...header, data: toBase64(new Uint8Array(cipher)) };
  return JSON.stringify(envelope);
}

function iterationsInBounds(iter: unknown): iter is number {
  return typeof iter === 'number' && Number.isInteger(iter) && iter >= PHONE_FILE_MIN_ITERATIONS && iter <= PHONE_FILE_MAX_ITERATIONS;
}

/** 파일 글자 → 헤더 검사까지(키를 만들기 전에 끝낸다). 틀리면 `PhoneFileError`. */
export function parsePhoneFileEnvelope(text: string): {
  envelope: PhoneFileEnvelope;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  data: Uint8Array<ArrayBuffer>;
} {
  if (typeof text !== 'string' || text.length === 0 || text.length > PHONE_FILE_MAX_LENGTH) throw new PhoneFileError('format');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new PhoneFileError('format');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new PhoneFileError('format');
  const e = raw as Record<string, unknown>;
  if (e.format !== PHONE_FILE_FORMAT) throw new PhoneFileError('format');
  if (e.v !== PHONE_FILE_VERSION || e.kdf !== PHONE_FILE_KDF) throw new PhoneFileError('version');
  if (typeof e.salt !== 'string' || typeof e.iv !== 'string' || typeof e.data !== 'string') throw new PhoneFileError('format');
  if (!iterationsInBounds(e.iter)) throw new PhoneFileError('params');
  const salt = fromBase64(e.salt);
  const iv = fromBase64(e.iv);
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES) throw new PhoneFileError('params');
  const data = fromBase64(e.data);
  if (!data || data.length <= GCM_TAG_BYTES) throw new PhoneFileError('format');
  return { envelope: { format: PHONE_FILE_FORMAT, v: e.v, kdf: e.kdf, iter: e.iter, salt: e.salt, iv: e.iv, data: e.data }, salt, iv, data };
}

const TAB_KEYS = Object.keys(SHEET_TAB_TITLES) as SheetTab[];

/** 복호화한 내용의 모양 검사 — 아는 탭만, 각 탭은 문자열 셀의 2차원 배열. Meta의 schemaVersion은 여기서도 본다(반영 쪽도 다시 본다). */
export function parsePhoneFileContent(json: string): PhoneFileContent {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new PhoneFileError('content');
  }
  const tabsRaw = (raw as { tabs?: unknown } | null)?.tabs;
  if (typeof tabsRaw !== 'object' || tabsRaw === null || Array.isArray(tabsRaw)) throw new PhoneFileError('content');
  const tabs: Partial<Record<SheetTab, string[][]>> = {};
  for (const tab of TAB_KEYS) {
    if (!Object.hasOwn(tabsRaw, tab)) continue;
    const rows = (tabsRaw as Record<string, unknown>)[tab];
    const ok = Array.isArray(rows) && rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string'));
    if (!ok) throw new PhoneFileError('content');
    tabs[tab] = rows as string[][];
  }
  const meta = tabs.meta;
  if (!meta) throw new PhoneFileError('content');
  const version = meta.find((r) => r[0] === 'schemaVersion')?.[1];
  if (version !== String(SHEET_SCHEMA_VERSION)) throw new PhoneFileError(version === undefined ? 'content' : 'version');
  return { tabs };
}

/** 파일 글자를 암호로 연다. 틀린 암호·바뀐 파일은 `PhoneFileError('passphrase')`. */
export async function openPhoneFile(text: string, passphrase: string): Promise<PhoneFileContent> {
  const { envelope, salt, iv, data } = parsePhoneFileEnvelope(text);
  const key = await deriveKey(passphrase, salt, envelope.iter, 'decrypt');
  let plain: ArrayBuffer;
  try {
    plain = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: headerAad(envelope), tagLength: GCM_TAG_BYTES * 8 },
      key,
      data,
    );
  } catch {
    throw new PhoneFileError('passphrase');
  }
  return parsePhoneFileContent(new TextDecoder().decode(plain));
}
