import { getKbLinkedAccountId } from '@ultracat/korea-broker-api';

// 증권사 라우트가 함께 쓰는 작은 도우미 — 코어(core/routes/brokers.ts)와 데스크톱 Express 라우트(routes/kisReports.ts·routes/kb.ts)가
// 같이 쓴다. 라우트 표 파일에 두면 데스크톱 라우트가 코어 라우트 표 모듈을 통째로 끌고 와서 여기로 뺐다.

/** 국내 6자리 종목코드(ETF 포함 — 영문 섞인 신규 코드도). */
export const DOMESTIC_RE = /^[0-9A-Z]{6}$/;
/** 증권사 응답 숫자 문자열 → 숫자. 비었거나 숫자가 아니면 null. */
export const num = (v: string | undefined) => (v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
/** 실패해도 되는 부가 조회 — 던지면 null. */
export const settle = async <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

// KB증권 Open API는 appKey/appSecret 자체가 계좌 하나에 이미 묶여 있고(계좌 목록
// 조회 API가 없음 — kbClient.ts 상단 주석 참고), 사용자는 KB 계좌를 실제로 여러
// 개(종합위탁/연금저축/IRP 등) 갖고 있을 수 있다. 그래서 다른 브로커처럼
// "실시간 조회 = 항상 최신"인 별도 화면 경로를 두지 않고, CSV 가져오기와 똑같이
// "지금 연결된 계좌의 최신 스냅샷을 로컬 저장소(holdings.json/trades.json)에
// 채워 넣는" 동기화 액션으로만 노출한다 — 그 로컬 저장소 위의 화면(보유종목/
// 매매내역)은 이미 CSV 전용 브로커를 그대로 지원하므로 추가 프론트 분기가
// 필요 없다. accountId는 API가 알려주지 않으므로(계좌번호를 안 돌려줌) Settings의
// KB 자격증명 세 번째 필드(credentialFields.ts)로 미리 등록해둔 값을 기본으로
// 쓰고, 요청 본문에 accountId가 오면 그걸 우선한다(다른 계좌로 한 번만 동기화하고
// 싶은 경우를 위한 탈출구). 코어 POST /kb/sync-holdings와 routes/kb.ts(sync-trades)가 쓴다.
export async function resolveKbAccountId(body: unknown): Promise<{ accountId: string } | { error: string }> {
  const bodyAccountId = (body as { accountId?: unknown })?.accountId;
  if (typeof bodyAccountId === 'string' && bodyAccountId.trim()) {
    return { accountId: bodyAccountId.trim() };
  }
  const configured = await getKbLinkedAccountId();
  if (configured) return { accountId: configured };
  return {
    error: 'accountId가 필요합니다 — 설정 화면의 KB증권 자격증명에 계좌번호를 입력하거나 요청에 accountId를 실어 보내주세요.',
  };
}
