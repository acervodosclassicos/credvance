import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getTodayIsoDate, simulateLoan } from '../shared/finance';
import {
  ApplicantProfile,
  DOCUMENT_CATEGORY_LABELS,
  DocumentCategory,
  LoanApplication,
  LoanSimulationInput,
  PlatformSettings,
} from '../shared/types';
import {
  formatCEP,
  formatCPF,
  formatCurrencyBRL,
  formatPercentBR,
  formatPhone,
  validateApplicantProfile,
} from '../shared/validation';
import { AppRoute } from './Header';
import { PreferredDueDaySelector } from './PreferredDueDaySelector';
import { uploadApplicationDocument } from '../utils/documentUpload';
import { scrollToElementBelowHeader } from '../utils/scroll';

const BRAZIL_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA',
  'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN',
  'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

interface ApplicationFlowProps {
  settings: PlatformSettings;
  initialSimInput: LoanSimulationInput;
  onNavigate: (route: AppRoute) => void;
  onApplicationCreated: (app: LoanApplication, clientToken: string) => void;
}

export const ApplicationFlow: React.FC<ApplicationFlowProps> = ({
  settings,
  initialSimInput,
  onNavigate,
  onApplicationCreated,
}) => {
  const [step, setStep] = useState<'FORM' | 'DOCUMENTS' | 'DONE'>('FORM');
  const [preferredDueDay, setPreferredDueDay] = useState<number>(() =>
    Math.min(Math.max(Math.round(initialSimInput.preferredDueDay ?? 10), 1), 30),
  );
  const simInput: LoanSimulationInput = useMemo(
    () => ({ ...initialSimInput, preferredDueDay }),
    [initialSimInput, preferredDueDay],
  );
  const simulation = useMemo(
    () => simulateLoan(simInput, settings.financial, getTodayIsoDate()),
    [simInput, settings.financial],
  );

  // Form state (never persisted to localStorage)
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('SP');
  const [occupation, setOccupation] = useState('');
  const [monthlyIncome, setMonthlyIncome] = useState('');
  const [lgpdAccepted, setLgpdAccepted] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof ApplicantProfile, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Created application & token (held in memory)
  const [createdApp, setCreatedApp] = useState<LoanApplication | null>(null);
  const [clientToken, setClientToken] = useState<string | null>(null);

  // Documents upload state
  const [uploadingCategory, setUploadingCategory] = useState<DocumentCategory | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string>('');

  const stepSectionRef = useRef<HTMLDivElement | null>(null);
  const didMountStepScroll = useRef(false);

  useEffect(() => {
    if (!didMountStepScroll.current) {
      didMountStepScroll.current = true;
      return;
    }
    scrollToElementBelowHeader(stepSectionRef.current, 'auto', 12);
  }, [step]);

  const handleSubmitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const parsedIncome = Number(monthlyIncome.replace(/[^\d.,]/g, '').replace(',', '.'));
    const candidate: Partial<ApplicantProfile> = {
      fullName: fullName.trim(),
      cpf,
      birthDate,
      phone,
      whatsapp,
      email: email.trim(),
      cep,
      street: street.trim(),
      number: number.trim(),
      neighborhood: neighborhood.trim(),
      city: city.trim(),
      state: stateUf,
      occupation: occupation.trim(),
      monthlyIncome: Number.isFinite(parsedIncome) ? parsedIncome : 0,
      lgpdAccepted,
    };

    const validation = validateApplicantProfile(candidate);
    setFieldErrors(validation.errors);
    if (!validation.valid) {
      setSubmitError('Verifique os campos destacados antes de enviar sua solicitação.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/public/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicant: candidate,
          simulationInput: simInput,
        }),
      });
      const responseText = await res.text();
      let data: any;
      try { data = responseText ? JSON.parse(responseText) : {}; }
      catch { data = { error: `Resposta inválida da API (HTTP ${res.status}).`, diagnostic: responseText.slice(0, 400) }; }
      if (!res.ok) {
        if (data.errors) setFieldErrors(data.errors);
        setSubmitError([data.error || `Falha HTTP ${res.status}.`, data.diagnostic].filter(Boolean).join(' — '));
        return;
      }
      setCreatedApp(data.application);
      setClientToken(data.clientToken);
      setStep('DOCUMENTS');
    } catch (error) {
      console.error('[Credvance application request]', error);
      setSubmitError(error instanceof Error ? `Falha de comunicação: ${error.message}` : 'Falha de comunicação com a API. Confira os logs da Vercel.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileUpload = async (category: DocumentCategory, file: File | undefined) => {
    if (!file) return;
    if (!createdApp || !clientToken) {
      setDocError('Sessão não localizada. Atualize ou refaça o cadastro para continuar.');
      return;
    }
    setDocError(null);
    setUploadingCategory(category);

    try {
      const { application } = await uploadApplicationDocument({
        applicationId: createdApp.id,
        clientToken,
        category,
        file,
      });
      setCreatedApp(application);
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : 'Erro ao enviar o documento para o ambiente seguro.',
      );
    } finally {
      setUploadingCategory(null);
    }
  };

  const handleFinalizeDocuments = async () => {
    if (!createdApp || !clientToken) return;
    setDocError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/client/applications/${createdApp.id}/documents/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setDocError(data.error || 'Anexe ao menos um documento antes de finalizar.');
        return;
      }
      setCreatedApp(data.application);
      setDoneMessage(data.message || 'Documentação recebida! Sua solicitação será encaminhada para análise.');
      setStep('DONE');
    } catch {
      setDocError('Erro ao concluir o envio da documentação.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-3.5 py-6 sm:py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="inline-flex items-center gap-2 text-sm sm:text-base font-medium text-neutral-300 hover:text-[#FFD400] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar para simulação
        </button>
      </div>

      {/* Simulation summary strip */}
      <div className="rounded-xl border border-[#292929] bg-[#171717] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-neutral-400">Proposta selecionada (sujeita à conferência documental)</p>
          <p className="text-lg sm:text-xl font-bold text-white font-mono-num break-words">
            {formatCurrencyBRL(simulation.requestedAmount)} em {simulation.installments}x de{' '}
            <span className="text-[#FFD400]">{formatCurrencyBRL(simulation.installmentValue)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-5 text-sm font-mono-num min-w-0">
          <div className="min-w-0">
            <span className="block text-neutral-400">Valor líquido</span>
            <span className="font-semibold text-white">{formatCurrencyBRL(simulation.netAmount)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-neutral-400">Juros</span>
            <span className="font-semibold text-white">{formatPercentBR(simulation.monthlyInterestRate)} a.m.</span>
          </div>
          <div className="min-w-0">
            <span className="block text-neutral-400">Vencimento</span>
            <span className="font-semibold text-white">
              Dia {String(preferredDueDay).padStart(2, '0')}
              {simulation.schedule[0]
                ? ` (1ª ${simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                : ''}
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-neutral-400">CET</span>
            <span className="font-semibold text-[#FFD400]">{formatPercentBR(simulation.annualCet)} a.a.</span>
          </div>
        </div>
      </div>

      {/* CLIENT REGISTRATION */}
      <div ref={stepSectionRef} className="scroll-mt-20">
      {step === 'FORM' && (
        <form onSubmit={handleSubmitProfile} noValidate className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Cadastro do Cliente</h1>
            <p className="mt-1 text-sm sm:text-base text-neutral-300">
              Preencha todos os campos obrigatórios com dados verdadeiros. Nenhuma informação pessoal é armazenada localmente no navegador.
            </p>
          </div>

          <div className="rounded-xl border border-[#292929] bg-[#080808] p-4">
            <PreferredDueDaySelector
              value={preferredDueDay}
              onChange={setPreferredDueDay}
              firstDueDateIso={simulation.schedule[0]?.dueDate}
              selectId="app-due-day"
            />
          </div>

          {submitError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 p-3.5 text-sm sm:text-base text-red-200">
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="app-fullName" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Nome completo *
              </label>
              <input
                id="app-fullName"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Ana Paula Ferreira"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.fullName && <p className="mt-1 text-sm text-red-400">{fieldErrors.fullName}</p>}
            </div>

            <div>
              <label htmlFor="app-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CPF *
              </label>
              <input
                id="app-cpf"
                type="text"
                inputMode="numeric"
                value={cpf}
                onChange={(e) => setCpf(formatCPF(e.target.value))}
                placeholder="000.000.000-00"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.cpf && <p className="mt-1 text-sm text-red-400">{fieldErrors.cpf}</p>}
            </div>

            <div>
              <label htmlFor="app-birthDate" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Data de nascimento *
              </label>
              <input
                id="app-birthDate"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.birthDate && <p className="mt-1 text-sm text-red-400">{fieldErrors.birthDate}</p>}
            </div>

            <div>
              <label htmlFor="app-phone" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Telefone *
              </label>
              <input
                id="app-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.phone && <p className="mt-1 text-sm text-red-400">{fieldErrors.phone}</p>}
            </div>

            <div>
              <label htmlFor="app-whatsapp" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                WhatsApp *
              </label>
              <input
                id="app-whatsapp"
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(formatPhone(e.target.value))}
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.whatsapp && <p className="mt-1 text-sm text-red-400">{fieldErrors.whatsapp}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="app-email" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                E-mail *
              </label>
              <input
                id="app-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@dominio.com.br"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.email && <p className="mt-1 text-sm text-red-400">{fieldErrors.email}</p>}
            </div>

            <div>
              <label htmlFor="app-cep" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CEP *
              </label>
              <input
                id="app-cep"
                type="text"
                inputMode="numeric"
                value={cep}
                onChange={(e) => setCep(formatCEP(e.target.value))}
                placeholder="00000-000"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.cep && <p className="mt-1 text-sm text-red-400">{fieldErrors.cep}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="app-street" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Endereço *
              </label>
              <input
                id="app-street"
                type="text"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="Rua, Avenida, Travessa"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.street && <p className="mt-1 text-sm text-red-400">{fieldErrors.street}</p>}
            </div>

            <div>
              <label htmlFor="app-number" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Número *
              </label>
              <input
                id="app-number"
                type="text"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="Ex.: 120"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.number && <p className="mt-1 text-sm text-red-400">{fieldErrors.number}</p>}
            </div>

            <div>
              <label htmlFor="app-neighborhood" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Bairro *
              </label>
              <input
                id="app-neighborhood"
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder="Bairro"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.neighborhood && <p className="mt-1 text-sm text-red-400">{fieldErrors.neighborhood}</p>}
            </div>

            <div>
              <label htmlFor="app-city" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Cidade *
              </label>
              <input
                id="app-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Cidade"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.city && <p className="mt-1 text-sm text-red-400">{fieldErrors.city}</p>}
            </div>

            <div>
              <label htmlFor="app-state" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Estado (UF) *
              </label>
              <select
                id="app-state"
                value={stateUf}
                onChange={(e) => setStateUf(e.target.value)}
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
              >
                {BRAZIL_UFS.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
              {fieldErrors.state && <p className="mt-1 text-sm text-red-400">{fieldErrors.state}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="app-occupation" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Ocupação profissional *
              </label>
              <input
                id="app-occupation"
                type="text"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                placeholder="Ex.: Analista, Autônomo, Servidor Público"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.occupation && <p className="mt-1 text-sm text-red-400">{fieldErrors.occupation}</p>}
            </div>

            <div>
              <label htmlFor="app-income" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Renda mensal (R$) *
              </label>
              <input
                id="app-income"
                type="text"
                inputMode="decimal"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                placeholder="Ex.: 4200,00"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.monthlyIncome && <p className="mt-1 text-sm text-red-400">{fieldErrors.monthlyIncome}</p>}
            </div>
          </div>

          <div className="border-t border-[#292929] pt-5 space-y-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={lgpdAccepted}
                onChange={(e) => setLgpdAccepted(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#FFD400] shrink-0"
              />
              <span className="text-sm sm:text-base text-neutral-200 leading-relaxed">
                Li e aceito a{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="text-[#FFD400] underline hover:text-white cursor-pointer"
                >
                  Política de Privacidade
                </button>{' '}
                e autorizo o tratamento dos meus dados pessoais pela CREDVANCE para análise cadastral e de crédito, nos termos da LGPD (Lei nº 13.709/2018).
              </span>
            </label>
            {fieldErrors.lgpdAccepted && <p className="text-sm text-red-400">{fieldErrors.lgpdAccepted}</p>}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Registrando solicitação...' : 'Continuar para envio de documentos'}
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </form>
      )}

      {/* SECURE DOCUMENT UPLOAD */}
      {step === 'DOCUMENTS' && createdApp && (
        <div className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#FFD400] font-mono-num">
                Protocolo gerado: {createdApp.protocol}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                Envio de Documentos
              </h1>
              <p className="mt-1 text-sm sm:text-base text-neutral-300 leading-relaxed">
                Anexe suas fotos da câmera ou galeria em qualquer formato e tamanho (JPG, PNG, HEIC, WEBP ou PDF). O armazenamento ocorre em ambiente seguro restrito ao administrador.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2 text-sm text-neutral-300">
              <Lock className="h-4 w-4 text-[#FFD400]" aria-hidden="true" />
              <span>Sem armazenamento em LocalStorage</span>
            </div>
          </div>

          {docError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 p-3.5 text-sm sm:text-base text-red-200">
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{docError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(
              [
                'RG_FRENTE',
                'RG_VERSO',
                'COMPROVANTE_RESIDENCIA',
                'COMPROVANTE_RENDA',
                'RG_OU_CNH',
                'CPF_DOC',
              ] as DocumentCategory[]
            ).map((category) => {
              const uploadedForCategory = createdApp.documents.filter((d) => d.category === category);
              const isUploading = uploadingCategory === category;

              return (
                <div
                  key={category}
                  className="rounded-xl border border-[#292929] bg-[#080808] p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <h3 className="text-base font-bold text-white">{DOCUMENT_CATEGORY_LABELS[category]}</h3>
                    <p className="mt-1 text-sm text-neutral-400">Aceita qualquer foto da galeria/câmera ou PDF</p>

                    {uploadedForCategory.length > 0 && (
                      <ul className="mt-3 space-y-1.5">
                        {uploadedForCategory.map((doc) => (
                          <li key={doc.id} className="flex items-center gap-2 text-sm text-emerald-400">
                            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{doc.fileName}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <label className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#171717] px-4 py-3 text-sm font-semibold text-white hover:border-[#FFD400] hover:text-[#FFD400] transition-colors cursor-pointer">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>{isUploading ? 'Enviando arquivo...' : 'Selecionar arquivo'}</span>
                    <input
                      type="file"
                      accept="image/*,.pdf,application/pdf,.heic,.heif,.avif,.bmp,.tiff,.tif,.gif,.webp,.dng,.raw"
                      disabled={isUploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        handleFileUpload(category, file);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-t border-[#292929] pt-5">
            <p className="text-sm text-neutral-300">
              Documentos anexados até o momento:{' '}
              <strong className="text-white font-mono-num">{createdApp.documents.length}</strong>
            </p>
            <button
              type="button"
              disabled={isSubmitting || createdApp.documents.length === 0}
              onClick={handleFinalizeDocuments}
              className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              ENVIAR DOCUMENTAÇÃO
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* CONFIRMATION */}
      {step === 'DONE' && createdApp && clientToken && (
        <div className="rounded-2xl border border-[#292929] bg-[#171717] p-5 sm:p-10 text-center space-y-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#FFD400]/15 text-[#FFD400]">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>
          <div className="space-y-2 max-w-xl mx-auto">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {doneMessage}
            </h1>
            <p className="text-base text-neutral-300 leading-relaxed">
              Guarde seu número de protocolo para acompanhar cada etapa da análise na Área do Cliente.
            </p>
          </div>

          <div className="mx-auto max-w-md rounded-xl border border-[#292929] bg-[#080808] p-5 space-y-2">
            <p className="text-sm text-neutral-400">Protocolo da Solicitação</p>
            <p className="text-2xl font-extrabold text-[#FFD400] font-mono-num" data-testid="created-protocol">
              {createdApp.protocol}
            </p>
            <p className="text-sm text-neutral-300">
              Situação atual: <strong className="text-white">Documentação recebida</strong>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onApplicationCreated(createdApp, clientToken)}
              className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
            >
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              Acessar minha Área do Cliente
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center rounded-lg border border-[#292929] bg-[#080808] px-6 py-3.5 text-base font-semibold text-neutral-200 hover:border-neutral-500 transition-colors cursor-pointer"
            >
              Voltar para a página inicial
            </button>
          </div>
        </div>
      )}
      </div>
    </main>
  );
};
