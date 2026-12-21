import { Settings } from './pages/Settings';

// 임시 셸 — 지금은 설정 화면 하나. 하단 탭(설정·보유·대시보드·배당)과 Android 뒤로 가기 연결은 7단계 Task 2.
export function App() {
  return (
    <main>
      <Settings />
    </main>
  );
}
