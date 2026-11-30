import { supabase, auth, isSupabaseBootstrapAdmin } from '../supabase';
import { DEFAULT_PLATFORM_SETTINGS } from '../shared/defaults';
import { AmortizationModel, ExclusiveInviteLink, PlatformSettings } from '../shared/types';

function truncateString(value: unknown, maxLength: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : fallback;
  return str.length > maxLength ? str.slice(0, maxLength) : str;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

function normalizePaymentLink(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withScheme =
    !/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  if (!/^https?:\/\/.+$/i.test(withScheme)) {
    throw new Error('O link de pagamento deve começar com http:// ou https://');
  }
  return withScheme.slice(0, 512);
}

function toIsoDate(ts: unknown): string {
  if (typeof ts === 'string' && ts.trim()) {
    return ts;
  }
  return new Date().toISOString();
}

function mapDocToPlatformSettings(data: Record<string, unknown>): PlatformSettings {
  const defaults = DEFAULT_PLATFORM_SETTINGS;
  const rawModel = String(data.amortizationModel || defaults.financial.amortizationModel);
  const amortizationModel = (
    ['TAXA_50_8X', 'PRICE', 'SAC'].includes(rawModel)
      ? rawModel
      : defaults.financial.amortizationModel
  ) as AmortizationModel;

  return {
    institutional: {
      brandName: truncateString(data.brandName, 80, defaults.institutional.brandName) || defaults.institutional.brandName,
      legalName: truncateString(data.legalName, 140, defaults.institutional.legalName) || defaults.institutional.legalName,
      logoText: truncateString(data.logoText, 40, defaults.institutional.logoText) || defaults.institutional.logoText,
      whatsapp: truncateString(data.whatsapp, 40, defaults.institutional.whatsapp) || defaults.institutional.whatsapp,
      email: truncateString(data.email, 120, defaults.institutional.email) || defaults.institutional.email,
      address: truncateString(data.address, 240, defaults.institutional.address) || defaults.institutional.address,
      cnpj: truncateString(data.cnpj, 32, defaults.institutional.cnpj) || defaults.institutional.cnpj,
      companySize: truncateString(data.companySize, 100, defaults.institutional.companySize) || defaults.institutional.companySize,
      openedAt: truncateString(data.openedAt, 32, defaults.institutional.openedAt) || defaults.institutional.openedAt,
      cnae: truncateString(data.cnae, 160, defaults.institutional.cnae) || defaults.institutional.cnae,
      registrationStatus:
        truncateString(data.registrationStatus, 80, defaults.institutional.registrationStatus) ||
        defaults.institutional.registrationStatus,
    },
    financial: {
      minAmount: clampNumber(data.minAmount, 50, 1000000, defaults.financial.minAmount),
      maxAmount: clampNumber(data.maxAmount, 50, 1000000, defaults.financial.maxAmount),
      monthlyInterestRate: clampNumber(data.monthlyInterestRate, 0, 100, defaults.financial.monthlyInterestRate),
      fixedFeePercentage: clampNumber(data.fixedFeePercentage, 0, 200, defaults.financial.fixedFeePercentage),
      minInstallments: Math.round(clampNumber(data.minInstallments, 1, 48, defaults.financial.minInstallments)),
      maxInstallments: Math.round(clampNumber(data.maxInstallments, 1, 48, defaults.financial.maxInstallments)),
      amortizationModel,
      iofPercentage: clampNumber(data.iofPercentage, 0, 50, defaults.financial.iofPercentage),
      legitimateChargesFixed: clampNumber(data.legitimateChargesFixed, 0, 100000, defaults.financial.legitimateChargesFixed),
      legitimateChargesPercentage: clampNumber(
        data.legitimateChargesPercentage,
        0,
        100,
        defaults.financial.legitimateChargesPercentage,
      ),
      serviceFeeEnabled:
        typeof data.serviceFeeEnabled === 'boolean'
          ? data.serviceFeeEnabled
          : defaults.financial.serviceFeeEnabled,
      serviceFeeAmount: clampNumber(data.serviceFeeAmount, 0, 10000, defaults.financial.serviceFeeAmount),
      serviceFeePaymentLink: truncateString(data.serviceFeePaymentLink, 512, ''),
      serviceFeeDescription: truncateString(data.serviceFeeDescription, 500, defaults.financial.serviceFeeDescription),
      serviceFeePurpose: truncateString(data.serviceFeePurpose, 500, defaults.financial.serviceFeePurpose),
      serviceFeeConditions: truncateString(data.serviceFeeConditions, 500, defaults.financial.serviceFeeConditions),
      serviceFeeRefundPolicy: truncateString(data.serviceFeeRefundPolicy, 500, defaults.financial.serviceFeeRefundPolicy),
    },
    support: {
      businessHours: truncateString(data.businessHours, 140, defaults.support.businessHours) || defaults.support.businessHours,
      autoReplyMessage:
        truncateString(data.autoReplyMessage, 500, defaults.support.autoReplyMessage) ||
        defaults.support.autoReplyMessage,
      supportWhatsapp:
        truncateString(data.supportWhatsapp, 40, defaults.support.supportWhatsapp) ||
        defaults.support.supportWhatsapp,
    },
    updatedAt: toIsoDate(data.updatedAt),
  };
}

function buildPublicSettingsPayload(settings: PlatformSettings, uid: string) {
  const defaults = DEFAULT_PLATFORM_SETTINGS;
  const minAmount = clampNumber(settings.financial.minAmount, 50, 1000000, defaults.financial.minAmount);
  const maxAmount = clampNumber(settings.financial.maxAmount, minAmount, 1000000, Math.max(minAmount, defaults.financial.maxAmount));
  const minInstallments = Math.round(clampNumber(settings.financial.minInstallments, 1, 48, defaults.financial.minInstallments));
  const maxInstallments = Math.round(
    clampNumber(settings.financial.maxInstallments, minInstallments, 48, Math.max(minInstallments, defaults.financial.maxInstallments)),
  );

  return {
    schemaVersion: 1,
    brandName: truncateString(settings.institutional.brandName, 80, defaults.institutional.brandName) || defaults.institutional.brandName,
    legalName: truncateString(settings.institutional.legalName, 140, defaults.institutional.legalName) || defaults.institutional.legalName,
    logoText: truncateString(settings.institutional.logoText, 40, defaults.institutional.logoText) || defaults.institutional.logoText,
    whatsapp: truncateString(settings.institutional.whatsapp, 40, defaults.institutional.whatsapp) || defaults.institutional.whatsapp,
    email: truncateString(settings.institutional.email, 120, defaults.institutional.email) || defaults.institutional.email,
    address: truncateString(settings.institutional.address, 240, defaults.institutional.address) || defaults.institutional.address,
    cnpj: truncateString(settings.institutional.cnpj, 32, defaults.institutional.cnpj) || defaults.institutional.cnpj,
    companySize: truncateString(settings.institutional.companySize, 100, defaults.institutional.companySize) || defaults.institutional.companySize,
    openedAt: truncateString(settings.institutional.openedAt, 32, defaults.institutional.openedAt) || defaults.institutional.openedAt,
    cnae: truncateString(settings.institutional.cnae, 160, defaults.institutional.cnae) || defaults.institutional.cnae,
    registrationStatus:
      truncateString(settings.institutional.registrationStatus, 80, defaults.institutional.registrationStatus) ||
      defaults.institutional.registrationStatus,
    minAmount,
    maxAmount,
    monthlyInterestRate: clampNumber(settings.financial.monthlyInterestRate, 0, 100, defaults.financial.monthlyInterestRate),
    fixedFeePercentage: clampNumber(settings.financial.fixedFeePercentage, 0, 200, defaults.financial.fixedFeePercentage),
    minInstallments,
    maxInstallments,
    amortizationModel: settings.financial.amortizationModel || defaults.financial.amortizationModel,
    iofPercentage: clampNumber(settings.financial.iofPercentage, 0, 50, defaults.financial.iofPercentage),
    legitimateChargesFixed: clampNumber(settings.financial.legitimateChargesFixed, 0, 100000, defaults.financial.legitimateChargesFixed),
    legitimateChargesPercentage: clampNumber(
      settings.financial.legitimateChargesPercentage,
      0,
      100,
      defaults.financial.legitimateChargesPercentage,
    ),
    serviceFeeEnabled: Boolean(settings.financial.serviceFeeEnabled),
    serviceFeeAmount: clampNumber(settings.financial.serviceFeeAmount, 0, 10000, defaults.financial.serviceFeeAmount),
    serviceFeePaymentLink: normalizePaymentLink(settings.financial.serviceFeePaymentLink || ''),
    serviceFeeDescription: truncateString(settings.financial.serviceFeeDescription, 500, ''),
    serviceFeePurpose: truncateString(settings.financial.serviceFeePurpose, 500, ''),
    serviceFeeConditions: truncateString(settings.financial.serviceFeeConditions, 500, ''),
    serviceFeeRefundPolicy: truncateString(settings.financial.serviceFeeRefundPolicy, 500, ''),
    businessHours: truncateString(settings.support.businessHours, 140, defaults.support.businessHours) || defaults.support.businessHours,
    autoReplyMessage:
      truncateString(settings.support.autoReplyMessage, 500, defaults.support.autoReplyMessage) ||
      defaults.support.autoReplyMessage,
    supportWhatsapp:
      truncateString(settings.support.supportWhatsapp, 40, defaults.support.supportWhatsapp) ||
      defaults.support.supportWhatsapp,
    updatedByUid: uid,
  };
}

export async function verifyAdminPermissionInSupabase(): Promise<boolean> {
  return isSupabaseBootstrapAdmin(auth.currentUser);
}

export function subscribePublicSettingsFromSupabase(onSettings: (settings: PlatformSettings) => void): () => void {
  const channel = supabase.channel('public-settings-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings', filter: 'id=eq.default' },
      (payload) => {
        const row = (payload.new || payload.old) as { data?: Record<string, unknown> };
        if (row?.data) onSettings(mapDocToPlatformSettings(row.data));
      }).subscribe();
  void getPublicSettingsFromSupabase().then((settings) => { if (settings) onSettings(settings); });
  return () => { void supabase.removeChannel(channel); };
}

export async function getPublicSettingsFromSupabase(): Promise<PlatformSettings | null> {
  const { data, error } = await supabase.from('platform_settings').select('data').eq('id', 'default').maybeSingle();
  if (error) throw error;
  return data?.data ? mapDocToPlatformSettings(data.data as Record<string, unknown>) : null;
}

export async function savePublicSettingsToSupabase(settings: PlatformSettings): Promise<PlatformSettings> {
  const user = auth.currentUser;
  if (!isSupabaseBootstrapAdmin(user)) throw new Error('Entre com a conta Google administrativa autorizada para salvar as configurações no Supabase.');
  const payload = buildPublicSettingsPayload(settings, user!.uid);
  const { error } = await supabase.from('platform_settings').upsert({ id: 'default', data: payload, updated_by: user!.uid, updated_at: new Date().toISOString() });
  if (error) throw error;
  return mapDocToPlatformSettings(payload);
}

export function normalizeInviteCode(rawCode: string): string {
  return rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '-').slice(0, 64);
}

function mapDocToInviteLink(id: string, data: Record<string, unknown>): ExclusiveInviteLink {
  return {
    id,
    code: truncateString(data.code, 64, id),
    label: truncateString(data.label, 140, 'Link Exclusivo'),
    active: Boolean(data.active),
    createdAt: toIsoDate(data.createdAt),
    usesCount: typeof data.usesCount === 'number' ? data.usesCount : 0,
    suggestedAmount: clampNumber(data.suggestedAmount, 50, 1000000, 400),
    maxInstallments: Math.round(clampNumber(data.maxInstallments, 1, 48, 8)),
  };
}

export async function getInviteLinkFromSupabase(rawCode: string): Promise<ExclusiveInviteLink | null> {
  const code = normalizeInviteCode(rawCode);
  if (!/^[A-Z0-9-]{2,64}$/.test(code)) return null;
  const { data, error } = await supabase.from('invite_links').select('data').eq('code', code).maybeSingle();
  if (error) throw error;
  if (!data?.data) return null;
  const mapped = mapDocToInviteLink(code, data.data as Record<string, unknown>);
  return mapped.active ? mapped : null;
}

export async function listInviteLinksFromSupabase(): Promise<ExclusiveInviteLink[]> {
  const { data, error } = await supabase.from('invite_links').select('code,data').order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => mapDocToInviteLink(row.code, row.data as Record<string, unknown>));
}

export async function saveInviteLinkToSupabase(invite: {
  code: string; label: string; active: boolean; suggestedAmount: number; maxInstallments: number;
}): Promise<ExclusiveInviteLink> {
  const user = auth.currentUser;
  if (!isSupabaseBootstrapAdmin(user)) throw new Error('Entre com a conta Google administrativa autorizada para salvar links no Supabase.');
  const code = normalizeInviteCode(invite.code);
  if (!/^[A-Z0-9-]{2,64}$/.test(code)) throw new Error('Código do link inválido. Use letras, números e hífen (mínimo 2 caracteres).');
  const existing = await supabase.from('invite_links').select('data').eq('code', code).maybeSingle();
  if (existing.error) throw existing.error;
  const old = (existing.data?.data || {}) as Record<string, unknown>;
  const payload = {
    code, label: truncateString(invite.label, 140, 'Link Exclusivo Cliente') || 'Link Exclusivo Cliente',
    active: Boolean(invite.active), suggestedAmount: clampNumber(invite.suggestedAmount, 50, 1000000, 400),
    maxInstallments: Math.round(clampNumber(invite.maxInstallments, 1, 48, 8)),
    usesCount: Number(old.usesCount || 0), createdAt: old.createdAt || new Date().toISOString(), ownerUid: user!.uid,
  };
  const { error } = await supabase.from('invite_links').upsert({ code, data: payload, updated_at: new Date().toISOString() });
  if (error) throw error;
  return mapDocToInviteLink(code, payload);
}
