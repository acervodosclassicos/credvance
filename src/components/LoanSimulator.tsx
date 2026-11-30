import { ArrowRight, ChevronDown, ChevronUp, Info } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { getTodayIsoDate, simulateLoan } from '../shared/finance';
import {
  AMORTIZATION_LABELS,
  AmortizationModel,
  FinancialSettings,
  LoanSimulationInput,
  LoanSimulationResult,
} from '../shared/types';
import { formatCurrencyBRL, formatPercentBR } from '../shared/validation';
import { loadSimulatorPrefs, saveSimulatorPrefs } from '../utils/preferences';
import { PreferredDueDaySelector } from './PreferredDueDaySelector';

const SUGGESTED_AMOUNTS = [300, 400, 500, 600, 1000, 1500, 2000, 3000, 5000, 10000];

interface LoanSimulatorProps {
  financial: FinancialSettings;
  initialInput?: LoanSimulationInput;
  onRequestCredit?: (input: LoanSimulationInput, result: LoanSimulationResult) => void;
  compact?: boolean;
  maxInstallmentsOverride?: number;
}

export const LoanSimulator: React.FC<LoanSimulatorProps> = ({
  financial,
  initialInput,
  onRequestCredit,
  compact = false,
  maxInstallmentsOverride,
}) => {
  const saved = useMemo(() => loadSimulatorPrefs(), []);

  const [amortizationModel, setAmortizationModel] = useState<AmortizationModel>(
    initialInput?.amortizationModel ?? saved?.amortizationModel ?? financial.amortizationModel,
  );

  const effectiveMaxInstallments = useMemo(() => {
    const baseMax = maxInstallmentsOverride
      ? Math.min(financial.maxInstallments, maxInstallmentsOverride)
      : financial.maxInstallments;
    return amortizationModel === AmortizationModel.TAXA_50_8X ? Math.min(baseMax, 8) : baseMax;
  }, [amortizationModel, financial.maxInstallments, maxInstallmentsOverride]);

  const [amount, setAmount] = useState<number>(() => {
    const defaultAmt = financial.amortizationModel === AmortizationModel.TAXA_50_8X ? 300 : 3000;
    const base = initialInput?.amount ?? saved?.amount ?? defaultAmt;
    return Math.min(Math.max(base, financial.minAmount), financial.maxAmount);
  });
  const [customAmountText, setCustomAmountText] = useState<string>(() => {
    const defaultAmt = financial.amortizationModel === AmortizationModel.TAXA_50_8X ? 300 : 3000;
    const base = initialInput?.amount ?? saved?.amount ?? defaultAmt;
    return String(Math.min(Math.max(base, financial.minAmount), financial.maxAmount));
  });
  const [installments, setInstallments] = useState<number>(() => {
    const defaultInst = financial.amortizationModel === AmortizationModel.TAXA_50_8X ? 8 : 12;
    const base = initialInput?.installments ?? saved?.installments ?? defaultInst;
    return Math.min(Math.max(base, financial.minInstallments), effectiveMaxInstallments);
  });
  const [preferredDueDay, setPreferredDueDay] = useState<number>(() => {
    const base = initialInput?.preferredDueDay ?? saved?.preferredDueDay ?? 10;
    return Math.min(Math.max(Math.round(base), 1), 30);
  });
  const [showSchedule, setShowSchedule] = useState(false);

  // Sync if admin updates min/max limits or amortization cap changes
  useEffect(() => {
    setAmount((prev) => {
      const clamped = Math.min(Math.max(prev, financial.minAmount), financial.maxAmount);
      setCustomAmountText(String(clamped));
      return clamped;
    });
    setInstallments((prev) => Math.min(Math.max(prev, financial.minInstallments), effectiveMaxInstallments));
  }, [financial.minAmount, financial.maxAmount, financial.minInstallments, effectiveMaxInstallments]);

  useEffect(() => {
    saveSimulatorPrefs({ amount, installments, amortizationModel, preferredDueDay });
  }, [amount, installments, amortizationModel, preferredDueDay]);

  const simulation = useMemo(
    () =>
      simulateLoan(
        { amount, installments, amortizationModel, preferredDueDay },
        financial,
        getTodayIsoDate(),
      ),
    [amount, installments, amortizationModel, preferredDueDay, financial],
  );

  const handleAmountChange = (newAmount: number) => {
    const clamped = Math.min(Math.max(Math.round(newAmount), financial.minAmount), financial.maxAmount);
    setAmount(clamped);
    setCustomAmountText(String(clamped));
  };

  const handleCustomInput = (raw: string) => {
    setCustomAmountText(raw);
    const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.min(Math.max(parsed, financial.minAmount), financial.maxAmount);
      setAmount(clamped);
    }
  };

  const handleCustomBlur = () => {
    setCustomAmountText(String(amount));
  };

  const installmentPresets = useMemo(() => {
    const candidates =
      amortizationModel === AmortizationModel.TAXA_50_8X
        ? [1, 2, 3, 4, 5, 6, 7, 8]
        : [3, 6, 10, 12, 18, 24];
    const filtered = candidates.filter(
      (n) => n >= financial.minInstallments && n <= effectiveMaxInstallments,
    );
    if (!filtered.includes(financial.minInstallments)) filtered.unshift(financial.minInstallments);
    if (!filtered.includes(effectiveMaxInstallments)) filtered.push(effectiveMaxInstallments);
    return Array.from(new Set(filtered)).sort((a, b) => a - b);
  }, [amortizationModel, financial.minInstallments, effectiveMaxInstallments]);

  const isFixed50Model = simulation.amortizationModel === AmortizationModel.TAXA_50_8X;

  return (
    <div className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left column: Controls */}
        <div className="lg:col-span-7 space-y-6">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <label htmlFor="sim-custom-amount" className="text-base font-bold text-white">
                Valor desejado
              </label>
              <span className="text-sm text-neutral-400 font-mono-num">
                Limites: {formatCurrencyBRL(financial.minAmount)} a {formatCurrencyBRL(financial.maxAmount)}
              </span>
            </div>

            {/* Suggested amounts grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 mb-4">
              {SUGGESTED_AMOUNTS.map((val) => {
                const outOfBounds = val < financial.minAmount || val > financial.maxAmount;
                const active = Math.abs(amount - val) < 0.01;
                return (
                  <button
                    key={val}
                    type="button"
                    disabled={outOfBounds}
                    onClick={() => handleAmountChange(val)}
                    className={`rounded-lg border px-2.5 py-3 text-sm sm:text-base font-bold font-mono-num transition-colors cursor-pointer min-h-[46px] text-center ${
                      active
                        ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                        : outOfBounds
                          ? 'border-[#292929] bg-[#080808]/40 text-neutral-600 cursor-not-allowed'
                          : 'border-[#292929] bg-[#080808] text-neutral-100 hover:border-neutral-500'
                    }`}
                  >
                    {formatCurrencyBRL(val).replace(',00', '')}
                  </button>
                );
              })}
            </div>

            {/* Custom numeric input + slider */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative sm:w-56 shrink-0">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-neutral-400">
                  R$
                </span>
                <input
                  id="sim-custom-amount"
                  type="text"
                  inputMode="decimal"
                  value={customAmountText}
                  onChange={(e) => handleCustomInput(e.target.value)}
                  onBlur={handleCustomBlur}
                  aria-label="Digite outro valor desejado"
                  className="w-full rounded-lg border border-[#292929] bg-[#080808] py-3 pl-11 pr-3 text-lg font-bold text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                />
              </div>
              <div className="flex-1 py-2">
                <input
                  type="range"
                  min={financial.minAmount}
                  max={financial.maxAmount}
                  step={50}
                  value={amount}
                  onChange={(e) => handleAmountChange(Number(e.target.value))}
                  aria-label="Controle deslizante de valor do empréstimo"
                  className="cv-slider"
                />
              </div>
            </div>
          </div>

          {/* Installments */}
          <div className="border-t border-[#292929] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <label htmlFor="sim-installments" className="text-base font-bold text-white">
                Quantidade de parcelas {isFixed50Model ? '(até 8x sem juros)' : ''}
              </label>
              <span className="text-base font-bold text-[#FFD400] font-mono-num">
                {installments}x {isFixed50Model ? 'sem juros adicionais' : 'mensais'}
              </span>
            </div>

            <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-2 mb-4">
              {installmentPresets.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setInstallments(n)}
                  className={`rounded-lg border px-3.5 py-3 text-base font-bold font-mono-num transition-colors cursor-pointer min-h-[46px] ${
                    installments === n
                      ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                      : 'border-[#292929] bg-[#080808] text-neutral-100 hover:border-neutral-500'
                  }`}
                >
                  {n}x
                </button>
              ))}
            </div>

            <input
              id="sim-installments"
              type="range"
              min={financial.minInstallments}
              max={effectiveMaxInstallments}
              step={1}
              value={installments}
              onChange={(e) => setInstallments(Number(e.target.value))}
              aria-label="Controle deslizante de parcelas"
              className="cv-slider"
            />
            <div className="mt-1.5 flex justify-between text-sm text-neutral-400 font-mono-num">
              <span>{financial.minInstallments}x</span>
              <span>{effectiveMaxInstallments}x</span>
            </div>
          </div>

          {/* Amortization model */}
          <div className="border-t border-[#292929] pt-6">
            <span className="block text-base font-bold text-white mb-2.5">
              Modalidade de cálculo
            </span>
            <div className="grid grid-cols-1 gap-2.5">
              {(
                [
                  AmortizationModel.TAXA_50_8X,
                  AmortizationModel.PRICE,
                  AmortizationModel.SAC,
                ] as const
              ).map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() => setAmortizationModel(model)}
                  className={`rounded-lg border px-4 py-3 text-left text-sm sm:text-base font-medium transition-colors cursor-pointer ${
                    amortizationModel === model
                      ? 'border-[#FFD400] bg-[#FFD400]/10 text-[#FFD400]'
                      : 'border-[#292929] bg-[#080808] text-neutral-200 hover:border-neutral-500'
                  }`}
                >
                  {AMORTIZATION_LABELS[model]}
                </button>
              ))}
            </div>
          </div>

          {/* Preferred monthly due day */}
          <div className="border-t border-[#292929] pt-6">
            <PreferredDueDaySelector
              value={preferredDueDay}
              onChange={setPreferredDueDay}
              firstDueDateIso={simulation.schedule[0]?.dueDate}
              selectId="sim-due-day"
              compact={compact}
            />
          </div>
        </div>

        {/* Right column: Live Financial Summary */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#292929] bg-[#080808] p-5 sm:p-6 space-y-5 min-w-0">
          <div className="min-w-0">
            <p className="text-sm font-medium text-neutral-300">Condições calculadas em tempo real</p>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-sm text-neutral-300">
                  {isFixed50Model
                    ? `${simulation.installments} parcelas sem juros adicionais de`
                    : amortizationModel === AmortizationModel.PRICE
                      ? `${simulation.installments} parcelas fixas de`
                      : `1ª parcela (de ${simulation.installments}x)`}
                </span>
                <span
                  data-testid="sim-installment-value"
                  className="text-3xl sm:text-4xl font-extrabold text-[#FFD400] font-mono-num tracking-tight"
                >
                  {formatCurrencyBRL(simulation.installmentValue)}
                </span>
                {amortizationModel === AmortizationModel.SAC && (
                  <span className="block text-xs text-neutral-400 font-mono-num mt-0.5">
                    Última parcela: {formatCurrencyBRL(simulation.lastInstallmentValue)}
                  </span>
                )}
              </div>
            </div>

            <dl className="mt-6 space-y-3 border-t border-[#292929] pt-4 text-sm">
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">Valor do empréstimo</dt>
                <dd className="font-semibold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-requested-amount">
                  {formatCurrencyBRL(simulation.requestedAmount)}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">Valor líquido a receber</dt>
                <dd className="font-semibold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-net-amount">
                  {formatCurrencyBRL(simulation.netAmount)}
                </dd>
              </div>
              {isFixed50Model && (
                <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                  <dt className="text-neutral-300 min-w-0 break-words">
                    Taxa da operação ({formatPercentBR(simulation.fixedFeePercentage)})
                  </dt>
                  <dd className="font-semibold text-[#FFD400] font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-fixed-fee">
                    {formatCurrencyBRL(simulation.otherChargesAmount)}
                  </dd>
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">Juros do parcelamento</dt>
                <dd className="font-medium text-neutral-200 font-mono-num min-w-0 max-w-full break-words text-left sm:text-right">
                  {isFixed50Model
                    ? '0,00% a.m. (sem juros até 8x)'
                    : `${formatPercentBR(simulation.monthlyInterestRate)} a.m. (${formatPercentBR(simulation.annualInterestRate)} a.a.)`}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">
                  {isFixed50Model ? 'Total de taxas e encargos' : 'Encargos totais (IOF e taxas)'}
                </dt>
                <dd className="font-medium text-neutral-200 font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-charges">
                  {formatCurrencyBRL(simulation.totalCharges)}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">Custo Efetivo Total (CET)</dt>
                <dd className="font-semibold text-[#FFD400] font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-cet">
                  {formatPercentBR(simulation.monthlyCet)} a.m. ({formatPercentBR(simulation.annualCet)} a.a.)
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                <dt className="text-neutral-300 min-w-0 break-words">Dia de vencimento</dt>
                <dd className="font-semibold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-due-day-display">
                  Todo dia {String(preferredDueDay).padStart(2, '0')}
                  {simulation.schedule[0]
                    ? ` (1ª em ${simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                    : ''}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0 border-t border-[#292929] pt-3">
                <dt className="font-semibold text-white min-w-0 break-words">Valor total a pagar</dt>
                <dd className="font-bold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="sim-total-payable">
                  {formatCurrencyBRL(simulation.totalPayable)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-lg border border-[#292929] bg-[#171717] p-3.5 text-sm text-neutral-300 leading-relaxed">
              <Info className="h-4 w-4 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                {isFixed50Model
                  ? 'Taxa fixa de 50% (metade do valor emprestado) parcelada em até 8x sem juros adicionais. Condições sujeitas à conferência cadastral e documental.'
                  : 'Condições calculadas conforme parâmetros vigentes, sujeitas à conferência cadastral e documental.'}
              </p>
            </div>

            {onRequestCredit && (
              <button
                type="button"
                onClick={() =>
                  onRequestCredit({ amount, installments, amortizationModel, preferredDueDay }, simulation)
                }
                className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-5 py-3.5 text-base font-extrabold text-[#080808] transition-colors hover:bg-[#e6bf00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] cursor-pointer"
              >
                SOLICITAR CRÉDITO
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            {!compact && (
              <button
                type="button"
                onClick={() => setShowSchedule((prev) => !prev)}
                aria-expanded={showSchedule}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#292929] bg-transparent px-4 py-2.5 text-sm font-medium text-neutral-300 hover:border-neutral-500 hover:text-white transition-colors cursor-pointer"
              >
                {showSchedule ? 'Ocultar demonstrativo de parcelas' : 'Ver demonstrativo de parcelas'}
                {showSchedule ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Schedule Table */}
      {showSchedule && (
        <div className="mt-6 border-t border-[#292929] pt-6">
          <h4 className="text-sm font-semibold text-white mb-3">
            Cronograma estimado de parcelas ({AMORTIZATION_LABELS[simulation.amortizationModel]})
          </h4>
          <div className="overflow-x-auto rounded-lg border border-[#292929]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#080808] text-neutral-400 border-b border-[#292929]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Parcela</th>
                  <th className="px-3 py-2.5 font-medium">Vencimento est.</th>
                  <th className="px-3 py-2.5 font-medium text-right">Valor parcela</th>
                  <th className="px-3 py-2.5 font-medium text-right">Amortização</th>
                  <th className="px-3 py-2.5 font-medium text-right">
                    {isFixed50Model ? 'Taxa (50%)' : 'Juros'}
                  </th>
                  <th className="px-3 py-2.5 font-medium text-right">Saldo devedor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292929] bg-[#171717] font-mono-num">
                {simulation.schedule.map((row) => (
                  <tr key={row.number} className="hover:bg-[#292929]/40">
                    <td className="px-3 py-2 text-neutral-200">{String(row.number).padStart(2, '0')}</td>
                    <td className="px-3 py-2 text-neutral-300">{row.dueDate.split('-').reverse().join('/')}</td>
                    <td className="px-3 py-2 text-right font-semibold text-[#FFD400]">
                      {formatCurrencyBRL(row.installmentValue)}
                    </td>
                    <td className="px-3 py-2 text-right text-neutral-300">{formatCurrencyBRL(row.amortization)}</td>
                    <td className="px-3 py-2 text-right text-neutral-300">{formatCurrencyBRL(row.interest)}</td>
                    <td className="px-3 py-2 text-right text-neutral-400">{formatCurrencyBRL(row.remainingBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
