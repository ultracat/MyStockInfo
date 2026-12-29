import { BROKER_LABELS } from '../../brokers';
import { findAccountLabel } from '../../accountLabels';
import AccountCell from '../../components/AccountCell';
import Hint from '../../components/Hint';
import { krw } from '../../format';
import type { IsaStatus } from '../../calc/taxAccounts';
import type { AccountLabel, BrokerId, TaxAccountPlan } from '../../types';
import TaxMoneyInput from './TaxMoneyInput';

const won = (v: number) => `${krw.format(Math.round(v))}원`;
const orDash = (v: number | null) => (v === null ? '—' : won(v));

/** ISA 납입 한도 — 고른 해의 납입액과 이월을 포함한 한도, 남은 금액(calc/taxAccounts.ts `isaContributionRoom`). 지난 해 납입액도 여기서 적는다. */
export function IsaContributionTable({
  isa,
  planFor,
  onSave,
  labelOf,
  accountLabels,
  year,
}: {
  isa: IsaStatus[];
  planFor: (broker: string, accountId: string) => TaxAccountPlan;
  onSave: (broker: string, accountId: string, year: string, raw: string) => void;
  labelOf: (broker: string, accountId: string) => string;
  accountLabels: AccountLabel[];
  year: string;
}) {
  return (
    <>
      <h4>{year}년 ISA 납입 한도</h4>
      <Hint>
        못 채운 한도는 다음 해로 넘어갑니다. 참고용이니 넣기 전에 증권사 앱에서 한도를 확인하세요. 한도는 <b>연 한도 × (1 + 가입 후 지난 햇수) − 지금까지 넣은 돈</b>입니다(일반·서민형 4년, 생산적금융 9년까지 더함). 지난 햇수는 증권사
        안내대로 <b>달력 연도</b>로 셉니다(12월에 가입해도 1월에 1년). 법에는 세는 방법이 적혀 있지 않습니다. 납입액을 적지 않은 해는{' '}
        <b>0원</b>으로 계산해 한도가 실제보다 크게 나올 수 있습니다. 중간에 찾은 돈도 납입액에서 빼지 마세요.
      </Hint>
      <div className="table-scroll">
        <table className="num2">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>ISA 계좌</th>
              <th>{year}년 납입액</th>
              <th>{year}년 한도</th>
              <th>더 넣을 수 있는 금액</th>
              <th>총한도 남은 금액</th>
            </tr>
          </thead>
          <tbody>
            {isa.map((s) => {
              const c = s.contribution;
              const plan = planFor(s.broker, s.accountId);
              const openedYear = s.openedOn ? Number(s.openedOn.slice(0, 4)) : null;
              // 최근 10년까지만 — 이월 햇수가 가장 긴 생산적금융 ISA가 9년이다. 더 오래전 해는 위에서 연도를 바꿔 적는다.
              const pastYears = openedYear === null ? [] : Array.from({ length: Math.min(10, Math.max(0, Number(year) - openedYear)) }, (_, i) => String(Number(year) - 1 - i));
              return (
                <tr key={`${s.broker}:${s.accountId}`}>
                  <td style={{ textAlign: 'left' }}>
                    <AccountCell
                      accountId={s.accountId}
                      entry={findAccountLabel(accountLabels, s.broker as BrokerId, s.accountId)}
                      sub={BROKER_LABELS[s.broker as BrokerId] ?? s.broker}
                    />
                    {c.status === 'NEED_OPENED' && <span className="cell-sub">위 표에 가입일을 적으면 이월 한도를 계산합니다</span>}
                    {c.status === 'NOT_OPENED' && <span className="cell-sub">{year}년은 가입 전입니다</span>}
                    {c.status === 'BEFORE_START' && <span className="cell-sub">생산적금융 ISA는 2027년 1월 1일부터 가입합니다 — 가입일을 확인하세요</span>}
                    {c.missingYears.length > 0 && <span className="cell-sub">미입력이라 0원으로 계산: {c.missingYears.join(', ')}년</span>}
                    {c.ignoredYears.length > 0 && <span className="cell-sub">가입 전이라 계산에서 뺀 납입액: {c.ignoredYears.join(', ')}년 — 가입일을 확인하세요</span>}
                  </td>
                  <td>
                    <TaxMoneyInput
                      value={c.contributedKrw}
                      onSave={(v) => onSave(s.broker, s.accountId, year, v)}
                      label={`${labelOf(s.broker, s.accountId)} ${year}년 납입액(원)`}
                    />
                    {pastYears.length > 0 && (
                      <details>
                        <summary style={{ cursor: 'pointer', fontSize: 12 }}>지난 해 납입액</summary>
                        {pastYears.map((y) => (
                          <label key={y} style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                            {y}년{' '}
                            <TaxMoneyInput
                              value={plan.contributions[y] ?? null}
                              onSave={(v) => onSave(s.broker, s.accountId, y, v)}
                              label={`${labelOf(s.broker, s.accountId)} ${y}년 납입액(원)`}
                            />
                          </label>
                        ))}
                      </details>
                    )}
                  </td>
                  <td>
                    {won(c.yearLimitKrw ?? c.annualLimitKrw)}
                    <span className="cell-sub">{c.carriedOverKrw === null ? '이월 제외' : `이월 ${won(c.carriedOverKrw)} 포함`}</span>
                  </td>
                  <td>
                    {orDash(c.roomKrw)}
                    {c.overKrw > 0 && <span className="cell-sub">적은 납입액이 한도보다 {won(c.overKrw)} 많습니다</span>}
                  </td>
                  <td>
                    {orDash(c.totalRoomKrw)}
                    <span className="cell-sub">총한도 {won(c.totalLimitKrw)}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {isa.some((s) => s.isaType === 'PRODUCTIVE') && (
        <Hint>
          <b>생산적금융 ISA</b>는 2027년 1월 1일부터 가입할 수 있게 법이 정한 새 계좌입니다. 실제 판매 시작일은 아직 확인되지 않았습니다. 이자·배당이 전액 비과세이고 계약 기간은 3년
          이상입니다. 3년 안에 해지하면 비과세 받은 세금을 추징합니다. 국내 상장 주식과 국내 주식형 펀드 등에만 투자할 수 있습니다. 납입 한도는 <b>1명당</b>이라 여기 있는
          생산적금융 ISA의 납입액을 모두 합쳐 뺍니다(다른 금융회사 계좌는 직접 더하세요). 여러 개면 어느 가입일로 햇수를 세는지 법에 없어, 계좌마다 자기 가입일로 센 금액이 다르게 나올 수 있습니다. 만기가 된 ISA에서 옮긴 돈은 연 한도를 넘겨 넣을 수 있는데, 이 표는 구분하지 않습니다. 소득
          조건을 갖춘 청년은 납입액의 10%(연 200만원까지)를 소득공제받을 수 있습니다 — 앱은 계산하지 않습니다.
        </Hint>
      )}
    </>
  );
}
