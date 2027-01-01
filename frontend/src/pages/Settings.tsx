import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useResumeRefresh } from '../pageActivity';
import type { BrokerId, CredentialFieldSpec, CredentialStatus, SecureStorageStatus } from '../types';
import { AccountLabelsCard } from './settings/AccountLabelsCard';
import { AlertsCard } from './settings/AlertsCard';
import { DartKeyCard } from './settings/DartKeyCard';
import { AppBehaviorCard } from './settings/AppBehaviorCard';
import { ApiKeyCard } from './settings/ApiKeyCard';
import { BackupCard } from './settings/BackupCard';
import { BROKER_LABELS } from '../brokers';
import { BrokerStatusCard } from './settings/BrokerStatusCard';
import { EximbankKeyCard } from './settings/EximbankKeyCard';
import { FxRateCard } from './settings/FxRateCard';
import { GoogleSheetsCard } from './settings/GoogleSheetsCard';
import { PhoneFileCard } from './settings/PhoneFileCard';
import { errorText, useCardNotice } from './settings/notify';
import { ACCOUNT_LIST_VERIFIES, runCredentialCheck, type CredentialCheck } from './settings/credentialCheck';
import { useSettingsAccounts } from './settings/useSettingsAccounts';
import { AiConnectionCard } from './settings/AiConnectionCard';
import SectionNav from '../components/SectionNav';

// 설정 화면 — 카드마다 파일 하나(pages/settings/, 2026-11-17 분할). 여기는 카드들이 함께 쓰는 것만 둔다:
// 증권사 키 상태(연동 상태·API 키 카드), 암호화 가능 여부(키 저장 카드들이 버튼을 막는 데 씀),
// 계좌 목록(useSettingsAccounts — 연동 상태의 NH 계좌 표시와 계좌 별칭 카드가 같이 씀).
export default function Settings() {
  // 결과 문구는 카드마다 자기 자리에 둔다(notify.ts). 여기는 이 파일이 하는 일(처음 불러오기·연결 해제)의 문구만.
  const statusNotice = useCardNotice();
  const accountsNotice = useCardNotice();
  // API 키 카드의 문구 — 그 증권사의 연결을 해제하면 지워야 해서 여기서 든다. `keyNoticeBroker`는 문구가 말하는 증권사.
  const keyNotice = useCardNotice();
  const keyNoticeBroker = useRef<BrokerId | null>(null);

  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [secureStorage, setSecureStorage] = useState<SecureStorageStatus | null>(null);
  const [fieldSpecs, setFieldSpecs] = useState<Record<BrokerId, CredentialFieldSpec[]> | null>(null);
  const [credentialInfo, setCredentialInfo] = useState<Partial<Record<BrokerId, Record<string, string>>>>({});
  const accounts = useSettingsAccounts();
  const { refreshAccounts, beginCheck, finishCheck, forgetCheck } = accounts;

  async function refreshCredentials() {
    const [s, specs, info, secure] = await Promise.all([
      api.getCredentialStatus(),
      api.getCredentialFields(),
      api.getCredentialInfo(),
      api.getSecureStorageStatus(),
    ]);
    setStatus(s);
    setFieldSpecs(specs);
    setCredentialInfo(info);
    setSecureStorage(secure);
  }

  useEffect(() => {
    refreshCredentials().catch((e) => statusNotice.notify.fail(errorText(e)));
    refreshAccounts().catch((e) => accountsNotice.notify.fail(errorText(e)));
    // 처음 열 때 한 번만 — 이후 갱신은 저장 핸들러와 useResumeRefresh가 한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 다른 화면에서 CSV를 가져오는 등 데이터가 바뀌었으면 다시 볼 때 계좌 목록을 다시 모은다(pageActivity.tsx).
  // 시간만 지난 경우엔 안 한다 — 입력 중이던 별칭 칸을 덮어쓰지 않게.
  useResumeRefresh(() => refreshAccounts().catch(() => {}), Number.POSITIVE_INFINITY);

  // 키를 저장한 뒤 — 연동 상태를 다시 받고(확인하는 동안 "키 저장됨"), 연결을 **딱 한 번** 확인한 다음(백엔드가 증권사에 실제 조회)
  // API 계좌 목록(NH의 실전·모의투자 계좌 등)을 다시 받는다. 목록은 확인이 끝난 뒤에 받아 확인 때 받은 토큰을 다시 쓴다. 확인에 실패했으면
  // 목록 조회가 증권사에 가는 곳만 뺀다 — 한국투자증권·DB증권은 입력한 계좌번호를 되돌려줄 뿐이라 빼면 계좌 줄만 사라진다.
  // 그사이 키를 해제했으면 null(결과를 버린다).
  async function afterCredentialSaved(b: BrokerId): Promise<CredentialCheck | null> {
    keyNoticeBroker.current = b;
    const epoch = beginCheck(b);
    await refreshCredentials().catch((e) => statusNotice.notify.fail(errorText(e)));
    const check = await runCredentialCheck(() => api.verifyCredential(b));
    if (!finishCheck(b, epoch, check)) return null;
    void refreshAccounts(undefined, !check.ok && ACCOUNT_LIST_VERIFIES.has(b) ? b : undefined).catch(() => {});
    return check;
  }

  // 키는 다시 볼 수 없어 되돌리려면 새로 입력해야 한다 — 한 번 묻는다. 받아 둔 매매내역·배당 기록은 남는다.
  async function onClearCredential(b: BrokerId) {
    if (!window.confirm(`${BROKER_LABELS[b]} 연결을 해제할까요? 저장한 API 키를 이 PC에서 지웁니다. 다시 연결하려면 키를 새로 입력해야 합니다. 이미 받은 기록은 남습니다.`)) return;
    statusNotice.notify.clear();
    try {
      await api.clearCredential(b);
      forgetCheck(b);
      if (keyNoticeBroker.current === b) keyNotice.notify.clear();
      await refreshCredentials();
      void refreshAccounts().catch(() => {});
    } catch (e) {
      statusNotice.notify.fail(errorText(e));
    }
  }

  return (
    <div>
      <h2 className="page-title">설정</h2>
      <SectionNav
        items={[
          { id: 'set-brokers', label: '증권사 연동' },
          { id: 'set-keys', label: 'API 키' },
          { id: 'set-fx', label: '환율' },
          { id: 'set-alerts', label: '알림' },
          { id: 'set-app', label: '앱 동작' },
          { id: 'set-google', label: 'Google Sheets' },
          { id: 'set-phone-file', label: '휴대폰용 파일' },
          { id: 'set-ai', label: 'AI 연결' },
          { id: 'set-accounts', label: '계좌 별칭·세금 유형' },
          { id: 'set-backup', label: '백업' },
        ]}
      />
      <div id="set-brokers" className="section-anchor" />
      <BrokerStatusCard
        status={status}
        fieldSpecs={fieldSpecs}
        credentialInfo={credentialInfo}
        apiAccounts={accounts.apiAccounts}
        checks={accounts.checks}
        notice={statusNotice.notice}
        onClear={(b) => void onClearCredential(b)}
      />
      <div id="set-keys" className="section-anchor" />
      <ApiKeyCard fieldSpecs={fieldSpecs} secureStorage={secureStorage} notice={keyNotice} onSaved={afterCredentialSaved} status={status} />
      <div id="set-fx" className="section-anchor" />
      <EximbankKeyCard secureStorage={secureStorage} />
      <FxRateCard />
      <div id="set-alerts" className="section-anchor" />
      <AlertsCard />
      <DartKeyCard secureStorage={secureStorage} />
      <div id="set-app" className="section-anchor" />
      <AppBehaviorCard />
      <div id="set-google" className="section-anchor" />
      <GoogleSheetsCard secureStorage={secureStorage} />
      <div id="set-phone-file" className="section-anchor" />
      <PhoneFileCard />
      <div id="set-ai" className="section-anchor" />
      <AiConnectionCard />
      <div id="set-accounts" className="section-anchor" />
      <AccountLabelsCard accounts={accounts} listNotice={accountsNotice} />
      <div id="set-backup" className="section-anchor" />
      <BackupCard />
    </div>
  );
}
