// 첫 실행 안내와 "예시 데이터로 둘러보기"의 문구·판단 — 순수 함수·상수(테스트: test/onboardingView.test.ts).
// 노트: mobile/notes/모바일-골격.md "예시 데이터로 둘러보기"

export interface OnboardingInput {
  /** 키 상태를 실제로 읽었는지 — 못 읽었으면(보안 저장소 잠김 등) "키 없음"이 아니라 "모름"이라 안내를 띄우지 않는다. */
  statusKnown: boolean;
  /** 키를 넣은 증권사 수. */
  configured: number;
  /** 시트에서 받아 둔 데이터로 보일 증권사 수. */
  shownBrokers: number;
  /** 받아 둔 배당 기록 수. */
  records: number;
  /** PC 시트를 연결해 두었는지(아직 못 가져왔어도 이미 설정을 시작한 사용자다). */
  sheetConnected: boolean;
  /** 안내를 이미 봤는지(시작하기를 눌렀거나 예시를 열어 봤다). */
  seen: boolean;
  /** 지금이 예시 모드인지. */
  demo: boolean;
}

/** 첫 실행 안내를 띄울지 — 키도, 가져온 데이터도, 연결한 시트도 없고 아직 안내를 본 적이 없을 때만. */
export function shouldShowOnboarding(i: OnboardingInput): boolean {
  if (i.demo || i.seen || !i.statusKnown) return false;
  return i.configured === 0 && i.shownBrokers === 0 && i.records === 0 && !i.sheetConnected;
}

export const DEMO_BANNER_TEXT = '예시 데이터 — 실제 계좌가 아닙니다';
export const DEMO_EXIT_LABEL = '끝내기';
export const DEMO_ENTER_LABEL = '예시 데이터로 둘러보기';
export const ONBOARDING_START_LABEL = '시작하기 (설정으로)';
export const DEMO_UNAVAILABLE_TEXT = '지금은 예시 데이터를 열 수 없습니다. [시작하기]로 설정에서 직접 연결해 주세요.';

export const ONBOARDING_LEAD = '여러 증권사 계좌의 보유 종목·손익·배당을 한 화면에서 보는 조회 전용 앱입니다. 주문 기능은 없습니다.';

export const ONBOARDING_SECTIONS: ReadonlyArray<{ title: string; lines: readonly string[] }> = [
  {
    title: '무엇을 볼 수 있나요',
    lines: [
      '대시보드 — 총 평가금액·평가손익, 보유 비중, 증권사별 비중, 월별 배당, 순자산 흐름',
      '보유 — 증권사·계좌별 보유 종목과 손익, PC에서 받은 매매내역·관심종목',
      '배당 — 받은 배당과 다가오는 배당',
    ],
  },
  {
    title: '데이터는 이 휴대폰에만 있습니다',
    lines: [
      'MyStock에는 서버가 없습니다. 증권사 키와 기록은 이 휴대폰 안에만 저장합니다.',
      '앱은 직접 연결한 증권사와(연결했다면) 내 Google 시트에만 요청을 보냅니다. 분석·광고 도구는 들어 있지 않습니다.',
    ],
  },
  {
    title: '연결하는 방법',
    lines: [
      '증권사 API 키 — 증권사 Open API에서 발급받은 키를 설정 → 증권사 연동에 넣습니다.',
      'PC 앱의 데이터(Google Sheets) — PC용 MyStock이 Google Sheets로 내보낸 "휴대폰용 시트"를 설정 → Google Sheets에 연결하면 CSV로 관리하는 계좌와 배당 기록까지 보입니다.',
      'PC 앱의 데이터(파일) — Google 계정 없이도 됩니다. PC 앱에서 [휴대폰용 파일로 내보내기]로 만든 암호화 파일을 휴대폰으로 옮겨 설정 → 파일에서 가져오기로 읽습니다.',
    ],
  },
];

export const ONBOARDING_DEMO_HELP = '키가 아직 없다면 가짜 포트폴리오로 화면을 먼저 둘러볼 수 있습니다. 예시는 네트워크를 쓰지 않고 이 휴대폰에 아무것도 저장하지 않습니다.';

export const DEMO_SETTINGS_TITLE = '예시 데이터를 보고 있습니다';
export const DEMO_SETTINGS_LINES: readonly string[] = [
  '지금 보이는 종목·수량·금액·계좌는 모두 지어낸 값입니다. 증권사나 Google에 연결하지 않고, 이 휴대폰에 아무것도 저장하지 않습니다.',
  '증권사 키를 넣거나 PC 데이터(시트·파일)를 가져오려면 먼저 예시를 끝내 주세요. 앱을 완전히 닫아도 예시는 끝납니다.',
];
export const DEMO_EXIT_LONG_LABEL = '예시 끝내고 설정하기';
export const DEMO_ENTRY_HELP = '가짜 포트폴리오로 화면을 둘러봅니다. 저장된 키와 기록은 그대로이고, 예시를 끝내면 지금 상태로 돌아옵니다.';
