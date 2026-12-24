import { useState } from 'react';
import { resetDeviceData } from '../boot';
import { RESET_CONFIRM_TEXT, RESET_FAILED_TEXT, RESET_HELP, RESET_LABEL } from '../view/recovery';

// 설정의 "이 기기 데이터" — 가져온 기록·조회해 둔 값을 지운다(증권사 키·Google 연결은 그대로, platform/deviceReset.ts).
// 시트 연결을 해제해도 남는 데이터를 지우는 수단이고, 저장소가 이상할 때의 출구다. 확인은 같은 자리의 확인 단계(WebView에서 confirm을 쓰지 않는다).
// 지운 뒤에는 화면을 다시 불러온다 — 메모리에 남은 값이 지운 파일과 어긋나지 않게 시작(boot)부터 다시 탄다.

export function DeviceDataCard() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onReset() {
    setConfirming(false);
    setFailed(false);
    setBusy(true);
    try {
      await resetDeviceData();
    } catch (err) {
      console.error('[mobile] 기기 데이터 초기화 실패:', err instanceof Error ? err.name : typeof err);
      setFailed(true);
      setBusy(false);
      return;
    }
    window.location.reload();
  }

  return (
    <>
      <h2 className="m-section-title">이 기기 데이터</h2>
      <p className="text-muted m-note">{RESET_HELP}</p>
      {failed && (
        <p role="alert" className="text-critical">
          {RESET_FAILED_TEXT}
        </p>
      )}
      {confirming ? (
        <div className="m-confirm" role="group">
          <span>{RESET_CONFIRM_TEXT}</span>
          <button type="button" className="danger" onClick={() => void onReset()}>
            지우기
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            취소
          </button>
        </div>
      ) : (
        <button type="button" className="ghost" disabled={busy} onClick={() => setConfirming(true)}>
          {busy ? '지우는 중…' : RESET_LABEL}
        </button>
      )}
    </>
  );
}
