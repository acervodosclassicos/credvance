import {
  CheckCircle2,
  Download,
  FileText,
  X,
  XCircle,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  AMORTIZATION_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  LOAN_STATUS_LABELS,
  LoanApplication,
  LoanStatus,
  SERVICE_FEE_STATUS_LABELS,
  ServiceFeeStatus,
} from '../../shared/types';
import {
  formatCEP,
  formatCPF,
  formatCurrencyBRL,
  formatPercentBR,
  formatPhone,
  maskCpf,
} from '../../shared/validation';
import { downloadContractPdf } from '../../utils/pdfContract';

interface AdminClientDossierModalProps {
  application: LoanApplication;
  adminToken: string;
  onClose: () => void;
  onApplicationUpdated: (updated: LoanApplication) => void;
  onRequestDisbursementConfirm: (app: LoanApplication) => void;
}

type DossierTab = 'CADASTRO' | 'DOCUMENTOS' | 'CONTRATO' | 'PAGAMENTOS' | 'TRANSFERENCIA' | 'HISTORICO';

export const AdminClientDossierModal: React.FC<AdminClientDossierModalProps> = ({
  application,
  adminToken,
  onClose,
  onApplicationUpdated,
  onRequestDisbursementConfirm,
}) => {
  const [activeTab, setActiveTab] = useState<DossierTab>('CADASTRO');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const [requestDocsMode, setRequestDocsMode] = useState(false);
  const [pendingDocsNote, setPendingDocsNote] = useState('');

  const callAdminAction = async (endpoint: string, body?: object, successMsg?: string) => {
    setActionError(null);
    setActionSuccess(null);
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/applications/${application.id}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Não foi possível executar a ação.');
        return;
      }
      onApplicationUpdated(data.application);
      if (successMsg) setActionSuccess(successMsg);
      setRejectMode(false);
      setRequestDocsMode(false);
    } catch {
      setActionError('Erro de comunicação com o servidor.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDownloadProtectedDocument = async (docId: string, fileName: string) => {
    try {
      const res = await fetch(`/api/admin/applications/${application.id}/documents/${docId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) {
        setActionError('Não foi possível baixar o documento.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setActionError('Falha ao acessar o documento protegido.');
    }
  };

  const canApprove =
    application.status === LoanStatus.SOLICITACAO_RECEBIDA ||
    application.status === LoanStatus.EM_ANALISE ||
    application.status === LoanStatus.DOCUMENTACAO_RECEBIDA;

  const canReject =
    application.status === LoanStatus.SOLICITACAO_RECEBIDA ||
    application.status === LoanStatus.EM_ANALISE ||
    application.status === LoanStatus.DOCUMENTACAO_PENDENTE ||
    application.status === LoanStatus.DOCUMENTACAO_RECEBIDA ||
    application.status === LoanStatus.APROVADA;

  const canRequestDocs =
    application.status === LoanStatus.SOLICITACAO_RECEBIDA ||
    application.status === LoanStatus.EM_ANALISE ||
    application.status === LoanStatus.DOCUMENTACAO_RECEBIDA;

  const canGenerateContract =
    application.status === LoanStatus.APROVADA ||
    application.status === LoanStatus.CONTRATO_DISPONIVEL;

  const canSendContract =
    Boolean(application.contract) &&
    (application.status === LoanStatus.CONTRATO_DISPONIVEL ||
      application.status === LoanStatus.AGUARDANDO_ASSINATURA);

  const canAuthorizeDisbursement =
    Boolean(application.contract?.signature) &&
    Boolean(application.bankTransfer) &&
    (application.status === LoanStatus.CONTRATO_ASSINADO ||
      application.status === LoanStatus.AGUARDANDO_LIBERACAO);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dossier-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-[#292929] bg-[#171717] shadow-2xl max-h-[92vh] flex flex-col">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-[#292929] px-5 py-4">
          <div>
            <p className="text-xs font-mono-num text-[#FFD400]">
              {application.protocol} · {LOAN_STATUS_LABELS[application.status]}
              {application.inviteCode ? ` · Convite: ${application.inviteCode}` : ''}
            </p>
            <h2 id="dossier-title" className="font-display text-xl font-bold text-white mt-0.5">
              {application.applicant.fullName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ficha do cliente"
            className="rounded-lg border border-[#292929] bg-[#080808] p-2 text-neutral-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Manual Decision Action Toolbar (All 8 requested buttons) */}
        <div className="border-b border-[#292929] bg-[#080808] px-5 py-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('CADASTRO')}
            className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FFD400] cursor-pointer"
          >
            VER CADASTRO
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('DOCUMENTOS')}
            className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FFD400] cursor-pointer"
          >
            VER DOCUMENTOS ({application.documents.length})
          </button>
          <button
            type="button"
            disabled={actionBusy || !canApprove}
            onClick={() => callAdminAction('approve', undefined, 'Proposta aprovada manualmente.')}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            APROVAR PROPOSTA
          </button>
          <button
            type="button"
            disabled={actionBusy || !canReject}
            onClick={() => {
              setRejectMode((p) => !p);
              setRequestDocsMode(false);
            }}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            RECUSAR PROPOSTA
          </button>
          <button
            type="button"
            disabled={actionBusy || !canRequestDocs}
            onClick={() => {
              setRequestDocsMode((p) => !p);
              setRejectMode(false);
            }}
            className="rounded-lg border border-amber-500/50 bg-amber-950/30 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-950/50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            SOLICITAR DOCUMENTOS
          </button>
          <button
            type="button"
            disabled={actionBusy || !canGenerateContract}
            onClick={() => {
              callAdminAction('contract/generate', undefined, 'Contrato gerado com sucesso.');
              setActiveTab('CONTRATO');
            }}
            className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-bold text-[#FFD400] hover:border-[#FFD400] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            GERAR CONTRATO
          </button>
          <button
            type="button"
            disabled={actionBusy || !canSendContract}
            onClick={() => {
              callAdminAction('contract/send', undefined, 'Contrato disponibilizado ao cliente.');
              setActiveTab('CONTRATO');
            }}
            className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-bold text-white hover:border-[#FFD400] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            ENVIAR CONTRATO
          </button>
          <button
            type="button"
            disabled={actionBusy || !canAuthorizeDisbursement}
            onClick={() => onRequestDisbursementConfirm(application)}
            className="rounded-lg bg-[#FFD400] px-3 py-1.5 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            AUTORIZAR LIBERAÇÃO
          </button>
        </div>

        {/* Optional Reject / Request Docs Inline Inputs */}
        {rejectMode && (
          <div className="border-b border-[#292929] bg-red-950/20 px-5 py-3 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Informe o motivo objetivo da recusa..."
              className="flex-1 rounded-lg border border-red-500/40 bg-[#080808] px-3 py-2 text-xs text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                callAdminAction('reject', { reason: rejectReason }, 'Proposta recusada manualmente.')
              }
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 cursor-pointer"
            >
              Confirmar recusa
            </button>
          </div>
        )}

        {requestDocsMode && (
          <div className="border-b border-[#292929] bg-amber-950/20 px-5 py-3 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={pendingDocsNote}
              onChange={(e) => setPendingDocsNote(e.target.value)}
              placeholder="Descreva os documentos pendentes solicitados ao cliente..."
              className="flex-1 rounded-lg border border-amber-500/40 bg-[#080808] px-3 py-2 text-xs text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                callAdminAction(
                  'request-documents',
                  { note: pendingDocsNote },
                  'Pendência documental enviada ao cliente.',
                )
              }
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-[#080808] hover:bg-amber-400 cursor-pointer"
            >
              Enviar solicitação
            </button>
          </div>
        )}

        {/* Feedback */}
        {actionError && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
            <XCircle className="h-4 w-4 text-red-400 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}
        {actionSuccess && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#292929] px-5 pt-3">
          {(
            [
              ['CADASTRO', 'Cadastro e Simulação'],
              ['DOCUMENTOS', 'Documentação'],
              ['CONTRATO', 'Contrato'],
              ['PAGAMENTOS', 'Pagamentos / Taxa'],
              ['TRANSFERENCIA', 'Dados de Transferência'],
              ['HISTORICO', 'Histórico'],
            ] as [DossierTab, string][]
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setActiveTab(tabKey)}
              className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tabKey
                  ? 'border-[#FFD400] text-[#FFD400]'
                  : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6 text-sm">
          {activeTab === 'CADASTRO' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-2.5 text-xs">
                <h3 className="text-sm font-bold text-white mb-2">Dados cadastrais do solicitante</h3>
                <p><span className="text-neutral-400">Nome completo:</span> {application.applicant.fullName}</p>
                <p className="font-mono-num"><span className="text-neutral-400">CPF completo (acesso restrito):</span> {formatCPF(application.applicant.cpf)}</p>
                <p className="font-mono-num"><span className="text-neutral-400">Nascimento:</span> {application.applicant.birthDate.split('-').reverse().join('/')}</p>
                <p className="font-mono-num"><span className="text-neutral-400">Telefone / WhatsApp:</span> {formatPhone(application.applicant.phone)} / {formatPhone(application.applicant.whatsapp)}</p>
                <p><span className="text-neutral-400">E-mail:</span> {application.applicant.email}</p>
                <p><span className="text-neutral-400">Endereço:</span> {application.applicant.street}, {application.applicant.number} — {application.applicant.neighborhood}, {application.applicant.city}/{application.applicant.state} · CEP {formatCEP(application.applicant.cep)}</p>
                <p><span className="text-neutral-400">Ocupação:</span> {application.applicant.occupation}</p>
                <p className="font-mono-num"><span className="text-neutral-400">Renda mensal:</span> {formatCurrencyBRL(application.applicant.monthlyIncome)}</p>
                <p><span className="text-neutral-400">LGPD:</span> Aceito em {new Date(application.applicant.lgpdAcceptedAt).toLocaleString('pt-BR')}</p>
              </div>

              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-2.5 text-xs">
                <h3 className="text-sm font-bold text-white mb-2">Simulação financeira vinculada</h3>
                <p className="font-mono-num"><span className="text-neutral-400">Valor solicitado:</span> <strong className="text-white">{formatCurrencyBRL(application.simulation.requestedAmount)}</strong></p>
                <p className="font-mono-num"><span className="text-neutral-400">Valor líquido:</span> <strong className="text-[#FFD400]">{formatCurrencyBRL(application.simulation.netAmount)}</strong></p>
                {application.simulation.fixedFeePercentage > 0 && (
                  <p className="font-mono-num">
                    <span className="text-neutral-400">Taxa da operação ({formatPercentBR(application.simulation.fixedFeePercentage)}):</span>{' '}
                    <strong className="text-[#FFD400]">{formatCurrencyBRL(application.simulation.otherChargesAmount)}</strong>
                  </p>
                )}
                <p className="font-mono-num"><span className="text-neutral-400">Encargos totais:</span> {formatCurrencyBRL(application.simulation.totalCharges)}</p>
                <p className="font-mono-num"><span className="text-neutral-400">Parcelas:</span> {application.simulation.installments}x de {formatCurrencyBRL(application.simulation.installmentValue)}</p>
                <p className="font-mono-num">
                  <span className="text-neutral-400">Melhor dia de vencimento:</span>{' '}
                  <strong className="text-white">
                    Todo dia {String(application.simulation.preferredDueDay ?? (application.simulation.schedule[0]?.dueDate.split('-')[2] || '10')).padStart(2, '0')}
                  </strong>
                  {application.simulation.schedule[0]
                    ? ` (1ª parcela em ${application.simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                    : ''}
                </p>
                <p className="font-mono-num"><span className="text-neutral-400">Taxa de juros:</span> {formatPercentBR(application.simulation.monthlyInterestRate)} a.m. ({formatPercentBR(application.simulation.annualInterestRate)} a.a.)</p>
                <p className="font-mono-num"><span className="text-neutral-400">CET:</span> {formatPercentBR(application.simulation.monthlyCet)} a.m. ({formatPercentBR(application.simulation.annualCet)} a.a.)</p>
                <p className="font-mono-num"><span className="text-neutral-400">Total a pagar:</span> {formatCurrencyBRL(application.simulation.totalPayable)}</p>
                <p><span className="text-neutral-400">Amortização:</span> {AMORTIZATION_LABELS[application.simulation.amortizationModel]}</p>

                {application.fastAnalysis && (
                  <div className="mt-3 border-t border-[#292929] pt-3 space-y-1">
                    <p className="font-bold text-[#FFD400]">
                      Análise Rápida: {application.fastAnalysis.outcome === 'PRE_APROVADA' ? 'Pré-aprovada' : 'Encaminhada para análise manual'} ({application.fastAnalysis.scoreLabel})
                    </p>
                    <p className="font-mono-num text-neutral-300">
                      Comprometimento de renda: {application.fastAnalysis.incomeCommitmentPct.toFixed(1)}%
                    </p>
                    {application.fastAnalysis.reasons.map((r) => (
                      <p key={r} className="text-neutral-400">• {r}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'DOCUMENTOS' && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-white">Documentos enviados (armazenamento privado)</h3>
              {application.documents.length === 0 ? (
                <p className="text-xs text-neutral-400">Nenhum documento enviado até o momento.</p>
              ) : (
                <div className="divide-y divide-[#292929] rounded-xl border border-[#292929] bg-[#080808]">
                  {application.documents.map((doc) => (
                    <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-[#FFD400]" />
                        <div>
                          <p className="font-semibold text-white">{doc.fileName}</p>
                          <p className="text-neutral-400">
                            {DOCUMENT_CATEGORY_LABELS[doc.category]} · {(doc.sizeBytes / 1024).toFixed(1)} KB · {new Date(doc.uploadedAt).toLocaleString('pt-BR')}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadProtectedDocument(doc.id, doc.fileName)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FFD400] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Visualizar / Baixar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'CONTRATO' && (
            <div className="space-y-4">
              {!application.contract ? (
                <div className="rounded-xl border border-[#292929] bg-[#080808] p-6 text-center space-y-3">
                  <p className="text-xs text-neutral-400">
                    Nenhum contrato gerado ainda. Aprove a proposta manualmente primeiro para habilitar a geração do contrato.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#292929] bg-[#080808] p-4 text-xs">
                    <div>
                      <p className="font-bold text-white">Contrato {application.contract.contractNumber}</p>
                      <p className="text-neutral-400 font-mono-num">
                        SHA-256: {application.contract.documentHashSha256}
                      </p>
                      <p className="text-neutral-400 mt-1">
                        {application.contract.signature
                          ? `Assinado por ${application.contract.signature.signedByName} em ${new Date(application.contract.signature.signedAt).toLocaleString('pt-BR')}`
                          : application.contract.sentAt
                            ? `Enviado em ${new Date(application.contract.sentAt).toLocaleString('pt-BR')} — Aguardando assinatura`
                            : 'Gerado — Ainda não enviado ao cliente'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadContractPdf(application, application.contract!)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD400] px-3.5 py-2 text-xs font-bold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar PDF
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-3 text-xs text-neutral-300">
                    {application.contract.sections.map((s) => (
                      <div key={s.title}>
                        <h4 className="font-bold text-white">{s.title}</h4>
                        <p className="whitespace-pre-line mt-1">{s.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'PAGAMENTOS' && (
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-4 text-xs">
              <h3 className="text-sm font-bold text-white">Verificação manual da Taxa de Adesão (Reembolsável)</h3>
              <p className="text-neutral-300">
                Valor configurado: <strong className="text-[#FFD400] font-mono-num">{formatCurrencyBRL(application.serviceFee.amount)}</strong> · Situação atual:{' '}
                <strong className="text-white">{SERVICE_FEE_STATUS_LABELS[application.serviceFee.status]}</strong>
              </p>
              <p className="text-emerald-300">
                Total a depositar via Pix (Empréstimo + Reembolso da taxa de adesão):{' '}
                <strong className="font-mono-num">
                  {formatCurrencyBRL(
                    application.simulation.netAmount +
                      (application.serviceFee.status !== ServiceFeeStatus.NAO_APLICAVEL
                        ? application.serviceFee.amount
                        : 0),
                  )}
                </strong>
              </p>
              {application.serviceFee.receiptReference && (
                <p className="text-neutral-300">
                  Referência informada pelo cliente: <span className="font-mono-num text-white">{application.serviceFee.receiptReference}</span>
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {Object.values(ServiceFeeStatus).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      callAdminAction('service-fee', { status: st }, `Taxa atualizada para "${SERVICE_FEE_STATUS_LABELS[st]}".`)
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      application.serviceFee.status === st
                        ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                        : 'border-[#292929] bg-[#171717] text-neutral-200 hover:border-neutral-500'
                    }`}
                  >
                    {SERVICE_FEE_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'TRANSFERENCIA' && (
            <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-2.5 text-xs">
              <h3 className="text-sm font-bold text-white">Dados bancários e chave Pix para saque</h3>
              {!application.bankTransfer ? (
                <p className="text-neutral-400">O cliente ainda não enviou os dados bancários e Pix de recebimento.</p>
              ) : (
                <>
                  <p><span className="text-neutral-400">Titular:</span> {application.bankTransfer.holderName}</p>
                  <p className="font-mono-num"><span className="text-neutral-400">CPF do titular:</span> {formatCPF(application.bankTransfer.holderCpf)} (Titularidade validada)</p>
                  <p><span className="text-neutral-400">Banco:</span> {application.bankTransfer.bankCodeAndName}</p>
                  <p className="font-mono-num"><span className="text-neutral-400">Agência / Conta:</span> {application.bankTransfer.agency} / {application.bankTransfer.accountNumber} ({application.bankTransfer.accountType})</p>
                  <p className="font-mono-num"><span className="text-neutral-400">Chave Pix ({application.bankTransfer.pixKeyType || 'CPF'}):</span> <strong className="text-[#FFD400]">{application.bankTransfer.pixKey || 'Não informada'}</strong></p>
                  <p className="font-mono-num"><span className="text-neutral-400">Saque solicitado em:</span> {new Date(application.bankTransfer.confirmedByClientAt).toLocaleString('pt-BR')}</p>
                </>
              )}
              {application.disbursedAt && (
                <p className="pt-2 text-emerald-400 font-semibold">
                  Pix confirmado em {new Date(application.disbursedAt).toLocaleString('pt-BR')} por {application.disbursedBy}.
                </p>
              )}
              <p className="text-neutral-500 pt-1">
                CPF mascarado para visualização resumida: {maskCpf(application.applicant.cpf)}
              </p>
            </div>
          )}

          {activeTab === 'HISTORICO' && (
            <div className="divide-y divide-[#292929] rounded-xl border border-[#292929] bg-[#080808]">
              {application.auditLog.map((entry) => (
                <div key={entry.id} className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-white">{entry.action}</p>
                    <p className="text-neutral-400">{entry.details}</p>
                  </div>
                  <span className="text-neutral-500 font-mono-num shrink-0">
                    {new Date(entry.timestamp).toLocaleString('pt-BR')} · {entry.actor} ({entry.actorRole})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
