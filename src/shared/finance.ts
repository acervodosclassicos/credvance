import {
  AmortizationModel,
  AdminDashboardStats,
  FinancialSettings,
  InstallmentScheduleItem,
  LoanApplication,
  LoanSimulationInput,
  LoanSimulationResult,
  LoanStatus,
} from './types';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/**
 * Solves monthly IRR (CET mensal) where:
 * netAmount = sum_{k=1..n} (installment_k / (1 + r)^k)
 * Uses bisection on [0, 1.0] (0% to 100% monthly) for guaranteed convergence.
 */
export function calculateMonthlyIRR(netAmount: number, cashflows: number[]): number {
  if (netAmount <= 0 || cashflows.length === 0) return 0;
  const sumFlows = cashflows.reduce((acc, v) => acc + v, 0);
  if (sumFlows <= netAmount) return 0;

  let low = 0;
  let high = 2.0; // up to 200% monthly for 1x short-term 50% fee edge case
  for (let iter = 0; iter < 85; iter++) {
    const mid = (low + high) / 2;
    let npv = 0;
    for (let k = 0; k < cashflows.length; k++) {
      npv += cashflows[k] / Math.pow(1 + mid, k + 1);
    }
    if (npv > netAmount) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function clampPreferredDueDay(rawDay: unknown): number | undefined {
  if (rawDay === undefined || rawDay === null || rawDay === '') return undefined;
  const parsed = Number(rawDay);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(Math.max(Math.round(parsed), 1), 30);
}

function daysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function addMonthsToDate(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1 + months, d));
  const year = base.getUTCFullYear();
  const month = String(base.getUTCMonth() + 1).padStart(2, '0');
  const day = String(base.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeInstallmentDueDate(
  referenceDateIso: string,
  installmentNumber: number,
  preferredDueDay?: number,
): string {
  const safeDay = clampPreferredDueDay(preferredDueDay);
  if (!safeDay) {
    return addMonthsToDate(referenceDateIso, installmentNumber);
  }
  const [y, m, d] = referenceDateIso.split('-').map(Number);
  const refUtc = Date.UTC(y, m - 1, d);

  // Evaluate next calendar month on the chosen due day; ensure at least 15 days grace before 1st installment
  const nextMonthDate = new Date(Date.UTC(y, m, 1));
  const nextMonthMaxDay = daysInUtcMonth(nextMonthDate.getUTCFullYear(), nextMonthDate.getUTCMonth());
  const firstCandidateUtc = Date.UTC(
    nextMonthDate.getUTCFullYear(),
    nextMonthDate.getUTCMonth(),
    Math.min(safeDay, nextMonthMaxDay),
  );
  const diffDays = Math.round((firstCandidateUtc - refUtc) / 86_400_000);
  const firstMonthOffset = diffDays < 15 ? 2 : 1;

  const targetMonthBase = new Date(Date.UTC(y, m - 1 + firstMonthOffset + (installmentNumber - 1), 1));
  const targetYear = targetMonthBase.getUTCFullYear();
  const targetMonth0 = targetMonthBase.getUTCMonth();
  const targetDay = Math.min(safeDay, daysInUtcMonth(targetYear, targetMonth0));

  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

export function simulateLoan(
  input: LoanSimulationInput,
  financial: FinancialSettings,
  referenceDateIso = '2026-11-28',
): LoanSimulationResult {
  const clampedAmount = round2(
    Math.min(Math.max(Number(input.amount) || financial.minAmount, financial.minAmount), financial.maxAmount),
  );
  const model = input.amortizationModel ?? financial.amortizationModel;
  const effectiveMaxInstallments =
    model === AmortizationModel.TAXA_50_8X ? Math.min(financial.maxInstallments, 8) : financial.maxInstallments;
  const clampedInstallments = Math.min(
    Math.max(Math.round(Number(input.installments) || financial.minInstallments), financial.minInstallments),
    effectiveMaxInstallments,
  );
  const preferredDueDay = clampPreferredDueDay(input.preferredDueDay);

  const schedule: InstallmentScheduleItem[] = [];

  if (model === AmortizationModel.TAXA_50_8X) {
    // Exemplo: pega R$ 300 -> paga R$ 150 de taxa (50%), total R$ 450 em até 8x sem juros adicionais
    const feePct = Math.max(0, financial.fixedFeePercentage ?? 50);
    const feeAmount = round2(clampedAmount * (feePct / 100));
    const iofAmount = round2(clampedAmount * (Math.max(0, financial.iofPercentage) / 100));
    const totalCharges = round2(feeAmount + iofAmount);
    const netAmount = clampedAmount; // Cliente recebe 100% do valor solicitado
    const totalPayable = round2(clampedAmount + totalCharges);

    const baseInstallment = round2(totalPayable / clampedInstallments);
    let remainingTotal = totalPayable;

    for (let k = 1; k <= clampedInstallments; k++) {
      const installmentValue =
        k === clampedInstallments ? round2(remainingTotal) : baseInstallment;
      remainingTotal = round2(Math.max(0, remainingTotal - installmentValue));

      // Split proportional principal & fee per installment
      const principalPart =
        k === clampedInstallments
          ? round2(clampedAmount - schedule.reduce((acc, r) => acc + r.amortization, 0))
          : round2(clampedAmount / clampedInstallments);
      const feePart = round2(installmentValue - principalPart);

      schedule.push({
        number: k,
        dueDate: computeInstallmentDueDate(referenceDateIso, k, preferredDueDay),
        installmentValue,
        amortization: principalPart,
        interest: feePart,
        remainingBalance: remainingTotal,
      });
    }

    const cashflows = schedule.map((item) => item.installmentValue);
    const monthlyCetDec = calculateMonthlyIRR(netAmount, cashflows);
    const monthlyCet = round2(monthlyCetDec * 100);
    const annualCet = round2((Math.pow(1 + monthlyCetDec, 12) - 1) * 100);

    return {
      requestedAmount: clampedAmount,
      netAmount,
      monthlyInterestRate: 0, // 0% juros adicionais no parcelamento até 8x
      annualInterestRate: 0,
      fixedFeePercentage: round2(feePct),
      iofAmount,
      otherChargesAmount: feeAmount,
      totalCharges,
      installments: clampedInstallments,
      amortizationModel: model,
      ...(preferredDueDay ? { preferredDueDay } : {}),
      installmentValue: schedule[0]?.installmentValue ?? 0,
      lastInstallmentValue: schedule[schedule.length - 1]?.installmentValue ?? 0,
      averageInstallmentValue: round2(totalPayable / clampedInstallments),
      totalPayable,
      totalInterest: 0,
      monthlyCet,
      annualCet,
      schedule,
    };
  }

  // PRICE or SAC
  const monthlyRateDec = Math.max(0, financial.monthlyInterestRate) / 100;
  const annualInterestRate = round2((Math.pow(1 + monthlyRateDec, 12) - 1) * 100);

  const iofAmount = round2(clampedAmount * (Math.max(0, financial.iofPercentage) / 100));
  const otherChargesAmount = round2(
    clampedAmount * (Math.max(0, financial.legitimateChargesPercentage) / 100) +
      Math.max(0, financial.legitimateChargesFixed),
  );
  const totalCharges = round2(iofAmount + otherChargesAmount);
  const netAmount = round2(Math.max(0, clampedAmount - totalCharges));

  let remaining = clampedAmount;
  let totalPayable = 0;
  let totalInterest = 0;

  if (model === AmortizationModel.PRICE) {
    const pmt =
      monthlyRateDec === 0
        ? round2(clampedAmount / clampedInstallments)
        : round2(
            (clampedAmount * (monthlyRateDec * Math.pow(1 + monthlyRateDec, clampedInstallments))) /
              (Math.pow(1 + monthlyRateDec, clampedInstallments) - 1),
          );

    for (let k = 1; k <= clampedInstallments; k++) {
      const interest = round2(remaining * monthlyRateDec);
      let amortization = round2(pmt - interest);
      let installmentValue = pmt;

      if (k === clampedInstallments) {
        amortization = round2(remaining);
        installmentValue = round2(amortization + interest);
      }

      remaining = round2(Math.max(0, remaining - amortization));
      totalPayable = round2(totalPayable + installmentValue);
      totalInterest = round2(totalInterest + interest);

      schedule.push({
        number: k,
        dueDate: computeInstallmentDueDate(referenceDateIso, k, preferredDueDay),
        installmentValue,
        amortization,
        interest,
        remainingBalance: remaining,
      });
    }
  } else {
    const baseAmortization = round2(clampedAmount / clampedInstallments);
    for (let k = 1; k <= clampedInstallments; k++) {
      const interest = round2(remaining * monthlyRateDec);
      const amortization = k === clampedInstallments ? round2(remaining) : baseAmortization;
      const installmentValue = round2(amortization + interest);

      remaining = round2(Math.max(0, remaining - amortization));
      totalPayable = round2(totalPayable + installmentValue);
      totalInterest = round2(totalInterest + interest);

      schedule.push({
        number: k,
        dueDate: computeInstallmentDueDate(referenceDateIso, k, preferredDueDay),
        installmentValue,
        amortization,
        interest,
        remainingBalance: remaining,
      });
    }
  }

  const cashflows = schedule.map((item) => item.installmentValue);
  const monthlyCetDec = calculateMonthlyIRR(netAmount, cashflows);
  const monthlyCet = round2(monthlyCetDec * 100);
  const annualCet = round2((Math.pow(1 + monthlyCetDec, 12) - 1) * 100);

  return {
    requestedAmount: clampedAmount,
    netAmount,
    monthlyInterestRate: round2(financial.monthlyInterestRate),
    annualInterestRate,
    fixedFeePercentage: 0,
    iofAmount,
    otherChargesAmount,
    totalCharges,
    installments: clampedInstallments,
    amortizationModel: model,
    ...(preferredDueDay ? { preferredDueDay } : {}),
    installmentValue: schedule[0]?.installmentValue ?? 0,
    lastInstallmentValue: schedule[schedule.length - 1]?.installmentValue ?? 0,
    averageInstallmentValue: round2(totalPayable / clampedInstallments),
    totalPayable,
    totalInterest,
    monthlyCet,
    annualCet,
    schedule,
  };
}

export function computeDashboardStats(applications: LoanApplication[], periodDays = 30): AdminDashboardStats {
  const inAnalysisStatuses = new Set<LoanStatus>([
    LoanStatus.SOLICITACAO_RECEBIDA,
    LoanStatus.EM_ANALISE,
    LoanStatus.DOCUMENTACAO_PENDENTE,
    LoanStatus.DOCUMENTACAO_RECEBIDA,
  ]);
  const approvedStatuses = new Set<LoanStatus>([
    LoanStatus.APROVADA,
    LoanStatus.CONTRATO_DISPONIVEL,
    LoanStatus.AGUARDANDO_ASSINATURA,
    LoanStatus.CONTRATO_ASSINADO,
    LoanStatus.AGUARDANDO_LIBERACAO,
    LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
    LoanStatus.EMPRESTIMO_LIBERADO,
  ]);
  const pendingContractStatuses = new Set<LoanStatus>([
    LoanStatus.APROVADA,
    LoanStatus.CONTRATO_DISPONIVEL,
    LoanStatus.AGUARDANDO_ASSINATURA,
  ]);
  const signedContractStatuses = new Set<LoanStatus>([
    LoanStatus.CONTRATO_ASSINADO,
    LoanStatus.AGUARDANDO_LIBERACAO,
    LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
    LoanStatus.EMPRESTIMO_LIBERADO,
  ]);
  const awaitingDisbursementStatuses = new Set<LoanStatus>([
    LoanStatus.CONTRATO_ASSINADO,
    LoanStatus.AGUARDANDO_LIBERACAO,
    LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
  ]);

  let inAnalysisCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let pendingContractsCount = 0;
  let signedContractsCount = 0;
  let awaitingDisbursementCount = 0;
  let disbursedCount = 0;
  let totalRequestedAmount = 0;
  let totalDisbursedAmount = 0;

  const seriesMap = new Map<
    string,
    {
      date: string;
      label: string;
      applicationsCount: number;
      disbursedCount: number;
      requestedVolume: number;
      disbursedVolume: number;
    }
  >();

  for (const app of applications) {
    totalRequestedAmount = round2(totalRequestedAmount + app.simulation.requestedAmount);
    if (inAnalysisStatuses.has(app.status)) inAnalysisCount++;
    if (approvedStatuses.has(app.status)) approvedCount++;
    if (app.status === LoanStatus.RECUSADA) rejectedCount++;
    if (pendingContractStatuses.has(app.status)) pendingContractsCount++;
    if (signedContractStatuses.has(app.status)) signedContractsCount++;
    if (awaitingDisbursementStatuses.has(app.status)) awaitingDisbursementCount++;
    if (app.status === LoanStatus.EMPRESTIMO_LIBERADO) {
      disbursedCount++;
      totalDisbursedAmount = round2(totalDisbursedAmount + app.simulation.netAmount);
    }

    const createdDay = app.createdAt.slice(0, 10);
    const createdEntry = seriesMap.get(createdDay) ?? {
      date: createdDay,
      label: createdDay.slice(5).split('-').reverse().join('/'),
      applicationsCount: 0,
      disbursedCount: 0,
      requestedVolume: 0,
      disbursedVolume: 0,
    };
    createdEntry.applicationsCount += 1;
    createdEntry.requestedVolume = round2(createdEntry.requestedVolume + app.simulation.requestedAmount);
    seriesMap.set(createdDay, createdEntry);

    if (app.status === LoanStatus.EMPRESTIMO_LIBERADO && app.disbursedAt) {
      const disbDay = app.disbursedAt.slice(0, 10);
      const disbEntry = seriesMap.get(disbDay) ?? {
        date: disbDay,
        label: disbDay.slice(5).split('-').reverse().join('/'),
        applicationsCount: 0,
        disbursedCount: 0,
        requestedVolume: 0,
        disbursedVolume: 0,
      };
      disbEntry.disbursedCount += 1;
      disbEntry.disbursedVolume = round2(disbEntry.disbursedVolume + app.simulation.netAmount);
      seriesMap.set(disbDay, disbEntry);
    }
  }

  const sortedSeries = Array.from(seriesMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-Math.max(5, periodDays));

  return {
    totalApplications: applications.length,
    inAnalysisCount,
    approvedCount,
    rejectedCount,
    pendingContractsCount,
    signedContractsCount,
    awaitingDisbursementCount,
    disbursedCount,
    totalRequestedAmount,
    totalDisbursedAmount,
    chartSeries: sortedSeries,
  };
}
