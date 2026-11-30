import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Cloud,
  Copy,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Plus,
  Search,
  Settings,
  Users,
  Wallet,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  auth,
  onAuthStateChanged,
  signInWithGoogleForAdmin,
  signOutSupabase,
  type User,
} from '../../supabase';
import {
  getPublicSettingsFromSupabase,
  listInviteLinksFromSupabase,
  saveInviteLinkToSupabase,
  savePublicSettingsToSupabase,
  verifyAdminPermissionInSupabase,
} from '../../services/supabaseStore';
import {
  AMORTIZATION_LABELS,
  AdminDashboardStats,
  AmortizationModel,
  ExclusiveInviteLink,
  LOAN_STATUS_LABELS,
  LoanApplication,
  LoanStatus,
  PlatformSettings,
  SERVICE_FEE_STATUS_LABELS,
  ServiceFeeStatus,
} from '../../shared/types';
import { formatCurrencyBRL, formatPercentBR, formatPhone, maskCpf } from '../../shared/validation';
import { BrandLogo } from '../BrandLogo';
import { AdminChart } from './AdminChart';
import { AdminClientDossierModal } from './AdminClientDossierModal';

type AdminTab = 'DASHBOARD' | 'LINKS' | 'CLIENTES' | 'LIBERACAO' | 'CARTEIRA' | 'TAXA' | 'CONFIGURACOES';

interface AdminPortalProps {
  onSettingsUpdated: (settings: PlatformSettings) => void;
  onExitAdmin: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  onSettingsUpdated,
  onExitAdmin,
}) => {
  // Auth state (Bearer token stored strictly in React memory)
  const [authStatus, setAuthStatus] = useState<{ configuredViaEnv: boolean; claimed: boolean } | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminName, setAdminName] = useState<string>('Administrador');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [claimNameInput, setClaimNameInput] = useState('Administrador CredVance');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Dashboard data
  const [activeTab, setActiveTab] = useState<AdminTab>('DASHBOARD');
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [settingsForm, setSettingsForm] = useState<PlatformSettings | null>(null);
  const [inviteLinks, setInviteLinks] = useState<ExclusiveInviteLink[]>([]);
  const [walletWithdrawals, setWalletWithdrawals] = useState<Array<Record<string, unknown>>>([]);
  const [walletProfiles, setWalletProfiles] = useState<Array<Record<string, unknown>>>([]);
  const [walletLoading, setWalletLoading] = useState(false);

  // Exclusive link creation state
  const [newInviteLabel, setNewInviteLabel] = useState('');
  const [newInviteCode, setNewInviteCode] = useState('');
  const [newInviteAmount, setNewInviteAmount] = useState(300);
  const [newInviteMaxInst, setNewInviteMaxInst] = useState(8);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  // Filters & modals
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedApp, setSelectedApp] = useState<LoanApplication | null>(null);
  const [disbursementConfirmApp, setDisbursementConfirmApp] = useState<LoanApplication | null>(null);
  const [adminToast, setAdminToast] = useState<string | null>(null);

  // Supabase Auth & cloud sync state
  const [supabaseUser, setSupabaseUser] = useState<User | null>(() => auth.currentUser);
  const [isSupabaseAdmin, setIsSupabaseAdmin] = useState<boolean>(false);
  const [supabaseBusy, setSupabaseBusy] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [settingsSaveMessage, setSettingsSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Refs to prevent unstable prop callbacks or async refreshes from overwriting unsaved inputs
  const onSettingsUpdatedRef = useRef(onSettingsUpdated);
  onSettingsUpdatedRef.current = onSettingsUpdated;
  const settingsDirtyRef = useRef(false);
  const latestSettingsFormRef = useRef<PlatformSettings | null>(null);
  latestSettingsFormRef.current = settingsForm;
  const inviteLinksRef = useRef<ExclusiveInviteLink[]>([]);
  inviteLinksRef.current = inviteLinks;

  const editSettingsForm = useCallback((updater: (prev: PlatformSettings) => PlatformSettings) => {
    settingsDirtyRef.current = true;
    setSettingsSaveMessage(null);
    setSettingsForm((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      latestSettingsFormRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setSupabaseUser(user);
      if (user) {
        try {
          const allowed = await verifyAdminPermissionInSupabase();
          setIsSupabaseAdmin(allowed);
        } catch {
          setIsSupabaseAdmin(false);
        }
      } else {
        setIsSupabaseAdmin(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    fetch('/api/admin/auth/status')
      .then((r) => r.json())
      .then((data) => setAuthStatus(data))
      .catch(() => setAuthStatus({ configuredViaEnv: false, claimed: false }));
  }, []);

  const loadWalletWithdrawals = useCallback(async (token: string) => {
    setWalletLoading(true);
    try {
      const res = await fetch('/api/admin/wallet/withdrawals', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const data = await res.json();
      if (res.ok) { setWalletWithdrawals(Array.isArray(data.withdrawals) ? data.withdrawals : []); const profileRes = await fetch('/api/admin/wallet/profiles', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }); const profileData = await profileRes.json(); if (profileRes.ok) setWalletProfiles(Array.isArray(profileData.profiles) ? profileData.profiles : []); }
      else setAdminToast(data.error || 'Não foi possível carregar os saques da carteira.');
    } catch { setAdminToast('Falha de comunicação ao carregar saques.'); }
    finally { setWalletLoading(false); }
  }, []);

  const updateWalletWithdrawal = useCallback(async (id: string, status: 'PAID' | 'REJECTED') => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/wallet/withdrawals/${encodeURIComponent(id)}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ status }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Não foi possível atualizar o saque.');
      setAdminToast(status === 'PAID' ? 'Saque marcado como pago.' : 'Saque rejeitado e valor devolvido à carteira.');
      await loadWalletWithdrawals(adminToken);
    } catch (error) { setAdminToast(error instanceof Error ? error.message : 'Erro ao processar saque.'); }
  }, [adminToken, loadWalletWithdrawals]);

  useEffect(() => {
    if (activeTab === 'CARTEIRA' && adminToken) void loadWalletWithdrawals(adminToken);
  }, [activeTab, adminToken, loadWalletWithdrawals]);

  const resolveMergedSettings = useCallback(
    (serverSettings: PlatformSettings, fbSettings: PlatformSettings | null): PlatformSettings => {
      if (!fbSettings) return serverSettings;
      const serverLink = (serverSettings.financial.serviceFeePaymentLink || '').trim();
      const fbLink = (fbSettings.financial.serviceFeePaymentLink || '').trim();
      const serverTs = Date.parse(serverSettings.updatedAt || '') || 0;
      const fbTs = Date.parse(fbSettings.updatedAt || '') || 0;

      if (serverLink && !fbLink) {
        return serverSettings;
      }
      if (serverLink && fbLink && serverTs > fbTs + 2000) {
        return serverSettings;
      }
      if (!serverLink && !fbLink && serverTs > fbTs + 2000) {
        return serverSettings;
      }
      return fbSettings;
    },
    [],
  );

  const loadDashboard = useCallback(
    async (token: string, period = periodDays) => {
      const res = await fetch(`/api/admin/dashboard?period=${period}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.status === 401) {
        setAdminToken(null);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
        setApplications(data.applications);
        const serverSettings = data.settings as PlatformSettings;
        let resolvedSettings = serverSettings;
        const resolvedInvites = Array.isArray(data.inviteLinks)
          ? (data.inviteLinks as ExclusiveInviteLink[])
          : [];

        try {
          const fbSettings = await getPublicSettingsFromSupabase();
          resolvedSettings = resolveMergedSettings(serverSettings, fbSettings);
        } catch {
          // Ignore transient Supabase read errors during initial hydration
        }

        if (!settingsDirtyRef.current) {
          setSettingsForm(resolvedSettings);
          latestSettingsFormRef.current = resolvedSettings;
          onSettingsUpdatedRef.current(resolvedSettings);
        }
        setInviteLinks(resolvedInvites);
        if (data.adminName) setAdminName(data.adminName);
      }
    },
    [periodDays, resolveMergedSettings],
  );

  useEffect(() => {
    if (adminToken) {
      loadDashboard(adminToken, periodDays);
    }
  }, [adminToken, periodDays, loadDashboard]);

  useEffect(() => {
    if (!adminToken || !isSupabaseAdmin) return;
    let cancelled = false;
    listInviteLinksFromSupabase()
      .then((fbInvites) => {
        if (cancelled || fbInvites.length === 0) return;
        setInviteLinks((prev) => {
          const byCode = new Map<string, ExclusiveInviteLink>();
          for (const inv of prev) byCode.set(inv.code.toUpperCase(), inv);
          for (const inv of fbInvites) byCode.set(inv.code.toUpperCase(), inv);
          return Array.from(byCode.values());
        });
      })
      .catch(() => {
        // Keep server invites if Supabase list fails transiently
      });
    return () => {
      cancelled = true;
    };
  }, [adminToken, isSupabaseAdmin]);

  const handleFirstRunClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/auth/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput, adminName: claimNameInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Não foi possível definir a credencial administrativa.');
        return;
      }
      setPasscodeInput('');
      setAdminName(data.adminName);
      setAdminToken(data.adminToken);
      setAuthStatus({ configuredViaEnv: false, claimed: true });
    } catch {
      setAuthError('Erro ao registrar senha administrativa.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Credencial inválida.');
        return;
      }
      setPasscodeInput('');
      setAdminName(data.adminName);
      setAdminToken(data.adminToken);
    } catch {
      setAuthError('Erro ao autenticar.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAuthorizeDisbursement = async (app: LoanApplication) => {
    if (!adminToken) return;
    setDisbursementConfirmApp(null);
    const res = await fetch(`/api/admin/applications/${app.id}/disbursement/authorize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (res.ok) {
      setAdminToast(`Liberação autorizada para ${app.applicant.fullName}. Status: Transferência em processamento.`);
      await loadDashboard(adminToken);
      if (selectedApp?.id === app.id) setSelectedApp(data.application);
    } else {
      setAdminToast(data.error || 'Erro ao autorizar liberação.');
    }
  };

  const handleConfirmTransferDone = async (app: LoanApplication) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/applications/${app.id}/disbursement/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (res.ok) {
      setAdminToast(`Pix confirmado para ${app.applicant.fullName}. Status: EMPRÉSTIMO LIBERADO.`);
      await loadDashboard(adminToken);
      if (selectedApp?.id === app.id) setSelectedApp(data.application);
    } else {
      setAdminToast(data.error || 'Erro ao confirmar transferência.');
    }
  };

  const handleQuickConfirmFee = async (app: LoanApplication) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/applications/${app.id}/service-fee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: ServiceFeeStatus.CONFIRMADO }),
    });
    const data = await res.json();
    if (res.ok) {
      setAdminToast(`Taxa de adesão confirmada para ${app.applicant.fullName}. Lembre-se: valor será reembolsado junto ao Pix.`);
      await loadDashboard(adminToken);
      if (selectedApp?.id === app.id) setSelectedApp(data.application);
    } else {
      setAdminToast(data.error || 'Erro ao confirmar taxa.');
    }
  };

  const buildNormalizedSettingsPayload = (source: PlatformSettings | null = settingsForm): PlatformSettings | null => {
    if (!source) return null;
    const rawLink = (source.financial.serviceFeePaymentLink || '').replace(/[\r\n\t]+/g, '').trim();
    const normalizedLink =
      rawLink && !/^https?:\/\//i.test(rawLink) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(rawLink)
        ? `https://${rawLink}`
        : rawLink;
    return {
      ...source,
      financial: {
        ...source.financial,
        serviceFeePaymentLink: normalizedLink,
      },
    };
  };

  const handleConnectSupabaseAndSync = async (syncCurrentForm = false) => {
    const pendingPayload = syncCurrentForm ? buildNormalizedSettingsPayload(latestSettingsFormRef.current) : null;
    setSupabaseBusy(true);
    try {
      const user = await signInWithGoogleForAdmin();
      if (!user) return;
      setSupabaseUser(user);
      const allowed = await verifyAdminPermissionInSupabase();
      setIsSupabaseAdmin(allowed);
      if (!allowed) {
        setAdminToast(
          `Conta Google conectada (${user.email || 'sem e-mail'}), mas apenas ${BOOTSTRAP_ADMIN_EMAIL} possui permissão de escrita no Supabase.`,
        );
        return;
      }

      if (syncCurrentForm && pendingPayload) {
        let baseSettings = pendingPayload;
        if (adminToken) {
          try {
            const res = await fetch('/api/admin/settings', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify(pendingPayload),
            });
            const serverData = await res.json();
            if (res.ok && serverData?.settings) {
              baseSettings = serverData.settings as PlatformSettings;
            }
          } catch {
            // Continue saving to Supabase even if local PUT had a transient error
          }
        }
        const savedFb = await savePublicSettingsToSupabase(baseSettings);
        settingsDirtyRef.current = false;
        setSettingsForm(savedFb);
        latestSettingsFormRef.current = savedFb;
        onSettingsUpdatedRef.current(savedFb);
        for (const inv of inviteLinksRef.current) {
          await saveInviteLinkToSupabase({
            code: inv.code,
            label: inv.label,
            active: inv.active,
            suggestedAmount: inv.suggestedAmount,
            maxInstallments: inv.maxInstallments,
          });
        }
        const msg = 'Google conectado e link de pagamento salvo no Supabase para todos os clientes!';
        setAdminToast(msg);
        setSettingsSaveMessage({ type: 'ok', text: msg });
        return;
      }

      setAdminToast(`Supabase conectado (${user.email}). Todas as alterações serão salvas na nuvem para todos os clientes.`);
      if (adminToken && !settingsDirtyRef.current) {
        await loadDashboard(adminToken, periodDays);
      }
    } catch (err) {
      setAdminToast(err instanceof Error ? err.message : 'Não foi possível conectar a conta Google ao Supabase.');
    } finally {
      setSupabaseBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !settingsForm || savingSettings) return;
    const payload = buildNormalizedSettingsPayload(settingsForm);
    if (!payload) return;

    if (payload.financial.serviceFeePaymentLink) {
      try {
        const parsed = new URL(payload.financial.serviceFeePaymentLink);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          const errMsg = 'O link de pagamento deve começar com http:// ou https://';
          setAdminToast(errMsg);
          setSettingsSaveMessage({ type: 'err', text: errMsg });
          return;
        }
      } catch {
        const errMsg = 'O link de pagamento deve ser um endereço válido (ex.: https://pay.seucheckout.com).';
        setAdminToast(errMsg);
        setSettingsSaveMessage({ type: 'err', text: errMsg });
        return;
      }
    }

    setSavingSettings(true);
    setSettingsSaveMessage(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'Erro ao salvar configurações.';
        setAdminToast(errMsg);
        setSettingsSaveMessage({ type: 'err', text: errMsg });
        return;
      }

      let finalSettings = data.settings as PlatformSettings;
      if (isSupabaseAdmin) {
        try {
          finalSettings = await savePublicSettingsToSupabase(finalSettings);
          const okMsg = 'Configurações e link de pagamento salvos no servidor e no Supabase!';
          setAdminToast(okMsg);
          setSettingsSaveMessage({ type: 'ok', text: okMsg });
        } catch (err) {
          const warnMsg =
            err instanceof Error
              ? `Salvo no servidor, mas houve erro ao salvar no Supabase: ${err.message}`
              : 'Salvo no servidor; conecte sua conta Google para sincronizar no Supabase.';
          setAdminToast(warnMsg);
          setSettingsSaveMessage({ type: 'ok', text: warnMsg });
        }
      } else {
        const okMsg = 'Link e configurações salvos! Agora o botão do cliente já usa este endereço.';
        setAdminToast(okMsg);
        setSettingsSaveMessage({ type: 'ok', text: okMsg });
      }
      settingsDirtyRef.current = false;
      setSettingsForm(finalSettings);
      latestSettingsFormRef.current = finalSettings;
      onSettingsUpdatedRef.current(finalSettings);
    } catch {
      const errMsg = 'Falha de conexão ao salvar configurações. Tente novamente.';
      setAdminToast(errMsg);
      setSettingsSaveMessage({ type: 'err', text: errMsg });
    } finally {
      setSavingSettings(false);
    }
  };

  const buildExclusiveUrl = (code?: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return code ? `${origin}/contratar?convite=${encodeURIComponent(code)}` : `${origin}/contratar`;
  };

  const handleCopyExclusiveUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkId(id);
      setAdminToast(`Link copiado: ${url}`);
      window.setTimeout(() => setCopiedLinkId((prev) => (prev === id ? null : prev)), 2500);
    } catch {
      setAdminToast(`Link disponível para envio: ${url}`);
    }
  };

  const handleCreateInviteLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    const res = await fetch('/api/admin/invites', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        label: newInviteLabel.trim() || 'Link Exclusivo Cliente',
        code: newInviteCode.trim() || undefined,
        suggestedAmount: newInviteAmount,
        maxInstallments: newInviteMaxInst,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      const created = data.invite as ExclusiveInviteLink;
      setInviteLinks(data.inviteLinks);
      setNewInviteLabel('');
      setNewInviteCode('');
      if (isSupabaseAdmin) {
        try {
          await saveInviteLinkToSupabase({
            code: created.code,
            label: created.label,
            active: created.active,
            suggestedAmount: created.suggestedAmount,
            maxInstallments: created.maxInstallments,
          });
          setAdminToast(`Link exclusivo "${created.code}" salvo no Supabase e pronto para todos os clientes!`);
          return;
        } catch {
          // Fall through to local toast
        }
      }
      setAdminToast(`Link exclusivo "${created.code}" criado! Conecte o Google Supabase para sincronizá-lo na nuvem.`);
    } else {
      setAdminToast(data.error || 'Erro ao criar link exclusivo.');
    }
  };

  const handleToggleInviteLink = async (id: string) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/invites/${id}/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (res.ok) {
      const updated = data.invite as ExclusiveInviteLink;
      setInviteLinks(data.inviteLinks);
      if (isSupabaseAdmin) {
        try {
          await saveInviteLinkToSupabase({
            code: updated.code,
            label: updated.label,
            active: updated.active,
            suggestedAmount: updated.suggestedAmount,
            maxInstallments: updated.maxInstallments,
          });
        } catch {
          // Non-fatal fallback
        }
      }
      setAdminToast(
        `Link "${updated.code}" ${updated.active ? 'ativado' : 'desativado'} com sucesso.`,
      );
    }
  };

  const filteredApplications = useMemo(() => {
    return applications.filter((a) => {
      const matchesStatus = statusFilter === 'ALL' || a.status === statusFilter;
      const q = searchTerm.trim().toLowerCase();
      const matchesQuery =
        !q ||
        a.applicant.fullName.toLowerCase().includes(q) ||
        a.protocol.toLowerCase().includes(q) ||
        a.applicant.email.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [applications, statusFilter, searchTerm]);

  const disbursementQueue = useMemo(() => {
    return applications.filter(
      (a) =>
        a.status === LoanStatus.CONTRATO_ASSINADO ||
        a.status === LoanStatus.AGUARDANDO_LIBERACAO ||
        a.status === LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO ||
        a.status === LoanStatus.EMPRESTIMO_LIBERADO,
    );
  }, [applications]);

  // --- AUTH GATE (FIRST-RUN SETUP OR LOGIN) ---
  if (!adminToken) {
    if (!authStatus) {
      return (
        <main className="min-h-[82vh] flex items-center justify-center px-4 py-12 bg-[#080808]">
          <div className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#171717] p-8 text-center text-sm text-neutral-300">
            Verificando credenciais administrativas...
          </div>
        </main>
      );
    }
    const needsFirstRunClaim = !authStatus.configuredViaEnv && !authStatus.claimed;

    return (
      <main className="min-h-[82vh] flex items-center justify-center px-4 py-12 bg-[#080808]">
        <div className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#171717] p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <BrandLogo variant="dark" size="md" />
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs text-neutral-400 hover:text-white cursor-pointer"
            >
              Voltar ao site
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFD400]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Acesso Administrativo Restrito</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white">
              {needsFirstRunClaim ? 'Configurar senha administrativa inicial' : 'Entrar no painel administrativo'}
            </h1>
            <p className="text-xs text-neutral-400 leading-relaxed">
              {needsFirstRunClaim
                ? 'Nenhuma senha administrativa foi configurada no ambiente ainda. Defina uma senha forte (mínimo 8 caracteres) para proteger este painel na sessão atual.'
                : 'Informe a credencial de acesso do operador para gerenciar solicitações, contratos, taxas e liberações.'}
            </p>
          </div>

          {authError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {needsFirstRunClaim ? (
            <form onSubmit={handleFirstRunClaim} className="space-y-4">
              <div>
                <label htmlFor="admin-claim-name" className="block text-xs font-semibold text-neutral-200 mb-1.5">
                  Nome do responsável
                </label>
                <input
                  id="admin-claim-name"
                  type="text"
                  required
                  value={claimNameInput}
                  onChange={(e) => setClaimNameInput(e.target.value)}
                  className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2.5 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-claim-pass" className="block text-xs font-semibold text-neutral-200 mb-1.5">
                  Definir senha administrativa (mín. 8 caracteres)
                </label>
                <input
                  id="admin-claim-pass"
                  type="password"
                  required
                  minLength={8}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2.5 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full rounded-lg bg-[#FFD400] px-5 py-3 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
              >
                {authLoading ? 'Configurando...' : 'Definir senha e entrar'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin-login-pass" className="block text-xs font-semibold text-neutral-200 mb-1.5">
                  Senha administrativa
                </label>
                <input
                  id="admin-login-pass"
                  type="password"
                  required
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2.5 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full rounded-lg bg-[#FFD400] px-5 py-3 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
              >
                {authLoading ? 'Verificando...' : 'Acessar painel administrativo'}
              </button>
            </form>
          )}
        </div>
      </main>
    );
  }

  // --- AUTHENTICATED ADMIN WORKSPACE ---
  return (
    <div className="min-h-screen bg-[#080808] text-white flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[#292929] bg-[#171717] p-4 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <BrandLogo variant="dark" size="md" />
            <span className="text-[11px] font-mono-num text-[#FFD400]">ADMIN</span>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0" aria-label="Menu administrativo">
            {(
              [
                ['DASHBOARD', 'Dashboard', LayoutDashboard],
                ['LINKS', 'Links Exclusivos', Link2],
                ['CLIENTES', 'Clientes e Análise', Users],
                ['LIBERACAO', 'Liberação / Saques Pix', Banknote],
                ['CARTEIRA', 'Carteira e recompensas', Wallet],
                ['TAXA', 'Taxa de Adesão', CreditCard],
                ['CONFIGURACOES', 'Configurações', Settings],
              ] as const
            ).map(([tabId, label, Icon]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tabId
                    ? 'bg-[#FFD400] text-[#080808] font-bold'
                    : 'text-neutral-300 hover:bg-[#292929] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block border-t border-[#292929] pt-4 space-y-3 text-xs">
          <p className="text-neutral-400">
            Operador: <strong className="text-white block truncate">{adminName}</strong>
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onExitAdmin}
              className="flex-1 rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-xs font-semibold text-neutral-200 hover:border-[#FFD400] cursor-pointer"
            >
              Ver site
            </button>
            <button
              type="button"
              onClick={() => setAdminToken(null)}
              className="inline-flex items-center justify-center rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-xs text-neutral-300 hover:text-white cursor-pointer"
              aria-label="Encerrar sessão administrativa"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 overflow-x-hidden">
        {/* Top contextual bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#292929] pb-4">
          <div>
            <p className="text-xs text-neutral-400">CREDVANCE · Painel Operacional</p>
            <h1 className="font-display text-2xl font-bold text-white">
              {activeTab === 'DASHBOARD' && 'Dashboard Operacional'}
              {activeTab === 'LINKS' && 'Links Exclusivos para Clientes'}
              {activeTab === 'CLIENTES' && 'Gerenciamento de Clientes'}
              {activeTab === 'LIBERACAO' && 'LIBERAÇÃO E SAQUES PIX'}
              {activeTab === 'CARTEIRA' && 'Carteira e saques de clientes'}
              {activeTab === 'TAXA' && 'Taxa de Adesão e Link de Pagamento'}
              {activeTab === 'CONFIGURACOES' && 'Configurações Administrativas'}
            </h1>
          </div>
          <div className="flex lg:hidden items-center gap-2">
            <button
              type="button"
              onClick={onExitAdmin}
              className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-neutral-200"
            >
              Ver site
            </button>
            <button
              type="button"
              onClick={() => setAdminToken(null)}
              className="rounded-lg border border-[#292929] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-neutral-300"
            >
              Sair
            </button>
          </div>
        </div>

        {/* Supabase Cloud Persistence Bar */}
        <div
          data-testid="supabase-sync-banner"
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm ${
            isSupabaseAdmin
              ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
              : 'border-[#FFD400]/40 bg-[#171717] text-neutral-200'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Cloud
              className={`h-4 w-4 shrink-0 mt-0.5 ${isSupabaseAdmin ? 'text-emerald-400' : 'text-[#FFD400]'}`}
              aria-hidden="true"
            />
            <div className="min-w-0 break-words">
              {isSupabaseAdmin ? (
                <>
                  <strong className="text-emerald-300 block">
                    Supabase conectado ({supabaseUser?.email})
                  </strong>
                  <span className="text-xs text-emerald-200/80">
                    O link de pagamento e os links exclusivos ficam salvos na nuvem para todos os clientes acessarem.
                  </span>
                </>
              ) : (
                <>
                  <strong className="text-[#FFD400] block">
                    Sincronização em nuvem (Supabase)
                  </strong>
                  <span className="text-xs text-neutral-300">
                    {supabaseUser
                      ? `Conta conectada (${supabaseUser.email}) não autorizada. Conecte com ${BOOTSTRAP_ADMIN_EMAIL}.`
                      : 'Conecte sua conta Google de administrador para gravar o link de pagamento e os links exclusivos no Supabase para todos os clientes.'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isSupabaseAdmin ? (
              <button
                type="button"
                disabled={supabaseBusy}
                onClick={() => handleConnectSupabaseAndSync(true)}
                data-testid="connect-supabase-google-btn"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-60 cursor-pointer"
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                {supabaseBusy ? 'Conectando...' : 'Conectar Google (Supabase)'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={supabaseBusy}
                  onClick={() => handleConnectSupabaseAndSync(true)}
                  className="rounded-lg border border-emerald-500/40 bg-[#080808] px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-400 cursor-pointer"
                >
                  Sincronizar agora
                </button>
                <button
                  type="button"
                  onClick={() => void signOutSupabase()}
                  className="rounded-lg border border-[#292929] bg-[#080808] px-3 py-1.5 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                >
                  Desconectar Google
                </button>
              </>
            )}
          </div>
        </div>

        {adminToast && (
          <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-[#FFD400]/40 bg-[#FFD400]/10 p-3.5 text-xs sm:text-sm text-[#FFD400]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{adminToast}</span>
            </div>
            <button type="button" onClick={() => setAdminToast(null)} className="text-xs underline cursor-pointer">
              Fechar
            </button>
          </div>
        )}

        {/* TAB 1: DASHBOARD */}
        {activeTab === 'CARTEIRA' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Solicitações de saque Pix</h2><p className="text-sm text-neutral-400">Gerencie pedidos de saque da carteira dos clientes.</p></div><button type="button" onClick={() => adminToken && void loadWalletWithdrawals(adminToken)} className="rounded-lg border border-[#343434] px-3 py-2 text-sm">Atualizar</button></div>
            {walletLoading ? <p className="text-sm text-neutral-400">Carregando solicitações...</p> : walletWithdrawals.length === 0 ? <div className="rounded-xl border border-[#303030] bg-[#141414] p-6 text-center text-sm text-neutral-400">Nenhuma solicitação de saque registrada.</div> : (
              <div className="overflow-x-auto rounded-xl border border-[#303030]"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#171717] text-xs uppercase text-neutral-400"><tr><th className="p-3">Cliente / Solicitação</th><th className="p-3">Valor</th><th className="p-3">Chave Pix</th><th className="p-3">Status</th><th className="p-3">Ações</th></tr></thead><tbody>{walletWithdrawals.map((w) => { const id = String(w.id || ''); const status = String(w.status || ''); return <tr key={id} className="border-t border-[#292929]"><td className="p-3"><div className="font-semibold">{String(w.ownerApplicationId || '')}</div><div className="text-xs text-neutral-500">{id}</div></td><td className="p-3 font-bold">{formatCurrencyBRL(Number(w.amount || 0))}</td><td className="p-3"><div>{String(w.pixKey || '')}</div><div className="text-xs text-neutral-500">{String(w.pixKeyType || '')}</div></td><td className="p-3">{status === 'PENDING' ? 'Em análise' : status === 'PAID' ? 'Pago' : 'Rejeitado'}</td><td className="p-3"><div className="flex gap-2">{status === 'PENDING' && <><button type="button" onClick={() => void updateWalletWithdrawal(id, 'PAID')} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold">Marcar pago</button><button type="button" onClick={() => void updateWalletWithdrawal(id, 'REJECTED')} className="rounded-md border border-red-500/50 px-3 py-2 text-xs text-red-200">Rejeitar</button></>}</div></td></tr>; })}</tbody></table></div>
            )}
            <p className="text-xs text-neutral-500">Marque como pago somente depois de realizar a transferência Pix. Ao rejeitar, o saldo é devolvido automaticamente.</p>
            <div className="space-y-3 pt-4"><div><h2 className="text-lg font-bold">Carteiras e indicações</h2><p className="text-sm text-neutral-400">Saldo, progresso de indicação e recompensas por solicitação.</p></div><div className="overflow-x-auto rounded-xl border border-[#303030]"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-[#171717] text-xs uppercase text-neutral-400"><tr><th className="p-3">Protocolo / ID</th><th className="p-3">Saldo</th><th className="p-3">Indicações</th><th className="p-3">Recompensas</th><th className="p-3">Prêmio</th></tr></thead><tbody>{walletProfiles.map((p) => <tr key={String(p.applicationId)} className="border-t border-[#292929]"><td className="p-3 font-mono text-xs">{String(p.applicationId)}</td><td className="p-3">{formatCurrencyBRL(Number(p.availableBalance || 0))}</td><td className="p-3">{Number(p.referralCount || 0)} / 20</td><td className="p-3">{formatCurrencyBRL(Number(p.totalReferralRewards || 0))}</td><td className="p-3">{p.rewardIssued ? 'Creditado' : 'Pendente'}</td></tr>)}</tbody></table></div></div>

          </section>
        )}

        {activeTab === 'DASHBOARD' && stats && (
          <div className="space-y-6">
            {/* Quick Share Exclusive Link Banner */}
            {inviteLinks.length > 0 && (
              <div className="rounded-2xl border border-[#FFD400]/40 bg-[#171717] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#FFD400] uppercase">
                    Link exclusivo pronto para envio aos clientes
                  </p>
                  <p className="text-xs sm:text-sm text-neutral-300 font-mono-num break-all" data-testid="admin-primary-invite-url">
                    {buildExclusiveUrl(inviteLinks[0].code)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyExclusiveUrl(inviteLinks[0].id, buildExclusiveUrl(inviteLinks[0].code))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copiedLinkId === inviteLinks[0].id ? 'Copiado!' : 'Copiar link exclusivo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('LINKS')}
                    className="rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#FFD400] cursor-pointer"
                  >
                    Gerenciar links
                  </button>
                </div>
              </div>
            )}

            {settingsForm?.financial.serviceFeeEnabled && !settingsForm.financial.serviceFeePaymentLink && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="text-amber-200">
                  <strong className="text-amber-300 block">Configure o link de pagamento da Taxa de Adesão</strong>
                  <span>
                    Você ainda não inseriu o link de checkout para o cliente pagar a taxa de adesão ({formatCurrencyBRL(settingsForm.financial.serviceFeeAmount)}).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('TAXA')}
                  className="rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Inserir link agora
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
              {[
                { label: 'Total de solicitações', value: stats.totalApplications },
                { label: 'Solicitações em análise', value: stats.inAnalysisCount },
                { label: 'Propostas aprovadas', value: stats.approvedCount },
                { label: 'Propostas recusadas', value: stats.rejectedCount },
                { label: 'Contratos pendentes', value: stats.pendingContractsCount },
                { label: 'Contratos assinados', value: stats.signedContractsCount },
                { label: 'Aguardando liberação', value: stats.awaitingDisbursementCount },
                { label: 'Empréstimos liberados', value: stats.disbursedCount },
                {
                  label: 'Valor total solicitado',
                  value: formatCurrencyBRL(stats.totalRequestedAmount),
                  highlight: true,
                },
                {
                  label: 'Valor total liberado',
                  value: formatCurrencyBRL(stats.totalDisbursedAmount),
                  highlight: true,
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-xl border border-[#292929] bg-[#171717] p-4 space-y-1.5 min-w-0"
                >
                  <p className="text-xs text-neutral-400 break-words">{card.label}</p>
                  <p
                    className={`text-lg sm:text-xl xl:text-2xl font-extrabold font-mono-num break-words ${
                      card.highlight ? 'text-[#FFD400]' : 'text-white'
                    }`}
                  >
                    {card.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Solicitações e liberações por período
                  </h2>
                  <p className="text-xs text-neutral-400">
                    Consolidado exclusivamente com base nos registros reais armazenados no sistema.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[#292929] bg-[#080808] p-1">
                  {[7, 15, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setPeriodDays(d)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold cursor-pointer ${
                        periodDays === d ? 'bg-[#FFD400] text-[#080808]' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {d} dias
                    </button>
                  ))}
                </div>
              </div>

              <AdminChart series={stats.chartSeries} />
            </div>
          </div>
        )}

        {/* TAB: LINKS EXCLUSIVOS */}
        {activeTab === 'LINKS' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">Gerar novo link exclusivo para cliente</h2>
                <p className="text-xs text-neutral-400 mt-1">
                  O link leva o cliente direto para a contratação com escolha de valor, cadastro, envio de fotos do RG (frente e verso), análise rápida e cálculo automático da taxa de 50% em até 8x sem juros adicionais.
                </p>
              </div>

              <form onSubmit={handleCreateInviteLink} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label htmlFor="inv-label" className="block font-semibold text-neutral-300 mb-1">
                    Identificação do link *
                  </label>
                  <input
                    id="inv-label"
                    type="text"
                    required
                    value={newInviteLabel}
                    onChange={(e) => setNewInviteLabel(e.target.value)}
                    placeholder="Ex.: Campanha WhatsApp Dezembro"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="inv-code" className="block font-semibold text-neutral-300 mb-1">
                    Código personalizado (opcional)
                  </label>
                  <input
                    id="inv-code"
                    type="text"
                    value={newInviteCode}
                    onChange={(e) => setNewInviteCode(e.target.value.toUpperCase())}
                    placeholder="Ex.: VIP-DEZEMBRO"
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="inv-amt" className="block font-semibold text-neutral-300 mb-1">
                    Valor sugerido inicial (R$)
                  </label>
                  <input
                    id="inv-amt"
                    type="number"
                    min="300"
                    max="10000"
                    value={newInviteAmount}
                    onChange={(e) => setNewInviteAmount(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="inv-max-inst" className="block font-semibold text-neutral-300 mb-1">
                    Parcelas máximas (até 8x)
                  </label>
                  <input
                    id="inv-max-inst"
                    type="number"
                    min="1"
                    max="8"
                    value={newInviteMaxInst}
                    onChange={(e) => setNewInviteMaxInst(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#FFD400] px-5 py-2.5 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Criar link exclusivo
                  </button>
                </div>
              </form>
            </div>

            <div className="space-y-3">
              {inviteLinks.map((link) => {
                const fullUrl = buildExclusiveUrl(link.code);
                return (
                  <div
                    key={link.id}
                    className="rounded-2xl border border-[#292929] bg-[#171717] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-bold text-[#FFD400]">{link.code}</span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span className={link.active ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                          {link.active ? 'Ativo' : 'Desativado'}
                        </span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span className="text-neutral-400 font-mono-num">{link.usesCount} solicitações</span>
                        <span aria-hidden="true" className="text-neutral-600">·</span>
                        <span className="text-neutral-400 font-mono-num">
                          Sugestão {formatCurrencyBRL(link.suggestedAmount)} · até {link.maxInstallments}x sem juros
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white">{link.label}</h3>
                      <p className="text-xs font-mono-num text-neutral-300 break-all bg-[#080808] border border-[#292929] rounded-lg px-3 py-2">
                        {fullUrl}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyExclusiveUrl(link.id, fullUrl)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        {copiedLinkId === link.id ? 'Copiado!' : 'Copiar link'}
                      </button>
                      <a
                        href={`/contratar?convite=${encodeURIComponent(link.code)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#FFD400]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Testar fluxo
                      </a>
                      <button
                        type="button"
                        onClick={() => handleToggleInviteLink(link.id)}
                        className="rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                      >
                        {link.active ? 'Desativar' : 'Ativar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: CLIENTES */}
        {activeTab === 'CLIENTES' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por nome, protocolo ou e-mail..."
                  aria-label="Buscar clientes"
                  className="w-full rounded-lg border border-[#292929] bg-[#171717] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-[#FFD400] focus:outline-none"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filtrar por situação"
                className="rounded-lg border border-[#292929] bg-[#171717] px-3.5 py-2.5 text-sm text-white focus:border-[#FFD400] focus:outline-none"
              >
                <option value="ALL">Todas as situações</option>
                {Object.values(LoanStatus).map((st) => (
                  <option key={st} value={st}>
                    {LOAN_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#292929] bg-[#171717]">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-[#292929] bg-[#080808] text-neutral-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nome</th>
                    <th className="px-4 py-3 font-semibold">CPF</th>
                    <th className="px-4 py-3 font-semibold">Telefone</th>
                    <th className="px-4 py-3 font-semibold text-right">Valor solicitado</th>
                    <th className="px-4 py-3 font-semibold">Data da solicitação</th>
                    <th className="px-4 py-3 font-semibold">Situação</th>
                    <th className="px-4 py-3 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#292929]">
                  {filteredApplications.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-neutral-400">
                        Nenhum cliente encontrado para o filtro aplicado.
                      </td>
                    </tr>
                  ) : (
                    filteredApplications.map((app) => (
                      <tr key={app.id} className="hover:bg-[#292929]/30">
                        <td className="px-4 py-3 font-medium text-white">
                          <div>{app.applicant.fullName}</div>
                          <div className="text-[11px] font-mono-num text-neutral-400">
                            {app.protocol}
                            {app.inviteCode ? ` · Convite ${app.inviteCode}` : ''}
                            {app.fastAnalysis ? ` · Análise Rápida: ${app.fastAnalysis.outcome === 'PRE_APROVADA' ? 'Pré-aprovada' : 'Manual'}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono-num text-neutral-300">{maskCpf(app.applicant.cpf)}</td>
                        <td className="px-4 py-3 font-mono-num text-neutral-300">{formatPhone(app.applicant.phone)}</td>
                        <td className="px-4 py-3 text-right font-mono-num font-semibold text-[#FFD400]">
                          {formatCurrencyBRL(app.simulation.requestedAmount)}
                        </td>
                        <td className="px-4 py-3 font-mono-num text-neutral-400">
                          {new Date(app.createdAt).toLocaleDateString('pt-BR')}
                        </td>
                        <td className="px-4 py-3 text-neutral-200">{LOAN_STATUS_LABELS[app.status]}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedApp(app)}
                            className="rounded-lg bg-[#FFD400] px-3 py-1.5 text-xs font-bold text-[#080808] hover:bg-[#e6bf00] cursor-pointer whitespace-nowrap"
                          >
                            Abrir ficha
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: LIBERAÇÃO DE EMPRÉSTIMOS & SAQUES PIX */}
        {activeTab === 'LIBERACAO' && (
          <div className="space-y-4">
            <p className="text-sm text-neutral-400">
              Saques solicitados via Pix pelos clientes (prazo informado de até 24h). Confira a taxa de adesão, copie a chave Pix e confirme o pagamento após enviar a transferência.
            </p>

            {disbursementQueue.length === 0 ? (
              <div className="rounded-2xl border border-[#292929] bg-[#171717] p-8 text-center text-sm text-neutral-400">
                Não há saques pendentes na fila de liberação no momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {disbursementQueue.map((app) => {
                  const readyToAuthorize =
                    Boolean(app.bankTransfer) &&
                    (app.status === LoanStatus.CONTRATO_ASSINADO || app.status === LoanStatus.AGUARDANDO_LIBERACAO);
                  const inProcessing = app.status === LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO;
                  const alreadyDisbursed = app.status === LoanStatus.EMPRESTIMO_LIBERADO;
                  const includeFeeRefund =
                    app.serviceFee.status !== ServiceFeeStatus.NAO_APLICAVEL && app.serviceFee.amount > 0;
                  const totalPixAmount = app.simulation.netAmount + (includeFeeRefund ? app.serviceFee.amount : 0);
                  const feePendingConfirm =
                    app.serviceFee.status === ServiceFeeStatus.PENDENTE ||
                    app.serviceFee.status === ServiceFeeStatus.EM_VERIFICACAO;

                  return (
                    <div
                      key={app.id}
                      className="rounded-2xl border border-[#292929] bg-[#171717] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="font-mono-num text-[#FFD400] font-bold">{app.protocol}</span>
                          <span aria-hidden="true" className="text-neutral-600">·</span>
                          <span className="font-semibold text-white">{LOAN_STATUS_LABELS[app.status]}</span>
                          {app.withdrawalRequestedAt && (
                            <>
                              <span aria-hidden="true" className="text-neutral-600">·</span>
                              <span className="text-amber-300 font-mono-num">
                                Saque pedido em {new Date(app.withdrawalRequestedAt).toLocaleString('pt-BR')} (Prazo 24h)
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-white">{app.applicant.fullName}</h3>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                          <div>
                            <span className="block text-neutral-400">Empréstimo líquido</span>
                            <strong className="font-mono-num text-white">{formatCurrencyBRL(app.simulation.netAmount)}</strong>
                          </div>
                          <div>
                            <span className="block text-neutral-400">Taxa de adesão (Reembolso)</span>
                            <strong className="font-mono-num text-[#FFD400]">
                              {includeFeeRefund ? formatCurrencyBRL(app.serviceFee.amount) : 'Não aplicável'} ·{' '}
                              {SERVICE_FEE_STATUS_LABELS[app.serviceFee.status]}
                            </strong>
                          </div>
                          <div>
                            <span className="block text-neutral-400">Total a enviar via Pix</span>
                            <strong className="font-mono-num text-emerald-400 text-sm">
                              {formatCurrencyBRL(totalPixAmount)}
                            </strong>
                          </div>
                          <div>
                            <span className="block text-neutral-400">Parcelas</span>
                            <strong className="font-mono-num text-white">
                              {app.simulation.installments}x de {formatCurrencyBRL(app.simulation.installmentValue)}
                            </strong>
                          </div>
                        </div>

                        <div className="rounded-lg border border-[#292929] bg-[#080808] p-3 text-xs text-neutral-300 mt-2 space-y-1.5">
                          {app.bankTransfer ? (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-mono-num">
                                  <strong className="text-[#FFD400]">
                                    Chave Pix ({app.bankTransfer.pixKeyType || 'CPF'}):
                                  </strong>{' '}
                                  <span className="text-white font-bold">{app.bankTransfer.pixKey || 'Não informada'}</span>
                                </p>
                                {app.bankTransfer.pixKey && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyExclusiveUrl(`pix-${app.id}`, app.bankTransfer!.pixKey)
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-[#292929] bg-[#171717] px-2.5 py-1 text-[11px] font-semibold text-[#FFD400] hover:border-[#FFD400] cursor-pointer"
                                  >
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                    {copiedLinkId === `pix-${app.id}` ? 'Pix copiado!' : 'Copiar Chave Pix'}
                                  </button>
                                )}
                              </div>
                              <p className="font-mono-num text-neutral-400">
                                Conta: {app.bankTransfer.bankCodeAndName} · Ag {app.bankTransfer.agency} · Cc {app.bankTransfer.accountNumber} ({app.bankTransfer.accountType})
                              </p>
                            </>
                          ) : (
                            <p className="text-amber-300">Aguardando cliente informar conta bancária e chave Pix para saque.</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0">
                        {feePendingConfirm && (
                          <button
                            type="button"
                            onClick={() => handleQuickConfirmFee(app)}
                            className="rounded-lg border border-[#FFD400] bg-transparent px-4 py-2 text-xs font-bold text-[#FFD400] hover:bg-[#FFD400]/10 transition-colors cursor-pointer text-center"
                          >
                            Confirmar Taxa de Adesão Paga
                          </button>
                        )}
                        {readyToAuthorize && (
                          <button
                            type="button"
                            onClick={() => setDisbursementConfirmApp(app)}
                            className="rounded-lg bg-[#FFD400] px-5 py-3 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer text-center"
                          >
                            AUTORIZAR LIBERAÇÃO
                          </button>
                        )}
                        {inProcessing && (
                          <button
                            type="button"
                            onClick={() => handleConfirmTransferDone(app)}
                            className="rounded-lg bg-emerald-600 px-5 py-3 text-xs font-extrabold text-white hover:bg-emerald-500 transition-colors cursor-pointer text-center"
                          >
                            CONFIRMAR PIX REALIZADO
                          </button>
                        )}
                        {alreadyDisbursed && (
                          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-300 text-center font-semibold">
                            PIX ENVIADO · LIBERADO
                            {app.disbursedAt && (
                              <span className="block text-[11px] font-mono-num text-emerald-400/80 mt-0.5">
                                {new Date(app.disbursedAt).toLocaleString('pt-BR')}
                              </span>
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedApp(app)}
                          className="rounded-lg border border-[#292929] bg-[#080808] px-4 py-2 text-xs font-semibold text-neutral-200 hover:border-[#FFD400] cursor-pointer"
                        >
                          Ver dossiê completo
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: TAXA DE ADESÃO E PAGAMENTO */}
        {activeTab === 'TAXA' && settingsForm && (
          <div className="space-y-6">
            {/* Automatic return URL box for external payment gateway */}
            <div className="rounded-2xl border border-[#FFD400]/50 bg-[#171717] p-4 sm:p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-[#FFD400]">
                    Link de Retorno Automático pós-pagamento (Redirecionamento)
                  </p>
                  <h2 className="text-base sm:text-lg font-bold text-white">
                    Configure esta URL como "Página de Obrigado / Redirecionamento após pagamento" no seu checkout externo
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                    Quando o cliente concluir o pagamento da taxa de adesão no link externo, o gateway redireciona para este endereço e o sistema abre automaticamente o <strong>Contrato + Download PDF + Dados para Saque Pix</strong>, sem exigir envio de comprovante.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyExclusiveUrl(
                      'payment-return-url',
                      `${typeof window !== 'undefined' ? window.location.origin : ''}/pagamento-confirmado`,
                    )
                  }
                  data-testid="copy-payment-return-url-btn"
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-4 py-2.5 text-xs sm:text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer shrink-0 text-center"
                >
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {copiedLinkId === 'payment-return-url' ? 'Link copiado!' : 'Copiar link de retorno'}
                </button>
              </div>
              <p
                data-testid="admin-payment-return-url"
                className="rounded-lg border border-[#292929] bg-[#080808] px-3.5 py-2.5 text-xs sm:text-sm font-mono-num text-[#FFD400] break-all"
              >
                {`${typeof window !== 'undefined' ? window.location.origin : ''}/pagamento-confirmado`}
              </p>
            </div>

            <form onSubmit={handleSaveSettings} className="rounded-2xl border border-[#292929] bg-[#171717] p-4 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-white">Configuração da Taxa de Adesão (Reembolsável)</h2>
                  <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
                    Insira o valor e o link de checkout para o cliente pagar a taxa de adesão. O valor pago é 100% reembolsado ao cliente junto com o depósito do empréstimo via Pix.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.financial.serviceFeeEnabled}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeeEnabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[#FFD400]"
                  />
                  <span>{settingsForm.financial.serviceFeeEnabled ? 'Taxa de adesão ativada' : 'Taxa de adesão desativada'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="fee-amount" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Valor da taxa de adesão (R$)
                  </label>
                  <input
                    id="fee-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={settingsForm.financial.serviceFeeAmount}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeeAmount: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2.5 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="fee-link" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Link de pagamento da taxa de adesão (https://...)
                  </label>
                  <input
                    id="fee-link"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="https://pay.seucheckout.com.br/taxa-adesao"
                    value={settingsForm.financial.serviceFeePaymentLink}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeePaymentLink: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2.5 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                  {settingsForm.financial.serviceFeePaymentLink.trim() && (
                    <p className="mt-1.5 text-xs text-emerald-400 break-all">
                      Link configurado para o botão de pagamento: {settingsForm.financial.serviceFeePaymentLink}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="fee-desc" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Descrição detalhada do serviço
                  </label>
                  <textarea
                    id="fee-desc"
                    rows={3}
                    value={settingsForm.financial.serviceFeeDescription}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeeDescription: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="fee-purpose" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Finalidade
                  </label>
                  <textarea
                    id="fee-purpose"
                    rows={3}
                    value={settingsForm.financial.serviceFeePurpose}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeePurpose: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="fee-cond" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Condições aplicáveis
                  </label>
                  <textarea
                    id="fee-cond"
                    rows={3}
                    value={settingsForm.financial.serviceFeeConditions}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeeConditions: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="fee-refund" className="block text-xs sm:text-sm font-semibold text-neutral-200 mb-1.5">
                    Política de reembolso
                  </label>
                  <textarea
                    id="fee-refund"
                    rows={3}
                    value={settingsForm.financial.serviceFeeRefundPolicy}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, serviceFeeRefundPolicy: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="min-h-[44px] rounded-lg bg-[#FFD400] px-5 py-2.5 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-60 cursor-pointer"
                >
                  {savingSettings ? 'Salvando...' : 'Salvar configurações de cobrança'}
                </button>
                {!isSupabaseAdmin && (
                  <button
                    type="button"
                    disabled={supabaseBusy || savingSettings}
                    onClick={() => handleConnectSupabaseAndSync(true)}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-[#FFD400] bg-transparent px-4 py-2.5 text-xs sm:text-sm font-bold text-[#FFD400] hover:bg-[#FFD400]/10 disabled:opacity-60 cursor-pointer"
                  >
                    <Cloud className="h-4 w-4" aria-hidden="true" />
                    Conectar Google e salvar no Supabase
                  </button>
                )}
              </div>
              {settingsSaveMessage && (
                <p
                  role="status"
                  className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-medium ${
                    settingsSaveMessage.type === 'ok'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-red-500/40 bg-red-500/10 text-red-300'
                  }`}
                >
                  {settingsSaveMessage.text}
                </p>
              )}
            </form>

            {/* Fee verification table */}
            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-3">
              <h3 className="text-sm font-bold text-white">Controle manual de status por cliente</h3>
              <div className="divide-y divide-[#292929]">
                {applications.map((app) => (
                  <div key={app.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-white">{app.applicant.fullName}</p>
                      <p className="text-neutral-400 font-mono-num">
                        {app.protocol} · Status atual: {SERVICE_FEE_STATUS_LABELS[app.serviceFee.status]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedApp(app)}
                      className="rounded-lg border border-[#292929] bg-[#080808] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FFD400] cursor-pointer"
                    >
                      Verificar pagamento
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: CONFIGURAÇÕES ADMINISTRATIVAS */}
        {activeTab === 'CONFIGURACOES' && settingsForm && (
          <form onSubmit={handleSaveSettings} className="space-y-6">
            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
              <h2 className="text-base font-bold text-white">Dados institucionais</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-brand" className="block font-semibold text-neutral-300 mb-1">Nome Fantasia</label>
                  <input
                    id="cfg-brand"
                    type="text"
                    value={settingsForm.institutional.brandName}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, brandName: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-legal-name" className="block font-semibold text-neutral-300 mb-1">Razão Social</label>
                  <input
                    id="cfg-legal-name"
                    type="text"
                    value={settingsForm.institutional.legalName || ''}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, legalName: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-cnpj" className="block font-semibold text-neutral-300 mb-1">CNPJ</label>
                  <input
                    id="cfg-cnpj"
                    type="text"
                    value={settingsForm.institutional.cnpj}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, cnpj: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-wa" className="block font-semibold text-neutral-300 mb-1">WhatsApp institucional</label>
                  <input
                    id="cfg-wa"
                    type="text"
                    value={settingsForm.institutional.whatsapp}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, whatsapp: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-email" className="block font-semibold text-neutral-300 mb-1">E-mail</label>
                  <input
                    id="cfg-email"
                    type="email"
                    value={settingsForm.institutional.email}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, email: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-cnae" className="block font-semibold text-neutral-300 mb-1">CNAE Principal</label>
                  <input
                    id="cfg-cnae"
                    type="text"
                    value={settingsForm.institutional.cnae || ''}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, cnae: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label htmlFor="cfg-addr" className="block font-semibold text-neutral-300 mb-1">Endereço</label>
                  <input
                    id="cfg-addr"
                    type="text"
                    value={settingsForm.institutional.address}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        institutional: { ...prev.institutional, address: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
              <h2 className="text-base font-bold text-white">Parâmetros financeiros do simulador</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-min-amt" className="block font-semibold text-neutral-300 mb-1">Valor mínimo (R$)</label>
                  <input
                    id="cfg-min-amt"
                    type="number"
                    min="100"
                    value={settingsForm.financial.minAmount}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, minAmount: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-max-amt" className="block font-semibold text-neutral-300 mb-1">Valor máximo (R$)</label>
                  <input
                    id="cfg-max-amt"
                    type="number"
                    min="300"
                    value={settingsForm.financial.maxAmount}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, maxAmount: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-rate" className="block font-semibold text-neutral-300 mb-1">Taxa de juros mensal (%)</label>
                  <input
                    id="cfg-rate"
                    type="number"
                    step="0.01"
                    min="0"
                    value={settingsForm.financial.monthlyInterestRate}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, monthlyInterestRate: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-fixed-fee" className="block font-semibold text-neutral-300 mb-1">Taxa fixa da operação (%)</label>
                  <input
                    id="cfg-fixed-fee"
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    value={settingsForm.financial.fixedFeePercentage}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, fixedFeePercentage: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-amort" className="block font-semibold text-neutral-300 mb-1">Amortização padrão</label>
                  <select
                    id="cfg-amort"
                    value={settingsForm.financial.amortizationModel}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: {
                          ...prev.financial,
                          amortizationModel: e.target.value as AmortizationModel,
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  >
                    {Object.values(AmortizationModel).map((m) => (
                      <option key={m} value={m}>
                        {AMORTIZATION_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cfg-min-inst" className="block font-semibold text-neutral-300 mb-1">Parcelas mínimas</label>
                  <input
                    id="cfg-min-inst"
                    type="number"
                    min="1"
                    value={settingsForm.financial.minInstallments}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, minInstallments: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-max-inst" className="block font-semibold text-neutral-300 mb-1">Parcelas máximas</label>
                  <input
                    id="cfg-max-inst"
                    type="number"
                    min="2"
                    value={settingsForm.financial.maxInstallments}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, maxInstallments: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-iof" className="block font-semibold text-neutral-300 mb-1">IOF (%)</label>
                  <input
                    id="cfg-iof"
                    type="number"
                    step="0.01"
                    min="0"
                    value={settingsForm.financial.iofPercentage}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, iofPercentage: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-charges" className="block font-semibold text-neutral-300 mb-1">Encargos legítimos (%)</label>
                  <input
                    id="cfg-charges"
                    type="number"
                    step="0.01"
                    min="0"
                    value={settingsForm.financial.legitimateChargesPercentage}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, legitimateChargesPercentage: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white font-mono-num focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
              <h2 className="text-base font-bold text-white">Configurações de atendimento</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-hours" className="block font-semibold text-neutral-300 mb-1">Horário comercial</label>
                  <input
                    id="cfg-hours"
                    type="text"
                    value={settingsForm.support.businessHours}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        support: { ...prev.support, businessHours: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-sup-wa" className="block font-semibold text-neutral-300 mb-1">WhatsApp de atendimento</label>
                  <input
                    id="cfg-sup-wa"
                    type="text"
                    value={settingsForm.support.supportWhatsapp}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        support: { ...prev.support, supportWhatsapp: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="cfg-autoreply" className="block font-semibold text-neutral-300 mb-1">Mensagem automática</label>
                  <textarea
                    id="cfg-autoreply"
                    rows={2}
                    value={settingsForm.support.autoReplyMessage}
                    onChange={(e) =>
                      editSettingsForm((prev) => ({
                        ...prev,
                        support: { ...prev.support, autoReplyMessage: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-[#292929] bg-[#080808] px-3 py-2 text-sm text-white focus:border-[#FFD400] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              {!isSupabaseAdmin && (
                <button
                  type="button"
                  disabled={supabaseBusy || savingSettings}
                  onClick={() => handleConnectSupabaseAndSync(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#FFD400] px-5 py-3 text-xs sm:text-sm font-bold text-[#FFD400] hover:bg-[#FFD400]/10 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Cloud className="h-4 w-4" aria-hidden="true" />
                  Conectar Google e salvar no Supabase
                </button>
              )}
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-lg bg-[#FFD400] px-6 py-3 text-sm font-extrabold text-[#080808] hover:bg-[#e6bf00] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {savingSettings ? 'Salvando...' : 'Salvar todas as configurações'}
              </button>
            </div>
            {settingsSaveMessage && (
              <p
                role="status"
                className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-medium ${
                  settingsSaveMessage.type === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/40 bg-red-500/10 text-red-300'
                }`}
              >
                {settingsSaveMessage.text}
              </p>
            )}
          </form>
        )}
      </main>

      {/* Client Dossier Modal */}
      {selectedApp && (
        <AdminClientDossierModal
          application={selectedApp}
          adminToken={adminToken}
          onClose={() => setSelectedApp(null)}
          onApplicationUpdated={(updated) => {
            setSelectedApp(updated);
            loadDashboard(adminToken);
          }}
          onRequestDisbursementConfirm={(app) => setDisbursementConfirmApp(app)}
        />
      )}

      {/* Explicit Confirmation Modal for Disbursement Authorization */}
      {disbursementConfirmApp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="disb-confirm-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#171717] p-6 space-y-4">
            <h3 id="disb-confirm-title" className="text-lg font-bold text-white">
              Confirma que deseja autorizar a liberação deste empréstimo?
            </h3>
            <p className="text-xs text-neutral-300 leading-relaxed">
              Solicitante: <strong className="text-white">{disbursementConfirmApp.applicant.fullName}</strong> ({disbursementConfirmApp.protocol}) · Valor líquido:{' '}
              <strong className="text-[#FFD400] font-mono-num">
                {formatCurrencyBRL(disbursementConfirmApp.simulation.netAmount)}
              </strong>
              . Após confirmar, o status será alterado para "Transferência em processamento".
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDisbursementConfirmApp(null)}
                className="rounded-lg border border-[#292929] px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleAuthorizeDisbursement(disbursementConfirmApp)}
                className="rounded-lg bg-[#FFD400] px-4 py-2 text-xs font-extrabold text-[#080808] hover:bg-[#e6bf00] cursor-pointer"
              >
                Confirmar autorização
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
