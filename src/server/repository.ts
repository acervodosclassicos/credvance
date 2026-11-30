import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildContractSections, serializeContractCanonicalText } from '../shared/contract';
import { DEFAULT_PLATFORM_SETTINGS } from '../shared/defaults';
import { computeDashboardStats, simulateLoan } from '../shared/finance';
import { runFastCreditAnalysis } from '../shared/preAnalysis';
import {
  AdminDashboardStats,
  ApplicantProfile,
  BankTransferDetails,
  ClientDocumentMeta,
  DocumentCategory,
  ExclusiveInviteLink,
  LoanApplication,
  LoanSimulationInput,
  LoanStatus,
  PlatformSettings,
  ServiceFeeStatus,
} from '../shared/types';
import { canTransitionStatus, maskCpf, onlyDigits } from '../shared/validation';

export interface StoredDocumentBlob {
  id: string;
  applicationId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ILoanRepository {
  getSettings(): PlatformSettings;
  updateSettings(partial: Partial<PlatformSettings>, actor: string): PlatformSettings;
  listApplications(): LoanApplication[];
  getApplicationById(id: string): LoanApplication | undefined;
  findApplicationByCredentials(protocol: string, cpf: string, birthDate: string): LoanApplication | undefined;
  createApplication(applicant: ApplicantProfile, simInput: LoanSimulationInput, inviteCode?: string | null): LoanApplication;
  saveDocument(applicationId: string, category: DocumentCategory, fileName: string, mimeType: string, buffer: Buffer): ClientDocumentMeta;
  getDocumentBlob(applicationId: string, docId: string): StoredDocumentBlob | undefined;
  getDocumentMeta(applicationId: string, docId: string): ClientDocumentMeta | undefined;
  markDocumentsSubmitted(applicationId: string): LoanApplication;
  runFastAnalysis(applicationId: string): LoanApplication;
  recordClientProposalAgreement(applicationId: string): LoanApplication;
  getDashboardStats(periodDays?: number): AdminDashboardStats;
}

export interface PersistedStoreState {
  settings: PlatformSettings;
  applications: LoanApplication[];
  inviteLinks: ExclusiveInviteLink[];
  sequenceCounter: number;
}

const DATA_ROOT = process.env.VERCEL === '1' ? '/tmp/credvance-data' : path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_ROOT, 'credvance-store.json');
const DOCS_DIR = path.resolve(DATA_ROOT, 'documents');

function safeDocumentFilePath(docId: string): string {
  if (!/^doc-[a-zA-Z0-9-]+$/.test(docId)) {
    throw new Error('Identificador de documento inválido.');
  }
  const resolved = path.resolve(DOCS_DIR, `${docId}.bin`);
  if (!resolved.startsWith(DOCS_DIR + path.sep)) {
    throw new Error('Caminho de documento inválido.');
  }
  return resolved;
}

class DiskLoanRepository implements ILoanRepository {
  private settings: PlatformSettings;
  private applications: LoanApplication[];
  private inviteLinks: ExclusiveInviteLink[];
  private sequenceCounter = 1001;

  constructor() {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    fs.mkdirSync(DOCS_DIR, { recursive: true });

    const loaded = this.loadStateFromDisk();
    if (loaded) {
      this.settings = loaded.settings;
      this.applications = loaded.applications;
      this.inviteLinks = loaded.inviteLinks;
      this.sequenceCounter = loaded.sequenceCounter;
    } else {
      this.settings = structuredClone(DEFAULT_PLATFORM_SETTINGS);
      this.applications = [];
      this.inviteLinks = [
        {
          id: 'inv-default',
          code: 'CREDVANCE-VIP',
          label: 'Link Exclusivo Principal (Envio para Clientes)',
          active: true,
          createdAt: this.nowIso(),
          usesCount: 0,
          suggestedAmount: 400,
          maxInstallments: 8,
        },
      ];
      this.sequenceCounter = 1001;
      this.persistStateToDisk();
    }
  }

  exportSnapshot(): PersistedStoreState {
    return structuredClone({ settings: this.settings, applications: this.applications, inviteLinks: this.inviteLinks, sequenceCounter: this.sequenceCounter });
  }

  restoreSnapshot(snapshot: PersistedStoreState): void {
    if (!snapshot || !snapshot.settings || !Array.isArray(snapshot.applications) || !Array.isArray(snapshot.inviteLinks)) {
      throw new Error('Snapshot persistente do CredVance inválido.');
    }
    this.settings = structuredClone(snapshot.settings);
    this.applications = structuredClone(snapshot.applications);
    this.inviteLinks = structuredClone(snapshot.inviteLinks);
    this.sequenceCounter = Number.isFinite(snapshot.sequenceCounter) ? snapshot.sequenceCounter : 1001;
    this.persistStateToDisk();
  }

  private loadStateFromDisk(): PersistedStoreState | null {
    if (!fs.existsSync(STORE_FILE)) return null;
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStoreState>;
      const storedInst = parsed.settings?.institutional;
      const isPlaceholderInst =
        !storedInst?.cnpj || storedInst.cnpj === '00.000.000/0001-00';
      const storedSupport = parsed.settings?.support;
      const isPlaceholderWhatsapp =
        !storedSupport?.supportWhatsapp || storedSupport.supportWhatsapp === '(11) 94000-2026';

      const mergedSettings: PlatformSettings = {
        institutional: isPlaceholderInst
          ? {
              ...DEFAULT_PLATFORM_SETTINGS.institutional,
              ...(storedInst ?? {}),
              cnpj: DEFAULT_PLATFORM_SETTINGS.institutional.cnpj,
              legalName: DEFAULT_PLATFORM_SETTINGS.institutional.legalName,
              address: DEFAULT_PLATFORM_SETTINGS.institutional.address,
              whatsapp: DEFAULT_PLATFORM_SETTINGS.institutional.whatsapp,
              companySize: DEFAULT_PLATFORM_SETTINGS.institutional.companySize,
              openedAt: DEFAULT_PLATFORM_SETTINGS.institutional.openedAt,
              cnae: DEFAULT_PLATFORM_SETTINGS.institutional.cnae,
              registrationStatus: DEFAULT_PLATFORM_SETTINGS.institutional.registrationStatus,
            }
          : { ...DEFAULT_PLATFORM_SETTINGS.institutional, ...(storedInst ?? {}) },
        financial: { ...DEFAULT_PLATFORM_SETTINGS.financial, ...(parsed.settings?.financial ?? {}) },
        support: isPlaceholderWhatsapp
          ? {
              ...DEFAULT_PLATFORM_SETTINGS.support,
              ...(storedSupport ?? {}),
              supportWhatsapp: DEFAULT_PLATFORM_SETTINGS.support.supportWhatsapp,
            }
          : { ...DEFAULT_PLATFORM_SETTINGS.support, ...(storedSupport ?? {}) },
        updatedAt: parsed.settings?.updatedAt || DEFAULT_PLATFORM_SETTINGS.updatedAt,
      };
      return {
        settings: mergedSettings,
        applications: Array.isArray(parsed.applications) ? parsed.applications : [],
        inviteLinks:
          Array.isArray(parsed.inviteLinks) && parsed.inviteLinks.length > 0
            ? parsed.inviteLinks
            : [
                {
                  id: 'inv-default',
                  code: 'CREDVANCE-VIP',
                  label: 'Link Exclusivo Principal (Envio para Clientes)',
                  active: true,
                  createdAt: this.nowIso(),
                  usesCount: 0,
                  suggestedAmount: 400,
                  maxInstallments: 8,
                },
              ],
        sequenceCounter: typeof parsed.sequenceCounter === 'number' ? parsed.sequenceCounter : 1001,
      };
    } catch {
      return null;
    }
  }

  private persistStateToDisk(): void {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    const payload: PersistedStoreState = {
      settings: this.settings,
      applications: this.applications,
      inviteLinks: this.inviteLinks,
      sequenceCounter: this.sequenceCounter,
    };
    const tempFile = path.resolve(DATA_ROOT, `.credvance-store.${process.pid}.${crypto.randomUUID().slice(0, 6)}.tmp`);
    fs.writeFileSync(tempFile, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempFile, STORE_FILE);
  }

  private nowIso(): string {
    return new Date().toISOString();
  }

  private addNotification(app: LoanApplication, title: string, message: string, status: LoanStatus): void {
    app.notifications.unshift({
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: this.nowIso(),
      title,
      message,
      status,
      read: false,
    });
  }

  private addAudit(
    app: LoanApplication,
    actor: string,
    actorRole: 'CLIENT' | 'ADMIN' | 'SYSTEM',
    action: string,
    details: string,
    previousStatus?: LoanStatus,
    newStatus?: LoanStatus,
  ): void {
    app.auditLog.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: this.nowIso(),
      actor,
      actorRole,
      action,
      details,
      previousStatus,
      newStatus,
    });
  }

  getSettings(): PlatformSettings {
    return structuredClone(this.settings);
  }

  updateSettings(next: Partial<PlatformSettings>, _actor: string): PlatformSettings {
    this.settings = {
      institutional: { ...this.settings.institutional, ...(next.institutional ?? {}) },
      financial: { ...this.settings.financial, ...(next.financial ?? {}) },
      support: { ...this.settings.support, ...(next.support ?? {}) },
      updatedAt: this.nowIso(),
    };
    this.persistStateToDisk();
    return this.getSettings();
  }

  listInviteLinks(): ExclusiveInviteLink[] {
    return this.inviteLinks.map((i) => structuredClone(i));
  }

  getInviteByCode(rawCode: string): ExclusiveInviteLink | undefined {
    const clean = rawCode.trim().toUpperCase();
    const found = this.inviteLinks.find((i) => i.code.toUpperCase() === clean && i.active);
    return found ? structuredClone(found) : undefined;
  }

  createInviteLink(payload: { label: string; code?: string; suggestedAmount?: number; maxInstallments?: number }): ExclusiveInviteLink {
    const rawCode = (payload.code || `CV-${crypto.randomBytes(3).toString('hex')}`)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '-');
    if (this.inviteLinks.some((i) => i.code.toUpperCase() === rawCode)) {
      throw new Error('Já existe um link exclusivo com este código.');
    }
    const created: ExclusiveInviteLink = {
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      code: rawCode,
      label: payload.label.trim() || 'Link Exclusivo de Contratação',
      active: true,
      createdAt: this.nowIso(),
      usesCount: 0,
      suggestedAmount: Math.min(
        Math.max(Number(payload.suggestedAmount) || 400, this.settings.financial.minAmount),
        this.settings.financial.maxAmount,
      ),
      maxInstallments: Math.min(Math.max(Number(payload.maxInstallments) || 8, 1), 8),
    };
    this.inviteLinks.unshift(created);
    this.persistStateToDisk();
    return structuredClone(created);
  }

  toggleInviteLink(id: string): ExclusiveInviteLink {
    const item = this.inviteLinks.find((i) => i.id === id);
    if (!item) throw new Error('Link não encontrado.');
    item.active = !item.active;
    this.persistStateToDisk();
    return structuredClone(item);
  }

  listApplications(): LoanApplication[] {
    return this.applications.map((a) => structuredClone(a));
  }

  getApplicationById(id: string): LoanApplication | undefined {
    const found = this.applications.find((a) => a.id === id);
    return found ? structuredClone(found) : undefined;
  }

  findApplicationByCredentials(protocol: string, cpf: string, birthDate: string): LoanApplication | undefined {
    const normProtocol = protocol.trim().toUpperCase();
    const normCpf = onlyDigits(cpf);
    const normBirth = birthDate.trim();
    const found = this.applications.find(
      (a) =>
        a.protocol.toUpperCase() === normProtocol &&
        onlyDigits(a.applicant.cpf) === normCpf &&
        a.applicant.birthDate === normBirth,
    );
    return found ? structuredClone(found) : undefined;
  }

  createApplication(applicant: ApplicantProfile, simInput: LoanSimulationInput, inviteCode?: string | null): LoanApplication {
    const now = this.nowIso();
    const protocol = `CV-2026-${this.sequenceCounter++}`;
    const simulation = simulateLoan(simInput, this.settings.financial, now.slice(0, 10));

    let matchedInviteCode: string | null = null;
    if (inviteCode) {
      const inv = this.inviteLinks.find((i) => i.code.toUpperCase() === inviteCode.trim().toUpperCase() && i.active);
      if (inv) {
        inv.usesCount += 1;
        matchedInviteCode = inv.code;
      }
    }

    const app: LoanApplication = {
      id: `app-${crypto.randomUUID().slice(0, 8)}`,
      protocol,
      inviteCode: matchedInviteCode,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
      approvedAt: null,
      withdrawalRequestedAt: null,
      disbursementAuthorizedAt: null,
      disbursementAuthorizedBy: null,
      disbursedAt: null,
      disbursedBy: null,
      status: LoanStatus.SOLICITACAO_RECEBIDA,
      rejectionReason: null,
      pendingDocumentsNote: null,
      fastAnalysis: null,
      applicant: {
        ...applicant,
        cpf: onlyDigits(applicant.cpf),
        phone: onlyDigits(applicant.phone),
        whatsapp: onlyDigits(applicant.whatsapp),
        cep: onlyDigits(applicant.cep),
        lgpdAcceptedAt: now,
      },
      simulation,
      documents: [],
      requiredDocuments: ['RG_FRENTE', 'RG_VERSO'],
      serviceFee: {
        status: this.settings.financial.serviceFeeEnabled
          ? ServiceFeeStatus.PENDENTE
          : ServiceFeeStatus.NAO_APLICAVEL,
        amount: this.settings.financial.serviceFeeAmount,
        paymentLinkOpenedAt: null,
        receiptReference: null,
        verifiedAt: null,
        verifiedBy: null,
      },
      contract: null,
      bankTransfer: null,
      notifications: [],
      auditLog: [],
    };

    this.addNotification(
      app,
      'Solicitação recebida',
      'Recebemos sua solicitação! Envie seus documentos para análise.',
      LoanStatus.SOLICITACAO_RECEBIDA,
    );
    this.addAudit(
      app,
      applicant.fullName,
      'CLIENT',
      'Solicitação registrada',
      `Valor R$ ${simulation.requestedAmount.toFixed(2)} (Taxa: R$ ${simulation.totalCharges.toFixed(2)}) em ${simulation.installments}x.${matchedInviteCode ? ` Origem: Link ${matchedInviteCode}.` : ''}`,
      undefined,
      LoanStatus.SOLICITACAO_RECEBIDA,
    );

    this.applications.unshift(app);
    this.persistStateToDisk();
    return structuredClone(app);
  }

  saveDocument(
    applicationId: string,
    category: DocumentCategory,
    fileName: string,
    mimeType: string,
    buffer: Buffer,
    storagePath?: string,
    originalSizeBytes?: number,
  ): ClientDocumentMeta {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');

    const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const meta: ClientDocumentMeta = {
      id: docId,
      category,
      fileName: safeName,
      mimeType,
      sizeBytes: originalSizeBytes ?? buffer.byteLength,
      ...(storagePath ? { storagePath } : {}),
      uploadedAt: this.nowIso(),
      verifiedByAdmin: false,
    };

    // Replace previous file of the same RG front/back slot if re-uploaded
    if (category === 'RG_FRENTE' || category === 'RG_VERSO') {
      const removed = app.documents.filter((d) => d.category === category);
      for (const oldDoc of removed) {
        try {
          const oldPath = safeDocumentFilePath(oldDoc.id);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors on stale files
        }
      }
      app.documents = app.documents.filter((d) => d.category !== category);
    }

    fs.mkdirSync(DOCS_DIR, { recursive: true });
    const filePath = safeDocumentFilePath(docId);
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });

    app.documents.push(meta);
    app.updatedAt = this.nowIso();

    this.addAudit(
      app,
      app.applicant.fullName,
      'CLIENT',
      'Documento anexado',
      `Arquivo ${safeName} (${category}) salvo em ambiente seguro.`,
    );

    this.persistStateToDisk();
    return structuredClone(meta);
  }

  getDocumentMeta(applicationId: string, docId: string): ClientDocumentMeta | undefined {
    const app = this.applications.find((a) => a.id === applicationId);
    const meta = app?.documents.find((d) => d.id === docId);
    return meta ? structuredClone(meta) : undefined;
  }

  getDocumentBlob(applicationId: string, docId: string): StoredDocumentBlob | undefined {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) return undefined;
    const meta = app.documents.find((d) => d.id === docId);
    if (!meta) return undefined;

    try {
      const filePath = safeDocumentFilePath(docId);
      if (!fs.existsSync(filePath)) return undefined;
      const buffer = fs.readFileSync(filePath);
      return {
        id: meta.id,
        applicationId: app.id,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        buffer,
      };
    } catch {
      return undefined;
    }
  }

  markDocumentsSubmitted(applicationId: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    if (app.documents.length === 0) {
      throw new Error('Anexe ao menos um documento antes de concluir o envio.');
    }

    const prev = app.status;
    if (canTransitionStatus(prev, LoanStatus.DOCUMENTACAO_RECEBIDA)) {
      app.status = LoanStatus.DOCUMENTACAO_RECEBIDA;
      app.pendingDocumentsNote = null;
      app.updatedAt = this.nowIso();
      this.addNotification(
        app,
        'Documentação recebida',
        'Documentação recebida! Sua solicitação foi encaminhada para análise.',
        LoanStatus.DOCUMENTACAO_RECEBIDA,
      );
      this.addAudit(
        app,
        app.applicant.fullName,
        'CLIENT',
        'Documentação enviada para análise',
        `${app.documents.length} documento(s) encaminhado(s) para conferência.`,
        prev,
        LoanStatus.DOCUMENTACAO_RECEBIDA,
      );
      this.persistStateToDisk();
    }
    return structuredClone(app);
  }

  runFastAnalysis(applicationId: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');

    const hasRgFront = app.documents.some((d) => d.category === 'RG_FRENTE');
    const hasRgBack = app.documents.some((d) => d.category === 'RG_VERSO');
    const hasCombined = app.documents.some((d) => d.category === 'RG_OU_CNH');
    if (!((hasRgFront && hasRgBack) || hasCombined)) {
      throw new Error('Envie as fotos do RG (frente e verso) antes de iniciar a análise rápida.');
    }

    const prev = app.status;
    const now = this.nowIso();
    const analysis = runFastCreditAnalysis(app, now);
    app.fastAnalysis = analysis;

    if (analysis.outcome === 'PRE_APROVADA') {
      app.status = LoanStatus.AGUARDANDO_ASSINATURA;
      app.approvedAt = now;
      app.updatedAt = now;

      const contractNumber = `CT-${app.protocol.replace('CV-', '')}`;
      const sections = buildContractSections(app, this.settings, contractNumber);
      const canonical = serializeContractCanonicalText(contractNumber, sections);
      const documentHashSha256 = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');

      app.contract = {
        contractNumber,
        generatedAt: now,
        generatedBy: 'Análise Rápida Automatizada CREDVANCE',
        sentAt: now,
        documentHashSha256,
        sections,
        signature: null,
      };

      this.addNotification(
        app,
        'Empréstimo aprovado na análise rápida',
        'Seu empréstimo foi aprovado! Concorde com as condições, efetue a taxa de adesão (100% reembolsada junto ao depósito), baixe seu contrato e informe sua chave Pix para saque.',
        LoanStatus.AGUARDANDO_ASSINATURA,
      );
      this.addAudit(
        app,
        'Motor de Análise CREDVANCE',
        'SYSTEM',
        'Aprovação automática e contrato gerado',
        `Comprometimento de renda: ${analysis.incomeCommitmentPct}%. Contrato ${contractNumber} disponibilizado.`,
        prev,
        LoanStatus.AGUARDANDO_ASSINATURA,
      );
    } else {
      app.status = LoanStatus.EM_ANALISE;
      app.updatedAt = now;
      this.addNotification(
        app,
        'Encaminhada para análise detalhada',
        'Recebemos seus documentos e sua proposta está em análise pela nossa equipe.',
        LoanStatus.EM_ANALISE,
      );
      this.addAudit(
        app,
        'Motor de Análise CREDVANCE',
        'SYSTEM',
        'Encaminhada para análise detalhada',
        analysis.reasons.join(' '),
        prev,
        LoanStatus.EM_ANALISE,
      );
    }

    this.persistStateToDisk();
    return structuredClone(app);
  }

  recordClientProposalAgreement(applicationId: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    app.updatedAt = this.nowIso();
    this.addAudit(
      app,
      app.applicant.fullName,
      'CLIENT',
      'Concordância com as condições do empréstimo',
      `Cliente concordou com as condições aprovadas de R$ ${app.simulation.requestedAmount.toFixed(2)} (${app.simulation.installments}x de R$ ${app.simulation.installmentValue.toFixed(2)}) e avançou para a etapa da taxa de adesão.`,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  startAnalysis(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const prev = app.status;
    if (!canTransitionStatus(prev, LoanStatus.EM_ANALISE)) {
      throw new Error(`Transição inválida a partir de "${prev}".`);
    }
    app.status = LoanStatus.EM_ANALISE;
    app.updatedAt = this.nowIso();
    this.addAudit(app, adminName, 'ADMIN', 'Análise iniciada', 'Proposta colocada em análise manual.', prev, LoanStatus.EM_ANALISE);
    this.persistStateToDisk();
    return structuredClone(app);
  }

  requestDocuments(applicationId: string, adminName: string, note: string, requiredDocs?: DocumentCategory[]): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const prev = app.status;
    if (!canTransitionStatus(prev, LoanStatus.DOCUMENTACAO_PENDENTE)) {
      throw new Error('Não é possível solicitar documentos no status atual.');
    }
    app.status = LoanStatus.DOCUMENTACAO_PENDENTE;
    app.pendingDocumentsNote = note.trim() || 'Envie os documentos solicitados para continuidade da análise.';
    if (requiredDocs && requiredDocs.length > 0) {
      app.requiredDocuments = requiredDocs;
    }
    app.updatedAt = this.nowIso();
    this.addNotification(
      app,
      'Documentação pendente',
      app.pendingDocumentsNote,
      LoanStatus.DOCUMENTACAO_PENDENTE,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Documentação solicitada',
      app.pendingDocumentsNote,
      prev,
      LoanStatus.DOCUMENTACAO_PENDENTE,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  approveApplication(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    if (app.status === LoanStatus.SOLICITACAO_RECEBIDA) {
      app.status = LoanStatus.EM_ANALISE;
    }
    const prev = app.status;
    if (!canTransitionStatus(prev, LoanStatus.APROVADA)) {
      throw new Error('A proposta precisa estar em análise ou com documentação recebida para ser aprovada.');
    }
    const now = this.nowIso();
    app.status = LoanStatus.APROVADA;
    app.approvedAt = now;
    app.updatedAt = now;
    app.documents.forEach((d) => {
      d.verifiedByAdmin = true;
    });
    this.addNotification(
      app,
      'Proposta aprovada',
      'Sua proposta foi aprovada! Confira as condições e as próximas etapas.',
      LoanStatus.APROVADA,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Proposta aprovada manualmente',
      'Decisão manual de aprovação registrada pelo administrador.',
      prev,
      LoanStatus.APROVADA,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  rejectApplication(applicationId: string, adminName: string, reason: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const prev = app.status;
    if (!canTransitionStatus(prev, LoanStatus.RECUSADA)) {
      throw new Error('Não é possível recusar esta solicitação no estágio atual.');
    }
    app.status = LoanStatus.RECUSADA;
    app.rejectionReason = reason.trim() || 'Proposta não aprovada após análise cadastral e de crédito.';
    app.updatedAt = this.nowIso();
    this.addNotification(
      app,
      'Proposta não aprovada',
      `Sua proposta não foi aprovada nesta análise. Motivo: ${app.rejectionReason}`,
      LoanStatus.RECUSADA,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Proposta recusada manualmente',
      app.rejectionReason,
      prev,
      LoanStatus.RECUSADA,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  generateContract(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    if (app.status !== LoanStatus.APROVADA && app.status !== LoanStatus.CONTRATO_DISPONIVEL) {
      throw new Error('O contrato só pode ser gerado após aprovação da proposta.');
    }
    const contractNumber = `CT-${app.protocol.replace('CV-', '')}`;
    const sections = buildContractSections(app, this.settings, contractNumber);
    const canonical = serializeContractCanonicalText(contractNumber, sections);
    const documentHashSha256 = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');

    const prev = app.status;
    app.contract = {
      contractNumber,
      generatedAt: this.nowIso(),
      generatedBy: adminName,
      sentAt: null,
      documentHashSha256,
      sections,
      signature: null,
    };
    app.status = LoanStatus.CONTRATO_DISPONIVEL;
    app.updatedAt = this.nowIso();
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Contrato gerado',
      `Contrato ${contractNumber} gerado com hash SHA-256 ${documentHashSha256.slice(0, 16)}...`,
      prev,
      LoanStatus.CONTRATO_DISPONIVEL,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  sendContract(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app || !app.contract) throw new Error('Gere o contrato antes de enviá-lo ao cliente.');
    const prev = app.status;
    if (prev !== LoanStatus.CONTRATO_DISPONIVEL && prev !== LoanStatus.AGUARDANDO_ASSINATURA) {
      throw new Error('Status inválido para envio do contrato.');
    }
    app.contract.sentAt = this.nowIso();
    app.status = LoanStatus.AGUARDANDO_ASSINATURA;
    app.updatedAt = this.nowIso();
    this.addNotification(
      app,
      'Contrato disponível',
      'Seu contrato está disponível para leitura, download em PDF e formalização.',
      LoanStatus.AGUARDANDO_ASSINATURA,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Contrato enviado para assinatura',
      `Contrato ${app.contract.contractNumber} disponibilizado na Área do Cliente.`,
      prev,
      LoanStatus.AGUARDANDO_ASSINATURA,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  signContract(
    applicationId: string,
    payload: { fullNameConfirm: string; cpfConfirm: string; consentText: string; ipMasked: string; userAgent: string },
  ): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app || !app.contract) throw new Error('Contrato não encontrado.');
    if (app.status !== LoanStatus.CONTRATO_DISPONIVEL && app.status !== LoanStatus.AGUARDANDO_ASSINATURA) {
      throw new Error('Este contrato não está aguardando assinatura.');
    }
    if (payload.consentText !== 'LI E ESTOU DE ACORDO') {
      throw new Error('É necessário confirmar o consentimento expresso.');
    }
    if (onlyDigits(payload.cpfConfirm) !== onlyDigits(app.applicant.cpf)) {
      throw new Error('O CPF informado na assinatura não corresponde ao titular da solicitação.');
    }
    if (payload.fullNameConfirm.trim().toLowerCase() !== app.applicant.fullName.trim().toLowerCase()) {
      throw new Error('O nome completo informado na assinatura deve corresponder exatamente ao cadastro.');
    }

    const prev = app.status;
    const now = this.nowIso();
    app.contract.signature = {
      signedByName: app.applicant.fullName,
      signedByCpfMasked: maskCpf(app.applicant.cpf),
      signedAt: now,
      documentHashSha256: app.contract.documentHashSha256,
      consentText: payload.consentText,
      userAgentSummary: payload.userAgent.slice(0, 120),
      ipMasked: payload.ipMasked,
    };
    app.status = LoanStatus.CONTRATO_ASSINADO;
    app.updatedAt = now;

    this.addNotification(
      app,
      'Contrato assinado',
      'Recebemos a formalização do seu contrato. Baixe seu PDF e informe os dados bancários/Pix para saque.',
      LoanStatus.CONTRATO_ASSINADO,
    );
    this.addAudit(
      app,
      app.applicant.fullName,
      'CLIENT',
      'Contrato formalizado eletronicamente',
      `Assinatura eletrônica registrada em ${now} | Hash ${app.contract.documentHashSha256.slice(0, 16)}...`,
      prev,
      LoanStatus.CONTRATO_ASSINADO,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  saveBankTransferDetails(
    applicationId: string,
    details: Omit<BankTransferDetails, 'confirmedByClientAt'>,
  ): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    if (!app.contract?.signature) {
      throw new Error('Formalize a assinatura do contrato antes de solicitar o saque.');
    }
    if (onlyDigits(details.holderCpf) !== onlyDigits(app.applicant.cpf)) {
      throw new Error('A conta bancária e chave Pix devem pertencer ao mesmo CPF do titular do empréstimo.');
    }

    const prev = app.status;
    const now = this.nowIso();
    app.bankTransfer = {
      ...details,
      holderCpf: onlyDigits(details.holderCpf),
      pixKeyType: details.pixKeyType || 'CPF',
      pixKey: details.pixKey.trim(),
      confirmedByClientAt: now,
    };
    app.withdrawalRequestedAt = now;
    if (app.status === LoanStatus.CONTRATO_ASSINADO || app.status === LoanStatus.AGUARDANDO_LIBERACAO) {
      app.status = LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO;
    }
    app.updatedAt = now;

    this.addNotification(
      app,
      'Saque em processamento',
      'Recebemos seus dados bancários e chave Pix! Seu saque está em processamento com prazo de até 24 horas para cair na sua conta.',
      LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
    );
    this.addAudit(
      app,
      app.applicant.fullName,
      'CLIENT',
      'Saque solicitado via Pix (Em processamento — até 24h)',
      `Banco ${details.bankCodeAndName} · Ag ${details.agency} · Conta ${details.accountNumber} (${details.accountType}) · Pix (${app.bankTransfer.pixKeyType}): ${app.bankTransfer.pixKey}.`,
      prev,
      app.status,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  authorizeDisbursement(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    if (!app.contract?.signature) {
      throw new Error('Não é possível autorizar liberação sem contrato assinado.');
    }
    if (!app.bankTransfer) {
      throw new Error('Aguardando envio dos dados bancários e chave Pix pelo cliente.');
    }
    const prev = app.status;
    if (
      prev !== LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO &&
      !canTransitionStatus(prev, LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO)
    ) {
      throw new Error('A solicitação não está apta para autorização de liberação.');
    }
    const now = this.nowIso();
    app.status = LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO;
    app.disbursementAuthorizedAt = now;
    app.disbursementAuthorizedBy = adminName;
    app.updatedAt = now;

    this.addNotification(
      app,
      'Liberação autorizada',
      'Seu empréstimo foi autorizado e está em processamento para transferência via Pix em até 24 horas.',
      LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Liberação autorizada manualmente',
      `Autorização registrada por ${adminName} em ${now}.`,
      prev,
      LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  confirmDisbursement(applicationId: string, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const prev = app.status;
    if (!app.bankTransfer) {
      throw new Error('O cliente ainda não informou os dados bancários e Pix para saque.');
    }
    if (
      prev !== LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO &&
      prev !== LoanStatus.AGUARDANDO_LIBERACAO &&
      prev !== LoanStatus.CONTRATO_ASSINADO
    ) {
      throw new Error('A solicitação precisa estar com contrato assinado e saque em processamento.');
    }
    const now = this.nowIso();
    if (!app.disbursementAuthorizedAt) {
      app.disbursementAuthorizedAt = now;
      app.disbursementAuthorizedBy = adminName;
    }
    app.status = LoanStatus.EMPRESTIMO_LIBERADO;
    app.disbursedAt = now;
    app.disbursedBy = adminName;

    const feeRefunded =
      app.serviceFee.status === ServiceFeeStatus.CONFIRMADO ||
      app.serviceFee.status === ServiceFeeStatus.EM_VERIFICACAO;
    if (feeRefunded) {
      app.serviceFee.status = ServiceFeeStatus.REEMBOLSADO;
      app.serviceFee.verifiedAt = app.serviceFee.verifiedAt || now;
      app.serviceFee.verifiedBy = app.serviceFee.verifiedBy || adminName;
    }

    app.updatedAt = now;

    const totalPixDeposited =
      app.simulation.netAmount + (feeRefunded ? app.serviceFee.amount : 0);

    this.addNotification(
      app,
      'Pix realizado — Empréstimo liberado',
      `A transferência via Pix no valor de R$ ${totalPixDeposited.toFixed(2).replace('.', ',')} ${feeRefunded ? '(incluindo reembolso integral da taxa de adesão) ' : ''}foi confirmada para a chave Pix ${app.bankTransfer.pixKey}.`,
      LoanStatus.EMPRESTIMO_LIBERADO,
    );
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Pix realizado e empréstimo liberado',
      `Transferência Pix de R$ ${totalPixDeposited.toFixed(2)} efetivada por ${adminName} em ${now} para chave ${app.bankTransfer.pixKey}.`,
      prev,
      LoanStatus.EMPRESTIMO_LIBERADO,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  updateServiceFeeStatusAdmin(applicationId: string, status: ServiceFeeStatus, adminName: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const prevFee = app.serviceFee.status;
    const now = this.nowIso();
    app.serviceFee.status = status;
    app.serviceFee.amount = this.settings.financial.serviceFeeAmount;
    if (status === ServiceFeeStatus.CONFIRMADO || status === ServiceFeeStatus.REEMBOLSADO) {
      app.serviceFee.verifiedAt = now;
      app.serviceFee.verifiedBy = adminName;
    }
    app.updatedAt = now;
    this.addAudit(
      app,
      adminName,
      'ADMIN',
      'Status da taxa de adesão atualizado',
      `Taxa de adesão alterada de ${prevFee} para ${status}.`,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  recordServiceFeeClientAction(applicationId: string, action: 'OPEN_LINK' | 'SUBMIT_RECEIPT', receiptReference?: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const now = this.nowIso();
    if (action === 'OPEN_LINK') {
      app.serviceFee.paymentLinkOpenedAt = now;
      if (app.serviceFee.status === ServiceFeeStatus.NAO_APLICAVEL) {
        app.serviceFee.status = ServiceFeeStatus.PENDENTE;
      }
      this.addAudit(
        app,
        app.applicant.fullName,
        'CLIENT',
        'Link da taxa de adesão acessado',
        'Acesso ao link de pagamento registrado; aguardando retorno do cliente e confirmação administrativa.',
      );
    } else if (action === 'SUBMIT_RECEIPT') {
      app.serviceFee.receiptReference =
        (receiptReference ?? '').trim().slice(0, 120) || 'Pagamento da taxa de adesão informado pelo cliente';
      app.serviceFee.status = ServiceFeeStatus.EM_VERIFICACAO;
      this.addAudit(
        app,
        app.applicant.fullName,
        'CLIENT',
        'Pagamento da taxa de adesão informado',
        `Status definido como Em verificação (${app.serviceFee.receiptReference}). Valor será reembolsado junto com o depósito do empréstimo.`,
      );
    }
    app.updatedAt = now;
    this.persistStateToDisk();
    return structuredClone(app);
  }

  completeAdhesionViaReturn(applicationId: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    const now = this.nowIso();

    app.serviceFee.amount = this.settings.financial.serviceFeeAmount;
    if (app.serviceFee.status !== ServiceFeeStatus.REEMBOLSADO) {
      app.serviceFee.status = ServiceFeeStatus.CONFIRMADO;
    }
    app.serviceFee.paymentLinkOpenedAt = app.serviceFee.paymentLinkOpenedAt || now;
    app.serviceFee.verifiedAt = app.serviceFee.verifiedAt || now;
    app.serviceFee.verifiedBy = app.serviceFee.verifiedBy || 'Retorno automático do gateway (/pagamento-confirmado)';
    app.serviceFee.receiptReference = 'Pagamento confirmado via retorno automático do gateway';

    const contractNumber = app.contract?.contractNumber || `CT-${app.protocol.replace('CV-', '')}`;
    if (!app.contract || !app.contract.signature) {
      const sections = buildContractSections(app, this.settings, contractNumber);
      const canonical = serializeContractCanonicalText(contractNumber, sections);
      const documentHashSha256 = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
      app.contract = {
        contractNumber,
        generatedAt: app.contract?.generatedAt || now,
        generatedBy: app.contract?.generatedBy || 'Sistema CREDVANCE',
        sentAt: app.contract?.sentAt || now,
        documentHashSha256,
        sections,
        signature: null,
      };
    }

    const prev = app.status;
    if (
      prev === LoanStatus.APROVADA ||
      prev === LoanStatus.DOCUMENTACAO_RECEBIDA ||
      prev === LoanStatus.EM_ANALISE ||
      prev === LoanStatus.SOLICITACAO_RECEBIDA
    ) {
      app.status = LoanStatus.AGUARDANDO_ASSINATURA;
    }

    app.updatedAt = now;

    this.addNotification(
      app,
      'Taxa de adesão confirmada',
      'Pagamento da taxa de adesão confirmado automaticamente! Agora baixe/assine seu contrato e informe seus dados bancários e chave Pix para o saque.',
      app.status,
    );
    this.addAudit(
      app,
      app.applicant.fullName,
      'SYSTEM',
      'Retorno automático pós-pagamento da taxa de adesão',
      'Cliente retornou via gateway externo (/pagamento-confirmado) e avançou automaticamente para o contrato e dados de saque via Pix.',
      prev,
      app.status,
    );
    this.persistStateToDisk();
    return structuredClone(app);
  }

  markNotificationsRead(applicationId: string): LoanApplication {
    const app = this.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Solicitação não encontrada.');
    app.notifications.forEach((n) => {
      n.read = true;
    });
    this.persistStateToDisk();
    return structuredClone(app);
  }

  getDashboardStats(periodDays = 30): AdminDashboardStats {
    return computeDashboardStats(this.applications, periodDays);
  }
}

export const loanRepository = new DiskLoanRepository();
