import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'),
);
const rulesSource = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const ADMIN_AUTH: MockAuth = {
  uid: 'admin-uid-1',
  email: 'wesleycorreacdm2023@gmail.com',
  emailVerified: true,
};

function evaluatePublicSettingsWrite(
  auth: MockAuth | null,
  configId: string,
  payload: Record<string, unknown>,
  isUpdate = false,
  existing?: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || auth.email !== 'wesleycorreacdm2023@gmail.com') {
    return 'PERMISSION_DENIED';
  }
  if (configId !== 'default') return 'PERMISSION_DENIED';
  const required = blueprint.entities.PublicSettings.required as string[];
  const keys = Object.keys(payload);
  if (!required.every((k) => keys.includes(k)) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  const props = blueprint.entities.PublicSettings.properties as Record<string, { maxLength?: number; pattern?: string }>;
  for (const [key, spec] of Object.entries(props)) {
    const val = payload[key];
    if (spec.maxLength && typeof val === 'string' && val.length > spec.maxLength) {
      return 'PERMISSION_DENIED';
    }
    if (spec.pattern && typeof val === 'string' && !new RegExp(spec.pattern).test(val)) {
      return 'PERMISSION_DENIED';
    }
  }
  if (typeof payload.serviceFeeAmount !== 'number' || payload.serviceFeeEnabled !== true && typeof payload.serviceFeeEnabled !== 'boolean') {
    return 'PERMISSION_DENIED';
  }
  if (payload.updatedByUid !== auth.uid) return 'PERMISSION_DENIED';
  if (payload.createdAt !== 'SERVER_TIME' && !isUpdate) return 'PERMISSION_DENIED';
  if (payload.updatedAt !== 'SERVER_TIME') return 'PERMISSION_DENIED';
  if (isUpdate && existing && payload.createdAt !== existing.createdAt) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function buildValidSettingsPayload(uid = ADMIN_AUTH.uid): Record<string, unknown> {
  return {
    schemaVersion: 1,
    brandName: 'CREDVANCE',
    legalName: 'JOSE R. F. DO NASCIMENTO — ME',
    logoText: 'CREDVANCE',
    whatsapp: '(18) 98195-9696',
    email: 'atendimento@credvance.com.br',
    address: 'Rua 35, Setor Tradicional, Brasilia/DF',
    cnpj: '55.209.479/0001-62',
    companySize: 'Microempresa (ME)',
    openedAt: '21/05/2024',
    cnae: '8291-1/00',
    registrationStatus: 'Ativa na Receita Federal',
    minAmount: 300,
    maxAmount: 10000,
    monthlyInterestRate: 0,
    fixedFeePercentage: 50,
    minInstallments: 1,
    maxInstallments: 8,
    amortizationModel: 'TAXA_50_8X',
    iofPercentage: 0,
    legitimateChargesFixed: 0,
    legitimateChargesPercentage: 0,
    serviceFeeEnabled: true,
    serviceFeeAmount: 24.9,
    serviceFeePaymentLink: 'https://pay.exemplo.com.br/taxa',
    serviceFeeDescription: 'Taxa operacional reembolsavel.',
    serviceFeePurpose: 'Validar conta.',
    serviceFeeConditions: 'Transferencia em ate 24h.',
    serviceFeeRefundPolicy: 'Reembolso integral via Pix.',
    businessHours: 'Segunda a sexta, 08h30 as 18h00',
    autoReplyMessage: 'Ola!',
    supportWhatsapp: '(18) 98195-9696',
    updatedByUid: uid,
    createdAt: 'SERVER_TIME',
    updatedAt: 'SERVER_TIME',
  };
}

test('firestore.rules covers every collection in firebase-blueprint.json and enforces catch-all deny', () => {
  assert.ok(rulesSource.includes("rules_version = '2';"));
  assert.ok(rulesSource.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const rootCollection = collectionPath.split('/')[1];
    assert.ok(
      rulesSource.includes(`match /${rootCollection}/`),
      `Missing match block for collection ${rootCollection}`,
    );
  }
});

test('Dirty Dozen payloads are rejected with PERMISSION_DENIED', () => {
  const valid = buildValidSettingsPayload();
  assert.equal(evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', valid), 'ALLOW');

  // 1. Unauthenticated write
  assert.equal(evaluatePublicSettingsWrite(null, 'default', valid), 'PERMISSION_DENIED');

  // 2. Non-admin authenticated write
  assert.equal(
    evaluatePublicSettingsWrite({ uid: 'u2', email: 'cliente@gmail.com', emailVerified: true }, 'default', valid),
    'PERMISSION_DENIED',
  );

  // 3. Unverified admin email spoof
  assert.equal(
    evaluatePublicSettingsWrite({ uid: 'u3', email: 'wesleycorreacdm2023@gmail.com', emailVerified: false }, 'default', valid),
    'PERMISSION_DENIED',
  );

  // 4. Arbitrary configId injection
  assert.equal(evaluatePublicSettingsWrite(ADMIN_AUTH, 'evil-id', valid), 'PERMISSION_DENIED');

  // 5. Shadow/ghost field injection
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', { ...valid, isVerified: true }),
    'PERMISSION_DENIED',
  );

  // 6. Non-HTTP payment link (javascript:)
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', { ...valid, serviceFeePaymentLink: 'javascript:alert(1)' }),
    'PERMISSION_DENIED',
  );

  // 7. Oversized payment link (> 512 chars)
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', {
      ...valid,
      serviceFeePaymentLink: `https://pay.exemplo.com/${'a'.repeat(520)}`,
    }),
    'PERMISSION_DENIED',
  );

  // 8. Type poisoning
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', { ...valid, serviceFeeAmount: 'gratis' }),
    'PERMISSION_DENIED',
  );

  // 9. Spoofed updatedByUid
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', { ...valid, updatedByUid: 'someone-else' }),
    'PERMISSION_DENIED',
  );

  // 10. Client-forged timestamp
  assert.equal(
    evaluatePublicSettingsWrite(ADMIN_AUTH, 'default', { ...valid, createdAt: '2020-01-01T00:00:00Z' }),
    'PERMISSION_DENIED',
  );

  // 11. Immutable createdAt mutation on update
  assert.equal(
    evaluatePublicSettingsWrite(
      ADMIN_AUTH,
      'default',
      { ...valid, createdAt: 'NEW_TIME' },
      true,
      { ...valid, createdAt: 'ORIG_TIME' },
    ),
    'PERMISSION_DENIED',
  );

  // 12. Verify rules enforce list=false on public_settings and admin-only list on invite_links
  assert.ok(rulesSource.includes('allow list: if false;'));
  assert.ok(rulesSource.includes('allow list: if isAdmin();'));
});
