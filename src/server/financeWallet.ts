import crypto from 'node:crypto';
import { supabaseAdmin } from './supabaseAdmin';

export type WalletTransactionType = 'LOAN_CREDIT' | 'REFERRAL_REWARD' | 'REFERRAL_PROGRESS' | 'WITHDRAWAL_REQUEST' | 'WITHDRAWAL_REFUND';
export type WithdrawalStatus = 'PENDING' | 'PAID' | 'REJECTED';
const BUCKET = 'client-documents';
const money = (v: unknown) => Math.round(Number(v) * 100) / 100;
const clean = (v: unknown, max = 180) => String(v ?? '').trim().slice(0, max);
const iso = (v: unknown) => typeof v === 'string' ? v : new Date().toISOString();

export async function createDocumentUploadUrl(applicationId: string, fileName: string, mimeType: string) {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'documento';
  const storagePath = `client-documents/${applicationId}/${crypto.randomUUID()}-${safeName}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
  if (error) throw error;
  return { uploadUrl: data.signedUrl, storagePath, expiresInSeconds: 7200, token: data.token };
}

export async function verifyStoredDocument(storagePath: string) {
  if (!storagePath.startsWith('client-documents/')) throw new Error('Referência de armazenamento inválida.');
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(storagePath);
  if (error || !data) throw error || new Error('Documento não encontrado no Supabase Storage.');
  if (!data.size || data.size > 100 * 1024 * 1024) throw new Error('O arquivo está vazio ou excede o limite de 100 MB.');
  const buffer = Buffer.from(await data.arrayBuffer());
  return { fileName: storagePath.split('/').pop() || 'documento', mimeType: data.type || 'application/octet-stream', sizeBytes: data.size, head: buffer.subarray(0, 1024), storagePath };
}

export async function createDocumentDownloadUrl(storagePath: string) {
  if (!storagePath.startsWith('client-documents/')) throw new Error('Referência de armazenamento inválida.');
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(storagePath, 300);
  if (error) throw error;
  return data.signedUrl;
}

async function one<T>(table: string, id: string): Promise<T | null> {
  const { data, error } = await supabaseAdmin.from(table).select('data').eq('id', id).maybeSingle();
  if (error) throw error;
  return (data?.data as T) ?? null;
}
async function put(table: string, id: string, data: Record<string, unknown>) {
  const { error } = await supabaseAdmin.from(table).upsert({ id, data, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export interface WalletSummary {
  applicationId: string; availableBalance: number; totalLoanCredits: number; totalReferralRewards: number;
  referralCount: number; referralGoal: number; referralReward: number; referralCode: string; referralLink: string;
  transactions: Array<{ id: string; type: WalletTransactionType; amount: number; description: string; status: string; createdAt: string }>;
  withdrawals: Array<{ id: string; amount: number; pixKey: string; pixKeyType: string; status: WithdrawalStatus; createdAt: string }>;
}

async function ensureReferralCode(applicationId: string): Promise<string> {
  const profile = (await one<Record<string, any>>('cv_wallet_profiles', applicationId)) || {};
  if (typeof profile.referralCode === 'string' && profile.referralCode) return profile.referralCode;
  const code = `CV${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const { error: codeError } = await supabaseAdmin.from('cv_referral_codes').insert({ id: code, data: { ownerApplicationId: applicationId, createdAt: now, active: true } });
  if (codeError && codeError.code !== '23505') throw codeError;
  await put('cv_wallet_profiles', applicationId, { ...profile, applicationId, referralCode: code, availableBalance: Number(profile.availableBalance || 0), totalLoanCredits: Number(profile.totalLoanCredits || 0), totalReferralRewards: Number(profile.totalReferralRewards || 0), referralCount: Number(profile.referralCount || 0), rewardIssued: profile.rewardIssued === true, updatedAt: now });
  return code;
}

export async function attributeReferral(referredApplicationId: string, referralCode: unknown, referredCpf: string): Promise<void> {
  const code = clean(referralCode, 40).toUpperCase(); if (!code) return;
  const refCode = await one<Record<string, any>>('cv_referral_codes', code);
  if (!refCode || refCode.active !== true) return;
  const referrerId = String(refCode.ownerApplicationId || '');
  if (!referrerId || referrerId === referredApplicationId) return;
  const normalizedCpf = referredCpf.replace(/\D/g, ''); if (!normalizedCpf) return;
  const profile = (await one<Record<string, any>>('cv_wallet_profiles', referrerId)) || {};
  if (profile.cpfDigits && profile.cpfDigits === normalizedCpf) return;
  const identityHash = crypto.createHash('sha256').update(normalizedCpf).digest('hex');
  const existing = await one('cv_referral_attributions', referredApplicationId);
  const claimed = await one('cv_referral_identity_claims', identityHash);
  if (existing || claimed) return;
  const { error: claimError } = await supabaseAdmin.from('cv_referral_identity_claims').insert({ id: identityHash, data: { referrerApplicationId: referrerId, referredApplicationId, createdAt: new Date().toISOString() } });
  if (claimError) { if (claimError.code === '23505') return; throw claimError; }
  await put('cv_referral_attributions', referredApplicationId, { referredApplicationId, referrerApplicationId: referrerId, referralCode: code, status: 'PENDING', createdAt: new Date().toISOString() });
}

export async function completeReferralOnReturn(referredApplicationId: string, referredCpf: string): Promise<void> {
  const { data, error } = await supabaseAdmin.rpc('cv_complete_referral', { p_referred_application_id: referredApplicationId, p_referred_cpf: referredCpf.replace(/\D/g, '') });
  if (error) throw error;
  void data;
}

export async function getWalletSummary(applicationId: string, cpf: string, origin: string): Promise<WalletSummary> {
  const referralCode = await ensureReferralCode(applicationId);
  const profile = (await one<Record<string, any>>('cv_wallet_profiles', applicationId)) || {};
  await put('cv_wallet_profiles', applicationId, { ...profile, applicationId, cpfDigits: cpf.replace(/\D/g, ''), updatedAt: new Date().toISOString() });
  const [txResult, withdrawalResult] = await Promise.all([
    supabaseAdmin.from('cv_wallet_transactions').select('id,data').eq('owner_application_id', applicationId).order('created_at', { ascending: false }).limit(50),
    supabaseAdmin.from('cv_withdrawal_requests').select('id,data').eq('owner_application_id', applicationId).order('created_at', { ascending: false }).limit(20),
  ]);
  if (txResult.error) throw txResult.error; if (withdrawalResult.error) throw withdrawalResult.error;
  return {
    applicationId, availableBalance: money(profile.availableBalance || 0), totalLoanCredits: money(profile.totalLoanCredits || 0),
    totalReferralRewards: money(profile.totalReferralRewards || 0), referralCount: Number(profile.referralCount || 0),
    referralGoal: 20, referralReward: 200, referralCode,
    referralLink: `${origin.replace(/\/$/, '')}/contratar?indicacao=${encodeURIComponent(referralCode)}`,
    transactions: (txResult.data || []).map((r: any) => ({ id: r.id, type: r.data.type, amount: Number(r.data.amount || 0), description: String(r.data.description || ''), status: String(r.data.status || ''), createdAt: iso(r.data.createdAt) })),
    withdrawals: (withdrawalResult.data || []).map((r: any) => ({ id: r.id, amount: Number(r.data.amount || 0), pixKey: String(r.data.pixKey || ''), pixKeyType: String(r.data.pixKeyType || ''), status: r.data.status, createdAt: iso(r.data.createdAt) })),
  };
}

export async function creditLoanDisbursement(applicationId: string, amount: number): Promise<void> {
  const value = money(amount); if (!(value > 0)) return;
  const { error } = await supabaseAdmin.rpc('cv_credit_loan', { p_application_id: applicationId, p_amount: value });
  if (error) throw error;
}

export async function requestWalletWithdrawal(applicationId: string, amountInput: unknown, pixKeyInput: unknown, pixKeyTypeInput: unknown) {
  const amount = money(amountInput), pixKey = clean(pixKeyInput, 180), pixKeyType = clean(pixKeyTypeInput, 20).toUpperCase();
  if (!Number.isFinite(amount) || amount < 10) throw new Error('O saque mínimo é de R$ 10,00.');
  if (!pixKey || !['CPF', 'CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'].includes(pixKeyType)) throw new Error('Informe uma chave Pix válida e seu tipo.');
  const { data, error } = await supabaseAdmin.rpc('cv_request_withdrawal', { p_application_id: applicationId, p_amount: amount, p_pix_key: pixKey, p_pix_key_type: pixKeyType });
  if (error) throw new Error(error.message.includes('INSUFFICIENT_BALANCE') ? 'Saldo insuficiente para este saque.' : error.message);
  return { id: String(data), amount, status: 'PENDING' as const };
}

export async function listWalletProfiles() {
  const { data, error } = await supabaseAdmin.from('cv_wallet_profiles').select('id,data').limit(500);
  if (error) throw error;
  return (data || []).map((r: any) => ({ applicationId: r.id, availableBalance: money(r.data.availableBalance || 0), totalLoanCredits: money(r.data.totalLoanCredits || 0), totalReferralRewards: money(r.data.totalReferralRewards || 0), referralCount: Number(r.data.referralCount || 0), rewardIssued: r.data.rewardIssued === true }));
}

export async function listAllWithdrawals() {
  const { data, error } = await supabaseAdmin.from('cv_withdrawal_requests').select('id,data').order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return (data || []).map((r: any) => ({ id: r.id, ...r.data }));
}

export async function updateWithdrawalStatus(id: string, status: WithdrawalStatus, adminName: string) {
  if (!['PAID', 'REJECTED'].includes(status)) throw new Error('Status de saque inválido.');
  const { error } = await supabaseAdmin.rpc('cv_update_withdrawal', { p_withdrawal_id: id, p_status: status, p_admin_name: adminName });
  if (error) throw new Error(error.message.includes('NOT_FOUND') ? 'Solicitação de saque não encontrada.' : error.message.includes('ALREADY_PROCESSED') ? 'Esta solicitação já foi processada.' : error.message);
  return { id, status };
}

export interface PersistentStateLease { token: string; }
export async function acquirePersistentStateLease(timeoutMs = 25000): Promise<PersistentStateLease> {
  const token = crypto.randomUUID(), deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { data, error } = await supabaseAdmin.rpc('cv_acquire_state_lock', { p_token: token, p_ttl_ms: 120000 });
    if (error) throw error;
    if (data === true) return { token };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('O banco está ocupado. Aguarde alguns segundos e tente novamente.');
}
export async function loadPersistentStateSnapshot(): Promise<unknown | null> {
  const { data, error } = await supabaseAdmin.from('cv_system_state').select('snapshot').eq('id', 'credvance-main-store').maybeSingle();
  if (error) throw error;
  return data?.snapshot ?? null;
}
export async function savePersistentStateSnapshot(snapshot: unknown): Promise<void> {
  const { error } = await supabaseAdmin.from('cv_system_state').upsert({ id: 'credvance-main-store', snapshot, updated_at: new Date().toISOString() });
  if (error) throw error;
}
export async function releasePersistentStateLease(lease: PersistentStateLease): Promise<void> {
  const { error } = await supabaseAdmin.rpc('cv_release_state_lock', { p_token: lease.token });
  if (error) throw error;
}
