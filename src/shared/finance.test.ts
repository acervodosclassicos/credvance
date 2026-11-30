import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PLATFORM_SETTINGS } from './defaults';
import { calculateMonthlyIRR, computeDashboardStats, simulateLoan } from './finance';
import { runFastCreditAnalysis } from './preAnalysis';
import { AmortizationModel, FinancialSettings, LoanApplication, LoanStatus, ServiceFeeStatus } from './types';

const PRICE_SAC_FIXTURE: FinancialSettings = {
  ...DEFAULT_PLATFORM_SETTINGS.financial,
  monthlyInterestRate: 3.49,
  iofPercentage: 0.38,
  legitimateChargesPercentage: 1.2,
  maxInstallments: 24,
  amortizationModel: AmortizationModel.PRICE,
};

test('TAXA_50_8X charges exact half of loan (300->150, 400->200) and splits up to 8x without extra interest', () => {
  const sim300 = simulateLoan(
    { amount: 300, installments: 8, amortizationModel: AmortizationModel.TAXA_50_8X },
    DEFAULT_PLATFORM_SETTINGS.financial,
  );
  assert.equal(sim300.requestedAmount, 300);
  assert.equal(sim300.netAmount, 300);
  assert.equal(sim300.totalCharges, 150);
  assert.equal(sim300.fixedFeePercentage, 50);
  assert.equal(sim300.totalPayable, 450);
  assert.equal(sim300.installmentValue, 56.25);
  assert.equal(sim300.monthlyInterestRate, 0);
  assert.ok(sim300.monthlyCet > 0);
  assert.equal(sim300.schedule[7].remainingBalance, 0);

  const sim400 = simulateLoan(
    { amount: 400, installments: 8, amortizationModel: AmortizationModel.TAXA_50_8X },
    DEFAULT_PLATFORM_SETTINGS.financial,
  );
  assert.equal(sim400.totalCharges, 200);
  assert.equal(sim400.totalPayable, 600);
  assert.equal(sim400.installmentValue, 75);
});

test('Price simulation calculates exact installment, charges, net amount, and CET', () => {
  const result = simulateLoan(
    {
      amount: 3000,
      installments: 12,
      amortizationModel: AmortizationModel.PRICE,
    },
    PRICE_SAC_FIXTURE,
    '2026-11-28',
  );

  assert.equal(result.requestedAmount, 3000);
  assert.equal(result.installments, 12);
  assert.equal(result.schedule.length, 12);
  assert.equal(result.iofAmount, 11.4);
  assert.equal(result.otherChargesAmount, 36);
  assert.equal(result.totalCharges, 47.4);
  assert.equal(result.netAmount, 2952.6);
  assert.ok(result.monthlyCet > result.monthlyInterestRate);
  assert.ok(result.annualCet > result.annualInterestRate);
  assert.equal(result.schedule[11].remainingBalance, 0);
});

test('SAC simulation produces decreasing installments and zero ending balance', () => {
  const result = simulateLoan(
    {
      amount: 6000,
      installments: 6,
      amortizationModel: AmortizationModel.SAC,
    },
    PRICE_SAC_FIXTURE,
    '2026-11-28',
  );

  assert.equal(result.amortizationModel, AmortizationModel.SAC);
  assert.equal(result.schedule.length, 6);
  assert.ok(result.schedule[0].installmentValue > result.schedule[5].installmentValue);
  assert.equal(result.schedule[5].remainingBalance, 0);
});

test('Simulation clamps out-of-range amount and installments to admin limits', () => {
  const result = simulateLoan(
    {
      amount: 50,
      installments: 100,
    },
    DEFAULT_PLATFORM_SETTINGS.financial,
  );

  assert.equal(result.requestedAmount, DEFAULT_PLATFORM_SETTINGS.financial.minAmount);
  assert.equal(result.installments, 8);
});

test('IRR solver matches known 10% monthly rate on zero-fee 1-installment loan', () => {
  const irr = calculateMonthlyIRR(1000, [1100]);
  assert.ok(Math.abs(irr - 0.1) < 0.0001);
});

test('Fast credit pre-analysis approves when CPF, RG front/back, and income commitment <= 35% pass', () => {
  const sim = simulateLoan({ amount: 400, installments: 8, amortizationModel: AmortizationModel.TAXA_50_8X }, DEFAULT_PLATFORM_SETTINGS.financial);
  const baseApp: LoanApplication = {
    id: 'test-1',
    protocol: 'CV-2026-9999',
    isDemo: true,
    createdAt: '2026-11-28T08:00:00.000Z',
    updatedAt: '2026-11-28T08:00:00.000Z',
    approvedAt: null,
    disbursementAuthorizedAt: null,
    disbursementAuthorizedBy: null,
    disbursedAt: null,
    disbursedBy: null,
    status: LoanStatus.DOCUMENTACAO_RECEBIDA,
    rejectionReason: null,
    pendingDocumentsNote: null,
    fastAnalysis: null,
    applicant: {
      fullName: 'Maria Teste Silva',
      cpf: '12345678909',
      birthDate: '1992-05-10',
      phone: '11987654321',
      whatsapp: '11987654321',
      email: 'maria@teste.com.br',
      cep: '01310100',
      street: 'Av Paulista',
      number: '100',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      occupation: 'Analista',
      monthlyIncome: 3000,
      lgpdAccepted: true,
      lgpdAcceptedAt: '2026-11-28T08:00:00.000Z',
    },
    simulation: sim,
    documents: [
      { id: 'd1', category: 'RG_FRENTE', fileName: 'rg_frente.jpg', mimeType: 'image/jpeg', sizeBytes: 1024, uploadedAt: '2026-11-28T08:00:00.000Z', verifiedByAdmin: false },
      { id: 'd2', category: 'RG_VERSO', fileName: 'rg_verso.jpg', mimeType: 'image/jpeg', sizeBytes: 1024, uploadedAt: '2026-11-28T08:00:00.000Z', verifiedByAdmin: false },
    ],
    requiredDocuments: ['RG_FRENTE', 'RG_VERSO'],
    serviceFee: { status: ServiceFeeStatus.NAO_APLICAVEL, amount: 0, paymentLinkOpenedAt: null, receiptReference: null, verifiedAt: null, verifiedBy: null },
    contract: null,
    bankTransfer: null,
    notifications: [],
    auditLog: [],
  };

  const approved = runFastCreditAnalysis(baseApp);
  assert.equal(approved.outcome, 'PRE_APROVADA');
  assert.ok(approved.incomeCommitmentPct <= 35);

  const approvedLowIncome = runFastCreditAnalysis({
    ...baseApp,
    applicant: { ...baseApp.applicant, monthlyIncome: 150 },
  });
  assert.equal(approvedLowIncome.outcome, 'PRE_APROVADA');
  assert.ok(approvedLowIncome.incomeCommitmentPct > 35);

  const missingBack = runFastCreditAnalysis({ ...baseApp, documents: [baseApp.documents[0]] });
  assert.equal(missingBack.outcome, 'ANALISE_MANUAL');
});

test('Dashboard stats aggregates real counts and volumes without inventing data', () => {
  const stats = computeDashboardStats([]);
  assert.equal(stats.totalApplications, 0);
  assert.equal(stats.totalDisbursedAmount, 0);
  assert.equal(stats.chartSeries.length, 0);
});

test('simulateLoan respects preferredDueDay, shifts short first interval >=15 days, and clamps Feb days', () => {
  // Reference 2026-11-30 with preferredDueDay 5: Dec 5 is only 5 days away (<15), so 1st due shifts to 2027-01-05
  const simDay5 = simulateLoan(
    { amount: 400, installments: 4, amortizationModel: AmortizationModel.TAXA_50_8X, preferredDueDay: 5 },
    DEFAULT_PLATFORM_SETTINGS.financial,
    '2026-11-30',
  );
  assert.equal(simDay5.preferredDueDay, 5);
  assert.deepEqual(
    simDay5.schedule.map((s) => s.dueDate),
    ['2027-01-05', '2027-02-05', '2027-03-05', '2027-04-05'],
  );

  // Reference 2026-11-30 with preferredDueDay 30: Dec 30 is 30 days away (>=15), Feb clamps to 2027-02-28
  const simDay30 = simulateLoan(
    { amount: 400, installments: 4, amortizationModel: AmortizationModel.TAXA_50_8X, preferredDueDay: 30 },
    DEFAULT_PLATFORM_SETTINGS.financial,
    '2026-11-30',
  );
  assert.equal(simDay30.preferredDueDay, 30);
  assert.deepEqual(
    simDay30.schedule.map((s) => s.dueDate),
    ['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'],
  );
});
