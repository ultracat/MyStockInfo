import { BROKER_LABELS, BROKER_ORDER } from '@frontend/brokers';
import { checkNotice, credentialStateText, type CredentialCheck } from '@frontend/pages/settings/credentialCheck';
import type { BrokerId, CredentialFieldSpec, CredentialStatus } from '@frontend/types';

// 모바일 설정 화면 계산 — 데스크톱 BrokerStatusCard와 같은 규칙(입력칸 없음 = CSV 전용, 계좌 정보는 account 칸만)을 좁은 화면 목록 줄로.

export interface BrokerStatusRow {
  broker: BrokerId;
  label: string;
  /** verified = 이번에 실제 조회로 확인함, saved = 키만 있음(확인 전이거나 실패). */
  state: 'verified' | 'saved' | 'missing' | 'csv';
  text: string;
  /** 비밀 아닌 계좌 칸(kind: 'account') 중 값이 있는 것 — "계좌번호: … · 상품코드: …". 없으면 null. */
  accountText: string | null;
  /** 연결 확인에 실패한 이유 — 위쪽 문구가 다른 일로 바뀌어도 여기 남는다. */
  failure: string | null;
}

export type SettingsMessage = { kind: 'ok' | 'info' | 'fail'; text: string; broker?: BrokerId } | null;

/** 연결 확인이 끝났을 때의 위쪽 문구 — 그 증권사의 "확인하는 중"일 때만 바꾼다(다른 증권사를 저장했거나 폼을 열었으면 그대로). */
export function settledMessage(current: SettingsMessage, broker: BrokerId, check: CredentialCheck): SettingsMessage {
  if (current?.kind !== 'info' || current.broker !== broker) return current;
  return { kind: check.ok ? 'ok' : 'fail', text: checkNotice(BROKER_LABELS[broker], check), broker };
}

export function brokerStatusRows(
  status: CredentialStatus | null,
  specs: Record<BrokerId, CredentialFieldSpec[]>,
  info: Partial<Record<BrokerId, Record<string, string>>>,
  checks: Partial<Record<BrokerId, CredentialCheck>> = {},
): BrokerStatusRow[] {
  return BROKER_ORDER.map((broker) => {
    const fields = specs[broker] ?? [];
    const label = BROKER_LABELS[broker];
    if (fields.length === 0) return { broker, label, state: 'csv', text: 'CSV 전용', accountText: null, failure: null };
    const values = info[broker];
    const parts = values ? fields.filter((f) => f.kind === 'account' && values[f.key]).map((f) => `${f.label}: ${values[f.key]}`) : [];
    const accountText = parts.length > 0 ? parts.join(' · ') : null;
    const configured = status?.[broker] === true;
    const check = configured ? checks[broker] : undefined;
    const failure = check && !check.ok ? check.reason.replace(/\s*\n\s*/g, ' ') : null;
    const state = !configured ? 'missing' : check?.ok ? 'verified' : 'saved';
    return { broker, label, state, text: credentialStateText(configured, check), accountText, failure };
  });
}

// 데스크톱 ApiKeyCard의 증권사별 안내에서 PC·키 저장 방식(OS 키체인) 이야기를 뺀 것. 모바일 1단계에는 매매내역 화면이 없어 그 언급도 뺐다.
// 접속 허용 주소를 등록해야 하는 증권사(키움)는 휴대폰 네트워크에 따라 주소가 바뀌어 막힐 수 있음을 알린다.
// 토스는 키 하나에 토큰 하나라 PC 앱과 같은 키를 쓰면 서로 밀어낸다 — 매뉴얼 16절 "PC와 같은 키를 쓸 때"와 같은 말(이 안내만 PC를 말한다).
const HINTS: Partial<Record<BrokerId, string>> = {
  toss:
    '토스증권은 키 하나로 한 곳에서만 연결됩니다. 휴대폰과 PC에 같은 토스증권 키를 넣으면 마지막에 연결한 기기만 조회되고, 다른 쪽에는 ' +
    '"다른 기기에서 사용 중" 배너가 뜹니다. 또 토스증권은 WTS의 허용 IP 관리에 등록한 IP에서만 조회되어, IP가 계속 바뀌는 모바일 ' +
    '데이터에서는 막히고 IP를 등록한 와이파이(집 등)에서만 됩니다.',
  kis:
    '한국투자증권 Open API는 계좌 목록을 조회하는 API가 없어, 계좌번호(8자리)와 상품코드(2자리, 보통 01)를 직접 입력해야 합니다. ' +
    '실전투자 계좌만 지원되며 모의투자는 지원하지 않습니다.',
  nh:
    'NH투자증권 나무 Open API(www.nhplug.com)에서 발급받은 앱키/앱시크릿을 입력하세요. 계좌 목록 API가 있어 계좌번호는 입력하지 않습니다. ' +
    '모의투자 계좌는 가상 자산이라 대시보드 합계·배당에는 넣지 않습니다. 접근 토큰을 새로 받을 때마다 NH투자증권이 보안 알림을 보내므로, ' +
    '토큰은 24시간 동안 저장해 재사용합니다.',
  kiwoom:
    '키움증권 REST API 포털(openapi.kiwoom.com)에서 발급받은 앱키/시크릿키를 입력하세요. 키움은 앱키가 계좌 하나에 묶여 있어, 그 계좌를 ' +
    'API로 찾아 보여줍니다(계좌번호 입력 불필요). 포털에 접속 허용 주소를 등록해야 조회되는데, 휴대폰은 네트워크(와이파이·모바일 데이터)에 ' +
    '따라 주소가 바뀌어 막힐 수 있습니다. 실전투자 키만 지원합니다(모의투자 키는 미지원). ⚠ 이 연동은 아직 실제 키움 계좌로 확인하지 ' +
    '못했습니다 — 값이 키움 앱과 다르면 알려 주세요.',
  ls:
    'LS증권 OPEN API(openapi.ls-sec.co.kr)에서 발급받은 앱키/시크릿키를 입력하세요. 홈페이지에서 xingAPI 사용등록을 먼저 한 뒤 OPEN API를 ' +
    '신청합니다. LS증권은 앱키가 신청한 계좌 하나에 묶여 있어, 그 계좌를 API로 찾아 보여줍니다(계좌번호 입력 불필요). ⚠ 이 연동은 아직 ' +
    '실제 LS증권 계좌로 확인하지 못했습니다 — 값이 LS증권 앱과 다르면 알려 주세요.',
  db:
    'DB증권 Open API(openapi.dbsec.co.kr)에서 발급받은 앱키/시크릿을 입력하세요. DB증권은 계좌마다 앱키를 따로 받고(최대 3계좌), API가 ' +
    '계좌번호를 알려주지 않아 그 키를 받은 계좌번호를 직접 적어 주세요(화면 표시용, DB증권으로 보내지 않음). 앱키는 1년마다 다시 받아야 ' +
    '합니다. ⚠ 이 연동은 아직 실제 DB증권 계좌로 확인하지 못했습니다 — 값이 DB증권 앱과 다르면 알려 주세요.',
  kb:
    'KB증권 Open API 포털(developer.kbsec.com)에서 발급받은 appKey/appSecret을 입력하세요. KB Open API는 앱 등록 시 계좌 하나에 이미 ' +
    '연결되어 있고 계좌 목록 조회 API가 없어 API가 어느 계좌인지 알려주지 않으므로, 계좌번호는 그 키가 연결된 계좌의 실제 번호를 직접 ' +
    '입력해 주세요.',
};

export function mobileHint(broker: BrokerId): string | null {
  return HINTS[broker] ?? null;
}
