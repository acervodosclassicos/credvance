import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileSignature,
  FileText,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getTodayIsoDate, simulateLoan } from '../shared/finance';
import {
  AmortizationModel,
  ApplicantProfile,
  DOCUMENT_CATEGORY_LABELS,
  DocumentCategory,
  ExclusiveInviteLink,
  LOAN_STATUS_LABELS,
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
  maskCpf,
  validateApplicantProfile,
  validateBankTransferDetails,
} from '../shared/validation';
import { getInviteLinkFromFirebase } from '../services/firebaseStore';
import { prepareDocumentForUpload } from '../utils/documentUpload';
import { downloadContractPdf } from '../utils/pdfContract';
import { scrollToElementBelowHeader, scrollToTopImmediate } from '../utils/scroll';
import { AppRoute } from './Header';
import { PreferredDueDaySelector } from './PreferredDueDaySelector';

const BRAZIL_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA',
  'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN',
  'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const QUICK_AMOUNTS = [300, 400, 500, 600, 1000, 1500, 2000, 3000, 5000, 10000];

interface ExclusiveContractFlowProps {
  settings: PlatformSettings;
  inviteCode: string | null;
  paymentReturn?: boolean;
  initialSimInput?: LoanSimulationInput;
  onNavigate: (route: AppRoute) => void;
  onApplicationReady: (app: LoanApplication, clientToken: string) => void;
  onClearInviteCode: () => void;
  onClearPaymentReturn?: () => void;
}

type FlowStep = 'SIMULATION' | 'FORM' | 'DOCUMENTS' | 'ANALYZING' | 'ANALYSIS' | 'FINALIZE' | 'DONE';

const ANALYSIS_DURATION_MS = 10_000;
const CLIENT_RETURN_LOCAL_KEY = 'cv_client_return_ref';
const CLIENT_RETURN_SESSION_KEY = 'cv_adhesion_token';

function saveClientReturnRef(token: string | null | undefined) {
  if (!token) return;
  try {
    sessionStorage.setItem(CLIENT_RETURN_SESSION_KEY, token);
  } catch {
    // ignore storage errors
  }
  try {
    localStorage.setItem(CLIENT_RETURN_LOCAL_KEY, token);
  } catch {
    // ignore storage errors
  }
}

function readClientReturnRef(): string | null {
  try {
    const sessionToken = sessionStorage.getItem(CLIENT_RETURN_SESSION_KEY);
    if (sessionToken) return sessionToken;
  } catch {
    // ignore storage errors
  }
  try {
    const localToken = localStorage.getItem(CLIENT_RETURN_LOCAL_KEY);
    if (localToken) return localToken;
  } catch {
    // ignore storage errors
  }
  return null;
}

function clearClientReturnRef() {
  try {
    sessionStorage.removeItem(CLIENT_RETURN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    localStorage.removeItem(CLIENT_RETURN_LOCAL_KEY);
  } catch {
    // ignore storage errors
  }
}

export const ExclusiveContractFlow: React.FC<ExclusiveContractFlowProps> = ({
  settings,
  inviteCode,
  paymentReturn = false,
  initialSimInput,
  onNavigate,
  onApplicationReady,
  onClearInviteCode,
  onClearPaymentReturn,
}) => {
  const [inviteInfo, setInviteInfo] = useState<ExclusiveInviteLink | null>(null);
  const [inviteChecking, setInviteChecking] = useState<boolean>(Boolean(inviteCode));
  const [inviteInvalidError, setInviteInvalidError] = useState<string | null>(null);

  const [step, setStep] = useState<FlowStep>('SIMULATION');
  const [analysisElapsedMs, setAnalysisElapsedMs] = useState<number>(0);
  const analysisIntervalRef = useRef<number | null>(null);
  const stepSectionRef = useRef<HTMLDivElement | null>(null);
  const bankSectionRef = useRef<HTMLElement | null>(null);
  const didMountStepScroll = useRef(false);
  const [paymentReturnLoading, setPaymentReturnLoading] = useState<boolean>(Boolean(paymentReturn));
  const [paymentReturnLookupMode, setPaymentReturnLookupMode] = useState<boolean>(false);
  const [lookupProtocol, setLookupProtocol] = useState('');
  const [lookupCpf, setLookupCpf] = useState('');
  const [lookupBirthDate, setLookupBirthDate] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    if (!didMountStepScroll.current) {
      didMountStepScroll.current = true;
      return;
    }
    if (step === 'SIMULATION') {
      scrollToTopImmediate();
    } else {
      scrollToElementBelowHeader(stepSectionRef.current, 'auto', 12);
    }
  }, [step]);

  const maxAllowedInstallments = useMemo(
    () => Math.min(inviteInfo?.maxInstallments ?? 8, settings.financial.maxInstallments, 8),
    [inviteInfo?.maxInstallments, settings.financial.maxInstallments],
  );

  const [amount, setAmount] = useState<number>(() => {
    const base = initialSimInput?.amount ?? 400;
    return Math.min(Math.max(base, settings.financial.minAmount), settings.financial.maxAmount);
  });
  const [customAmountText, setCustomAmountText] = useState<string>(() =>
    String(Math.min(Math.max(initialSimInput?.amount ?? 400, settings.financial.minAmount), settings.financial.maxAmount)),
  );
  const [installments, setInstallments] = useState<number>(() => {
    const base = initialSimInput?.installments ?? 8;
    return Math.min(Math.max(base, settings.financial.minInstallments), 8);
  });
  const [preferredDueDay, setPreferredDueDay] = useState<number>(() => {
    const base = initialSimInput?.preferredDueDay ?? 10;
    return Math.min(Math.max(Math.round(base), 1), 30);
  });

  useEffect(() => {
    if (!inviteCode) {
      setInviteInfo(null);
      setInviteChecking(false);
      setInviteInvalidError(null);
      return;
    }
    let cancelled = false;
    setInviteChecking(true);
    setInviteInvalidError(null);

    Promise.allSettled([
      getInviteLinkFromFirebase(inviteCode),
      fetch(`/api/public/invites/${encodeURIComponent(inviteCode)}`).then(async (res) => {
        const data = await res.json();
        return res.ok ? (data.invite as ExclusiveInviteLink) : null;
      }),
    ])
      .then(([fbResult, apiResult]) => {
        if (cancelled) return;
        const fbInvite = fbResult.status === 'fulfilled' ? fbResult.value : null;
        const apiInvite = apiResult.status === 'fulfilled' ? apiResult.value : null;
        const inv = fbInvite ?? apiInvite;
        if (!inv || !inv.active) {
          setInviteInvalidError('Este link exclusivo não está mais ativo.');
          setInviteInfo(null);
          return;
        }
        setInviteInfo(inv);
        if (!initialSimInput?.amount && inv.suggestedAmount) {
          const clamped = Math.min(Math.max(inv.suggestedAmount, settings.financial.minAmount), settings.financial.maxAmount);
          setAmount(clamped);
          setCustomAmountText(String(clamped));
        }
        setInstallments((prev) => Math.min(Math.max(prev, settings.financial.minInstallments), Math.min(inv.maxInstallments, 8)));
      })
      .catch(() => {
        if (!cancelled) {
          setInviteInvalidError('Não foi possível validar o link exclusivo no momento.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInviteChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [inviteCode, initialSimInput?.amount, settings.financial.minAmount, settings.financial.maxAmount, settings.financial.minInstallments]);

  const simInput: LoanSimulationInput = useMemo(
    () => ({
      amount,
      installments: Math.min(installments, maxAllowedInstallments),
      amortizationModel: AmortizationModel.TAXA_50_8X,
      preferredDueDay,
    }),
    [amount, installments, maxAllowedInstallments, preferredDueDay],
  );

  const simulation = useMemo(
    () => simulateLoan(simInput, settings.financial, getTodayIsoDate()),
    [simInput, settings.financial],
  );

  // Registration state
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

  // In-memory application & client token
  const [createdApp, setCreatedApp] = useState<LoanApplication | null>(null);
  const [clientToken, setClientToken] = useState<string | null>(null);
  const [returnToken, setReturnToken] = useState<string | null>(null);

  // Photo previews & upload state
  const [uploadingCategory, setUploadingCategory] = useState<DocumentCategory | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [photoPreviews, setPhotoPreviews] = useState<Partial<Record<DocumentCategory, string>>>({});

  // Contract signature + Bank/Pix withdrawal state
  const [signName, setSignName] = useState('');
  const [signCpf, setSignCpf] = useState('');
  const [signConsentCheck, setSignConsentCheck] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  const [holderName, setHolderName] = useState('');
  const [holderCpf, setHolderCpf] = useState('');
  const [bankCodeAndName, setBankCodeAndName] = useState('');
  const [agency, setAgency] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState<'CORRENTE' | 'POUPANCA'>('CORRENTE');
  const [pixKeyType, setPixKeyType] = useState<'CPF' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA'>('CPF');
  const [pixKey, setPixKey] = useState('');
  const [bankErrors, setBankErrors] = useState<Record<string, string>>({});
  const [bankSubmitError, setBankSubmitError] = useState<string | null>(null);
  const [flowToast, setFlowToast] = useState<string | null>(null);

  const adhesionReimbursementAmount = settings.financial.serviceFeeEnabled
    ? settings.financial.serviceFeeAmount
    : 0;
  const totalPixPayout =
    (createdApp?.simulation.netAmount ?? simulation.netAmount) + adhesionReimbursementAmount;

  const applyReturnedApplication = (app: LoanApplication, token: string, zeroPiiReturnToken?: string) => {
    if (zeroPiiReturnToken) {
      setReturnToken(zeroPiiReturnToken);
      saveClientReturnRef(zeroPiiReturnToken);
    }
    setCreatedApp(app);
    setClientToken(token);
    setAmount(app.simulation.requestedAmount);
    setCustomAmountText(String(app.simulation.requestedAmount));
    setInstallments(app.simulation.installments);
    setSignName(app.applicant.fullName);
    setSignCpf(formatCPF(app.applicant.cpf));
    setHolderName(app.applicant.fullName);
    setHolderCpf(formatCPF(app.applicant.cpf));
    setPixKey(app.bankTransfer?.pixKey || formatCPF(app.applicant.cpf));
    setFlowToast(
      `Pagamento da taxa de adesão (${formatCurrencyBRL(settings.financial.serviceFeeAmount)}) confirmado! Ela será 100% reembolsada junto ao seu depósito via Pix. Baixe seu contrato, assine abaixo e informe seus dados para saque.`,
    );
    setPaymentReturnLookupMode(false);
    setPaymentReturnLoading(false);
    setStep(app.bankTransfer ? 'DONE' : 'FINALIZE');
    onClearPaymentReturn?.();
  };

  useEffect(() => {
    if (!paymentReturn) {
      setPaymentReturnLoading(false);
      return;
    }
    let cancelled = false;
    setPaymentReturnLoading(true);
    const storedToken = readClientReturnRef();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (storedToken) {
      headers.Authorization = `Bearer ${storedToken}`;
    }
    fetch('/api/client/adhesion-return', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ returnToken: storedToken || undefined }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.application && data.clientToken) {
          applyReturnedApplication(data.application, data.clientToken, data.returnToken);
        } else {
          setPaymentReturnLookupMode(true);
          setPaymentReturnLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPaymentReturnLookupMode(true);
          setPaymentReturnLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [paymentReturn]);

  const handlePaymentReturnLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setIsSubmitting(true);
    try {
      const lookupRes = await fetch('/api/client/auth/lookup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          protocol: lookupProtocol.trim(),
          cpf: lookupCpf,
          birthDate: lookupBirthDate,
        }),
      });
      const lookupData = await lookupRes.json();
      if (!lookupRes.ok || !lookupData.clientToken) {
        setLookupError(lookupData.error || 'Solicitação não localizada. Confira protocolo, CPF e data de nascimento.');
        return;
      }

      const retRes = await fetch('/api/client/adhesion-return', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${lookupData.clientToken}`,
        },
        body: JSON.stringify({ returnToken: lookupData.returnToken || undefined }),
      });
      const retData = await retRes.json();
      if (!retRes.ok || !retData.application) {
        setLookupError(retData.error || 'Não foi possível confirmar o retorno para o contrato.');
        return;
      }
      applyReturnedApplication(
        retData.application,
        retData.clientToken || lookupData.clientToken,
        retData.returnToken || lookupData.returnToken,
      );
    } catch {
      setLookupError('Erro de comunicação ao localizar sua solicitação.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAmountChange = (val: number) => {
    const clamped = Math.min(Math.max(Math.round(val), settings.financial.minAmount), settings.financial.maxAmount);
    setAmount(clamped);
    setCustomAmountText(String(clamped));
  };

  const handleCustomAmountInput = (raw: string) => {
    setCustomAmountText(raw);
    const parsed = Number(raw.replace(/[^\d.,]/g, '').replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.min(Math.max(parsed, settings.financial.minAmount), settings.financial.maxAmount);
      setAmount(clamped);
    }
  };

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
      setSubmitError('Verifique os campos obrigatórios destacados antes de continuar.');
      scrollToElementBelowHeader(stepSectionRef.current, 'smooth', 12);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/public/applications', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicant: candidate,
          simulationInput: simInput,
          inviteCode: inviteInfo?.code ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) setFieldErrors(data.errors);
        setSubmitError(data.error || 'Não foi possível registrar seu cadastro.');
        return;
      }
      if (data.returnToken) {
        setReturnToken(data.returnToken);
        saveClientReturnRef(data.returnToken);
      }
      setCreatedApp(data.application);
      setClientToken(data.clientToken);
      setSignName(data.application.applicant.fullName);
      setSignCpf(formatCPF(data.application.applicant.cpf));
      setHolderName(data.application.applicant.fullName);
      setHolderCpf(formatCPF(data.application.applicant.cpf));
      setPixKey(formatCPF(data.application.applicant.cpf));
      setStep('DOCUMENTS');
    } catch {
      setSubmitError('Erro de comunicação com o servidor. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileUpload = async (category: DocumentCategory, file: File | undefined) => {
    if (!file || !createdApp || !clientToken) return;
    setDocError(null);
    setUploadingCategory(category);

    try {
      const prepared = await prepareDocumentForUpload(file);
      const res = await fetch(`/api/client/applications/${createdApp.id}/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
        body: JSON.stringify({
          category,
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          base64Data: prepared.base64Data,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDocError(data.error || 'Não foi possível armazenar a imagem.');
        return;
      }
      setCreatedApp(data.application);
      if (prepared.isImage) {
        setPhotoPreviews((prev) => ({ ...prev, [category]: prepared.base64Data }));
      } else {
        setPhotoPreviews((prev) => ({ ...prev, [category]: undefined }));
      }
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : 'Erro ao enviar a foto para o ambiente seguro.',
      );
    } finally {
      setUploadingCategory(null);
    }
  };

  const hasRgFront = Boolean(createdApp?.documents.some((d) => d.category === 'RG_FRENTE'));
  const hasRgBack = Boolean(createdApp?.documents.some((d) => d.category === 'RG_VERSO'));

  useEffect(() => {
    return () => {
      if (analysisIntervalRef.current !== null) {
        window.clearInterval(analysisIntervalRef.current);
      }
    };
  }, []);

  const handleRunFastAnalysis = async () => {
    if (!createdApp || !clientToken) return;
    setDocError(null);
    if (!hasRgFront || !hasRgBack) {
      setDocError('Envie as fotos do RG Frente e RG Verso antes de iniciar a análise.');
      scrollToElementBelowHeader(stepSectionRef.current, 'smooth', 12);
      return;
    }

    if (analysisIntervalRef.current !== null) {
      window.clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
    }

    setIsSubmitting(true);
    setAnalysisElapsedMs(0);
    setStep('ANALYZING');

    const startedAt = Date.now();
    analysisIntervalRef.current = window.setInterval(() => {
      const elapsed = Math.min(ANALYSIS_DURATION_MS, Date.now() - startedAt);
      setAnalysisElapsedMs(elapsed);
    }, 100);

    try {
      const waitTenSeconds = new Promise<void>((resolve) => {
        window.setTimeout(resolve, ANALYSIS_DURATION_MS);
      });

      const executeAnalysis = (async () => {
        const submitRes = await fetch(`/api/client/applications/${createdApp.id}/documents/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${clientToken}`,
          },
        });
        if (!submitRes.ok) {
          const errData = await submitRes.json();
          throw new Error(errData.error || 'Falha ao confirmar os documentos.');
        }

        const fastRes = await fetch(`/api/client/applications/${createdApp.id}/fast-analysis`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${clientToken}`,
          },
        });
        const fastData = await fastRes.json();
        if (!fastRes.ok) {
          throw new Error(fastData.error || 'Não foi possível executar a análise.');
        }
        return {
          application: fastData.application as LoanApplication,
          returnToken: fastData.returnToken as string | undefined,
        };
      })();

      const [fastResult] = await Promise.all([executeAnalysis, waitTenSeconds]);
      setAnalysisElapsedMs(ANALYSIS_DURATION_MS);
      if (fastResult.returnToken) {
        setReturnToken(fastResult.returnToken);
        saveClientReturnRef(fastResult.returnToken);
      }
      setCreatedApp(fastResult.application);
      setStep('ANALYSIS');
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Erro de comunicação ao processar a análise.');
      setStep('DOCUMENTS');
    } finally {
      if (analysisIntervalRef.current !== null) {
        window.clearInterval(analysisIntervalRef.current);
        analysisIntervalRef.current = null;
      }
      setIsSubmitting(false);
    }
  };

  const handleAgreeProposal = async () => {
    if (!createdApp || !clientToken) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/client/applications/${createdApp.id}/agree`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setCreatedApp(data.application);
        if (data.returnToken) {
          setReturnToken(data.returnToken);
          saveClientReturnRef(data.returnToken);
        }
      }
      if (!settings.financial.serviceFeeEnabled) {
        setStep('FINALIZE');
      }
    } catch {
      if (!settings.financial.serviceFeeEnabled) {
        setStep('FINALIZE');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenAdhesionPaymentLink = async () => {
    if (!createdApp || !clientToken) return;
    if (returnToken) {
      saveClientReturnRef(returnToken);
    }
    try {
      const agreeRes = await fetch(`/api/client/applications/${createdApp.id}/agree`, {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
      });
      if (agreeRes.ok) {
        const agreeData = await agreeRes.json();
        if (agreeData.returnToken) {
          setReturnToken(agreeData.returnToken);
          saveClientReturnRef(agreeData.returnToken);
        }
      }
      const res = await fetch(`/api/client/applications/${createdApp.id}/service-fee/action`, {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
        body: JSON.stringify({ action: 'OPEN_LINK' }),
      });
      if (res.ok) {
        const data = await res.json();
        setCreatedApp(data.application);
        if (data.returnToken) {
          setReturnToken(data.returnToken);
          saveClientReturnRef(data.returnToken);
        }
      }
    } catch {
      // Non-blocking audit telemetry
    }
  };

  const handleInlineSignContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdApp || !clientToken) return;
    setSignError(null);
    if (!signConsentCheck) {
      setSignError('Confirme a leitura e concordância integral com o contrato.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/client/applications/${createdApp.id}/contract/sign`, {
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
      setCreatedApp(data.application);
      setFlowToast('Contrato assinado com sucesso! Informe seus dados bancários e chave Pix abaixo para solicitar o saque.');
      scrollToElementBelowHeader(bankSectionRef.current, 'smooth', 12);
    } catch {
      setSignError('Erro de comunicação ao assinar o contrato.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInlineBankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdApp || !clientToken) return;
    setBankSubmitError(null);

    const validation = validateBankTransferDetails(
      { holderName, holderCpf, bankCodeAndName, agency, accountNumber, accountType, pixKeyType, pixKey },
      createdApp.applicant.cpf,
    );
    setBankErrors(validation.errors as Record<string, string>);
    if (!validation.valid) {
      setBankSubmitError('Corrija os dados bancários e chave Pix destacados antes de solicitar o saque.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/client/applications/${createdApp.id}/bank-transfer`, {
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
        setBankSubmitError(data.error || 'Não foi possível registrar os dados de saque.');
        return;
      }
      setCreatedApp(data.application);
      clearClientReturnRef();
      setReturnToken(null);
      setStep('DONE');
    } catch {
      setBankSubmitError('Erro ao salvar dados para saque.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (inviteChecking) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-16 text-center">
        <div className="rounded-2xl border border-[#292929] bg-[#171717] p-8 text-sm text-neutral-300">
          Validando seu link exclusivo de contratação CREDVANCE...
        </div>
      </main>
    );
  }

  if (inviteInvalidError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="rounded-2xl border border-red-500/40 bg-[#171717] p-8 text-center space-y-5">
          <AlertCircle className="mx-auto h-10 w-10 text-red-400" />
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">Link exclusivo indisponível</h1>
            <p className="text-sm text-neutral-300">{inviteInvalidError}</p>
          </div>
          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <button
              type="button"
              onClick={onClearInviteCode}
              className="rounded-lg bg-[#FFD400] px-5 py-3 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
            >
              Continuar pela contratação padrão
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="rounded-lg border border-[#292929] bg-[#080808] px-5 py-3 text-sm font-semibold text-neutral-200 hover:border-neutral-500 cursor-pointer"
            >
              Voltar à página inicial
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (paymentReturnLoading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-14 text-center">
        <div className="rounded-2xl border border-[#FFD400]/40 bg-[#171717] p-8 space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#FFD400]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-white">Confirmando pagamento e abrindo seu contrato...</h1>
          <p className="text-base text-neutral-300">
            Aguarde um instante enquanto carregamos seu contrato e a opção de saque via Pix.
          </p>
        </div>
      </main>
    );
  }

  if (paymentReturnLookupMode) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <form onSubmit={handlePaymentReturnLookup} className="rounded-2xl border border-[#FFD400]/40 bg-[#171717] p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5">
            <p className="text-sm font-bold text-emerald-400">Retorno de pagamento confirmado</p>
            <h1 className="font-display text-2xl font-extrabold text-white">
              Acesse seu contrato agora
            </h1>
            <p className="text-base text-neutral-300 leading-relaxed">
              Como você acessou de outro navegador ou janela, informe seus dados abaixo para abrir imediatamente o contrato e o saque via Pix.
            </p>
          </div>

          {lookupError && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-sm text-red-200">
              {lookupError}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="ret-protocol" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Protocolo
              </label>
              <input
                id="ret-protocol"
                type="text"
                required
                value={lookupProtocol}
                onChange={(e) => setLookupProtocol(e.target.value.toUpperCase())}
                placeholder="Ex.: CV-2026-1001"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ret-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CPF
              </label>
              <input
                id="ret-cpf"
                type="text"
                inputMode="numeric"
                required
                value={lookupCpf}
                onChange={(e) => setLookupCpf(formatCPF(e.target.value))}
                placeholder="000.000.000-00"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ret-birth" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Data de nascimento
              </label>
              <input
                id="ret-birth"
                type="date"
                required
                value={lookupBirthDate}
                onChange={(e) => setLookupBirthDate(e.target.value)}
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[48px] rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
          >
            {isSubmitting ? 'Carregando contrato...' : 'ABRIR CONTRATO E FINALIZAR'}
          </button>
        </form>
      </main>
    );
  }

  const stepHeadingMap: Record<FlowStep, { title: string; subtitle: string }> = {
    SIMULATION: {
      title: 'Quanto você precisa?',
      subtitle: 'Escolha o valor desejado e em quantas parcelas deseja pagar.',
    },
    FORM: {
      title: 'Preencha seus dados pessoais',
      subtitle: 'Confira seus dados com atenção para análise e emissão do contrato.',
    },
    DOCUMENTS: {
      title: 'Envie as fotos do seu RG',
      subtitle: 'Tire ou envie uma foto nítida da frente e do verso do seu documento.',
    },
    ANALYZING: {
      title: 'Análise de crédito em andamento',
      subtitle: 'Aguarde 10 segundos enquanto validamos seus dados, documentos e liberamos seu empréstimo.',
    },
    ANALYSIS: {
      title: settings.financial.serviceFeeEnabled
        ? 'Empréstimo aprovado — Pagamento da taxa'
        : 'Empréstimo aprovado e liberado',
      subtitle: settings.financial.serviceFeeEnabled
        ? 'Confira os valores aprovados e clique no botão do gateway abaixo para pagar e liberar seu contrato automaticamente.'
        : 'Confira o resumo aprovado e avance para assinar seu contrato e informar o Pix.',
    },
    FINALIZE: {
      title: 'Contrato e saque via Pix',
      subtitle: 'Baixe seu contrato, assine eletronicamente e informe sua chave Pix para receber.',
    },
    DONE: {
      title: 'Saque solicitado com sucesso',
      subtitle: 'Acompanhe o prazo de processamento via Pix de até 24 horas.',
    },
  };

  return (
    <main className="mx-auto max-w-5xl px-3.5 py-6 sm:py-10 sm:px-6 lg:px-8 space-y-6">
      {/* Clean contextual header without numbered progress bar */}
      <div className="rounded-2xl border border-[#292929] bg-[#171717] p-5 sm:p-6 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            {inviteInfo && (
              <p className="text-sm font-bold text-[#FFD400] mb-1">
                {inviteInfo.label} · {inviteInfo.code}
              </p>
            )}
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
              {stepHeadingMap[step].title}
            </h1>
            <p className="text-sm sm:text-base text-neutral-300 mt-1">
              {stepHeadingMap[step].subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2 self-start sm:self-center text-sm font-medium text-neutral-300 hover:text-[#FFD400] py-1 cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Página inicial
          </button>
        </div>
      </div>

      {/* VALUE SELECTION, 50% FEE, UP TO 8X ZERO EXTRA INTEREST */}
      {step === 'SIMULATION' && (
        <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-6">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                  <label htmlFor="exc-custom-amount" className="text-base font-bold text-white">
                    Escolha o valor do empréstimo
                  </label>
                  <span className="text-sm text-neutral-400 font-mono-num">
                    {formatCurrencyBRL(settings.financial.minAmount)} a {formatCurrencyBRL(settings.financial.maxAmount)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 mb-4">
                  {QUICK_AMOUNTS.map((val) => {
                    const outOfBounds = val < settings.financial.minAmount || val > settings.financial.maxAmount;
                    const active = Math.abs(amount - val) < 0.01;
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={outOfBounds}
                        onClick={() => handleAmountChange(val)}
                        className={`rounded-lg border px-2.5 py-3 text-sm sm:text-base font-bold font-mono-num transition-none cursor-pointer min-h-[46px] text-center ${
                          active
                            ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                            : outOfBounds
                              ? 'border-[#292929] bg-[#080808]/40 text-neutral-600 cursor-not-allowed'
                              : 'border-[#292929] bg-[#080808] text-neutral-100 hover:border-neutral-500'
                        }`}
                      >
                        {formatCurrencyBRL(val).replace(',00', '')}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="relative sm:w-56 shrink-0">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-neutral-400">
                      R$
                    </span>
                    <input
                      id="exc-custom-amount"
                      type="text"
                      inputMode="decimal"
                      value={customAmountText}
                      onChange={(e) => handleCustomAmountInput(e.target.value)}
                      onBlur={() => setCustomAmountText(String(amount))}
                      aria-label="Outro valor desejado"
                      className="w-full rounded-lg border border-[#292929] bg-[#080808] py-3 pl-11 pr-3 text-lg font-bold text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                    />
                  </div>
                  <div className="flex-1 py-2">
                    <input
                      type="range"
                      min={settings.financial.minAmount}
                      max={settings.financial.maxAmount}
                      step={50}
                      value={amount}
                      onChange={(e) => handleAmountChange(Number(e.target.value))}
                      aria-label="Valor do empréstimo"
                      className="cv-slider"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[#292929] pt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                  <span className="text-base font-bold text-white">
                    Prazo para pagamento (até {maxAllowedInstallments}x sem juros)
                  </span>
                  <span className="text-base font-bold text-[#FFD400] font-mono-num">
                    {simInput.installments}x sem juros
                  </span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {Array.from({ length: maxAllowedInstallments }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setInstallments(n)}
                      className={`rounded-lg border py-3 text-base font-bold font-mono-num transition-colors cursor-pointer min-h-[46px] ${
                        simInput.installments === n
                          ? 'border-[#FFD400] bg-[#FFD400] text-[#080808]'
                          : 'border-[#292929] bg-[#080808] text-neutral-100 hover:border-neutral-500'
                      }`}
                    >
                      {n}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#292929] pt-6">
                <PreferredDueDaySelector
                  value={preferredDueDay}
                  onChange={setPreferredDueDay}
                  firstDueDateIso={simulation.schedule[0]?.dueDate}
                  selectId="exc-due-day"
                />
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#292929] bg-[#080808] p-5 sm:p-6 space-y-5 min-w-0">
              <div className="min-w-0">
                <p className="text-sm text-neutral-300">Condições reais da operação</p>
                <div className="mt-2 min-w-0">
                  <span className="block text-sm text-neutral-300">
                    {simulation.installments} parcelas sem juros adicionais de
                  </span>
                  <span
                    data-testid="exc-installment-value"
                    className="block text-3xl sm:text-4xl font-extrabold text-[#FFD400] font-mono-num break-words"
                  >
                    {formatCurrencyBRL(simulation.installmentValue)}
                  </span>
                </div>

                <dl className="mt-5 space-y-3 border-t border-[#292929] pt-4 text-sm">
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">Valor do empréstimo</dt>
                    <dd className="font-semibold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-requested">
                      {formatCurrencyBRL(simulation.requestedAmount)}
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">Valor a receber (100%)</dt>
                    <dd className="font-semibold text-emerald-400 font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-net">
                      {formatCurrencyBRL(simulation.netAmount)}
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">
                      Taxa da operação ({formatPercentBR(simulation.fixedFeePercentage)})
                    </dt>
                    <dd className="font-bold text-[#FFD400] font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-fee">
                      {formatCurrencyBRL(simulation.otherChargesAmount)}
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">Juros parcelamento</dt>
                    <dd className="font-medium text-neutral-200 font-mono-num min-w-0 max-w-full break-words text-left sm:text-right">
                      0,00% (até 8x sem juros)
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">CET (%)</dt>
                    <dd className="font-semibold text-[#FFD400] font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-cet">
                      {formatPercentBR(simulation.monthlyCet)} a.m. ({formatPercentBR(simulation.annualCet)} a.a.)
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0">
                    <dt className="text-neutral-300 min-w-0 break-words">Vencimento mensal</dt>
                    <dd className="font-semibold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-due-day-display">
                      Todo dia {String(simulation.preferredDueDay ?? preferredDueDay).padStart(2, '0')}
                      {simulation.schedule[0]
                        ? ` (1ª em ${simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                        : ''}
                    </dd>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4 min-w-0 border-t border-[#292929] pt-3">
                    <dt className="font-bold text-white min-w-0 break-words">Total a pagar</dt>
                    <dd className="font-extrabold text-white font-mono-num min-w-0 max-w-full break-words text-left sm:text-right" data-testid="exc-total">
                      {formatCurrencyBRL(simulation.totalPayable)}
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                onClick={() => setStep('FORM')}
                className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-5 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer text-center"
              >
                Continuar para cadastro de dados
                <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Summary strip when past selection */}
      {step !== 'SIMULATION' && (() => {
        const activeSim = createdApp?.simulation ?? simulation;
        const chosenDay = activeSim.preferredDueDay ?? preferredDueDay;
        const firstDue = activeSim.schedule[0]?.dueDate.split('-').reverse().join('/');
        return (
          <div className="rounded-xl border border-[#292929] bg-[#171717] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm sm:text-base">
            <div className="min-w-0">
              <p className="text-neutral-400 text-sm">Condição selecionada</p>
              <p className="font-bold text-white font-mono-num leading-relaxed break-words">
                Empréstimo {formatCurrencyBRL(activeSim.requestedAmount)} · Taxa {formatPercentBR(activeSim.fixedFeePercentage)} ({formatCurrencyBRL(activeSim.otherChargesAmount)}) · {activeSim.installments}x de{' '}
                <span className="text-[#FFD400]">{formatCurrencyBRL(activeSim.installmentValue)}</span> sem juros adicionais
              </p>
            </div>
            <div className="font-mono-num text-sm text-neutral-300 min-w-0 break-words sm:shrink-0">
              Venc.: <strong className="text-white">Dia {String(chosenDay).padStart(2, '0')}</strong>
              {firstDue ? ` (1ª ${firstDue})` : ''} · Total {formatCurrencyBRL(activeSim.totalPayable)}
            </div>
          </div>
        );
      })()}

      <div ref={stepSectionRef} className="scroll-mt-20 space-y-6">
      {/* CLIENT REGISTRATION */}
      {step === 'FORM' && (
        <form onSubmit={handleSubmitProfile} noValidate className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Cadastro de Dados</h2>
              <p className="mt-1 text-sm sm:text-base text-neutral-300">
                Preencha seus dados pessoais para análise de crédito e geração do contrato.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep('SIMULATION')}
              className="text-sm font-semibold text-[#FFD400] hover:underline cursor-pointer"
            >
              Alterar valor/prazo
            </button>
          </div>

          {submitError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 p-3.5 text-sm text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="exc-fullName" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Nome completo *
              </label>
              <input
                id="exc-fullName"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Ana Paula Ferreira"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.fullName && <p className="mt-1 text-sm text-red-400">{fieldErrors.fullName}</p>}
            </div>

            <div>
              <label htmlFor="exc-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CPF *
              </label>
              <input
                id="exc-cpf"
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
              <label htmlFor="exc-birthDate" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Data de nascimento *
              </label>
              <input
                id="exc-birthDate"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.birthDate && <p className="mt-1 text-sm text-red-400">{fieldErrors.birthDate}</p>}
            </div>

            <div>
              <label htmlFor="exc-phone" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Telefone *
              </label>
              <input
                id="exc-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.phone && <p className="mt-1 text-sm text-red-400">{fieldErrors.phone}</p>}
            </div>

            <div>
              <label htmlFor="exc-whatsapp" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                WhatsApp *
              </label>
              <input
                id="exc-whatsapp"
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(formatPhone(e.target.value))}
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.whatsapp && <p className="mt-1 text-sm text-red-400">{fieldErrors.whatsapp}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="exc-email" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                E-mail *
              </label>
              <input
                id="exc-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@dominio.com.br"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.email && <p className="mt-1 text-sm text-red-400">{fieldErrors.email}</p>}
            </div>

            <div>
              <label htmlFor="exc-cep" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                CEP *
              </label>
              <input
                id="exc-cep"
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
              <label htmlFor="exc-street" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Endereço *
              </label>
              <input
                id="exc-street"
                type="text"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="Rua, Avenida, Travessa"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.street && <p className="mt-1 text-sm text-red-400">{fieldErrors.street}</p>}
            </div>

            <div>
              <label htmlFor="exc-number" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Número *
              </label>
              <input
                id="exc-number"
                type="text"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="Ex.: 120"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.number && <p className="mt-1 text-sm text-red-400">{fieldErrors.number}</p>}
            </div>

            <div>
              <label htmlFor="exc-neighborhood" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Bairro *
              </label>
              <input
                id="exc-neighborhood"
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder="Bairro"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.neighborhood && <p className="mt-1 text-sm text-red-400">{fieldErrors.neighborhood}</p>}
            </div>

            <div>
              <label htmlFor="exc-city" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Cidade *
              </label>
              <input
                id="exc-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Cidade"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.city && <p className="mt-1 text-sm text-red-400">{fieldErrors.city}</p>}
            </div>

            <div>
              <label htmlFor="exc-state" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Estado (UF) *
              </label>
              <select
                id="exc-state"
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
              <label htmlFor="exc-occupation" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Ocupação profissional *
              </label>
              <input
                id="exc-occupation"
                type="text"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                placeholder="Ex.: Autônomo, CLT, Comerciante"
                className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white placeholder:text-neutral-600 focus:border-[#FFD400] focus:outline-none"
              />
              {fieldErrors.occupation && <p className="mt-1 text-sm text-red-400">{fieldErrors.occupation}</p>}
            </div>

            <div>
              <label htmlFor="exc-income" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                Renda mensal (R$) *
              </label>
              <input
                id="exc-income"
                type="text"
                inputMode="decimal"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                placeholder="Ex.: 3200,00"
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
                e autorizo o tratamento dos meus dados pela CREDVANCE para análise cadastral e de crédito (LGPD).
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
              {isSubmitting ? 'Salvando cadastro...' : 'Continuar para fotos do RG'}
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </form>
      )}

      {/* RG FRONT & BACK PHOTOS + FAST ANALYSIS */}
      {step === 'DOCUMENTS' && createdApp && (
        <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#FFD400] font-mono-num">
                Protocolo gerado: {createdApp.protocol}
              </p>
              <h2 className="font-display text-2xl font-bold text-white mt-1">
                Fotos do RG (Frente e Verso)
              </h2>
              <p className="mt-1 text-sm sm:text-base text-neutral-300 leading-relaxed">
                Envie fotos nítidas da frente e do verso do seu RG para análise e liberação imediata das condições do empréstimo.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2 text-sm text-neutral-300 max-w-full sm:shrink-0">
              <Lock className="h-4 w-4 text-[#FFD400] shrink-0" aria-hidden="true" />
              <span className="break-words">Armazenamento seguro privado</span>
            </div>
          </div>

          {docError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 p-3.5 text-sm sm:text-base text-red-200">
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{docError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {(['RG_FRENTE', 'RG_VERSO'] as DocumentCategory[]).map((category) => {
              const doc = createdApp.documents.find((d) => d.category === category);
              const previewUrl = photoPreviews[category];
              const isUploading = uploadingCategory === category;

              return (
                <div
                  key={category}
                  className={`rounded-xl border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                    doc ? 'border-emerald-500/40 bg-emerald-950/15' : 'border-[#292929] bg-[#080808]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-white">{DOCUMENT_CATEGORY_LABELS[category]} *</h3>
                      {doc && (
                        <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-400">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Recebida
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-neutral-300 leading-relaxed">
                      {category === 'RG_FRENTE'
                        ? 'Foto do lado com a sua foto e assinatura (JPG, PNG ou PDF).'
                        : 'Foto do lado com número do RG, CPF, filiação e digital (JPG, PNG ou PDF).'}
                    </p>

                    {previewUrl ? (
                      <div className="overflow-hidden rounded-lg border border-[#292929] bg-[#171717]">
                        <img
                          src={previewUrl}
                          alt={DOCUMENT_CATEGORY_LABELS[category]}
                          className="h-44 w-full object-contain bg-[#080808]"
                        />
                      </div>
                    ) : doc ? (
                      <div className="flex items-center gap-2 rounded-lg border border-[#292929] bg-[#171717] p-3 text-sm text-emerald-300">
                        <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{doc.fileName}</span>
                      </div>
                    ) : null}
                  </div>

                  <label className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#171717] px-4 py-3 text-sm font-bold text-white hover:border-[#FFD400] hover:text-[#FFD400] transition-colors cursor-pointer">
                    <Camera className="h-5 w-5" aria-hidden="true" />
                    <span>
                      {isUploading
                        ? 'Enviando foto...'
                        : doc
                          ? 'Substituir foto'
                          : category === 'RG_FRENTE'
                            ? 'Enviar foto do RG Frente'
                            : 'Enviar foto do RG Verso'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,.pdf,application/pdf"
                      disabled={isUploading}
                      data-testid={`upload-${category}`}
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

          <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm">
              <p className="font-semibold text-white">Comprovante de residência (opcional)</p>
              <p className="text-neutral-300 mt-0.5">
                {createdApp.documents.find((d) => d.category === 'COMPROVANTE_RESIDENCIA')?.fileName ??
                  'Pode ser enviado agora ou depois se solicitado.'}
              </p>
            </div>
            <label className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#171717] px-4 py-2.5 text-sm font-semibold text-neutral-200 hover:border-[#FFD400] cursor-pointer shrink-0">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Anexar comprovante</span>
              <input
                type="file"
                accept="image/*,.pdf,application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  handleFileUpload('COMPROVANTE_RESIDENCIA', file);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-t border-[#292929] pt-5">
            <p className="text-sm text-neutral-300 break-words">
              Status:{' '}
              <strong className={hasRgFront ? 'text-emerald-400' : 'text-amber-300'}>
                RG Frente {hasRgFront ? 'OK' : 'pendente'}
              </strong>{' '}
              ·{' '}
              <strong className={hasRgBack ? 'text-emerald-400' : 'text-amber-300'}>
                RG Verso {hasRgBack ? 'OK' : 'pendente'}
              </strong>
            </p>
            <button
              type="button"
              disabled={isSubmitting || !hasRgFront || !hasRgBack}
              onClick={handleRunFastAnalysis}
              className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Sparkles className="h-5 w-5" aria-hidden="true" />
              {isSubmitting ? 'Processando análise...' : 'ENVIAR PARA ANÁLISE'}
            </button>
          </div>
        </section>
      )}

      {/* 10-SECOND REAL-TIME ANALYSIS STEP */}
      {step === 'ANALYZING' && createdApp && (
        <section
          data-testid="analyzing-card"
          className="rounded-2xl border border-[#FFD400]/50 bg-[#171717] p-5 sm:p-10 space-y-6 text-center"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FFD400]/15 text-[#FFD400]">
            <Loader2 className="h-9 w-9 animate-spin" aria-hidden="true" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <p className="text-sm font-mono-num font-bold text-[#FFD400]">
              Protocolo {createdApp.protocol} · Análise rápida em tempo real
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
              Analisando seu cadastro e documentos...
            </h2>
            <p className="text-base text-neutral-300">
              Liberação automática em{' '}
              <strong className="text-[#FFD400] font-mono-num" data-testid="analysis-seconds-left">
                {Math.max(0, Math.ceil((ANALYSIS_DURATION_MS - analysisElapsedMs) / 1000))}s
              </strong>
            </p>
          </div>

          <div className="mx-auto max-w-lg space-y-2">
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#080808] border border-[#292929]">
              <div
                className="h-full bg-[#FFD400] transition-all duration-150"
                style={{ width: `${Math.min(100, Math.round((analysisElapsedMs / ANALYSIS_DURATION_MS) * 100))}%` }}
              />
            </div>
            <p className="text-xs sm:text-sm font-mono-num text-neutral-400">
              {Math.min(100, Math.round((analysisElapsedMs / ANALYSIS_DURATION_MS) * 100))}% concluído
            </p>
          </div>

          <div className="mx-auto max-w-lg grid grid-cols-1 sm:grid-cols-2 gap-3 text-left text-sm">
            {[
              { label: 'Validando CPF e dados cadastrais', thresholdMs: 2000 },
              { label: 'Conferindo RG Frente e Verso', thresholdMs: 4500 },
              { label: 'Calculando parcelas e taxas reais', thresholdMs: 7000 },
              { label: 'Liberando empréstimo e contrato', thresholdMs: 9500 },
            ].map((item) => {
              const done = analysisElapsedMs >= item.thresholdMs;
              return (
                <div
                  key={item.label}
                  className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-3 ${
                    done
                      ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                      : 'border-[#292929] bg-[#080808] text-neutral-300'
                  }`}
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${done ? 'text-emerald-400' : 'text-neutral-600'}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ANALYSIS APPROVAL + SINGLE GATEWAY PAYMENT BUTTON */}
      {step === 'ANALYSIS' && createdApp && clientToken && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-5">
            <div className="space-y-1.5 min-w-0">
              <p className="text-sm font-mono-num text-[#FFD400] break-words">
                Protocolo {createdApp.protocol} · {LOAN_STATUS_LABELS[createdApp.status]}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white break-words" data-testid="fast-analysis-outcome">
                {createdApp.fastAnalysis?.outcome === 'PRE_APROVADA'
                  ? 'Empréstimo aprovado e liberado para contratação!'
                  : 'Solicitação encaminhada para análise complementar'}
              </h2>
              <p className="text-sm sm:text-base text-neutral-300 break-words">
                {createdApp.fastAnalysis?.scoreLabel} · Comprometimento de renda:{' '}
                <strong className="font-mono-num text-[#FFD400]">
                  {createdApp.fastAnalysis?.incomeCommitmentPct.toFixed(1)}%
                </strong>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 min-w-0">
                <span className="block text-xs text-neutral-400">Valor do empréstimo</span>
                <strong className="font-mono-num text-emerald-400 text-base mt-0.5 block break-words">
                  {formatCurrencyBRL(createdApp.simulation.netAmount)}
                </strong>
              </div>
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 min-w-0">
                <span className="block text-xs text-neutral-400">Taxa ({formatPercentBR(createdApp.simulation.fixedFeePercentage)})</span>
                <strong className="font-mono-num text-[#FFD400] text-base mt-0.5 block break-words">
                  {formatCurrencyBRL(createdApp.simulation.otherChargesAmount)}
                </strong>
              </div>
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 min-w-0">
                <span className="block text-xs text-neutral-400">Juros parcelamento</span>
                <strong className="font-mono-num text-white text-base mt-0.5 block break-words">0,00% a.m.</strong>
              </div>
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-3.5 min-w-0">
                <span className="block text-xs text-neutral-400">CET total</span>
                <strong className="font-mono-num text-white text-base mt-0.5 block break-words">
                  {formatPercentBR(createdApp.simulation.monthlyCet)} a.m.
                </strong>
              </div>
              <div className="sm:col-span-2 lg:col-span-1 rounded-xl border border-[#292929] bg-[#080808] p-3.5 min-w-0">
                <span className="block text-xs text-neutral-400">Parcelamento</span>
                <strong className="font-mono-num text-[#FFD400] text-base mt-0.5 block break-words">
                  {createdApp.simulation.installments}x de {formatCurrencyBRL(createdApp.simulation.installmentValue)}
                </strong>
              </div>
            </div>

            {createdApp.fastAnalysis && createdApp.fastAnalysis.reasons.length > 0 && (
              <ul className="space-y-2 text-sm text-neutral-300">
                {createdApp.fastAnalysis.reasons.map((r) => (
                  <li key={r} className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="break-words">{r}</span>
                  </li>
                ))}
              </ul>
            )}

            {createdApp.contract && !settings.financial.serviceFeeEnabled && (
              <div className="border-t border-[#292929] pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-sm sm:text-base text-neutral-200 leading-relaxed">
                  Avance para baixar seu contrato, assinar eletronicamente e informar sua chave Pix.
                </p>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleAgreeProposal}
                  className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-sm sm:text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer shrink-0 text-center"
                >
                  CONTINUAR PARA O CONTRATO
                  <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                </button>
              </div>
            )}
          </section>

          {/* TAXA DE ADESÃO PANEL — ONLY THE GATEWAY PAYMENT BUTTON */}
          {createdApp.contract && settings.financial.serviceFeeEnabled && (
            <section
              data-testid="adhesion-fee-section"
              className="rounded-2xl border border-[#FFD400]/50 bg-[#171717] p-4 sm:p-8 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 text-sm font-bold text-[#FFD400] uppercase">
                    <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Taxa de Adesão Reembolsável</span>
                  </div>
                  <h3 className="font-display text-2xl font-bold text-white mt-1 break-words">
                    Pagar Taxa de Adesão ({formatCurrencyBRL(settings.financial.serviceFeeAmount)})
                  </h3>
                  <p className="text-sm sm:text-base text-emerald-300 font-semibold mt-1 leading-relaxed break-words">
                    100% REEMBOLSADA: o valor de {formatCurrencyBRL(settings.financial.serviceFeeAmount)} volta integralmente junto com o depósito do seu empréstimo via Pix.
                  </p>
                </div>

                <div className="rounded-xl border border-[#292929] bg-[#080808] px-4 py-3 text-left sm:text-right font-mono-num shrink-0 min-w-0">
                  <span className="block text-xs text-neutral-400">Total a receber via Pix</span>
                  <strong className="text-xl font-extrabold text-emerald-400">
                    {formatCurrencyBRL(totalPixPayout)}
                  </strong>
                  <span className="block text-xs text-neutral-400">
                    {formatCurrencyBRL(createdApp.simulation.netAmount)} + {formatCurrencyBRL(adhesionReimbursementAmount)} reembolso
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-neutral-300 leading-relaxed">
                <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                  <p className="break-words"><strong className="text-white">Descrição:</strong> {settings.financial.serviceFeeDescription}</p>
                  <p className="break-words"><strong className="text-white">Finalidade:</strong> {settings.financial.serviceFeePurpose}</p>
                </div>
                <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                  <p className="break-words"><strong className="text-white">Condições e prazo:</strong> {settings.financial.serviceFeeConditions}</p>
                  <p className="break-words"><strong className="text-white">Reembolso garantido:</strong> {settings.financial.serviceFeeRefundPolicy}</p>
                </div>
              </div>

              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-base font-bold text-white">Efetue o pagamento da taxa de adesão</p>
                    <p className="text-sm text-neutral-300 leading-relaxed break-words">
                      {settings.financial.serviceFeePaymentLink
                        ? 'Clique no botão do gateway ao lado para efetuar o pagamento. Ao finalizar, o próprio gateway redireciona automaticamente para a página do seu contrato com seus dados salvos.'
                        : 'O link do gateway de pagamento ainda não foi configurado no painel administrativo.'}
                    </p>
                  </div>

                  {settings.financial.serviceFeePaymentLink && (
                    <a
                      href={settings.financial.serviceFeePaymentLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={handleOpenAdhesionPaymentLink}
                      data-testid="pay-adhesion-fee-btn"
                      className="w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors shrink-0 text-center"
                    >
                      PAGAR TAXA DE ADESÃO ({formatCurrencyBRL(settings.financial.serviceFeeAmount)})
                      <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* CONTRACT + DOWNLOAD PDF + BANK & PIX WITHDRAWAL */}
      {step === 'FINALIZE' && createdApp && clientToken && (
        <div className="space-y-6">
          {flowToast && (
            <div role="status" className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-sm sm:text-base text-emerald-200">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{flowToast}</span>
            </div>
          )}

          {/* Contract Card + Download PDF + Signature */}
          {createdApp.contract && (
            <section className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-8 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 text-lg sm:text-xl font-bold text-white">
                    <FileSignature className="h-5 w-5 text-[#FFD400] shrink-0" aria-hidden="true" />
                    <span className="break-words">Contrato de Empréstimo ({createdApp.contract.contractNumber})</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-400 font-mono-num mt-0.5 break-all">
                    Hash SHA-256: {createdApp.contract.documentHashSha256}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadContractPdf(createdApp, createdApp.contract!)}
                  data-testid="download-contract-pdf-btn"
                  className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-5 py-3 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer shrink-0 text-center"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  BAIXAR CONTRATO (PDF)
                </button>
              </div>

              <div
                data-testid="contract-holder-summary"
                className="rounded-xl border border-[#FFD400]/30 bg-[#080808] p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm"
              >
                <div className="min-w-0">
                  <span className="block text-xs text-neutral-400">Titular do contrato</span>
                  <strong className="text-white break-words block">{createdApp.applicant.fullName}</strong>
                  <span className="block text-xs text-neutral-400 font-mono-num mt-0.5 break-all">
                    CPF {formatCPF(createdApp.applicant.cpf)} · {createdApp.applicant.email}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="block text-xs text-neutral-400">Endereço cadastrado</span>
                  <strong className="text-neutral-200 font-medium break-words block">
                    {createdApp.applicant.street}, {createdApp.applicant.number} — {createdApp.applicant.neighborhood},{' '}
                    {createdApp.applicant.city}/{createdApp.applicant.state}
                  </strong>
                  <span className="block text-xs text-neutral-400 font-mono-num mt-0.5">
                    CEP {formatCEP(createdApp.applicant.cep)}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="block text-xs text-neutral-400">Valor do empréstimo e parcelas</span>
                  <strong className="text-[#FFD400] font-mono-num break-words block">
                    {formatCurrencyBRL(createdApp.simulation.netAmount)} em {createdApp.simulation.installments}x de{' '}
                    {formatCurrencyBRL(createdApp.simulation.installmentValue)}
                  </strong>
                  <span className="block text-xs text-neutral-300 font-mono-num mt-0.5 break-words">
                    Vencimento mensal: Todo dia{' '}
                    {String(createdApp.simulation.preferredDueDay ?? preferredDueDay).padStart(2, '0')}
                    {createdApp.simulation.schedule[0]
                      ? ` (1ª em ${createdApp.simulation.schedule[0].dueDate.split('-').reverse().join('/')})`
                      : ''}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="block text-xs text-neutral-400">Reembolso da taxa de adesão</span>
                  <strong className="text-emerald-400 font-mono-num break-words block">
                    +{formatCurrencyBRL(adhesionReimbursementAmount)} (Total via Pix: {formatCurrencyBRL(totalPixPayout)})
                  </strong>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-xl border border-[#292929] bg-[#080808] p-4 sm:p-5 space-y-3 text-sm text-neutral-300 leading-relaxed">
                {createdApp.contract.sections.map((s) => (
                  <div key={s.title}>
                    <h3 className="font-bold text-white">{s.title}</h3>
                    <p className="whitespace-pre-line mt-1">{s.body}</p>
                  </div>
                ))}
              </div>

              {createdApp.contract.signature ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-sm text-emerald-200 space-y-1">
                  <p className="font-bold text-emerald-300">Contrato assinado eletronicamente!</p>
                  <p>
                    Signatário: {createdApp.contract.signature.signedByName} ({createdApp.contract.signature.signedByCpfMasked}) · Data:{' '}
                    {new Date(createdApp.contract.signature.signedAt).toLocaleString('pt-BR')}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleInlineSignContract} className="space-y-4 border-t border-[#292929] pt-4">
                  {signError && (
                    <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-sm text-red-200">
                      {signError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="exc-sign-name" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                        Confirme seu nome completo
                      </label>
                      <input
                        id="exc-sign-name"
                        type="text"
                        required
                        value={signName}
                        onChange={(e) => setSignName(e.target.value)}
                        className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="exc-sign-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                        Confirme seu CPF
                      </label>
                      <input
                        id="exc-sign-cpf"
                        type="text"
                        required
                        value={signCpf}
                        onChange={(e) => setSignCpf(formatCPF(e.target.value))}
                        className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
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
                      <strong>LI E ESTOU DE ACORDO</strong> com todas as cláusulas do contrato, reembolso da taxa de adesão junto ao depósito, parcelamento e CET informados.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full sm:w-auto min-h-[50px] rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                  >
                    {isSubmitting ? 'Registrando assinatura...' : 'ASSINAR CONTRATO PARA LIBERAR SAQUE'}
                  </button>
                </form>
              )}
            </section>
          )}

          {/* Bank & Pix Withdrawal Form (unlocked once signed) */}
          {createdApp.contract?.signature && (
            <section ref={bankSectionRef} className="rounded-2xl border border-[#FFD400]/40 bg-[#171717] p-4 sm:p-8 space-y-5 scroll-mt-20">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-white">
                    <Building2 className="h-5 w-5 text-[#FFD400] shrink-0" aria-hidden="true" />
                    <h2 className="text-lg sm:text-xl font-bold">
                      Dados Bancários e Chave Pix para Saque
                    </h2>
                  </div>
                  <p className="text-sm text-neutral-300 mt-1 leading-relaxed">
                    Informe sua conta bancária e chave Pix de mesma titularidade ({maskCpf(createdApp.applicant.cpf)}) para receber o depósito.
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-left sm:text-right font-mono-num shrink-0">
                  <span className="block text-xs text-neutral-300">Valor total do saque via Pix</span>
                  <strong className="text-lg font-extrabold text-emerald-400">
                    {formatCurrencyBRL(totalPixPayout)}
                  </strong>
                </div>
              </div>

              {bankSubmitError && (
                <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-sm text-red-200">
                  {bankSubmitError}
                </div>
              )}

              <form onSubmit={handleInlineBankSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="exc-bank-holder" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Titular da conta *
                  </label>
                  <input
                    id="exc-bank-holder"
                    type="text"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.holderName && <p className="text-sm text-red-400 mt-1">{bankErrors.holderName}</p>}
                </div>

                <div>
                  <label htmlFor="exc-bank-cpf" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    CPF do titular *
                  </label>
                  <input
                    id="exc-bank-cpf"
                    type="text"
                    value={holderCpf}
                    onChange={(e) => setHolderCpf(formatCPF(e.target.value))}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.holderCpf && <p className="text-sm text-red-400 mt-1">{bankErrors.holderCpf}</p>}
                </div>

                <div>
                  <label htmlFor="exc-bank-name" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Banco (código e nome) *
                  </label>
                  <input
                    id="exc-bank-name"
                    type="text"
                    value={bankCodeAndName}
                    onChange={(e) => setBankCodeAndName(e.target.value)}
                    placeholder="Ex.: 260 - Nubank"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.bankCodeAndName && <p className="text-sm text-red-400 mt-1">{bankErrors.bankCodeAndName}</p>}
                </div>

                <div>
                  <label htmlFor="exc-bank-ag" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Agência *
                  </label>
                  <input
                    id="exc-bank-ag"
                    type="text"
                    value={agency}
                    onChange={(e) => setAgency(e.target.value)}
                    placeholder="0001"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.agency && <p className="text-sm text-red-400 mt-1">{bankErrors.agency}</p>}
                </div>

                <div>
                  <label htmlFor="exc-bank-acc" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Conta com dígito *
                  </label>
                  <input
                    id="exc-bank-acc"
                    type="text"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="123456-7"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.accountNumber && <p className="text-sm text-red-400 mt-1">{bankErrors.accountNumber}</p>}
                </div>

                <div>
                  <label htmlFor="exc-bank-type" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Tipo de conta *
                  </label>
                  <select
                    id="exc-bank-type"
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as 'CORRENTE' | 'POUPANCA')}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white focus:border-[#FFD400] focus:outline-none"
                  >
                    <option value="CORRENTE">Conta Corrente</option>
                    <option value="POUPANCA">Conta Poupança</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="exc-pix-type" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Tipo de Chave Pix *
                  </label>
                  <select
                    id="exc-pix-type"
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
                  <label htmlFor="exc-bank-pix" className="block text-sm font-semibold text-neutral-200 mb-1.5">
                    Chave Pix para recebimento *
                  </label>
                  <input
                    id="exc-bank-pix"
                    type="text"
                    required
                    value={pixKey}
                    onChange={(e) => setPixKey(e.target.value)}
                    placeholder="Informe sua chave Pix"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-3 text-base text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                  {bankErrors.pixKey && <p className="text-sm text-red-400 mt-1">{bankErrors.pixKey}</p>}
                </div>

                <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    data-testid="request-pix-withdrawal-btn"
                    className="w-full sm:w-auto min-h-[50px] rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                  >
                    {isSubmitting ? 'Processando solicitação de saque...' : 'SOLICITAR SAQUE VIA PIX'}
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}

      {/* WITHDRAWAL IN PROCESSING (UP TO 24 HOURS) */}
      {step === 'DONE' && createdApp && clientToken && (
        <section
          data-testid="withdrawal-processing-card"
          className="rounded-2xl border border-[#FFD400]/50 bg-[#171717] p-5 sm:p-10 text-center space-y-6"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FFD400]/15 text-[#FFD400]">
            <Clock className="h-9 w-9" aria-hidden="true" />
          </div>

          <div className="space-y-2 max-w-2xl mx-auto">
            <p className="text-sm font-mono-num text-[#FFD400] uppercase font-bold">
              Protocolo {createdApp.protocol} · {LOAN_STATUS_LABELS[createdApp.status]}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
              Saque em processamento — Prazo de até 24 horas
            </h2>
            <p className="text-base text-neutral-300 leading-relaxed">
              Seu pedido de saque foi registrado com sucesso! O valor de{' '}
              <strong className="text-emerald-400 font-mono-num">{formatCurrencyBRL(totalPixPayout)}</strong>{' '}
              ({formatCurrencyBRL(createdApp.simulation.netAmount)} do empréstimo
              {adhesionReimbursementAmount > 0
                ? ` + ${formatCurrencyBRL(adhesionReimbursementAmount)} de reembolso da taxa de adesão`
                : ''}
              ) será transferido via Pix em até <strong>24 horas</strong> para a chave{' '}
              <strong className="text-white font-mono-num">{createdApp.bankTransfer?.pixKey}</strong>.
            </p>
          </div>

          <div className="mx-auto max-w-xl rounded-xl border border-[#292929] bg-[#080808] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm text-left">
            <div className="min-w-0">
              <span className="block text-neutral-400">Banco / Conta</span>
              <strong className="text-white break-words block">{createdApp.bankTransfer?.bankCodeAndName}</strong>
              <span className="block text-neutral-400 font-mono-num break-words">
                Ag {createdApp.bankTransfer?.agency} · Cc {createdApp.bankTransfer?.accountNumber}
              </span>
            </div>
            <div className="min-w-0">
              <span className="block text-neutral-400">Chave Pix ({createdApp.bankTransfer?.pixKeyType || 'CPF'})</span>
              <strong className="text-[#FFD400] font-mono-num break-all">{createdApp.bankTransfer?.pixKey}</strong>
            </div>
            <div className="min-w-0">
              <span className="block text-neutral-400">Previsão de depósito</span>
              <strong className="text-emerald-400">Em até 24 horas</strong>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            {createdApp.contract && (
              <button
                type="button"
                onClick={() => downloadContractPdf(createdApp, createdApp.contract!)}
                className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#080808] px-5 py-3 text-sm sm:text-base font-bold text-white hover:border-[#FFD400] cursor-pointer"
              >
                <Download className="h-4 w-4 text-[#FFD400]" aria-hidden="true" />
                Baixar Contrato (PDF)
              </button>
            )}
            <button
              type="button"
              onClick={() => onApplicationReady(createdApp, clientToken)}
              className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3 text-sm sm:text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Acompanhar na Área do Cliente
            </button>
          </div>
        </section>
      )}
      </div>
    </main>
  );
};
