export enum LoanStatus {
  SOLICITACAO_RECEBIDA = 'SOLICITACAO_RECEBIDA',
  EM_ANALISE = 'EM_ANALISE',
  DOCUMENTACAO_PENDENTE = 'DOCUMENTACAO_PENDENTE',
  DOCUMENTACAO_RECEBIDA = 'DOCUMENTACAO_RECEBIDA',
  APROVADA = 'APROVADA',
  RECUSADA = 'RECUSADA',
  CONTRATO_DISPONIVEL = 'CONTRATO_DISPONIVEL',
  AGUARDANDO_ASSINATURA = 'AGUARDANDO_ASSINATURA',
  CONTRATO_ASSINADO = 'CONTRATO_ASSINADO',
  AGUARDANDO_LIBERACAO = 'AGUARDANDO_LIBERACAO',
  TRANSFERENCIA_EM_PROCESSAMENTO = 'TRANSFERENCIA_EM_PROCESSAMENTO',
  EMPRESTIMO_LIBERADO = 'EMPRESTIMO_LIBERADO',
}

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  [LoanStatus.SOLICITACAO_RECEBIDA]: 'Solicitação recebida',
  [LoanStatus.EM_ANALISE]: 'Em análise',
  [LoanStatus.DOCUMENTACAO_PENDENTE]: 'Documentação pendente',
  [LoanStatus.DOCUMENTACAO_RECEBIDA]: 'Documentação recebida',
  [LoanStatus.APROVADA]: 'Aprovada',
  [LoanStatus.RECUSADA]: 'Recusada',
  [LoanStatus.CONTRATO_DISPONIVEL]: 'Contrato disponível',
  [LoanStatus.AGUARDANDO_ASSINATURA]: 'Aguardando assinatura',
  [LoanStatus.CONTRATO_ASSINADO]: 'Contrato assinado',
  [LoanStatus.AGUARDANDO_LIBERACAO]: 'Aguardando liberação',
  [LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO]: 'Transferência em processamento',
  [LoanStatus.EMPRESTIMO_LIBERADO]: 'Empréstimo liberado',
};

export const LOAN_STATUS_ORDER: LoanStatus[] = [
  LoanStatus.SOLICITACAO_RECEBIDA,
  LoanStatus.EM_ANALISE,
  LoanStatus.DOCUMENTACAO_RECEBIDA,
  LoanStatus.APROVADA,
  LoanStatus.CONTRATO_DISPONIVEL,
  LoanStatus.AGUARDANDO_ASSINATURA,
  LoanStatus.CONTRATO_ASSINADO,
  LoanStatus.AGUARDANDO_LIBERACAO,
  LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
  LoanStatus.EMPRESTIMO_LIBERADO,
];

export enum ServiceFeeStatus {
  NAO_APLICAVEL = 'NAO_APLICAVEL',
  PENDENTE = 'PENDENTE',
  EM_VERIFICACAO = 'EM_VERIFICACAO',
  CONFIRMADO = 'CONFIRMADO',
  REEMBOLSADO = 'REEMBOLSADO',
}

export const SERVICE_FEE_STATUS_LABELS: Record<ServiceFeeStatus, string> = {
  [ServiceFeeStatus.NAO_APLICAVEL]: 'Não aplicável',
  [ServiceFeeStatus.PENDENTE]: 'Pendente',
  [ServiceFeeStatus.EM_VERIFICACAO]: 'Em verificação',
  [ServiceFeeStatus.CONFIRMADO]: 'Confirmado',
  [ServiceFeeStatus.REEMBOLSADO]: 'Reembolsado',
};

export enum AmortizationModel {
  TAXA_50_8X = 'TAXA_50_8X',
  PRICE = 'PRICE',
  SAC = 'SAC',
}

export const AMORTIZATION_LABELS: Record<AmortizationModel, string> = {
  [AmortizationModel.TAXA_50_8X]: 'Taxa Fixa 50% · até 8x sem juros adicionais',
  [AmortizationModel.PRICE]: 'Tabela Price (Parcelas fixas)',
  [AmortizationModel.SAC]: 'SAC (Amortização constante)',
};

export type DocumentCategory =
  | 'RG_FRENTE'
  | 'RG_VERSO'
  | 'RG_OU_CNH'
  | 'CPF_DOC'
  | 'COMPROVANTE_RESIDENCIA'
  | 'COMPROVANTE_RENDA';

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  RG_FRENTE: 'Foto do RG — Frente',
  RG_VERSO: 'Foto do RG — Verso',
  RG_OU_CNH: 'RG ou CNH (documento oficial com foto)',
  CPF_DOC: 'CPF (quando necessário)',
  COMPROVANTE_RESIDENCIA: 'Comprovante de residência atualizado',
  COMPROVANTE_RENDA: 'Comprovante de renda recente',
};

export interface InstitutionalSettings {
  brandName: string;
  legalName?: string;
  logoText: string;
  whatsapp: string;
  email: string;
  address: string;
  cnpj: string;
  companySize?: string;
  openedAt?: string;
  cnae?: string;
  registrationStatus?: string;
}

export interface FinancialSettings {
  minAmount: number;
  maxAmount: number;
  monthlyInterestRate: number; // % e.g. 0 when TAXA_50_8X or 3.49 for PRICE/SAC
  fixedFeePercentage: number; // % e.g. 50 (metade do empréstimo)
  minInstallments: number;
  maxInstallments: number;
  amortizationModel: AmortizationModel;
  iofPercentage: number;
  legitimateChargesFixed: number;
  legitimateChargesPercentage: number;
  serviceFeeEnabled: boolean;
  serviceFeeAmount: number;
  serviceFeePaymentLink: string;
  serviceFeeDescription: string;
  serviceFeePurpose: string;
  serviceFeeConditions: string;
  serviceFeeRefundPolicy: string;
}

export interface SupportSettings {
  businessHours: string;
  autoReplyMessage: string;
  supportWhatsapp: string;
}

export interface PlatformSettings {
  institutional: InstitutionalSettings;
  financial: FinancialSettings;
  support: SupportSettings;
  updatedAt: string;
}

export interface ExclusiveInviteLink {
  id: string;
  code: string;
  label: string;
  active: boolean;
  createdAt: string;
  usesCount: number;
  suggestedAmount: number;
  maxInstallments: number;
}

export interface LoanSimulationInput {
  amount: number;
  installments: number;
  amortizationModel?: AmortizationModel;
  preferredDueDay?: number;
}

export interface InstallmentScheduleItem {
  number: number;
  dueDate: string; // YYYY-MM-DD
  installmentValue: number;
  amortization: number;
  interest: number;
  remainingBalance: number;
}

export interface LoanSimulationResult {
  requestedAmount: number;
  netAmount: number;
  monthlyInterestRate: number;
  annualInterestRate: number;
  fixedFeePercentage: number;
  iofAmount: number;
  otherChargesAmount: number;
  totalCharges: number;
  installments: number;
  amortizationModel: AmortizationModel;
  preferredDueDay?: number;
  installmentValue: number;
  lastInstallmentValue: number;
  averageInstallmentValue: number;
  totalPayable: number;
  totalInterest: number;
  monthlyCet: number;
  annualCet: number;
  schedule: InstallmentScheduleItem[];
}

export interface ApplicantProfile {
  fullName: string;
  cpf: string;
  birthDate: string;
  phone: string;
  whatsapp: string;
  email: string;
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  occupation: string;
  monthlyIncome: number;
  lgpdAccepted: boolean;
  lgpdAcceptedAt: string;
}

export interface ClientDocumentMeta {
  id: string;
  category: DocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  verifiedByAdmin: boolean;
  storagePath?: string;
}

export interface ContractSignatureEvidence {
  signedByName: string;
  signedByCpfMasked: string;
  signedAt: string;
  documentHashSha256: string;
  consentText: string;
  userAgentSummary: string;
  ipMasked: string;
}

export interface ContractRecord {
  contractNumber: string;
  generatedAt: string;
  generatedBy: string;
  sentAt: string | null;
  documentHashSha256: string;
  sections: { title: string; body: string }[];
  signature: ContractSignatureEvidence | null;
}

export interface BankTransferDetails {
  holderName: string;
  holderCpf: string;
  bankCodeAndName: string;
  agency: string;
  accountNumber: string;
  accountType: 'CORRENTE' | 'POUPANCA';
  pixKeyType?: 'CPF' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA';
  pixKey: string;
  confirmedByClientAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: 'CLIENT' | 'ADMIN' | 'SYSTEM';
  action: string;
  details: string;
  previousStatus?: LoanStatus;
  newStatus?: LoanStatus;
}

export interface PlatformNotification {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  status: LoanStatus;
  read: boolean;
}

export interface FastAnalysisResult {
  evaluatedAt: string;
  outcome: 'PRE_APROVADA' | 'ANALISE_MANUAL';
  scoreLabel: string;
  incomeCommitmentPct: number;
  reasons: string[];
}

export interface LoanApplication {
  id: string;
  protocol: string;
  inviteCode?: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  withdrawalRequestedAt?: string | null;
  disbursementAuthorizedAt: string | null;
  disbursementAuthorizedBy: string | null;
  disbursedAt: string | null;
  disbursedBy: string | null;
  status: LoanStatus;
  rejectionReason: string | null;
  pendingDocumentsNote: string | null;
  fastAnalysis: FastAnalysisResult | null;
  applicant: ApplicantProfile;
  simulation: LoanSimulationResult;
  documents: ClientDocumentMeta[];
  requiredDocuments: DocumentCategory[];
  serviceFee: {
    status: ServiceFeeStatus;
    amount: number;
    paymentLinkOpenedAt: string | null;
    receiptReference: string | null;
    verifiedAt: string | null;
    verifiedBy: string | null;
  };
  contract: ContractRecord | null;
  bankTransfer: BankTransferDetails | null;
  notifications: PlatformNotification[];
  auditLog: AuditLogEntry[];
}

export interface AdminDashboardStats {
  totalApplications: number;
  inAnalysisCount: number;
  approvedCount: number;
  rejectedCount: number;
  pendingContractsCount: number;
  signedContractsCount: number;
  awaitingDisbursementCount: number;
  disbursedCount: number;
  totalRequestedAmount: number;
  totalDisbursedAmount: number;
  chartSeries: {
    date: string;
    label: string;
    applicationsCount: number;
    disbursedCount: number;
    requestedVolume: number;
    disbursedVolume: number;
  }[];
}
