import Hint from './Hint';

/**
 * 첫 실행 안내 — 증권사 키도 기록도 없을 때 빈 대시보드 대신 보여 준다(App.tsx). 닫거나 키·기록이 생기면 다시 뜨지 않는다
 * (백엔드 desktopSettings.ts의 welcomeStatus). 발급 순서 같은 긴 설명은 사용 설명서에 두고 여기는 갈 곳만 짚는다 —
 * 증권사 포털 화면은 자주 바뀐다.
 */
export default function WelcomeGuide({
  onOpenSettings,
  onOpenHoldings,
  onDismiss,
}: {
  onOpenSettings: () => void;
  onOpenHoldings: () => void;
  onDismiss: () => void;
}) {
  return (
    <div>
      <h2 className="page-title">MyStock 시작하기</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          여러 증권사 계좌의 보유 종목·매입단가·손익·비중·배당을 한 화면에 모아 보는 앱입니다. 아직 연결된 증권사도 기록도 없어서, 아래 중 하나로 시작하면 됩니다.
        </p>
        <ol className="welcome-steps">
          <li>
            <strong>증권사 API 키 넣기</strong>
            <p>
              토스·한국투자·NH투자·키움·LS·DB증권은 각 증권사에서 발급한 Open API 키를 넣으면 보유 종목·매매·배당을 자동으로 가져옵니다. 설정 화면의
              "API 키" 카드에서 증권사를 골라 넣습니다.
            </p>
            <button type="button" className="primary" onClick={onOpenSettings}>
              설정 열기
            </button>
          </li>
          <li>
            <strong>API가 없는 증권사는 CSV로</strong>
            <p>삼성·미래에셋·KB증권 등은 보유 종목 화면에서 증권사를 고른 뒤 CSV 파일을 가져오거나 직접 입력합니다.</p>
            <button type="button" className="ghost" onClick={onOpenHoldings}>
              보유 종목 열기
            </button>
          </li>
          <li>
            <strong>(선택) Google Sheets·휴대폰</strong>
            <p>
              설정 화면의 "Google Sheets" 카드에서 연결하면 데이터를 내 스프레드시트로 내보내고, 휴대폰 앱에서 같은 데이터를 볼 수 있습니다. 나중에 해도
              됩니다.
            </p>
          </li>
        </ol>
        <Hint>
          API 키와 기록은 이 컴퓨터에만 저장됩니다 — 키는 운영체제 키체인으로 암호화하고, 외부 서버로 보내지 않습니다. 키 발급 방법과 증권사별 주의점(허용 IP
          등록 등)은 정보 화면의 사용 설명서 "부록. API 키 발급 안내"에 있습니다. 이 안내는 키나 기록이 생기면 저절로 사라지고 다시 뜨지 않습니다.
        </Hint>
        <p style={{ marginBottom: 0 }}>
          <button type="button" className="ghost" onClick={onDismiss}>
            안내 닫고 대시보드 보기
          </button>
        </p>
      </div>
    </div>
  );
}
