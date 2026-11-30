import crypto from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export type WalletTransactionType = 'LOAN_CREDIT' | 'REFERRAL_REWARD' | 'REFERRAL_PROGRESS' | 'WITHDRAWAL_REQUEST' | 'WITHDRAWAL_REFUND';
export type WithdrawalStatus = 'PENDING' | 'PAID' | 'REJECTED';

let firestore: Firestore | null = null;
function getDb(): Firestore {
  if (firestore) return firestore;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Firebase Admin não configurado. Defina FIREBASE_SERVICE_ACCOUNT_JSON no ambiente.');
  let serviceAccount: Record<string, unknown>;
  try { serviceAccount = JSON.parse(raw) as Record<string, unknown>; }
  catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não contém JSON válido.'); }
  const serviceProjectId = String(serviceAccount.project_id || serviceAccount.projectId || '');
  if (serviceProjectId && serviceProjectId !== firebaseConfig.projectId) {
    throw new Error('A conta de serviço configurada pertence a outro projeto Firebase.');
  }
  const app = getApps().length ? getApps()[0] : initializeApp({
    credential: cert(serviceAccount as Parameters<typeof cert>[0]),
    ...(process.env.FIREBASE_STORAGE_BUCKET ? { storageBucket: process.env.FIREBASE_STORAGE_BUCKET } : {}),
  });
  firestore = getFirestore(app, process.env.FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId || '(default)');
  return firestore;
}

export async function createDocumentUploadUrl(applicationId: string, fileName: string, mimeType: string) {
  const db = getDb();
  void db; // Ensures the Admin app is initialized with the configured service account.
  const app = getApps()[0];
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) throw new Error('Configure FIREBASE_STORAGE_BUCKET nas variáveis de ambiente.');
  const bucket = getStorage(app).bucket(bucketName);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'documento';
  const storagePath = `client-documents/${applicationId}/${crypto.randomUUID()}-${safeName}`;
  const file = bucket.file(storagePath);
  const [uploadUrl] = await file.getSignedUrl({ version: 'v4', action: 'write', expires: Date.now() + 15 * 60 * 1000, contentType: mimeType || 'application/octet-stream' });
  return { uploadUrl, storagePath, expiresInSeconds: 900 };
}

export async function verifyStoredDocument(storagePath: string) {
  const app = getApps()[0];
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName || !storagePath.startsWith('client-documents/')) throw new Error('Referência de armazenamento inválida.');
  const file = getStorage(app).bucket(bucketName).file(storagePath);
  const [metadata] = await file.getMetadata();
  const size = Number(metadata.size || 0);
  if (!size || size > 100 * 1024 * 1024) throw new Error('O arquivo está vazio ou excede o limite de 100 MB.');
  const [head] = await file.download({ start: 0, end: Math.min(1023, size - 1) });
  const mimeType = String(metadata.contentType || 'application/octet-stream');
  return { fileName: String(metadata.name || storagePath.split('/').pop() || 'documento'), mimeType, sizeBytes: size, head, storagePath };
}

export async function createDocumentDownloadUrl(storagePath: string) {
  const app = getApps()[0];
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName || !storagePath.startsWith('client-documents/')) throw new Error('Referência de armazenamento inválida.');
  const file = getStorage(app).bucket(bucketName).file(storagePath);
  const [url] = await file.getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 5 * 60 * 1000 });
  return url;
}

const money = (v: unknown) => Math.round(Number(v) * 100) / 100;
const clean = (v: unknown, max = 180) => String(v ?? '').trim().slice(0, max);

export interface WalletSummary {
  applicationId: string;
  availableBalance: number;
  totalLoanCredits: number;
  totalReferralRewards: number;
  referralCount: number;
  referralGoal: number;
  referralReward: number;
  referralCode: string;
  referralLink: string;
  transactions: Array<{ id: string; type: WalletTransactionType; amount: number; description: string; status: string; createdAt: string }>;
  withdrawals: Array<{ id: string; amount: number; pixKey: string; pixKeyType: string; status: WithdrawalStatus; createdAt: string }>;
}

async function ensureReferralCode(applicationId: string): Promise<string> {
  const db = getDb();
  const profileRef = db.collection('walletProfiles').doc(applicationId);
  return db.runTransaction(async (tx) => {
    const profile = await tx.get(profileRef);
    const current = profile.data()?.referralCode;
    if (typeof current === 'string' && current) return current;
    const code = `CV${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const codeRef = db.collection('referralCodes').doc(code);
    tx.set(codeRef, { ownerApplicationId: applicationId, createdAt: FieldValue.serverTimestamp(), active: true });
    tx.set(profileRef, { applicationId, referralCode: code, availableBalance: 0, totalLoanCredits: 0, totalReferralRewards: 0, referralCount: 0, rewardIssued: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return code;
  });
}

export async function attributeReferral(referredApplicationId: string, referralCode: unknown, referredCpf: string): Promise<void> {
  const code = clean(referralCode, 40).toUpperCase();
  if (!code) return;
  const db = getDb();
  const codeSnap = await db.collection('referralCodes').doc(code).get();
  if (!codeSnap.exists || codeSnap.data()?.active !== true) return;
  const referrerId = String(codeSnap.data()?.ownerApplicationId || '');
  if (!referrerId || referrerId === referredApplicationId) return;
  const attrRef = db.collection('referralAttributions').doc(referredApplicationId);
  const profileRef = db.collection('walletProfiles').doc(referrerId);
  const existingProfile = await profileRef.get();
  const ownerCpf = String(existingProfile.data()?.cpfDigits || '');
  const normalizedCpf = referredCpf.replace(/\D/g, '');
  if (!normalizedCpf || (ownerCpf && ownerCpf === normalizedCpf)) return;
  const identityHash = crypto.createHash('sha256').update(normalizedCpf).digest('hex');
  const identityRef = db.collection('referralIdentityClaims').doc(identityHash);
  await db.runTransaction(async (tx) => {
    const [attr, identity] = await Promise.all([tx.get(attrRef), tx.get(identityRef)]);
    if (attr.exists || identity.exists) return;
    tx.set(identityRef, { referrerApplicationId: referrerId, referredApplicationId, createdAt: FieldValue.serverTimestamp() });
    tx.set(attrRef, { referredApplicationId, referrerApplicationId: referrerId, referralCode: code, status: 'PENDING', createdAt: FieldValue.serverTimestamp() });
  });
}

export async function completeReferralOnReturn(referredApplicationId: string, referredCpf: string): Promise<void> {
  const db = getDb();
  const attrRef = db.collection('referralAttributions').doc(referredApplicationId);
  await db.runTransaction(async (tx) => {
    const attrSnap = await tx.get(attrRef);
    if (!attrSnap.exists) return;
    const attr = attrSnap.data()!;
    if (attr.status === 'COMPLETED') return;
    const referrerId = String(attr.referrerApplicationId || '');
    if (!referrerId || referrerId === referredApplicationId) return;
    const profileRef = db.collection('walletProfiles').doc(referrerId);
    const profileSnap = await tx.get(profileRef);
    const profile = profileSnap.data() || {};
    const ownerCpf = String(profile.cpfDigits || '');
    const normalizedCpf = referredCpf.replace(/\D/g, '');
    if (ownerCpf && normalizedCpf && ownerCpf === normalizedCpf) {
      tx.update(attrRef, { status: 'REJECTED_SELF_REFERRAL', completedAt: FieldValue.serverTimestamp() });
      return;
    }
    const count = Number(profile.referralCount || 0) + 1;
    const shouldReward = count >= 20 && profile.rewardIssued !== true;
    tx.set(profileRef, {
      applicationId: referrerId,
      referralCount: count,
      availableBalance: money(Number(profile.availableBalance || 0) + (shouldReward ? 200 : 0)),
      totalReferralRewards: money(Number(profile.totalReferralRewards || 0) + (shouldReward ? 200 : 0)),
      rewardIssued: shouldReward || profile.rewardIssued === true,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    tx.update(attrRef, { status: 'COMPLETED', completedAt: FieldValue.serverTimestamp() });
    const eventRef = db.collection('walletTransactions').doc(`referral_${referredApplicationId}`);
    tx.set(eventRef, { ownerApplicationId: referrerId, type: 'REFERRAL_PROGRESS', amount: 0, description: `Indicação concluída (${count}/20)`, status: 'COMPLETED', createdAt: FieldValue.serverTimestamp(), referredApplicationId });
    if (shouldReward) {
      tx.set(db.collection('walletTransactions').doc(`referral_reward_${referrerId}`), { ownerApplicationId: referrerId, type: 'REFERRAL_REWARD', amount: 200, description: 'Recompensa por completar 20 indicações', status: 'AVAILABLE', createdAt: FieldValue.serverTimestamp() });
    }
  });
}

export async function getWalletSummary(applicationId: string, cpf: string, origin: string): Promise<WalletSummary> {
  const db = getDb();
  const referralCode = await ensureReferralCode(applicationId);
  const profileRef = db.collection('walletProfiles').doc(applicationId);
  await profileRef.set({ cpfDigits: cpf.replace(/\D/g, ''), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  const [profileSnap, txSnap, withdrawalSnap] = await Promise.all([
    profileRef.get(),
    db.collection('walletTransactions').where('ownerApplicationId', '==', applicationId).orderBy('createdAt', 'desc').limit(50).get(),
    db.collection('withdrawalRequests').where('ownerApplicationId', '==', applicationId).orderBy('createdAt', 'desc').limit(20).get(),
  ]);
  const profile = profileSnap.data() || {};
  const asIso = (v: unknown) => v && typeof (v as { toDate?: () => Date }).toDate === 'function' ? (v as { toDate: () => Date }).toDate().toISOString() : new Date().toISOString();
  return {
    applicationId,
    availableBalance: money(profile.availableBalance || 0),
    totalLoanCredits: money(profile.totalLoanCredits || 0),
    totalReferralRewards: money(profile.totalReferralRewards || 0),
    referralCount: Number(profile.referralCount || 0),
    referralGoal: 20,
    referralReward: 200,
    referralCode,
    referralLink: `${origin.replace(/\/$/, '')}/contratar?indicacao=${encodeURIComponent(referralCode)}`,
    transactions: txSnap.docs.map((d) => { const x = d.data(); return { id: d.id, type: x.type as WalletTransactionType, amount: Number(x.amount || 0), description: String(x.description || ''), status: String(x.status || ''), createdAt: asIso(x.createdAt) }; }),
    withdrawals: withdrawalSnap.docs.map((d) => { const x = d.data(); return { id: d.id, amount: Number(x.amount || 0), pixKey: String(x.pixKey || ''), pixKeyType: String(x.pixKeyType || ''), status: x.status as WithdrawalStatus, createdAt: asIso(x.createdAt) }; }),
  };
}

export async function creditLoanDisbursement(applicationId: string, amount: number): Promise<void> {
  const value = money(amount);
  if (!(value > 0)) return;
  const db = getDb();
  const profileRef = db.collection('walletProfiles').doc(applicationId);
  const txRef = db.collection('walletTransactions').doc(`loan_${applicationId}`);
  await db.runTransaction(async (tx) => {
    const [profileSnap, existingTx] = await Promise.all([tx.get(profileRef), tx.get(txRef)]);
    if (existingTx.exists) return;
    const p = profileSnap.data() || {};
    tx.set(profileRef, { applicationId, totalLoanCredits: money(Number(p.totalLoanCredits || 0) + value), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(txRef, { ownerApplicationId: applicationId, type: 'LOAN_CREDIT', amount: value, description: 'Empréstimo liberado e transferido para a conta Pix cadastrada (registro informativo)', status: 'PAID_OUT', createdAt: FieldValue.serverTimestamp() });
  });
}

export async function requestWalletWithdrawal(applicationId: string, amountInput: unknown, pixKeyInput: unknown, pixKeyTypeInput: unknown) {
  const amount = money(amountInput);
  const pixKey = clean(pixKeyInput, 180);
  const pixKeyType = clean(pixKeyTypeInput, 20).toUpperCase();
  if (!Number.isFinite(amount) || amount < 10) throw new Error('O saque mínimo é de R$ 10,00.');
  if (!pixKey || !['CPF', 'CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'].includes(pixKeyType)) throw new Error('Informe uma chave Pix válida e seu tipo.');
  const db = getDb();
  const profileRef = db.collection('walletProfiles').doc(applicationId);
  const withdrawalRef = db.collection('withdrawalRequests').doc();
  await db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(profileRef);
    const profile = profileSnap.data() || {};
    const balance = money(profile.availableBalance || 0);
    if (amount > balance) throw new Error('Saldo insuficiente para este saque.');
    tx.update(profileRef, { availableBalance: money(balance - amount), updatedAt: FieldValue.serverTimestamp() });
    tx.set(withdrawalRef, { ownerApplicationId: applicationId, amount, pixKey, pixKeyType, status: 'PENDING', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.set(db.collection('walletTransactions').doc(`withdrawal_${withdrawalRef.id}`), { ownerApplicationId: applicationId, type: 'WITHDRAWAL_REQUEST', amount: -amount, description: 'Solicitação de saque Pix', status: 'PENDING', createdAt: FieldValue.serverTimestamp(), withdrawalId: withdrawalRef.id });
  });
  return { id: withdrawalRef.id, amount, status: 'PENDING' as const };
}

export async function listWalletProfiles() {
  const db = getDb();
  const snap = await db.collection('walletProfiles').limit(500).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return { applicationId: d.id, availableBalance: money(x.availableBalance || 0), totalLoanCredits: money(x.totalLoanCredits || 0), totalReferralRewards: money(x.totalReferralRewards || 0), referralCount: Number(x.referralCount || 0), rewardIssued: x.rewardIssued === true };
  });
}

export async function listAllWithdrawals() {
  const db = getDb();
  const snap = await db.collection('withdrawalRequests').orderBy('createdAt', 'desc').limit(200).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function updateWithdrawalStatus(id: string, status: WithdrawalStatus, adminName: string) {
  if (!['PAID', 'REJECTED'].includes(status)) throw new Error('Status de saque inválido.');
  const db = getDb();
  const withdrawalRef = db.collection('withdrawalRequests').doc(id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(withdrawalRef);
    if (!snap.exists) throw new Error('Solicitação de saque não encontrada.');
    const item = snap.data()!;
    if (item.status !== 'PENDING') throw new Error('Esta solicitação já foi processada.');
    const profileRef = db.collection('walletProfiles').doc(String(item.ownerApplicationId));
    if (status === 'REJECTED') {
      const profileSnap = await tx.get(profileRef);
      const p = profileSnap.data() || {};
      tx.set(profileRef, { availableBalance: money(Number(p.availableBalance || 0) + Number(item.amount || 0)), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(db.collection('walletTransactions').doc(`withdrawal_refund_${id}`), { ownerApplicationId: item.ownerApplicationId, type: 'WITHDRAWAL_REFUND', amount: Number(item.amount || 0), description: 'Estorno de saque rejeitado', status: 'AVAILABLE', createdAt: FieldValue.serverTimestamp() });
    }
    tx.update(withdrawalRef, { status, processedBy: adminName, updatedAt: FieldValue.serverTimestamp() });
    const txRef = db.collection('walletTransactions').doc(`withdrawal_${id}`);
    tx.set(txRef, { status, processedBy: adminName, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { id, status };
}

export interface PersistentStateLease { token: string; }

export async function acquirePersistentStateLease(timeoutMs = 25000): Promise<PersistentStateLease> {
  const db = getDb();
  const lockRef = db.collection('system_locks').doc('credvance-main-store');
  const token = crypto.randomUUID();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const acquired = await db.runTransaction(async (tx) => {
      const snap = await tx.get(lockRef);
      const expiresAt = Number(snap.data()?.expiresAtMs || 0);
      if (expiresAt > Date.now() && snap.data()?.token !== token) return false;
      tx.set(lockRef, { token, expiresAtMs: Date.now() + 120000, updatedAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (acquired) return { token };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('O banco está ocupado. Aguarde alguns segundos e tente novamente.');
}

export async function loadPersistentStateSnapshot(): Promise<unknown | null> {
  const app = getApps()[0];
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) throw new Error('Configure FIREBASE_STORAGE_BUCKET para persistência no Vercel.');
  const file = getStorage(app).bucket(bucketName).file('system/credvance-state.json');
  try {
    const [buffer] = await file.download();
    return JSON.parse(buffer.toString('utf8')) as unknown;
  } catch (error) {
    const code = (error as { code?: number | string })?.code;
    if (code === 404 || code === '404') return null;
    throw error;
  }
}

export async function savePersistentStateSnapshot(snapshot: unknown): Promise<void> {
  const app = getApps()[0];
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) throw new Error('Configure FIREBASE_STORAGE_BUCKET para persistência no Vercel.');
  await getStorage(app).bucket(bucketName).file('system/credvance-state.json').save(JSON.stringify(snapshot), {
    resumable: false,
    contentType: 'application/json',
    metadata: { cacheControl: 'no-store' },
  });
}

export async function releasePersistentStateLease(lease: PersistentStateLease): Promise<void> {
  const db = getDb();
  const lockRef = db.collection('system_locks').doc('credvance-main-store');
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    if (snap.data()?.token === lease.token) tx.set(lockRef, { token: '', expiresAtMs: 0, updatedAt: FieldValue.serverTimestamp() });
  });
}
