import { useEffect, useState } from 'react';
import { api } from './api';
import { useResumeRefresh } from './pageActivity';

/** Google 계정이 연결돼 있는지 — 시트 내보내기·가져오기 버튼이 본다. 화면은 한 번 열면 계속 떠 있으므로, 설정에서 연결하고 돌아올 때마다
 *  다시 읽는다(로컬 조회라 간격 제한 없음). 다시 읽기가 실패하면 이전 값을 둔다. */
export function useGoogleConnected(): boolean {
  const [connected, setConnected] = useState(false);
  const load = () => api.getGoogleStatus().then((s) => setConnected(s.connected)).catch(() => {});
  useEffect(() => void load(), []);
  useResumeRefresh(load, 0);
  return connected;
}
