import type { ActiveWarning } from '../types';
import { localToday } from '../format';
import { warningPeriod } from './warningPeriod';

/** 종목명 옆에 붙이는 매수 유의사항 배지(정리매매·투자경고·VI 등)와 그 기간. 같은 라벨은 한 번만 보인다. */
export default function WarningBadges({ warnings }: { warnings?: ActiveWarning[] }) {
  if (!warnings || warnings.length === 0) return null;
  const labels = [...new Set(warnings.map((w) => w.label))];
  const today = localToday();
  return (
    <>
      {labels.map((label) => {
        const period = warningPeriod(warnings, label, today);
        return (
          <span
            key={label}
            className="text-critical"
            style={{ marginLeft: 6, fontSize: 11, border: '1px solid currentColor', borderRadius: 4, padding: '0 4px' }}
          >
            {label}
            {period && ` ${period}`}
          </span>
        );
      })}
    </>
  );
}
