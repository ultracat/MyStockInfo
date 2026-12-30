import type { Report } from '../../calc/report';
import { formatSignedKrw, krw, usdFmt } from '../../format';

const won = (v: number) => `${krw.format(Math.round(v))}원`;
/** 판 종목이 전부 환율이 없어 빠졌으면 0원이 아니라 알 수 없음. */
const partial = (v: number, unknown: boolean) => (unknown ? '알 수 없음' : formatSignedKrw(v));

/** 요약 타일의 실현손익 — 환율이 없어 뺀 종목이 있으면 함께 적는다. */
export function RealizedValue({ report: { realized: r } }: { report: Report }) {
  const unknown = r.excluded.length > 0 && r.count === 0;
  return (
    <>
      <div className={`value ${unknown || r.totalKrw === 0 ? '' : r.totalKrw > 0 ? 'text-good' : 'text-critical'}`}>{partial(r.totalKrw, unknown)}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        매도 {r.count}건{r.excluded.length > 0 ? ` · 환율이 없는 ${r.excluded.length}종목 제외` : ''}
      </div>
    </>
  );
}

/** 매매와 실현손익 — 환율이 없어 빠진 달러 매매·종목은 PDF에도 찍히게 표 아래에 적는다. */
export function ReportTradesSection({ report }: { report: Report }) {
  const { trades: t, realized: r } = report;
  const missing = r.excluded.length > 0;
  return (
    <div className="card report-section">
      <h3 style={{ marginTop: 0 }}>매매와 실현손익</h3>
      <table className="num2">
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>매수</td>
            <td>
              {won(t.buyKrw)} ({t.buyCount}건)
            </td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>매도</td>
            <td>
              {won(t.sellKrw)} ({t.sellCount}건)
            </td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>실현손익 — 해외 상장{missing ? '(일부 제외)' : ''}</td>
            <td>{partial(r.overseasKrw, missing && r.overseasCount === 0)}</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>실현손익 — 국내 상장</td>
            <td>{formatSignedKrw(r.domesticKrw)}</td>
          </tr>
          {report.kind === 'year' && (
            <tr>
              <td style={{ textAlign: 'left' }}>해외주식 양도소득세 추정(기본공제 250만원 후 22%)</td>
              <td>{r.estimatedOverseasTaxKrw === null ? '알 수 없음' : won(r.estimatedOverseasTaxKrw)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {t.unconvertedUsd > 0 && (
        <p className="text-critical" style={{ fontSize: 13 }}>
          환율이 없어 매수·매도 금액에서 뺀 달러 매매: {usdFmt.format(t.unconvertedUsd)}(건수에는 들어 있습니다)
        </p>
      )}
      {missing && (
        <p className="text-critical" style={{ fontSize: 13 }}>
          환율이 없어 실현손익을 계산하지 못한 종목: {r.excluded.join(', ')}
        </p>
      )}
      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        실현손익은 매매내역으로 이동평균해 계산한 추정이며 ISA·연금저축·IRP 계좌는 뺐습니다(실현손익 화면과 같은 규칙).
        {report.kind === 'year' ? ' 연도는 체결일로 나눴습니다. 세금은 결제일 기준이라 연말에 판 것은 다음 해 몫일 수 있습니다.' : ''}
      </p>
    </div>
  );
}
