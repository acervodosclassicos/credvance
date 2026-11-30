import assert from 'node:assert/strict';
import test from 'node:test';
import { LoanStatus } from './types';
import {
  canTransitionStatus,
  isValidCEP,
  isValidCPF,
  isValidEmail,
  isValidPhoneBR,
  maskCpf,
  validateApplicantProfile,
  validateBankTransferDetails,
} from './validation';

test('CPF validator accepts valid CPFs and rejects invalid or repeated digits', () => {
  assert.equal(isValidCPF('12345678909'), true);
  assert.equal(isValidCPF('123.456.789-09'), true);
  assert.equal(isValidCPF('234.567.890-92'), true);
  assert.equal(isValidCPF('111.111.111-11'), false);
  assert.equal(isValidCPF('123.456.789-00'), false);
  assert.equal(isValidCPF('12345'), false);
});

test('maskCpf hides leading and check digits', () => {
  assert.equal(maskCpf('12345678909'), '***.456.789-**');
});

test('Email, phone, and CEP validators enforce Brazilian formats', () => {
  assert.equal(isValidEmail('cliente@credvance.com.br'), true);
  assert.equal(isValidEmail('invalido@'), false);
  assert.equal(isValidPhoneBR('(11) 99876-5432'), true);
  assert.equal(isValidPhoneBR('11999999999'), false);
  assert.equal(isValidCEP('01310-100'), true);
  assert.equal(isValidCEP('0131'), false);
});

test('Applicant validation rejects incomplete fields and missing LGPD consent', () => {
  const missing = validateApplicantProfile({
    fullName: 'Ana',
    cpf: '00000000000',
    lgpdAccepted: false,
  });
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.fullName);
  assert.ok(missing.errors.cpf);
  assert.ok(missing.errors.lgpdAccepted);
});

test('Bank transfer validation requires same CPF as loan applicant and valid Pix key', () => {
  const mismatch = validateBankTransferDetails(
    {
      holderName: 'Outro Titular',
      holderCpf: '23456789092',
      bankCodeAndName: '341 - Itaú',
      agency: '0001',
      accountNumber: '1234-5',
      accountType: 'CORRENTE',
    },
    '12345678909',
  );
  assert.equal(mismatch.valid, false);
  assert.ok(mismatch.errors.holderCpf);
  assert.ok(mismatch.errors.pixKey);

  const validWithPix = validateBankTransferDetails(
    {
      holderName: 'Titular Válido',
      holderCpf: '12345678909',
      bankCodeAndName: '260 - Nubank',
      agency: '0001',
      accountNumber: '12345-6',
      accountType: 'CORRENTE',
      pixKeyType: 'CPF',
      pixKey: '123.456.789-09',
    },
    '12345678909',
  );
  assert.equal(validWithPix.valid, true);
});

test('Loan status machine forbids skipping directly from received to disbursed', () => {
  assert.equal(
    canTransitionStatus(LoanStatus.SOLICITACAO_RECEBIDA, LoanStatus.EMPRESTIMO_LIBERADO),
    false,
  );
  assert.equal(
    canTransitionStatus(LoanStatus.TRANSFERENCIA_EM_PROCESSAMENTO, LoanStatus.EMPRESTIMO_LIBERADO),
    true,
  );
});
