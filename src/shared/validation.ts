import { ApplicantProfile, BankTransferDetails, LoanStatus } from './types';

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCPF(rawCpf: string): boolean {
  const cpf = onlyDigits(rawCpf);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(cpf[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(cpf[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  return remainder === Number(cpf[10]);
}

export function maskCpf(rawCpf: string): string {
  const digits = onlyDigits(rawCpf);
  if (digits.length !== 11) return '***.***.***-**';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function formatCPF(rawCpf: string): string {
  const d = onlyDigits(rawCpf).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;
}

export function formatPhone(rawPhone: string): string {
  const d = onlyDigits(rawPhone).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
}

export function formatCEP(rawCep: string): string {
  const d = onlyDigits(rawCep).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5, 8)}`;
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatPercentBR(value: number): string {
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function isValidPhoneBR(rawPhone: string): boolean {
  const d = onlyDigits(rawPhone);
  if (d.length !== 10 && d.length !== 11) return false;
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  if (/^(\d)\1+$/.test(d) || /^(\d)\1+$/.test(d.slice(2))) return false;
  return true;
}

export function isValidCEP(rawCep: string): boolean {
  return onlyDigits(rawCep).length === 8;
}

export function isAdultBirthDate(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const mDiff = now.getUTCMonth() - parsed.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age--;
  }
  return age >= 18 && age <= 110;
}

export function validateApplicantProfile(
  profile: Partial<ApplicantProfile>,
): { valid: boolean; errors: Partial<Record<keyof ApplicantProfile, string>> } {
  const errors: Partial<Record<keyof ApplicantProfile, string>> = {};

  if (!profile.fullName || profile.fullName.trim().split(/\s+/).length < 2) {
    errors.fullName = 'Informe seu nome completo (nome e sobrenome).';
  }
  if (!profile.cpf || !isValidCPF(profile.cpf)) {
    errors.cpf = 'CPF inválido. Verifique os 11 dígitos informados.';
  }
  if (!profile.birthDate || !isAdultBirthDate(profile.birthDate)) {
    errors.birthDate = 'Data de nascimento inválida (é necessário ter 18 anos ou mais).';
  }
  if (!profile.phone || !isValidPhoneBR(profile.phone)) {
    errors.phone = 'Telefone inválido. Use DDD + número com 10 ou 11 dígitos.';
  }
  if (!profile.whatsapp || !isValidPhoneBR(profile.whatsapp)) {
    errors.whatsapp = 'WhatsApp inválido. Use DDD + número com 10 ou 11 dígitos.';
  }
  if (!profile.email || !isValidEmail(profile.email)) {
    errors.email = 'E-mail inválido.';
  }
  if (!profile.cep || !isValidCEP(profile.cep)) {
    errors.cep = 'CEP inválido (8 dígitos).';
  }
  if (!profile.street || profile.street.trim().length < 3) {
    errors.street = 'Informe o endereço completo.';
  }
  if (!profile.number || profile.number.trim().length < 1) {
    errors.number = 'Informe o número (ou S/N).';
  }
  if (!profile.neighborhood || profile.neighborhood.trim().length < 2) {
    errors.neighborhood = 'Informe o bairro.';
  }
  if (!profile.city || profile.city.trim().length < 2) {
    errors.city = 'Informe a cidade.';
  }
  if (!profile.state || profile.state.trim().length !== 2) {
    errors.state = 'Selecione o estado (UF).';
  }
  if (!profile.occupation || profile.occupation.trim().length < 2) {
    errors.occupation = 'Informe sua ocupação profissional.';
  }
  if (typeof profile.monthlyIncome !== 'number' || !Number.isFinite(profile.monthlyIncome) || profile.monthlyIncome <= 0) {
    errors.monthlyIncome = 'Informe uma renda mensal válida.';
  }
  if (!profile.lgpdAccepted) {
    errors.lgpdAccepted = 'É obrigatório aceitar a Política de Privacidade e o tratamento de dados (LGPD).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateBankTransferDetails(
  bank: Partial<BankTransferDetails>,
  applicantCpf: string,
): { valid: boolean; errors: Partial<Record<keyof BankTransferDetails, string>> } {
  const errors: Partial<Record<keyof BankTransferDetails, string>> = {};
  if (!bank.holderName || bank.holderName.trim().length < 3) {
    errors.holderName = 'Informe o nome completo do titular da conta.';
  }
  if (!bank.holderCpf || !isValidCPF(bank.holderCpf)) {
    errors.holderCpf = 'CPF do titular inválido.';
  } else if (onlyDigits(bank.holderCpf) !== onlyDigits(applicantCpf)) {
    errors.holderCpf = 'A conta informada deve pertencer obrigatoriamente ao mesmo CPF do titular do empréstimo.';
  }
  if (!bank.bankCodeAndName || bank.bankCodeAndName.trim().length < 3) {
    errors.bankCodeAndName = 'Informe o banco (código e nome).';
  }
  if (!bank.agency || onlyDigits(bank.agency).length < 3) {
    errors.agency = 'Informe a agência bancária válida.';
  }
  if (!bank.accountNumber || bank.accountNumber.trim().length < 3) {
    errors.accountNumber = 'Informe o número da conta com dígito.';
  }
  if (!bank.accountType || (bank.accountType !== 'CORRENTE' && bank.accountType !== 'POUPANCA')) {
    errors.accountType = 'Selecione o tipo de conta.';
  }
  if (!bank.pixKey || bank.pixKey.trim().length < 3) {
    errors.pixKey = 'Informe sua chave Pix para receber o depósito.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export const ALLOWED_STATUS_TRANSITIONS: Record<LoanStatus, LoanStatus[]> = {
  [LoanStatus.SOLICITACAO_RECEBIDA]: [
    LoanStatus.EM_ANALISE,
    LoanStatus.DOCUMENTACAO_PENDENTE,
    LoanStatus.DOCUMENTACAO_RECEBIDA,
    LoanStatus.RECUSADA,
  ],
  [LoanStatus.EM_ANALISE]: [
    LoanStatus.DOCUMENTACAO_PENDENTE,
    LoanStatus.DOCUMENTACAO_RECEBIDA,
    LoanStatus.APROVADA,
    LoanStatus.RECUSADA,
  ],
  [LoanStatus.DOCUMENTACAO_PENDENTE]: [
    LoanStatus.DOCUMENTACAO_RECEBIDA,
    LoanStatus.EM_ANALISE,
    LoanStatus.RECUSADA,
  ],
  [LoanStatus.DOCUMENTACAO_RECEBIDA]: [
    LoanStatus.EM_ANALISE,
    LoanStatus.DOCUMENTACAO_PENDENTE,
    LoanStatus.APROVADA,
    LoanStatus.RECUSADA,
  ],
  [LoanStatus.APROVADA]: [
    LoanStatus.CONTRATO_DISPONIVEL,
    LoanStatus.AGUARDANDO_ASSINATURA,
    LoanStatus.RECUSADA,
  ],
  [LoanStatus.RECUSADA]: [],
  [LoanStatus.CONTRATO_DISPONIVEL]: [
    LoanStatus.AGUARDANDO_ASSINATURA,
    LoanStatus.CONTRATO_ASSINADO,
  ],
  [LoanStatus.AGUARDANDO_ASSINATURA]: [
    LoanStatus.CONTRATO_ASSINADO,
  ],
  [LoanStatus.CONTRATO_ASSINADO]: [
    LoanStatus.AGUARDANDO_LIBERACAO,
    LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
  ],
  [LoanStatus.AGUARDANDO_LIBERACAO]: [
    LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
  ],
  [LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO]: [
    LoanStatus.EMPRESTIMO_LIBERADO,
  ],
  [LoanStatus.EMPRESTIMO_LIBERADO]: [],
};

export function canTransitionStatus(from: LoanStatus, to: LoanStatus): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}
