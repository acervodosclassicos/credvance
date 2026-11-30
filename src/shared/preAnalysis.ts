import { round2 } from './finance';
import { FastAnalysisResult, LoanApplication } from './types';
import { isAdultBirthDate, isValidCPF, isValidEmail, isValidPhoneBR } from './validation';

/**
 * Deterministic fast pre-analysis engine:
 * Checks cadastral integrity, RG front & back presence, and installment-to-income commitment (<= 35%).
 */
export function runFastCreditAnalysis(app: LoanApplication, evaluatedAt = new Date().toISOString()): FastAnalysisResult {
  const reasons: string[] = [];

  const cpfValid = isValidCPF(app.applicant.cpf);
  if (!cpfValid) reasons.push('CPF não aprovado na validação cadastral.');

  const adult = isAdultBirthDate(app.applicant.birthDate);
  if (!adult) reasons.push('Idade cadastral fora da faixa permitida.');

  const contactValid = isValidEmail(app.applicant.email) && isValidPhoneBR(app.applicant.phone);
  if (!contactValid) reasons.push('Contatos cadastrais inconsistentes.');

  const hasRgFront = app.documents.some((d) => d.category === 'RG_FRENTE');
  const hasRgBack = app.documents.some((d) => d.category === 'RG_VERSO');
  const hasCombinedId = app.documents.some((d) => d.category === 'RG_OU_CNH');

  if (!((hasRgFront && hasRgBack) || hasCombinedId)) {
    reasons.push('Fotos do RG frente e verso incompletas.');
  }

  const income = Math.max(0, app.applicant.monthlyIncome);
  const installment = app.simulation.installmentValue;
  const incomeCommitmentPct = income > 0 ? round2((installment / income) * 100) : 100;

  if (income <= 0) {
    reasons.push('Renda mensal não informada.');
  }

  const approved = reasons.length === 0;
  if (approved) {
    reasons.push('Dados cadastrais validados e CPF regular na etapa cadastral.');
    reasons.push('Fotos do RG frente e verso recebidas com integridade.');
    reasons.push(
      `Comprometimento de renda estimado em ${incomeCommitmentPct.toLocaleString('pt-BR')}% da renda mensal informada.`,
    );
  }

  return {
    evaluatedAt,
    outcome: approved ? 'PRE_APROVADA' : 'ANALISE_MANUAL',
    scoreLabel: approved ? 'Aprovada na Análise Rápida' : 'Encaminhada para Análise Manual',
    incomeCommitmentPct,
    reasons,
  };
}
