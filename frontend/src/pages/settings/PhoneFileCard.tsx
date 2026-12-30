import { useState } from 'react';
import { api } from '../../api';
import { downloadBlob } from '../../csv';
import { localToday } from '../../format';
import { MIN_PHONE_FILE_PASSPHRASE_LENGTH, phoneFileName, phoneFilePassphraseProblem } from '../../phoneFile';
import Hint from '../../components/Hint';
import CardNotice from '../../components/CardNotice';
import { errorText, useCardNotice } from './notify';

/**
 * "휴대폰용 파일" 카드 — Google 없이 PC 데이터를 휴대폰 앱으로 옮긴다. 휴대폰용 시트와 같은 내용을 암호로 잠근 파일 하나로 내려받는다
 * (백엔드 routes/phoneFile.ts). 암호는 필수이고 어디에도 저장하지 않는다 — 내려받은 뒤 입력칸을 비운다.
 * 저장은 백업 zip과 같은 내려받기(downloadBlob)라 Electron의 저장 대화상자가 위치를 묻는다.
 */
export function PhoneFileCard() {
  const { notice, notify } = useCardNotice();
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function onExport() {
    notify.clear();
    const problem = phoneFilePassphraseProblem(passphrase, confirm);
    if (problem) {
      notify.fail(problem);
      return;
    }
    setBusy(true);
    try {
      const blob = await api.downloadPhoneFile(passphrase);
      downloadBlob(phoneFileName(localToday()), blob);
      notify.ok(
        '휴대폰용 파일을 만들었습니다. 휴대폰으로 옮긴 뒤 휴대폰 앱 설정의 [파일에서 가져오기]에서 같은 암호로 여세요. 암호는 저장하지 않으니 잊으면 다시 내보내야 합니다.'
      );
      setPassphrase('');
      setConfirm('');
    } catch (e) {
      notify.fail(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>휴대폰용 파일 (Google 없이 폰으로 보내기)</h3>
      <Hint>
        Google 계정을 연결하지 않고 휴대폰 앱에서 이 PC의 데이터를 보려면 파일로 옮기세요. 휴대폰용 시트와 같은 내용(보유종목·매매내역·배당·계좌
        별칭·월별 흐름·환율)을 <b>암호로 잠근 파일 하나</b>로 내보냅니다. 파일에는 보유 종목과 계좌번호가 들어 있으니 암호를 꼭 정하고, 파일과
        암호를 같은 곳(같은 메신저 대화 등)에 두지 마세요. 암호는 이 PC에도 파일에도 저장하지 않습니다. 파일은 내보낸 시점의 값이라 자동으로
        갱신되지 않습니다 — 최신 값이 필요하면 다시 내보내 휴대폰에서 다시 가져오세요. API 키는 파일에 넣지 않습니다.
      </Hint>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <input
          type="password"
          value={passphrase}
          aria-label="파일 암호"
          placeholder={`파일 암호 (${MIN_PHONE_FILE_PASSPHRASE_LENGTH}자 이상)`}
          autoComplete="new-password"
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <input
          type="password"
          value={confirm}
          aria-label="파일 암호 확인"
          placeholder="암호 확인"
          autoComplete="new-password"
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      <button className="ghost" onClick={() => void onExport()} disabled={busy || passphrase === ''}>
        {busy ? '파일 만드는 중...' : '휴대폰용 파일로 내보내기'}
      </button>
      <CardNotice notice={notice} />
    </div>
  );
}
