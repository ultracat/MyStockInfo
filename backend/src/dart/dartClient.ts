import { fetchWithTimeout } from '@ultracat/korea-broker-api/util';

// OpenDART 공시검색(list.json) — 공식 개발가이드 DS001/2019001(2026-12-30 확인).
// - corp_code 없이 날짜로만 조회한다(그러면 기간은 3개월까지) — **보유 종목을 DART에 보내지 않고** 고유번호 zip도 받지 않는다.
// - 한 쪽 최대 100건. 상태 코드: 000 정상, 013 데이터 없음, 010·011·012·901 키 문제, 020 요청 한도 초과(보통 2만 건), 800 점검.
// ⚠ 인증키가 주소(crtfc_key)에 실린다 — 주소나 원래 오류를 메시지·로그에 넣지 않는다. 넘겨주기(redirect)도 따라가지 않는다.

const LIST_URL = 'https://opendart.fss.or.kr/api/list.json';
export const DART_PAGE_SIZE = 100;

export type DartErrorKind = 'key' | 'limit' | 'budget' | 'maintenance' | 'other';

const ERROR_TEXT: Record<DartErrorKind, string> = {
  key: 'OpenDART가 인증키를 거부했습니다. 설정에서 인증키를 다시 확인해 주세요.',
  limit: 'OpenDART 하루 조회 한도를 다 썼습니다. 내일 다시 확인합니다.',
  budget: '앱이 정한 하루 조회 횟수(3,000번)를 다 썼습니다. 내일 다시 확인합니다.',
  maintenance: 'OpenDART가 점검 중입니다. 잠시 뒤 다시 확인합니다.',
  other: 'OpenDART에서 공시를 받지 못했습니다. 잠시 뒤 다시 확인합니다.',
};

export class DartApiError extends Error {
  constructor(readonly kind: DartErrorKind) {
    super(ERROR_TEXT[kind]);
    this.name = 'DartApiError';
  }
}

export interface DartListItem {
  receiptNo: string;
  /** 상장 종목코드(6자리), 비상장이면 빈 문자열. */
  stockCode: string;
  corpName: string;
  reportName: string;
  /** 접수일(YYYY-MM-DD). */
  receivedOn: string;
}

export interface DartPage {
  items: DartListItem[];
  totalCount: number;
  totalPage: number;
}

function kindOf(status: unknown): DartErrorKind {
  if (status === '010' || status === '011' || status === '012' || status === '901') return 'key';
  if (status === '020') return 'limit';
  if (status === '800') return 'maintenance';
  return 'other';
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** 하루치 공시 한 쪽(최근 접수부터). `day`는 YYYY-MM-DD. */
export async function fetchDartPage(authKey: string, day: string, page: number, pageSize = DART_PAGE_SIZE): Promise<DartPage> {
  const ymd = day.replace(/-/g, '');
  const query = new URLSearchParams({
    crtfc_key: authKey, bgn_de: ymd, end_de: ymd, sort: 'date', sort_mth: 'desc', page_no: String(page), page_count: String(pageSize),
  });
  let body: { status?: unknown; list?: unknown; total_count?: unknown; total_page?: unknown } | null;
  try {
    const res = await fetchWithTimeout(`${LIST_URL}?${query}`, { label: 'OpenDART', redirect: 'error' });
    body = res.ok ? ((await res.json()) as typeof body) : null;
  } catch {
    throw new DartApiError('other'); // 원래 오류는 버린다 — 주소에 인증키가 있다
  }
  if (!body || typeof body !== 'object') throw new DartApiError('other');
  if (body.status === '013') return { items: [], totalCount: 0, totalPage: 0 };
  if (body.status !== '000') throw new DartApiError(kindOf(body.status));
  const totalCount = Number(body.total_count);
  const totalPage = Number(body.total_page);
  if (!Array.isArray(body.list) || !Number.isFinite(totalCount) || !Number.isFinite(totalPage)) throw new DartApiError('other');
  const items: DartListItem[] = [];
  for (const raw of body.list as Array<Record<string, unknown> | null>) {
    const receiptNo = text(raw?.rcept_no, 14);
    if (!/^\d{14}$/.test(receiptNo)) continue; // 링크 주소에 들어가는 값이라 모양을 확인한다
    const d = /^(\d{4})(\d{2})(\d{2})$/.exec(text(raw?.rcept_dt, 8));
    items.push({
      receiptNo,
      stockCode: text(raw?.stock_code, 6),
      corpName: text(raw?.corp_name, 100),
      reportName: text(raw?.report_nm, 200),
      receivedOn: d ? `${d[1]}-${d[2]}-${d[3]}` : day,
    });
  }
  return { items, totalCount, totalPage };
}

/** 저장 전 키 확인 — 한 건만 조회한다. */
export async function checkDartKey(authKey: string, today: string): Promise<'ok' | 'invalid' | 'limit' | 'unreachable'> {
  try {
    await fetchDartPage(authKey, today, 1, 1);
    return 'ok';
  } catch (err) {
    const kind = err instanceof DartApiError ? err.kind : 'other';
    return kind === 'key' ? 'invalid' : kind === 'limit' ? 'limit' : 'unreachable';
  }
}
