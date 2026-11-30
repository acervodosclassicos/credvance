import { AmortizationModel, PlatformSettings } from './types';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  institutional: {
    brandName: 'CREDVANCE',
    legalName: 'JOSE R. F. DO NASCIMENTO — ME',
    logoText: 'CREDVANCE',
    whatsapp: '(18) 98195-9696',
    email: 'atendimento@credvance.com.br',
    address: 'Rua 35, Setor Tradicional (São Sebastião), Brasília/DF — CEP 71691-142',
    cnpj: '55.209.479/0001-62',
    companySize: 'Microempresa (ME) · Empresário Individual',
    openedAt: '21/05/2024',
    cnae: '8291-1/00 — Atividades de cobranças e informações cadastrais',
    registrationStatus: 'Ativa na Receita Federal',
  },
  financial: {
    minAmount: 300,
    maxAmount: 10000,
    monthlyInterestRate: 0, // 0% de juros adicionais no parcelamento até 8x
    fixedFeePercentage: 50, // Sempre metade do empréstimo (ex.: R$ 300 -> R$ 150 de taxa; R$ 400 -> R$ 200)
    minInstallments: 1,
    maxInstallments: 8,
    amortizationModel: AmortizationModel.TAXA_50_8X,
    iofPercentage: 0,
    legitimateChargesFixed: 0,
    legitimateChargesPercentage: 0,
    serviceFeeEnabled: true,
    serviceFeeAmount: 24.9,
    serviceFeePaymentLink: '',
    serviceFeeDescription:
      'Taxa de adesão operacional reembolsável, aplicada após a análise e concordância do cliente para abertura e processamento do saque.',
    serviceFeePurpose:
      'Validar a conta de titularidade e habilitar a ordem de transferência via Pix. O valor pago é 100% reembolsado ao cliente junto com o valor depositado do empréstimo.',
    serviceFeeConditions:
      'Após a confirmação do pagamento da taxa de adesão e envio dos dados bancários/Pix para saque, o valor total (empréstimo aprovado + reembolso integral da taxa de adesão) é programado para transferência em até 24 horas.',
    serviceFeeRefundPolicy:
      'O valor integral pago na taxa de adesão é reembolsado automaticamente junto com o depósito do empréstimo via Pix ou devolvido em caso de cancelamento da operação.',
  },
  support: {
    businessHours: 'Segunda a sexta-feira, das 08h30 às 18h00 (horário de Brasília)',
    autoReplyMessage:
      'Olá! Bem-vindo ao atendimento oficial CREDVANCE. Utilize seu link exclusivo de contratação ou informe seu protocolo.',
    supportWhatsapp: '(18) 98195-9696',
  },
  updatedAt: '2026-11-28T08:00:00.000Z',
};
