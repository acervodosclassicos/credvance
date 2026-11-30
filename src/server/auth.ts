import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

function resolveSessionSecret(): string {
  if (process.env.VERCEL === '1' && (!process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSCODE.trim().length < 12)) {
    throw new Error('Configure ADMIN_PASSCODE com pelo menos 12 caracteres nas variáveis de ambiente da Vercel.');
  }
  if (process.env.VERCEL === '1' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.trim().length < 32)) {
    throw new Error('Configure SESSION_SECRET com pelo menos 32 caracteres nas variáveis de ambiente da Vercel.');
  }
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const secretDir = path.resolve(process.cwd(), 'data');
  const secretFile = path.resolve(secretDir, '.session-secret');
  try {
    fs.mkdirSync(secretDir, { recursive: true });
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

export interface SessionClaims {
  role: 'ADMIN' | 'CLIENT';
  subject: string; // 'admin' or applicationId
  displayName: string;
  exp: number;
}

interface AdminCredentialStore {
  salt: string;
  hash: string;
  adminName: string;
}

const ADMIN_CRED_FILE = path.resolve(process.cwd(), 'data', '.admin-cred.json');

function loadPersistedAdminCredential(): AdminCredentialStore | null {
  try {
    if (!fs.existsSync(ADMIN_CRED_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_CRED_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AdminCredentialStore>;
    if (
      typeof parsed.salt === 'string' &&
      parsed.salt.length >= 16 &&
      typeof parsed.hash === 'string' &&
      parsed.hash.length >= 64
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        adminName: typeof parsed.adminName === 'string' && parsed.adminName.trim()
          ? parsed.adminName.trim()
          : 'Administrador CredVance',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function savePersistedAdminCredential(cred: AdminCredentialStore): void {
  try {
    const dir = path.dirname(ADMIN_CRED_FILE);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(ADMIN_CRED_FILE, JSON.stringify(cred), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Keep in memory if disk write fails
  }
}

let claimedAdminCredential: AdminCredentialStore | null = loadPersistedAdminCredential();

export function isEnvPasscodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function isAdminClaimed(): boolean {
  return claimedAdminCredential !== null;
}

export function claimFirstRunAdmin(passcode: string, adminName = 'Administrador CredVance'): { ok: boolean; error?: string } {
  if (isEnvPasscodeConfigured()) {
    return { ok: false, error: 'A credencial administrativa já está configurada via ambiente do servidor.' };
  }
  if (claimedAdminCredential) {
    return { ok: false, error: 'O acesso administrativo inicial já foi configurado.' };
  }
  if (!passcode || passcode.trim().length < 8) {
    return { ok: false, error: 'A senha administrativa deve conter pelo menos 8 caracteres.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode.trim(), salt, 64).toString('hex');
  claimedAdminCredential = {
    salt,
    hash,
    adminName: adminName.trim() || 'Administrador CredVance',
  };
  savePersistedAdminCredential(claimedAdminCredential);
  return { ok: true };
}

export function verifyAdminPasscode(passcode: string): { valid: boolean; adminName: string } {
  const candidate = passcode ?? '';
  if (isEnvPasscodeConfigured()) {
    const expected = process.env.ADMIN_PASSCODE!.trim();
    const expectedBuf = crypto.createHash('sha256').update(expected).digest();
    const candidateBuf = crypto.createHash('sha256').update(candidate.trim()).digest();
    const match = crypto.timingSafeEqual(expectedBuf, candidateBuf);
    return { valid: match, adminName: 'Administrador CredVance' };
  }
  if (!claimedAdminCredential) {
    return { valid: false, adminName: '' };
  }
  const derived = crypto.scryptSync(candidate.trim(), claimedAdminCredential.salt, 64);
  const stored = Buffer.from(claimedAdminCredential.hash, 'hex');
  const match = derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
  return { valid: match, adminName: claimedAdminCredential.adminName };
}

export function signSessionToken(claims: Omit<SessionClaims, 'exp'>, ttlSeconds = 60 * 60 * 24): string {
  const payload: SessionClaims = {
    ...claims,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/** Zero-PII opaque token safe for browser storage across redirects/tabs. */
export function signClientReturnToken(applicationId: string, ttlSeconds = 60 * 60 * 24): string {
  return signSessionToken(
    {
      role: 'CLIENT',
      subject: applicationId,
      displayName: 'CLIENTE',
    },
    ttlSeconds,
  );
}

export function verifySessionToken(token: string | undefined): SessionClaims | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionClaims;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

export interface AuthenticatedRequest extends Request {
  session?: SessionClaims;
}

export function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const claims = verifySessionToken(extractBearerToken(req));
  if (!claims || claims.role !== 'ADMIN') {
    res.status(401).json({ error: 'Acesso administrativo não autorizado.' });
    return;
  }
  req.session = claims;
  next();
}

export function requireClientOrAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const claims = verifySessionToken(extractBearerToken(req));
  if (!claims) {
    res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
    return;
  }
  if (claims.role === 'CLIENT' && req.params.id && claims.subject !== req.params.id) {
    res.status(403).json({ error: 'Acesso negado a esta solicitação.' });
    return;
  }
  req.session = claims;
  next();
}
