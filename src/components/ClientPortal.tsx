import {
  AlertCircle,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileSignature,
  FileText,
  Info,
  Lock,
  LogOut,
  RefreshCw,
  Upload,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { scrollToTopImmediate } from '../utils/scroll';
import {
  AMORTIZATION_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  DocumentCategory,
  LOAN_STATUS_LABELS,
  LOAN_STATUS_ORDER,
  LoanApplication,
  LoanStatus,
  PlatformSettings,
  SERVICE_FEE_STATUS_LABELS,
  ServiceFeeStatus,
} from '../shared/types';
import {
  formatCEP,
  formatCPF,
  formatCurrencyBRL,
  formatPercentBR,
  formatPhone,
  maskCpf,
  validateBankTransferDetails,
} from '../shared/validation';
import { uploadApplicationDocument } from '../utils/documentUpload';
import { downloadContractPdf } from '../utils/pdfContract';
import { ClientWalletPanel } from './ClientWalletPanel';

interface ClientPortalProps {
  settings: PlatformSettings;
  activeApplication: LoanApplication | null;
  clientToken: string | null;
  onSessionChange: (app: LoanApplication | null, token: string | null) => void;
}

export const ClientPortal: React.FC<ClientPortalProps> = ({
  settings,
  activeApplication,
  clientToken,
  onSessionChange,
}) => {
  // Lookup login form
  const [protocol, setProtocol] = useState('');
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Contract signature form
  const [signName, setSignName] = useState('');
  const [signCpf, setSignCpf] = useState('');
  const [signConsentCheck, setSignConsentCheck] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  // Bank transfer & Pix withdrawal form
  const [holderName, setHolderName] = useState('');
  const [holderCpf, setHolderCpf] = useState('');
  const [bankCodeAndName, setBankCodeAndName] = useState('');
  const [agency, setAgency] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState<'CORRENTE' | 'POUPANCA'>('CORRENTE');
  const [pixKeyType, setPixKeyType] = useState<'CPF' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA'>('CPF');
  const [pixKey, setPixKey] = useState('');
  const [bankConfirmModal, setBankConfirmModal] = useState(false);
  const [bankErrors, setBankErrors] = useState<Record<string, string>>({});
  const [bankSubmitError, setBankSubmitError] = useState<string | null>(null);

  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploadingPendingCat, setUploadingPendingCat] = useState<DocumentCategory | null>(null);
  const wasLoggedInRef = useRef(Boolean(activeApplication && clientToken));
  const resumeAttemptRef = useRef(false);

  useEffect(() => {
    const isLoggedIn = Boolean(activeApplication && clientToken);
    if (!wasLoggedInRef.current && isLoggedIn) {
      scrollToTopImmediate();
    }
    wasLoggedInRef.current = isLoggedIn;
  }, [activeApplication, clientToken]);

  useEffect(() => {
    if (activeApplication || clientToken || resumeAttemptRef.current) return;
    let returnToken: string | null = null;
    try { returnToken = sessionStorage.getItem('cv_adhesion_token') || localStorage.getItem('cv_client_return_ref'); } catch { returnToken = null; }
    if (!returnToken) return;
    resumeAttemptRef.current = true;
    setIsLoading(true);
    fetch('/api/client/session-resume', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${returnToken}` },
      body: JSON.stringify({ returnToken }),
    }).then(async (res) => {
      const data = await res.json();
      if (res.ok && data.application && data.clientToken) {
        if (data.returnToken) {
          try { sessionStorage.setItem('cv_adhesion_token', data.returnToken); localStorage.setItem('cv_client_return_ref', data.returnToken); } catch { /* storage unavailable */ }
        }
        onSessionChange(data.application, data.clientToken);
      } else if (res.status === 401 || res.status === 404) {
        try { sessionStorage.removeItem('cv_adhesion_token'); localStorage.removeItem('cv_client_return_ref'); } catch { /* storage unavailable */ }
      }
    }).catch(() => undefined).finally(() => setIsLoading(false));
  }, [activeApplication, clientToken, onSessionChange]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/client/auth/lookup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ protocol, cpf, birthDate }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Solicitação não encontrada.');
        return;
      }
      if (data.returnToken) {
        try {
          sessionStorage.setItem('cv_adhesion_token', data.returnToken);
          localStorage.setItem('cv_client_return_ref', data.returnToken);
        } catch {
          // ignore storage errors
        }
      }
      onSessionChange(data.application, data.clientToken);
    } catch {
      setAuthError('Erro ao consultar sua solicitação.');
    } finally {
      setIsLoading(false);
    }
  };

  const refreshApplication = async () => {
    if (!activeApplication || !clientToken) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/client/applications/${activeApplication.id}`, {
        headers: { Authorization: `Bearer ${clientToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        onSessionChange(data.application, clientToken);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeApplication || !clientToken) return;
    setSignError(null);
    if (!signConsentCheck) {
      setSignError('Marque a confirmação de leitura e concordância integral com as cláusulas do contrato.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch(`/api/client/applications/${activeApplication.id}/contract/sign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
        body: JSON.stringify({
          fullNameConfirm: signName,
          cpfConfirm: signCpf,
          consentText: 'LI E ESTOU DE ACORDO',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSignError(data.error || 'Não foi possível formalizar a assinatura.');
        return;
      }
      onSessionChange(data.application, clientToken);
      setActionMessage('Formalização eletrônica registrada com sucesso.');
    } catch {
      setSignError('Erro de comunicação ao formalizar o contrato.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleValidateBankBeforeConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeApplication) return;
    setBankSubmitError(null);
    const validation = validateBankTransferDetails(
      { holderName, holderCpf, bankCodeAndName, agency, accountNumber, accountType, pixKeyType, pixKey },
      activeApplication.applicant.cpf,
    );
    setBankErrors(validation.errors as Record<string, string>);
    if (!validation.valid) {
      setBankSubmitError('Corrija os campos bancários e a chave Pix destacados antes de confirmar.');
      return;
    }
    setBankConfirmModal(true);
  };

  const handleConfirmBankSubmit = async () => {
    if (!activeApplication || !clientToken) return;
    setIsLoading(true);
    setBankConfirmModal(false);
    try {
      const res = await fetch(`/api/client/applications/${activeApplication.id}/bank-transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
        body: JSON.stringify({
          holderName,
          holderCpf,
          bankCodeAndName,
          agency,
          accountNumber,
          accountType,
          pixKeyType,
          pixKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBankSubmitError(data.error || 'Erro ao enviar dados para saque.');
        return;
      }
      onSessionChange(data.application, clientToken);
      setActionMessage('Saque solicitado via Pix! Seu pedido está em processamento com prazo de até 24 horas.');
    } catch {
      setBankSubmitError('Erro ao salvar dados para saque.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenPaymentLink = async () => {
    if (!activeApplication || !clientToken) return;
    const res = await fetch(`/api/client/applications/${activeApplication.id}/service-fee/action`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${clientToken}`,
      },
      body: JSON.stringify({ action: 'OPEN_LINK' }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.returnToken) {
        try {
          sessionStorage.setItem('cv_adhesion_token', data.returnToken);
          localStorage.setItem('cv_client_return_ref', data.returnToken);
        } catch {
          // ignore storage errors
        }
      }
      onSessionChange(data.application, clientToken);
    }
  };

  const handlePendingDocUpload = async (category: DocumentCategory, file: File | undefined) => {
    if (!file || !activeApplication || !clientToken) return;
    setUploadingPendingCat(category);
    setActionError(null);
    try {
      const uploaded = await uploadApplicationDocument({ applicationId: activeApplication.id, clientToken, category, file });
      const submitRes = await fetch(`/api/client/applications/${activeApplication.id}/documents/submit`, {
        method: 'POST', headers: { Authorization: `Bearer ${clientToken}` },
      });
      if (!submitRes.ok) {
        const submitData = await submitRes.json().catch(() => ({}));
        throw new Error(submitData.error || 'Documento enviado, mas não foi possível concluir o envio para análise.');
      }
      onSessionChange(uploaded.application, clientToken);
      await refreshApplication();
      setActionMessage('Documento recebido! Sua solicitação retornou para análise.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao enviar o documento para análise.');
    } finally {
      setUploadingPendingCat(null);
    }
  };

  // --- UNAUTHENTICATED LOGIN VIEW ---
  if (!activeApplication || !clientToken) {
    return (
      <main className="mx-auto max-w-xl px-3.5 py-10 sm:py-14 sm:px-6">
        <div className="rounded-2xl border border-[#292929] bg-[#171717] p-5 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#FFD400]">
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>Área Individual Protegida</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Acessar minha solicitação</h1>
            <p className="text-sm sm:text-base text-neutral-300 leading-relaxed">
              Informe o número de protocolo, CPF e data de nascimento do titular para acompanhar sua proposta.
            </p>
          </div>

          {authError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 p-3.5 text-sm text-red-200">
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleLookup} className="space-y-4">
            <div>
              <label htmlFor="client-protocol" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Número de protocolo
              </label>
              <input
                id="client-protocol"
                type="text"
                required
                value={protocol}
                onChange={(e) => setProtocol(e.target.value)}
                placeholder="Ex.: CV-2026-1003"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="client-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CPF do titular
              </label>
              <input
                id="client-cpf"
                type="text"
                inputMode="numeric"
                required
                value={cpf}
                onChange={(e) => setCpf(formatCPF(e.target.value))}
                placeholder="000.000.000-00"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="client-birth" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Data de nascimento
              </label>
              <input
                id="client-birth"
                type="date"
                required
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full min-h-[50px] rounded-lg bg-[#FFD400] px-5 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
            >
              {isLoading ? 'Verificando dados...' : 'Consultar minha solicitação'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  // --- AUTHENTICATED CLIENT PORTAL ---
  const currentStepIndex = LOAN_STATUS_ORDER.indexOf(activeApplication.status);
  const isRejected = activeApplication.status === LoanStatus.RECUSADA;
  const contractAvailable = Boolean(activeApplication.contract);
  const contractSigned = Boolean(activeApplication.contract?.signature);

  return (
    <main className="mx-auto max-w-6xl px-3.5 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#292929] pb-5">
        <div className="min-w-0">
          <p className="text-sm text-neutral-400 font-mono-num break-words">
            Protocolo {activeApplication.protocol} · CPF {maskCpf(activeApplication.applicant.cpf)}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 break-words">
            Olá, {activeApplication.applicant.fullName}
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={refreshApplication}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-[#292929] bg-[#171717] px-4 py-2 text-sm font-semibold text-neutral-200 hover:border-[#FFD400] cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem('cv_adhesion_token');
                localStorage.removeItem('cv_client_return_ref');
              } catch {
                // ignore storage errors
              }
              onSessionChange(null, null);
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-[#292929] bg-[#171717] px-4 py-2 text-sm font-semibold text-neutral-300 hover:text-white cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sair
          </button>
        </div>
      </div>

      {actionMessage && (
        <div role="status" className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-sm sm:text-base text-emerald-200">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{actionMessage}</span>
        </div>
      )}

      <ClientWalletPanel applicationId={activeApplication.id} token={clientToken} />

      {/* Current status overview */}
      <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-neutral-400">Situação atual da proposta</p>
            <h2 className="text-xl sm:text-2xl font-bold text-[#FFD400] break-words" data-testid="client-current-status">
              {LOAN_STATUS_LABELS[activeApplication.status]}
            </h2>
          </div>
          <span className="text-sm text-neutral-400 font-mono-num">
            Atualizado em {new Date(activeApplication.updatedAt).toLocaleString('pt-BR')}
          </span>
        </div>

        {isRejected ? (
          <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-sm sm:text-base text-red-200">
            <strong>Motivo registrado na análise:</strong> {activeApplication.rejectionReason}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {LOAN_STATUS_ORDER.map((st, idx) => {
              const effectiveIdx =
                activeApplication.status === LoanStatus.DOCUMENTACAO_PENDENTE
                  ? 1
                  : currentStepIndex;
              const completed = effectiveIdx >= idx;
              const isCurrent = activeApplication.status === st;
              return (
                <div
                  key={st}
                  className={`rounded-lg border p-3 text-sm transition-colors min-w-0 ${
                    isCurrent
                      ? 'border-[#FFD400] bg-[#FFD400]/15 text-[#FFD400] font-bold'
                      : completed
                        ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-300'
                        : 'border-[#292929] bg-[#080808] text-neutral-500'
                  }`}
                >
                  <span className="leading-snug block break-words">{LOAN_STATUS_LABELS[st]}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 24h Withdrawal Processing Banner / Disbursed Confirmation */}
      {activeApplication.status === LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO && (
        <section className="rounded-2xl border border-[#FFD400]/50 bg-[#171717] p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Clock className="h-6 w-6 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#FFD400]">
                Saque em processamento — Prazo de até 24 horas para cair via Pix
              </h2>
              <p className="text-xs sm:text-sm text-neutral-300 mt-1">
                Valor programado:{' '}
                <strong className="text-emerald-400 font-mono-num">
                  {formatCurrencyBRL(
                    activeApplication.simulation.netAmount +
                      (settings.financial.serviceFeeEnabled ? activeApplication.serviceFee.amount : 0),
                  )}
                </strong>{' '}
                {settings.financial.serviceFeeEnabled
                  ? `(inclui reembolso integral de ${formatCurrencyBRL(activeApplication.serviceFee.amount)} da taxa de adesão)`
                  : ''}
                {activeApplication.bankTransfer?.pixKey
                  ? ` · Chave Pix: ${activeApplication.bankTransfer.pixKey}`
                  : ''}
              </p>
            </div>
          </div>
        </section>
      )}

      {activeApplication.status === LoanStatus.EMPRESTIMO_LIBERADO && (
        <section className="rounded-2xl border border-emerald-500/40 bg-emerald-950/20 p-6 flex items-start gap-3">
          <CheckCircle2 className="h-6 w-6 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-base sm:text-lg font-bold text-emerald-300">
              Pix realizado — Empréstimo liberado!
            </h2>
            <p className="text-xs sm:text-sm text-neutral-200 mt-1">
              Transferência confirmada em{' '}
              {activeApplication.disbursedAt
                ? new Date(activeApplication.disbursedAt).toLocaleString('pt-BR')
                : 'processo concluído'}{' '}
              para a chave Pix <strong className="font-mono-num">{activeApplication.bankTransfer?.pixKey}</strong>.
            </p>
          </div>
        </section>
      )}

      {/* Pending documents action if requested by admin */}
      {activeApplication.status === LoanStatus.DOCUMENTACAO_PENDENTE && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-6 space-y-4">
          <h2 className="text-lg font-bold text-amber-300">Documentação pendente solicitada</h2>
          <p className="text-sm text-neutral-200">{activeApplication.pendingDocumentsNote}</p>
          {actionError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeApplication.requiredDocuments.map((cat) => (
              <label
                key={cat}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#292929] bg-[#080808] p-3 text-xs cursor-pointer hover:border-[#FFD400]"
              >
                <span className="text-neutral-200 font-medium">{DOCUMENT_CATEGORY_LABELS[cat]}</span>
                <span className="inline-flex items-center gap-1.5 text-[#FFD400] font-semibold shrink-0">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingPendingCat === cat ? 'Enviando...' : 'Enviar'}
                </span>
                <input
                  type="file"
                  accept="image/*,.pdf,application/pdf,.heic,.heif,.avif,.bmp,.tiff,.tif,.gif,.webp,.dng,.raw,.cr2,.cr3,.nef,.arw,.orf,.rw2,.svg"
                  onChange={(e) => {
                    handlePendingDocUpload(cat, e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {/* Grid: Notifications + Simulation + Profile */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Notifications */}
        <section className="lg:col-span-5 rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
          <div className="flex items-center gap-2 text-white">
            <Bell className="h-4 w-4 text-[#FFD400]" aria-hidden="true" />
            <h2 className="text-base font-bold">Notificações da plataforma</h2>
          </div>
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {activeApplication.notifications.map((n) => (
              <div key={n.id} className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#FFD400]">{n.title}</span>
                  <span className="text-[11px] text-neutral-500 font-mono-num">
                    {new Date(n.timestamp).toLocaleString('pt-BR')}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-200">{n.message}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Proposal & Registration Summary */}
        <section className="lg:col-span-7 rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-6 space-y-5 min-w-0">
          <h2 className="text-base font-bold text-white">Resumo da proposta e dados cadastrais</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-[#292929] pb-4 text-sm">
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Valor solicitado</span>
              <strong className="font-mono-num text-white break-words">{formatCurrencyBRL(activeApplication.simulation.requestedAmount)}</strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Valor líquido</span>
              <strong className="font-mono-num text-[#FFD400] break-words">{formatCurrencyBRL(activeApplication.simulation.netAmount)}</strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Parcelas</span>
              <strong className="font-mono-num text-white break-words">
                {activeApplication.simulation.installments}x de {formatCurrencyBRL(activeApplication.simulation.installmentValue)}
              </strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Taxa de juros</span>
              <strong className="font-mono-num text-neutral-200 break-words">{formatPercentBR(activeApplication.simulation.monthlyInterestRate)} a.m.</strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Melhor dia de vencimento</span>
              <strong className="font-mono-num text-white break-words">
                Todo dia {String(activeApplication.simulation.preferredDueDay ?? (activeApplication.simulation.schedule[0]?.dueDate.split('-')[2] || '10')).padStart(2, '0')}
                {activeApplication.simulation.schedule[0]
                  ? ` (1ª em ${activeApplication.simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                  : ''}
              </strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">CET</span>
              <strong className="font-mono-num text-neutral-200 break-words">{formatPercentBR(activeApplication.simulation.annualCet)} a.a.</strong>
            </div>
            <div className="min-w-0">
              <span className="block text-xs text-neutral-400">Amortização</span>
              <strong className="text-neutral-200 text-xs break-words">{AMORTIZATION_LABELS[activeApplication.simulation.amortizationModel]}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-neutral-300">
            <p className="min-w-0 break-all"><span className="text-neutral-500">E-mail:</span> {activeApplication.applicant.email}</p>
            <p className="min-w-0 break-words"><span className="text-neutral-500">Telefone:</span> {formatPhone(activeApplication.applicant.phone)}</p>
            <p className="min-w-0 break-words"><span className="text-neutral-500">Ocupação:</span> {activeApplication.applicant.occupation}</p>
            <p className="min-w-0 break-words"><span className="text-neutral-500">Renda declarada:</span> {formatCurrencyBRL(activeApplication.applicant.monthlyIncome)}</p>
            <p className="sm:col-span-2 min-w-0 break-words">
              <span className="text-neutral-500">Endereço:</span>{' '}
              {activeApplication.applicant.street}, {activeApplication.applicant.number} — {activeApplication.applicant.neighborhood}, {activeApplication.applicant.city}/{activeApplication.applicant.state} · CEP {formatCEP(activeApplication.applicant.cep)}
            </p>
            <p className="sm:col-span-2 min-w-0 break-words">
              <span className="text-neutral-500">Documentos enviados:</span>{' '}
              {activeApplication.documents.length > 0
                ? activeApplication.documents.map((d) => d.fileName).join(' · ')
                : 'Nenhum documento anexado.'}
            </p>
          </div>
        </section>
      </div>

      {/* Taxa de Adesão (reimbursed with Pix loan deposit) */}
      {settings.financial.serviceFeeEnabled && (
        <section className="rounded-2xl border border-[#FFD400]/40 bg-[#171717] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold text-[#FFD400] uppercase">
                <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Taxa de Adesão (100% reembolsada com o empréstimo)</span>
              </div>
              <p className="text-sm text-neutral-200 mt-1 leading-relaxed break-words">
                Valor da taxa: <strong className="text-[#FFD400] font-mono-num">{formatCurrencyBRL(settings.financial.serviceFeeAmount)}</strong> · Situação:{' '}
                <strong className="text-white">{SERVICE_FEE_STATUS_LABELS[activeApplication.serviceFee.status]}</strong> · Total a receber via Pix:{' '}
                <strong className="text-emerald-400 font-mono-num">
                  {formatCurrencyBRL(activeApplication.simulation.netAmount + settings.financial.serviceFeeAmount)}
                </strong>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-neutral-300 leading-relaxed">
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
              <p className="break-words"><strong className="text-white">Descrição:</strong> {settings.financial.serviceFeeDescription}</p>
              <p className="break-words"><strong className="text-white">Finalidade:</strong> {settings.financial.serviceFeePurpose}</p>
            </div>
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
              <p className="break-words"><strong className="text-white">Condições:</strong> {settings.financial.serviceFeeConditions}</p>
              <p className="break-words"><strong className="text-white">Reembolso integral:</strong> {settings.financial.serviceFeeRefundPolicy}</p>
            </div>
          </div>

          {activeApplication.serviceFee.status !== ServiceFeeStatus.CONFIRMADO &&
            activeApplication.serviceFee.status !== ServiceFeeStatus.REEMBOLSADO && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                {settings.financial.serviceFeePaymentLink ? (
                  <a
                    href={settings.financial.serviceFeePaymentLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleOpenPaymentLink}
                    className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-5 py-3 text-sm sm:text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors text-center"
                  >
                    PAGAR TAXA DE ADESÃO
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <p className="text-sm text-amber-300">
                    Link de pagamento ainda não configurado no painel administrativo.
                  </p>
                )}

                <p className="text-sm text-neutral-300 leading-relaxed">
                  Após pagar pelo link ao lado, o gateway redireciona automaticamente para a página do seu contrato.
                </p>
              </div>
            )}
        </section>
      )}

      {/* Contract Viewer & Electronic Signature */}
      {contractAvailable && activeApplication.contract && (
        <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[#FFD400] text-sm font-semibold">
                <FileSignature className="h-4 w-4" aria-hidden="true" />
                <span>Contrato {activeApplication.contract.contractNumber}</span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
                Instrumento de Empréstimo Pessoal
              </h2>
              <p className="text-xs sm:text-sm text-neutral-400 font-mono-num break-all">
                Integridade SHA-256: {activeApplication.contract.documentHashSha256}
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadContractPdf(activeApplication, activeApplication.contract!)}
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#080808] px-4 py-2.5 text-sm font-bold text-white hover:border-[#FFD400] hover:text-[#FFD400] transition-colors cursor-pointer shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Baixar PDF do Contrato
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto rounded-xl border border-[#292929] bg-[#080808] p-4 sm:p-5 space-y-5 text-sm sm:text-base text-neutral-300 leading-relaxed">
            {activeApplication.contract.sections.map((sec) => (
              <div key={sec.title} className="space-y-1.5">
                <h3 className="font-bold text-white">{sec.title}</h3>
                <p className="whitespace-pre-line text-neutral-300">{sec.body}</p>
              </div>
            ))}
          </div>

          {contractSigned && activeApplication.contract.signature ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-sm text-emerald-200 space-y-1">
              <p className="font-bold text-emerald-300">Contrato formalizado eletronicamente</p>
              <p>
                Signatário: {activeApplication.contract.signature.signedByName} ({activeApplication.contract.signature.signedByCpfMasked})
              </p>
              <p className="font-mono-num">
                Data/hora: {new Date(activeApplication.contract.signature.signedAt).toLocaleString('pt-BR')} · Consentimento: "{activeApplication.contract.signature.consentText}"
              </p>
            </div>
          ) : (
            <form onSubmit={handleSignContract} className="rounded-xl border border-[#FFD400]/40 bg-[#080808] p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-2.5 text-sm text-neutral-300 leading-relaxed">
                <Info className="h-5 w-5 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  Para formalizar a assinatura eletrônica, confirme sua identidade digitando seu nome completo e CPF exatamente conforme o cadastro, e registre seu consentimento expresso.
                </p>
              </div>

              {signError && (
                <p role="alert" className="text-sm text-red-400 font-medium">{signError}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sign-name" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Confirme seu nome completo
                  </label>
                  <input
                    id="sign-name"
                    type="text"
                    required
                    value={signName}
                    onChange={(e) => setSignName(e.target.value)}
                    placeholder={activeApplication.applicant.fullName}
                    className="w-full rounded-lg border border-[#292929] bg-[#171717] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sign-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Confirme seu CPF
                  </label>
                  <input
                    id="sign-cpf"
                    type="text"
                    inputMode="numeric"
                    required
                    value={signCpf}
                    onChange={(e) => setSignCpf(formatCPF(e.target.value))}
                    placeholder="000.000.000-00"
                    className="w-full rounded-lg border border-[#292929] bg-[#171717] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 text-sm text-neutral-200 leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={signConsentCheck}
                  onChange={(e) => setSignConsentCheck(e.target.checked)}
                  className="mt-0.5 h-5 w-5 accent-[#FFD400] shrink-0"
                />
                <span>
                  Declaro que li integralmente as cláusulas contratuais, o CET, o cronograma de parcelas e concordo com a formalização eletrônica deste instrumento.
                </span>
              </label>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
              >
                LI E ESTOU DE ACORDO
              </button>
            </form>
          )}
        </section>
      )}

      {/* Bank Transfer Details Form (after contract signed) */}
      {contractSigned && (
        <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-2 text-white">
            <Building2 className="h-5 w-5 text-[#FFD400]" aria-hidden="true" />
            <h2 className="text-lg font-bold">Dados bancários para recebimento</h2>
          </div>

          {activeApplication.bankTransfer ? (
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-neutral-300">
              <p className="min-w-0 break-words"><strong className="text-white">Titular:</strong> {activeApplication.bankTransfer.holderName}</p>
              <p className="min-w-0 break-words"><strong className="text-white">CPF do titular:</strong> {maskCpf(activeApplication.bankTransfer.holderCpf)}</p>
              <p className="min-w-0 break-words"><strong className="text-white">Banco:</strong> {activeApplication.bankTransfer.bankCodeAndName}</p>
              <p className="min-w-0 break-words"><strong className="text-white">Agência / Conta:</strong> {activeApplication.bankTransfer.agency} / {activeApplication.bankTransfer.accountNumber} ({activeApplication.bankTransfer.accountType})</p>
              <p className="sm:col-span-2 min-w-0 break-all"><strong className="text-white">Chave Pix:</strong> {activeApplication.bankTransfer.pixKey || 'Não informada'}</p>
            </div>
          ) : (
            <form onSubmit={handleValidateBankBeforeConfirm} className="space-y-4">
              <p className="text-sm text-neutral-300">
                Informe os dados bancários pertencentes exclusivamente ao titular do empréstimo (mesmo CPF do cadastro).
              </p>

              {bankSubmitError && (
                <p role="alert" className="text-sm text-red-400 font-medium">{bankSubmitError}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="bank-holder" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Nome do titular *
                  </label>
                  <input
                    id="bank-holder"
                    type="text"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder={activeApplication.applicant.fullName}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.holderName && <p className="mt-1 text-sm text-red-400">{bankErrors.holderName}</p>}
                </div>

                <div>
                  <label htmlFor="bank-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    CPF do titular *
                  </label>
                  <input
                    id="bank-cpf"
                    type="text"
                    inputMode="numeric"
                    value={holderCpf}
                    onChange={(e) => setHolderCpf(formatCPF(e.target.value))}
                    placeholder="000.000.000-00"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.holderCpf && <p className="mt-1 text-sm text-red-400">{bankErrors.holderCpf}</p>}
                </div>

                <div>
                  <label htmlFor="bank-name" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Banco *
                  </label>
                  <input
                    id="bank-name"
                    type="text"
                    value={bankCodeAndName}
                    onChange={(e) => setBankCodeAndName(e.target.value)}
                    placeholder="Ex.: 341 - Itaú Unibanco"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.bankCodeAndName && <p className="mt-1 text-sm text-red-400">{bankErrors.bankCodeAndName}</p>}
                </div>

                <div>
                  <label htmlFor="bank-agency" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Agência *
                  </label>
                  <input
                    id="bank-agency"
                    type="text"
                    value={agency}
                    onChange={(e) => setAgency(e.target.value)}
                    placeholder="Ex.: 0001"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.agency && <p className="mt-1 text-sm text-red-400">{bankErrors.agency}</p>}
                </div>

                <div>
                  <label htmlFor="bank-account" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Conta com dígito *
                  </label>
                  <input
                    id="bank-account"
                    type="text"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="Ex.: 12345-6"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.accountNumber && <p className="mt-1 text-sm text-red-400">{bankErrors.accountNumber}</p>}
                </div>

                <div>
                  <label htmlFor="bank-type" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Tipo de conta *
                  </label>
                  <select
                    id="bank-type"
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as 'CORRENTE' | 'POUPANCA')}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  >
                    <option value="CORRENTE">Conta Corrente</option>
                    <option value="POUPANCA">Conta Poupança</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bank-pix-type" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Tipo de Chave Pix *
                  </label>
                  <select
                    id="bank-pix-type"
                    value={pixKeyType}
                    onChange={(e) => setPixKeyType(e.target.value as 'CPF' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA')}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  >
                    <option value="CPF">CPF</option>
                    <option value="TELEFONE">Telefone / Celular</option>
                    <option value="EMAIL">E-mail</option>
                    <option value="ALEATORIA">Chave Aleatória</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bank-pix" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Chave Pix para saque *
                  </label>
                  <input
                    id="bank-pix"
                    type="text"
                    required
                    value={pixKey}
                    onChange={(e) => setPixKey(e.target.value)}
                    placeholder="CPF, e-mail, telefone ou chave aleatória"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.pixKey && <p className="mt-1 text-sm text-red-400">{bankErrors.pixKey}</p>}
                </div>
              </div>

              <button
                type="submit"
                className="w-full sm:w-auto min-h-[50px] rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
              >
                SOLICITAR SAQUE VIA PIX
              </button>
            </form>
          )}
        </section>
      )}

      {/* Confirmation Dialog for Bank Details */}
      {bankConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
            <h3 id="bank-confirm-title" className="text-lg font-bold text-white">
              Confirmar dados para saque via Pix
            </h3>
            <p className="text-xs text-neutral-300 leading-relaxed">
              Confira atentamente antes de enviar. O saque é processado em até 24 horas apenas para conta e chave Pix de mesma titularidade:
            </p>
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 text-xs space-y-1 text-neutral-200">
              <p><strong>Titular:</strong> {holderName}</p>
              <p><strong>CPF:</strong> {holderCpf}</p>
              <p><strong>Banco:</strong> {bankCodeAndName}</p>
              <p><strong>Agência/Conta:</strong> {agency} / {accountNumber} ({accountType})</p>
              <p><strong>Chave Pix ({pixKeyType}):</strong> {pixKey}</p>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setBankConfirmModal(false)}
                className="rounded-lg border border-[#292929] px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
              >
                Corrigir
              </button>
              <button
                type="button"
                onClick={handleConfirmBankSubmit}
                className="rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
              >
                Confirmar envio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Movement History */}
      <section className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
        <div className="flex items-center gap-2 text-white">
          <FileText className="h-4 w-4 text-[#FFD400]" aria-hidden="true" />
          <h2 className="text-base font-bold">Histórico de movimentações</h2>
        </div>
        <div className="divide-y divide-[#292929]">
          {activeApplication.auditLog.map((entry) => (
            <div key={entry.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-white">{entry.action}</p>
                <p className="text-neutral-400">{entry.details}</p>
              </div>
              <span className="text-neutral-500 font-mono-num shrink-0">
                {new Date(entry.timestamp).toLocaleString('pt-BR')} · {entry.actor}
              </span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
};
