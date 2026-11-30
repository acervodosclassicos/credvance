import { Calendar } from 'lucide-react';
import React from 'react';

const PRESET_DAYS = [5, 10, 15, 20, 25];
const ALL_MONTH_DAYS = Array.from({ length: 30 }, (_, idx) => idx + 1);

interface PreferredDueDaySelectorProps {
  value: number;
  onChange: (day: number) => void;
  firstDueDateIso?: string;
  selectId?: string;
  compact?: boolean;
}

export const PreferredDueDaySelector: React.FC<PreferredDueDaySelectorProps> = ({
  value,
  onChange,
  firstDueDateIso,
  selectId = 'preferred-due-day-select',
  compact = false,
}) => {
  const safeDay = Math.min(Math.max(Math.round(Number(value) || 10), 1), 30);
  const firstDueFormatted = firstDueDateIso ? firstDueDateIso.split('-').reverse().join('/') : null;

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={selectId} className="inline-flex items-start gap-2 text-base font-bold text-white">
          <Calendar className="h-4 w-4 text-[#FFD400] shrink-0 mt-1" aria-hidden="true" />
          <span>Melhor dia do mês para pagar a parcela</span>
        </label>
        <span className="text-sm font-bold text-[#FFD400] font-mono-num">
          Todo dia {String(safeDay).padStart(2, '0')}
        </span>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {PRESET_DAYS.map((day) => {
          const active = safeDay === day;
          return (
            <button
              key={day}
              type="button"
              data-testid={`due-day-preset-${day}`}
              onClick={() => onChange(day)}
              className={`rounded-lg border py-2.5 px-2.5 text-sm font-bold font-mono-num whitespace-nowrap transition-colors cursor-pointer min-h-[44px] text-center ${
                active
                  ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                  : 'border-[#292929] bg-[#080808] text-neutral-100 hover:border-neutral-500'
              }`}
            >
              Dia {String(day).padStart(2, '0')}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 min-w-0 w-full sm:w-auto">
          <label htmlFor={selectId} className="text-xs sm:text-sm text-neutral-300 shrink-0">
            Ou escolha qualquer dia:
          </label>
          <select
            id={selectId}
            data-testid="due-day-select"
            value={safeDay}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-full sm:w-auto min-w-0 rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm font-semibold text-white font-mono-num focus:border-[#FFD400] focus:outline-none min-h-[42px]"
          >
            {ALL_MONTH_DAYS.map((d) => (
              <option key={d} value={d}>
                Dia {String(d).padStart(2, '0')} de cada mês
              </option>
            ))}
          </select>
        </div>

        {!compact && firstDueFormatted && (
          <p className="text-xs sm:text-sm text-neutral-300 font-mono-num break-words">
            1º vencimento previsto:{' '}
            <strong className="text-emerald-400" data-testid="first-due-date-preview">
              {firstDueFormatted}
            </strong>
          </p>
        )}
      </div>
    </div>
  );
};
