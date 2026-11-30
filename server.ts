import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  claimFirstRunAdmin,
  extractBearerToken,
  isAdminClaimed,
  isEnvPasscodeConfigured,
  requireAdminAuth,
  requireClientOrAdminAuth,
  signClientReturnToken,
  signSessionToken,
  verifyAdminPasscode,
  verifySessionToken,
  type AuthenticatedRequest,
} from './src/server/auth';
import { resolveAcceptedDocumentMime } from './src/server/documentMagic';
import { loanRepository, type PersistedStoreState } from './src/server/repository';
import { simulateLoan } from './src/shared/finance';
import { DocumentCategory, ServiceFeeStatus } from './src/shared/types';
import { maskCpf, validateApplicantProfile, validateBankTransferDetails } from './src/shared/validation';
import { attributeReferral, completeReferralOnReturn, creditLoanDisbursement, getWalletSummary, listAllWithdrawals, requestWalletWithdrawal, updateWithdrawalStatus, createDocumentUploadUrl, verifyStoredDocument, createDocumentDownloadUrl, listWalletProfiles, acquirePersistentStateLease, loadPersistentStateSnapshot, savePersistentStateSnapshot, releasePersistentStateLease, type PersistentStateLease, type WithdrawalStatus } from './src/server/financeWallet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_CATEGORIES = new Set<DocumentCategory>([
  'RG_FRENTE',
  'RG_VERSO',
  'RG_OU_CNH',
  'CPF_DOC',
  'COMPROVANTE_RESIDENCIA',
  'COMPROVANTE_RENDA',
]);

function normalizeExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function maskClientIp(rawIp: string | undefined): string {
  if (!rawIp) return '0.0.***.0';
  const clean = rawIp.replace('::ffff:', '');
  const parts = clean.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.***.${parts[3]}`;
  }
  return 'ip-registrado';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function setClientSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = Boolean(req.secure || forwardedProto.includes('https'));
  res.cookie('cv_client_token', token, {
    httpOnly: true,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
  });
}

export async function createExpressApp() {
  const app = express();
  app.set('trust proxy', 1);

  // Vercel instances are ephemeral. Only API calls participate in snapshot persistence.
  // Keep the response lifecycle deterministic and always release the lease.
  if (process.env.VERCEL === '1') {
    app.use(async (req, res, next) => {
      if (!req.path.startsWith('/api/')) return next();

      let lease: PersistentStateLease | null = null;
      let finalized = false;
      try {
        lease = await acquirePersistentStateLease(10000);
        const snapshot = await loadPersistentStateSnapshot();
        if (snapshot) loanRepository.restoreSnapshot(snapshot as PersistedStoreState);
      } catch (error) {
        if (lease) await releasePersistentStateLease(lease).catch(() => undefined);
        res.status(503).json({ error: error instanceof Error ? error.message : 'Banco persistente indisponível.' });
        return;
      }

      const originalSend = res.send.bind(res);
      const finalize = async (args: Parameters<typeof res.send>) => {
        if (finalized) return;
        finalized = true;
        let persistenceError: unknown = null;
        try {
          // Persist the state before sending the API response.
          await savePersistentStateSnapshot(loanRepository.exportSnapshot());
        } catch (error) {
          persistenceError = error;
        } finally {
          if (lease) await releasePersistentStateLease(lease).catch(() => undefined);
        }
        if (persistenceError && !res.headersSent) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          originalSend(JSON.stringify({ error: persistenceError instanceof Error ? persistenceError.message : 'Não foi possível salvar os dados no Supabase.' }));
          return;
        }
        originalSend(...args);
      };
      res.send = ((...args: Parameters<typeof res.send>) => { void finalize(args); return res; }) as typeof res.send;
      res.on('close', () => {
        if (!finalized && lease) {
          finalized = true;
          void releasePersistentStateLease(lease).catch(() => undefined);
        }
      });
      next();
    });
  }

  // Raw binary document upload route registered BEFORE express.json so files of any size/format upload directly without +33% base64 bloat
  app.post(
    '/api/client/applications/:id/documents/raw',
    requireClientOrAdminAuth,
    express.raw({ type: '*/*', limit: '150mb' }),
    (req: AuthenticatedRequest, res) => {
      const decodeHeader = (val: string | string[] | undefined): string => {
        const raw = Array.isArray(val) ? val[0] : val || '';
        if (!raw) return '';
        try {
          return decodeURIComponent(raw);
        } catch {
          return raw;
        }
      };

      const category = decodeHeader(req.headers['x-doc-category']) as DocumentCategory;
      const fileName = decodeHeader(req.headers['x-doc-file-name']) || 'documento';
      const declaredMime = decodeHeader(req.headers['x-doc-mime']);

      if (!ALLOWED_CATEGORIES.has(category)) {
        res.status(400).json({ error: 'Categoria de documento inválida.' });
        return;
      }

      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buffer.byteLength === 0) {
        res.status(400).json({ error: 'O arquivo selecionado está vazio.' });
        return;
      }

      const resolvedMime = resolveAcceptedDocumentMime(buffer, declaredMime, fileName);
      if (!resolvedMime) {
        res.status(400).json({
          error: 'Arquivo inválido ou potencialmente inseguro. Envie uma imagem ou documento PDF.',
        });
        return;
      }

      try {
        const documentMeta = loanRepository.saveDocument(
          req.params.id,
          category,
          fileName,
          resolvedMime,
          buffer,
        );
        const updated = loanRepository.getApplicationById(req.params.id);
        res.status(201).json({ document: documentMeta, application: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar documento.' });
      }
    },
  );

  app.use(express.json({ limit: '50mb' }));

  // --- PUBLIC ROUTES (no PII exposed) ---
  app.get('/api/public/settings', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      settings: loanRepository.getSettings(),
    });
  });

  app.post('/api/public/simulate', (req, res) => {
    const { amount, installments, amortizationModel, preferredDueDay } = req.body ?? {};
    const settings = loanRepository.getSettings();
    const result = simulateLoan(
      { amount, installments, amortizationModel, preferredDueDay },
      settings.financial,
    );
    res.json({ simulation: result });
  });

  app.get('/api/public/invites/:code', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const invite = loanRepository.getInviteByCode(req.params.code);
    if (!invite) {
      res.status(404).json({ error: 'Link exclusivo inválido ou desativado.' });
      return;
    }
    res.json({ invite, settings: loanRepository.getSettings() });
  });

  app.post('/api/public/applications', async (req, res) => {
    const { applicant, simulationInput, inviteCode, referralCode } = req.body ?? {};
    const validation = validateApplicantProfile(applicant ?? {});
    if (!validation.valid) {
      res.status(400).json({ error: 'Corrija os campos obrigatórios antes de prosseguir.', errors: validation.errors });
      return;
    }
    const rawSim = simulationInput ?? {};
    const sanitizedSimInput = {
      amount: rawSim.amount,
      installments: rawSim.installments,
      amortizationModel: rawSim.amortizationModel,
      preferredDueDay: rawSim.preferredDueDay ?? 10,
    };
    const created = loanRepository.createApplication(applicant, sanitizedSimInput, inviteCode);
    if (typeof referralCode === 'string' && referralCode.trim()) {
      try { await attributeReferral(created.id, referralCode, applicant.cpf); }
      catch (error) { console.error('Referral attribution failed:', error); }
    }
    const clientToken = signSessionToken({
      role: 'CLIENT',
      subject: created.id,
      displayName: created.applicant.fullName,
    });
    const returnToken = signClientReturnToken(created.id);
    setClientSessionCookie(req, res, returnToken);
    res.status(201).json({ application: created, clientToken, returnToken });
  });

  // --- CLIENT AREA AUTH & PROTECTED ACTIONS ---
  app.post('/api/client/auth/lookup', (req, res) => {
    const { protocol, cpf, birthDate } = req.body ?? {};
    if (!protocol || !cpf || !birthDate) {
      res.status(400).json({ error: 'Informe protocolo, CPF e data de nascimento.' });
      return;
    }
    const found = loanRepository.findApplicationByCredentials(String(protocol), String(cpf), String(birthDate));
    if (!found) {
      res.status(401).json({ error: 'Solicitação não localizada ou dados de verificação inválidos.' });
      return;
    }
    const clientToken = signSessionToken({
      role: 'CLIENT',
      subject: found.id,
      displayName: found.applicant.fullName,
    });
    const returnToken = signClientReturnToken(found.id);
    setClientSessionCookie(req, res, returnToken);
    res.json({ application: found, clientToken, returnToken });
  });

  app.post('/api/client/adhesion-return', async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const bodyToken = typeof req.body?.returnToken === 'string' ? req.body.returnToken.trim() : undefined;
    const token = extractBearerToken(req) || bodyToken || cookies.cv_client_token;
    const claims = verifySessionToken(token);
    if (!claims || claims.role !== 'CLIENT') {
      res.status(401).json({
        error: 'Não localizamos sua sessão ativa neste navegador. Informe seu protocolo, CPF e data de nascimento para continuar para o contrato.',
      });
      return;
    }
    try {
      const updated = loanRepository.completeAdhesionViaReturn(claims.subject);
      await completeReferralOnReturn(updated.id, updated.applicant.cpf);
      const clientToken = signSessionToken({
        role: 'CLIENT',
        subject: updated.id,
        displayName: updated.applicant.fullName,
      });
      const returnToken = signClientReturnToken(updated.id);
      setClientSessionCookie(req, res, returnToken);
      res.json({ application: updated, clientToken, returnToken });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao concluir o retorno.';
      res.status(message.includes('Solicitação não encontrada') ? 404 : 503).json({ error: message });
    }
  });

  app.post('/api/client/session-resume', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const bodyToken = typeof req.body?.returnToken === 'string' ? req.body.returnToken.trim() : undefined;
    const token = extractBearerToken(req) || bodyToken || cookies.cv_client_token;
    const claims = verifySessionToken(token);
    if (!claims || claims.role !== 'CLIENT') {
      res.status(401).json({ error: 'Sessão não localizada.' });
      return;
    }
    const found = loanRepository.getApplicationById(claims.subject);
    if (!found) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }
    const clientToken = signSessionToken({
      role: 'CLIENT',
      subject: found.id,
      displayName: found.applicant.fullName,
    });
    const returnToken = signClientReturnToken(found.id);
    setClientSessionCookie(req, res, returnToken);
    res.json({ application: found, clientToken, returnToken });
  });

  app.get('/api/client/applications/:id/wallet', requireClientOrAdminAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const appRecord = loanRepository.getApplicationById(req.params.id);
      if (!appRecord) { res.status(404).json({ error: 'Solicitação não encontrada.' }); return; }
      const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol);
      const origin = process.env.APP_URL || `${forwardedProto}://${req.get('host')}`;
      const wallet = await getWalletSummary(req.params.id, appRecord.applicant.cpf, origin);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ wallet });
    } catch (error) {
      res.status(503).json({ error: error instanceof Error ? error.message : 'Carteira temporariamente indisponível.' });
    }
  });

  app.post('/api/client/applications/:id/wallet/withdrawals', requireClientOrAdminAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const withdrawal = await requestWalletWithdrawal(req.params.id, req.body?.amount, req.body?.pixKey, req.body?.pixKeyType);
      res.status(201).json({ withdrawal });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Não foi possível solicitar o saque.' });
    }
  });

  app.get('/api/client/applications/:id', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    const found = loanRepository.getApplicationById(req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }
    res.json({ application: found });
  });

  app.post('/api/client/applications/:id/documents/upload-url', requireClientOrAdminAuth, async (req: AuthenticatedRequest, res) => {
    const { category, fileName, mimeType } = req.body ?? {};
    if (!ALLOWED_CATEGORIES.has(category)) { res.status(400).json({ error: 'Categoria de documento inválida.' }); return; }
    try {
      const upload = await createDocumentUploadUrl(req.params.id, String(fileName || 'documento'), String(mimeType || 'application/octet-stream'));
      res.status(200).json(upload);
    } catch (error) {
      res.status(503).json({ error: error instanceof Error ? error.message : 'Armazenamento de documentos indisponível.' });
    }
  });

  app.post('/api/client/applications/:id/documents/confirm', requireClientOrAdminAuth, async (req: AuthenticatedRequest, res) => {
    const { category, fileName, storagePath } = req.body ?? {};
    if (!ALLOWED_CATEGORIES.has(category) || typeof storagePath !== 'string' || !storagePath.startsWith(`client-documents/${req.params.id}/`)) {
      res.status(400).json({ error: 'Dados do documento inválidos.' }); return;
    }
    try {
      const stored = await verifyStoredDocument(storagePath);
      const resolvedMime = resolveAcceptedDocumentMime(stored.head, stored.mimeType, String(fileName || stored.fileName));
      if (!resolvedMime) { res.status(400).json({ error: 'O arquivo não corresponde a uma imagem ou PDF válido.' }); return; }
      const documentMeta = loanRepository.saveDocument(req.params.id, category, String(fileName || stored.fileName), resolvedMime, Buffer.alloc(0), storagePath, stored.sizeBytes);
      const updated = loanRepository.getApplicationById(req.params.id);
      res.status(201).json({ document: documentMeta, application: updated });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Não foi possível confirmar o documento enviado.' });
    }
  });

  app.post('/api/client/applications/:id/documents', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    const { category, fileName, mimeType, base64Data } = req.body ?? {};
    if (!ALLOWED_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Categoria de documento inválida.' });
      return;
    }
    if (typeof base64Data !== 'string' || !base64Data.length) {
      res.status(400).json({ error: 'Arquivo vazio ou inválido.' });
      return;
    }
    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 35 * 1024 * 1024) {
      res.status(400).json({ error: 'O arquivo está vazio ou excede o limite de 35 MB neste modo.' });
      return;
    }

    const resolvedMime = resolveAcceptedDocumentMime(
      buffer,
      typeof mimeType === 'string' ? mimeType : undefined,
      typeof fileName === 'string' ? fileName : undefined,
    );
    if (!resolvedMime) {
      res.status(400).json({
        error: 'Arquivo inválido ou potencialmente inseguro. Envie uma imagem ou documento PDF.',
      });
      return;
    }

    try {
      const documentMeta = loanRepository.saveDocument(
        req.params.id,
        category,
        String(fileName || 'documento'),
        resolvedMime,
        buffer,
      );
      const updated = loanRepository.getApplicationById(req.params.id);
      res.status(201).json({ document: documentMeta, application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar documento.' });
    }
  });

  app.post('/api/client/applications/:id/documents/submit', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.markDocumentsSubmitted(req.params.id);
      res.json({
        application: updated,
        message: 'Documentação recebida! Sua solicitação será encaminhada para análise.',
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao enviar documentação.' });
    }
  });

  app.post('/api/client/applications/:id/fast-analysis', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.runFastAnalysis(req.params.id);
      const returnToken = signClientReturnToken(updated.id);
      setClientSessionCookie(req, res, returnToken);
      res.json({ application: updated, returnToken });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Não foi possível concluir a análise rápida.' });
    }
  });

  app.post('/api/client/applications/:id/contract/sign', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    const { fullNameConfirm, cpfConfirm, consentText } = req.body ?? {};
    try {
      const updated = loanRepository.signContract(req.params.id, {
        fullNameConfirm: String(fullNameConfirm || ''),
        cpfConfirm: String(cpfConfirm || ''),
        consentText: String(consentText || ''),
        ipMasked: maskClientIp(req.ip),
        userAgent: String(req.headers['user-agent'] || 'Navegador Web'),
      });
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Não foi possível assinar o contrato.' });
    }
  });

  app.post('/api/client/applications/:id/agree', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.recordClientProposalAgreement(req.params.id);
      const returnToken = signClientReturnToken(updated.id);
      setClientSessionCookie(req, res, returnToken);
      res.json({ application: updated, returnToken });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao registrar concordância.' });
    }
  });

  app.post('/api/client/applications/:id/bank-transfer', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    const appRecord = loanRepository.getApplicationById(req.params.id);
    if (!appRecord) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }
    const validation = validateBankTransferDetails(req.body ?? {}, appRecord.applicant.cpf);
    if (!validation.valid) {
      res.status(400).json({ error: 'Verifique os dados bancários e chave Pix informados.', errors: validation.errors });
      return;
    }
    const rawPixType = String(req.body.pixKeyType || 'CPF').toUpperCase();
    const pixKeyType = (['CPF', 'TELEFONE', 'EMAIL', 'ALEATORIA'].includes(rawPixType)
      ? rawPixType
      : 'CPF') as 'CPF' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA';
    try {
      const updated = loanRepository.saveBankTransferDetails(req.params.id, {
        holderName: String(req.body.holderName).trim(),
        holderCpf: String(req.body.holderCpf),
        bankCodeAndName: String(req.body.bankCodeAndName).trim(),
        agency: String(req.body.agency).trim(),
        accountNumber: String(req.body.accountNumber).trim(),
        accountType: req.body.accountType,
        pixKeyType,
        pixKey: String(req.body.pixKey || '').trim(),
      });
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar dados para saque.' });
    }
  });

  app.post('/api/client/applications/:id/service-fee/action', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    const { action, receiptReference } = req.body ?? {};
    if (action !== 'OPEN_LINK' && action !== 'SUBMIT_RECEIPT') {
      res.status(400).json({ error: 'Ação inválida.' });
      return;
    }
    try {
      const updated = loanRepository.recordServiceFeeClientAction(req.params.id, action, receiptReference);
      const returnToken = signClientReturnToken(updated.id);
      setClientSessionCookie(req, res, returnToken);
      res.json({ application: updated, returnToken });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao registrar ação.' });
    }
  });

  app.post('/api/client/applications/:id/notifications/read', requireClientOrAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.markNotificationsRead(req.params.id);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro.' });
    }
  });

  // --- ADMIN AUTH ROUTES ---
  app.get('/api/admin/auth/status', (_req, res) => {
    res.json({
      configuredViaEnv: isEnvPasscodeConfigured(),
      claimed: isAdminClaimed(),
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    const { passcode, adminName } = req.body ?? {};
    const result = claimFirstRunAdmin(String(passcode || ''), String(adminName || 'Administrador CredVance'));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const adminToken = signSessionToken({
      role: 'ADMIN',
      subject: 'admin',
      displayName: String(adminName || 'Administrador CredVance').trim(),
    });
    res.status(201).json({ adminToken, adminName: String(adminName || 'Administrador CredVance').trim() });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const { passcode } = req.body ?? {};
    const verified = verifyAdminPasscode(String(passcode || ''));
    if (!verified.valid) {
      res.status(401).json({ error: 'Credencial administrativa inválida.' });
      return;
    }
    const adminToken = signSessionToken({
      role: 'ADMIN',
      subject: 'admin',
      displayName: verified.adminName,
    });
    res.json({ adminToken, adminName: verified.adminName });
  });

  // --- ADMIN PROTECTED ROUTES ---
  app.get('/api/admin/wallet/profiles', requireAdminAuth, async (_req, res) => {
    try { res.json({ profiles: await listWalletProfiles() }); }
    catch (error) { res.status(503).json({ error: error instanceof Error ? error.message : 'Não foi possível carregar as carteiras.' }); }
  });

  app.get('/api/admin/wallet/withdrawals', requireAdminAuth, async (_req, res) => {
    try { res.json({ withdrawals: await listAllWithdrawals() }); }
    catch (error) { res.status(503).json({ error: error instanceof Error ? error.message : 'Não foi possível carregar os saques.' }); }
  });

  app.post('/api/admin/wallet/withdrawals/:id/status', requireAdminAuth, async (req: AuthenticatedRequest, res) => {
    const status = String(req.body?.status || '') as WithdrawalStatus;
    try { res.json({ withdrawal: await updateWithdrawalStatus(req.params.id, status, req.session!.displayName) }); }
    catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Não foi possível atualizar o saque.' }); }
  });

  app.get('/api/admin/dashboard', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const periodDays = Number(req.query.period) || 30;
    const applications = loanRepository.listApplications();
    const stats = loanRepository.getDashboardStats(periodDays);
    const settings = loanRepository.getSettings();
    const inviteLinks = loanRepository.listInviteLinks();
    res.json({ stats, applications, settings, inviteLinks, adminName: req.session?.displayName });
  });

  app.post('/api/admin/invites', requireAdminAuth, (req, res) => {
    try {
      const created = loanRepository.createInviteLink(req.body ?? {});
      res.status(201).json({ invite: created, inviteLinks: loanRepository.listInviteLinks() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar link exclusivo.' });
    }
  });

  app.post('/api/admin/invites/:id/toggle', requireAdminAuth, (req, res) => {
    try {
      const updated = loanRepository.toggleInviteLink(req.params.id);
      res.json({ invite: updated, inviteLinks: loanRepository.listInviteLinks() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar link.' });
    }
  });

  app.get('/api/admin/applications/:id', requireAdminAuth, (req, res) => {
    const appRecord = loanRepository.getApplicationById(req.params.id);
    if (!appRecord) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }
    res.json({ application: appRecord });
  });

  app.get('/api/admin/applications/:id/documents/:docId', requireAdminAuth, async (req, res) => {
    const meta = loanRepository.getDocumentMeta(req.params.id, req.params.docId);
    if (meta?.storagePath) {
      try { const url = await createDocumentDownloadUrl(meta.storagePath); res.redirect(302, url); }
      catch { res.status(503).json({ error: 'Não foi possível acessar o arquivo no Supabase Storage.' }); }
      return;
    }
    const blob = loanRepository.getDocumentBlob(req.params.id, req.params.docId);
    if (!blob) {
      res.status(404).json({ error: 'Documento não encontrado.' });
      return;
    }
    const safeDownloadName = blob.fileName.replace(/["\\\r\n/]/g, '_');
    const safeInlineTypes = new Set([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
    ]);
    const disposition = safeInlineTypes.has(blob.mimeType.toLowerCase()) ? 'inline' : 'attachment';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', blob.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeDownloadName}"`);
    res.send(blob.buffer);
  });

  app.post('/api/admin/applications/:id/analyze', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.startAnalysis(req.params.id, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro na operação.' });
    }
  });

  app.post('/api/admin/applications/:id/request-documents', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.requestDocuments(
        req.params.id,
        req.session!.displayName,
        String(req.body?.note || ''),
        Array.isArray(req.body?.requiredDocuments) ? req.body.requiredDocuments : undefined,
      );
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao solicitar documentos.' });
    }
  });

  app.post('/api/admin/applications/:id/approve', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.approveApplication(req.params.id, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao aprovar proposta.' });
    }
  });

  app.post('/api/admin/applications/:id/reject', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.rejectApplication(
        req.params.id,
        req.session!.displayName,
        String(req.body?.reason || ''),
      );
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao recusar proposta.' });
    }
  });

  app.post('/api/admin/applications/:id/contract/generate', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.generateContract(req.params.id, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao gerar contrato.' });
    }
  });

  app.post('/api/admin/applications/:id/contract/send', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.sendContract(req.params.id, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao enviar contrato.' });
    }
  });

  app.post('/api/admin/applications/:id/disbursement/authorize', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.authorizeDisbursement(req.params.id, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao autorizar liberação.' });
    }
  });

  app.post('/api/admin/applications/:id/disbursement/confirm', requireAdminAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = loanRepository.confirmDisbursement(req.params.id, req.session!.displayName);
      await creditLoanDisbursement(updated.id, updated.simulation.netAmount);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao confirmar transferência.' });
    }
  });

  app.post('/api/admin/applications/:id/service-fee', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const { status } = req.body ?? {};
    if (!Object.values(ServiceFeeStatus).includes(status)) {
      res.status(400).json({ error: 'Status de taxa inválido.' });
      return;
    }
    try {
      const updated = loanRepository.updateServiceFeeStatusAdmin(req.params.id, status, req.session!.displayName);
      res.json({ application: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar taxa.' });
    }
  });

  app.put('/api/admin/settings', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const payload = req.body ?? {};
    const rawPaymentLink = payload?.financial?.serviceFeePaymentLink;
    if (typeof rawPaymentLink === 'string') {
      const normalized = normalizeExternalUrl(rawPaymentLink);
      if (!isSafeHttpUrl(normalized)) {
        res.status(400).json({ error: 'O link de pagamento deve ser um endereço válido (ex.: https://pay.seucheckout.com).' });
        return;
      }
      payload.financial.serviceFeePaymentLink = normalized;
    }
    const updated = loanRepository.updateSettings(payload, req.session!.displayName);
    res.json({ settings: updated });
  });

  // Ensure oversized payloads or malformed JSON on API routes always return structured JSON (never raw HTML)
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 500;
    if (status === 413) {
      res.status(413).json({ error: 'O arquivo enviado ultrapassa o limite do servidor. Tente novamente.' });
      return;
    }
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({ error: 'Requisição malformada.' });
      return;
    }
    next(err);
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

if (process.env.VERCEL !== '1') {
  createExpressApp().then((app) => {
    const port = Number(process.env.PORT) || 3000;
    app.listen(port, '0.0.0.0', () => console.log(`CREDVANCE server listening on http://0.0.0.0:${port}`));
  }).catch((error) => {
    console.error('Failed to start CREDVANCE:', error);
    process.exitCode = 1;
  });
}
