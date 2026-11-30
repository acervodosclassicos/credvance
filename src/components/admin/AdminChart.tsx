import React, { useState } from 'react';
import { AdminDashboardStats } from '../../shared/types';
import { formatCurrencyBRL } from '../../shared/validation';

interface AdminChartProps {
  series: AdminDashboardStats['chartSeries'];
}

export const AdminChart: React.FC<AdminChartProps> = ({ series }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-[#292929] bg-[#080808] text-sm text-neutral-400">
        Sem registros de solicitações ou liberações neste período.
      </div>
    );
  }

  const maxCount = Math.max(1, ...series.map((d) => Math.max(d.applicationsCount, d.disbursedCount)));
  const svgWidth = 680;
  const svgHeight = 220;
  const padLeft = 34;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;
  const slotW = chartW / series.length;
  const barW = Math.min(20, Math.max(8, slotW * 0.28));

  const hoveredItem = hoveredIdx !== null ? series[hoveredIdx] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5 text-xs text-neutral-300">
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#FFD400]" aria-hidden="true" />
            Solicitações recebidas
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-white" aria-hidden="true" />
            Empréstimos liberados
          </span>
        </div>

        <div className="text-xs font-mono-num text-neutral-300 min-h-[18px]">
          {hoveredItem ? (
            <span>
              {hoveredItem.label}: <strong className="text-[#FFD400]">{hoveredItem.applicationsCount}</strong> solic. ({formatCurrencyBRL(hoveredItem.requestedVolume)}) ·{' '}
              <strong className="text-white">{hoveredItem.disbursedCount}</strong> lib. ({formatCurrencyBRL(hoveredItem.disbursedVolume)})
            </span>
          ) : (
            <span className="text-neutral-500">Passe o cursor ou toque em uma barra para detalhes</span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[460px] h-auto"
          role="img"
          aria-label="Gráfico de solicitações e liberações por período"
        >
          {/* Horizontal grid lines */}
          {Array.from(
            new Set(
              maxCount <= 2
                ? Array.from({ length: maxCount + 1 }, (_, i) => i)
                : [0, Math.round(maxCount / 2), maxCount],
            ),
          ).map((tickVal) => {
            const ratio = maxCount === 0 ? 0 : tickVal / maxCount;
            const y = padTop + chartH * (1 - ratio);
            return (
              <g key={tickVal}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="#292929"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#737373"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tickVal}
                </text>
              </g>
            );
          })}

          {series.map((point, idx) => {
            const cx = padLeft + slotW * idx + slotW / 2;
            const appH = (point.applicationsCount / maxCount) * chartH;
            const disbH = (point.disbursedCount / maxCount) * chartH;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={point.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={cx - slotW / 2}
                  y={padTop}
                  width={slotW}
                  height={chartH}
                  fill={isHovered ? 'rgba(255, 212, 0, 0.06)' : 'transparent'}
                />
                {/* Requested bar */}
                <rect
                  x={cx - barW - 2}
                  y={padTop + chartH - appH}
                  width={barW}
                  height={Math.max(appH, point.applicationsCount > 0 ? 3 : 0)}
                  rx="2"
                  fill="#FFD400"
                />
                {/* Disbursed bar */}
                <rect
                  x={cx + 2}
                  y={padTop + chartH - disbH}
                  width={barW}
                  height={Math.max(disbH, point.disbursedCount > 0 ? 3 : 0)}
                  rx="2"
                  fill="#FFFFFF"
                />
                <text
                  x={cx}
                  y={svgHeight - 10}
                  textAnchor="middle"
                  fill={isHovered ? '#FFD400' : '#a3a3a3'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
