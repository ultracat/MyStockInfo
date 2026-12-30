/** Google Sheets 버튼이 막힌 이유 — 막힌 버튼의 `title`은 Electron에서 안 보여 메뉴 안에 글로 적는다. */
export default function GoogleConnectNote({ connected }: { connected: boolean }) {
  if (connected) return null;
  return <p className="menu-note">Google Sheets를 쓰려면 설정에서 Google 계정을 먼저 연결해주세요.</p>;
}
