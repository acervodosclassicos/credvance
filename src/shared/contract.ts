import {
  AMORTIZATION_LABELS,
  AmortizationModel,
  LoanApplication,
  PlatformSettings,
} from './types';
import { formatCEP, formatCPF, formatCurrencyBRL, formatPercentBR, formatPhone } from './validation';

export function buildContractSections(
  app: LoanApplication,
  settings: PlatformSettings,
  contractNumber: string,
): { title: string; body: string }[] {
  const { applicant, simulation } = app;
  const inst = settings.institutional;

  const scheduleSummaryLines = simulation.schedule
    .map(
      (item) =>
        `Parcela ${String(item.number).padStart(2, '0')}/${String(simulation.installments).padStart(2, '0')} · Vencimento: ${item.dueDate.split('-').reverse().join('/')} · Valor: ${formatCurrencyBRL(item.installmentValue)} (Principal: ${formatCurrencyBRL(item.amortization)} | Encargo/Juros: ${formatCurrencyBRL(item.interest)})`,
    )
    .join('\n');

  const rateDescription =
    simulation.amortizationModel === AmortizationModel.TAXA_50_8X
      ? `Taxa fixa da operação: ${formatPercentBR(simulation.fixedFeePercentage)} sobre o valor contratado (${formatCurrencyBRL(simulation.totalCharges)}), com parcelamento em ${simulation.installments}x sem juros adicionais (0,00% a.m. sobre as parcelas).`
      : `Taxa de juros remuneratórios: ${formatPercentBR(simulation.monthlyInterestRate)} ao mês (${formatPercentBR(simulation.annualInterestRate)} ao ano).`;

  const adhesionFeeClause =
    app.serviceFee && app.serviceFee.amount > 0 && settings.financial.serviceFeeEnabled
      ? ` Caso haja pagamento de taxa de adesão (${formatCurrencyBRL(app.serviceFee.amount)}), esse valor será integralmente reembolsado junto com o depósito do empréstimo via Pix ou conta bancária indicada.`
      : '';

  const preferredDayLabel = simulation.preferredDueDay
    ? `Todo dia ${String(simulation.preferredDueDay).padStart(2, '0')} de cada mês`
    : simulation.schedule[0]
      ? `Todo dia ${simulation.schedule[0].dueDate.split('-')[2]} de cada mês`
      : 'Mensal';
  const firstDueDateFormatted = simulation.schedule[0]
    ? simulation.schedule[0].dueDate.split('-').reverse().join('/')
    : '-';

  return [
    {
      title: '1. Identificação das Partes Contratantes',
      body:
        `CREDORA: ${inst.legalName ? `${inst.legalName} (Nome Fantasia: ${inst.brandName})` : inst.brandName}, inscrita no CNPJ sob nº ${inst.cnpj}, com sede em ${inst.address}, e-mail institucional ${inst.email}, WhatsApp ${inst.whatsapp}.\n` +
        `MUTUÁRIO(A): ${applicant.fullName}, inscrito(a) no CPF sob nº ${formatCPF(applicant.cpf)}, nascido(a) em ${applicant.birthDate.split('-').reverse().join('/')}, ocupação profissional "${applicant.occupation}", telefone ${formatPhone(applicant.phone)}, e-mail ${applicant.email}, residente e domiciliado(a) em ${applicant.street}, nº ${applicant.number}, ${applicant.neighborhood}, ${applicant.city}/${applicant.state}, CEP ${formatCEP(applicant.cep)}.`,
    },
    {
      title: '2. Objeto e Condições Financeiras da Operação',
      body:
        `Protocolo da solicitação: ${app.protocol}.\n` +
        `Valor principal contratado: ${formatCurrencyBRL(simulation.requestedAmount)}.\n` +
        `Taxa e encargos da operação: ${formatCurrencyBRL(simulation.totalCharges)}.\n` +
        `Valor líquido a ser creditado ao(à) MUTUÁRIO(A): ${formatCurrencyBRL(simulation.netAmount)}.\n` +
        `${rateDescription}\n` +
        `Custo Efetivo Total (CET equivalente): ${formatPercentBR(simulation.monthlyCet)} ao mês (${formatPercentBR(simulation.annualCet)} ao ano).\n` +
        `Sistema de amortização: ${AMORTIZATION_LABELS[simulation.amortizationModel]}.\n` +
        `Quantidade de parcelas: ${simulation.installments} parcela(s) mensais de ${formatCurrencyBRL(simulation.installmentValue)}.\n` +
        `Melhor dia de vencimento escolhido: ${preferredDayLabel} (1º vencimento em ${firstDueDateFormatted}).\n` +
        `Valor total a pagar ao término do contrato: ${formatCurrencyBRL(simulation.totalPayable)}.`,
    },
    {
      title: '3. Cronograma de Parcelas e Datas de Vencimento',
      body: scheduleSummaryLines,
    },
    {
      title: '4. Forma de Pagamento e Liberação dos Recursos',
      body:
        `O pagamento das parcelas será realizado mensalmente nas datas de vencimento acima descritas, mediante boleto bancário registrado ou chave Pix de cobrança emitida exclusivamente pela ${inst.brandName} em nome do titular.\n` +
        `A liberação do valor líquido (${formatCurrencyBRL(simulation.netAmount)}) ocorrerá após a formalização eletrônica deste instrumento, validação documental e conferência de conta bancária ou chave Pix de titularidade exclusiva do(a) MUTUÁRIO(A) (mesmo CPF), com prazo operacional de até 24 horas após o pedido de saque.${adhesionFeeClause}`,
    },
    {
      title: '5. Direitos e Obrigações das Partes',
      body:
        `O(A) MUTUÁRIO(A) tem direito à liquidação antecipada total ou parcial do débito com redução proporcional dos encargos vincendos, nos termos do Código de Defesa do Consumidor e normas aplicáveis, bem como ao recebimento de informações claras sobre taxas e CET.\n` +
        `O(A) MUTUÁRIO(A) obriga-se a manter seus dados cadastrais atualizados, utilizar recursos lícitos e efetuar o pagamento pontual das parcelas pactuadas.`,
    },
    {
      title: '6. Condições de Inadimplência',
      body:
        `O atraso no pagamento de qualquer parcela sujeitará o valor vencido a: (i) multa moratória de 2% (dois por cento) sobre o valor em atraso; (ii) juros moratórios de 1% (um por cento) ao mês, calculados pro rata die; e (iii) atualização monetária conforme índice oficial aplicável, além das medidas de cobrança amigável após prévia notificação.`,
    },
    {
      title: '7. Regras de Cancelamento e Direito de Arrependimento',
      body:
        `Nos termos do artigo 49 do Código de Defesa do Consumidor, o(a) MUTUÁRIO(A) poderá exercer o direito de arrependimento em até 7 (sete) dias corridos contados da contratação ou do recebimento do recurso, mediante solicitação pelos canais oficiais (${inst.email}) e devolução integral do valor líquido eventualmente creditado.`,
    },
    {
      title: '8. Assinatura Eletrônica, Privacidade (LGPD) e Integridade',
      body:
        `As partes reconhecem a validade jurídica da formalização eletrônica deste instrumento (MP nº 2.200-2/2001 e Lei nº 14.063/2020), mediante identificação do signatário, registro de data e hora (UTC), consentimento expresso ("LI E ESTOU DE ACORDO") e hash criptográfico SHA-256 de integridade do documento (${contractNumber}). Os dados pessoais são tratados em estrita conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).`,
    },
  ];
}

export function serializeContractCanonicalText(
  contractNumber: string,
  sections: { title: string; body: string }[],
): string {
  return `CREDVANCE CONTRATO ${contractNumber}\n\n` + sections.map((s) => `${s.title}\n${s.body}`).join('\n\n');
}
