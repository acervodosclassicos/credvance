import {
  ArrowRight,
  ChevronDown,
  Clock,
  FileCheck2,
  Mail,
  MapPin,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import React, { useState } from 'react';
import { LoanSimulationInput, LoanSimulationResult, PlatformSettings } from '../shared/types';
import { loadSimulatorPrefs } from '../utils/preferences';
import { scrollToElementBelowHeader } from '../utils/scroll';
import { LoanSimulator } from './LoanSimulator';
import heroImage from '../assets/images/hero_credvance_fintech_1795883014485.jpg';
import trustImage from '../assets/images/credvance_trust_architecture_1795883014360.jpg';

interface LandingPageProps {
  settings: PlatformSettings;
  onStartApplication: (simInput?: LoanSimulationInput, simResult?: LoanSimulationResult) => void;
  onOpenClientPortal: () => void;
}

const FAQ_ITEMS = [
  {
    q: 'O cálculo no portal garante a aprovação do empréstimo?',
    a: 'O simulador exibe os valores reais de parcelas, taxa da operação e CET conforme as condições configuradas. Após o envio dos seus dados e documentos (RG frente e verso), nossa análise libera a contratação.',
  },
  {
    q: 'Quais documentos são solicitados após o cadastro?',
    a: 'Conforme a necessidade da análise, podem ser solicitados documento oficial com foto (RG ou CNH), CPF quando aplicável, comprovante de residência atualizado e comprovante de renda em formato PDF, JPG ou PNG.',
  },
  {
    q: 'Como funciona a assinatura do contrato?',
    a: 'Após eventual aprovação manual, o contrato completo é gerado com todas as condições financeiras e disponibilizado na sua Área do Cliente para leitura, download em PDF e formalização eletrônica com registro de data, hora e integridade do documento.',
  },
  {
    q: 'A CREDVANCE cobra depósito antecipado para liberar empréstimo?',
    a: 'Não. Nunca apresentamos ou exigimos pagamento antecipado como garantia de aprovação ou condição para liberação de crédito. Eventual taxa acessória configurada na plataforma é apresentada com descrição detalhada do serviço, finalidade e política de reembolso aplicável.',
  },
  {
    q: 'Como meus dados pessoais e documentos são protegidos?',
    a: 'Solicitamos seu consentimento expresso em conformidade com a LGPD (Lei nº 13.709/2018). Documentos pessoais não são gravados no armazenamento local do navegador e ficam restritos ao ambiente seguro da plataforma.',
  },
  {
    q: 'Posso cancelar após assinar o contrato?',
    a: 'Sim. Conforme o Código de Defesa do Consumidor, é assegurado o direito de arrependimento em até 7 dias corridos após a contratação, observadas as regras descritas na cláusula de cancelamento do contrato.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  settings,
  onStartApplication,
  onOpenClientPortal,
}) => {
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [trustImgFailed, setTrustImgFailed] = useState(false);

  const scrollToSimulator = () => {
    scrollToElementBelowHeader(document.getElementById('simulador'), 'smooth', 12);
  };

  return (
    <main>
      {/* Hero Section */}
      <section id="inicio" className="relative overflow-hidden border-b border-[#292929] bg-[#080808] scroll-mt-20">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-20 lg:px-8">
          <div className="flex flex-col justify-center space-y-6 lg:col-span-6">
            <p className="text-sm font-semibold tracking-wide text-[#FFD400]">
              {settings.institutional.brandName} · Empréstimos pessoais transparentes
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white text-balance leading-[1.12]">
              Seu próximo passo financeiro começa aqui.
            </h1>
            <p className="max-w-xl text-base sm:text-lg text-neutral-200 leading-relaxed">
              Conheça nossas condições, simule seu empréstimo e envie sua solicitação de maneira simples e transparente.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={scrollToSimulator}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] transition-colors hover:bg-[#e6bf00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] cursor-pointer text-center"
              >
                SIMULAR EMPRÉSTIMO
                <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onStartApplication(loadSimulatorPrefs() ?? undefined)}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#292929] bg-[#171717] px-6 py-3.5 text-base font-bold text-white transition-colors hover:border-[#FFD400] hover:text-[#FFD400] cursor-pointer text-center"
              >
                SOLICITAR CRÉDITO
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-sm text-neutral-300">
              <span>Simulação com CET detalhado</span>
              <span aria-hidden="true">·</span>
              <span>Análise cadastral individual</span>
              <span aria-hidden="true">·</span>
              <span>Formalização eletrônica</span>
            </div>
          </div>

          <div className="lg:col-span-6 min-w-0">
            <div className="relative h-72 sm:h-80 lg:h-full min-h-[300px] overflow-hidden rounded-2xl border border-[#292929] bg-[#171717]">
              {!heroImgFailed ? (
                <img
                  src={heroImage}
                  alt="Ambiente arquitetônico institucional CREDVANCE com iluminação dourada"
                  decoding="async"
                  fetchPriority="high"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#171717] via-[#080808] to-[#292929] p-8 text-center">
                  <ShieldCheck className="h-12 w-12 text-[#FFD400] mb-3" />
                  <p className="font-display text-lg font-bold text-white">CREDVANCE</p>
                  <p className="text-xs text-neutral-400 mt-1">Crédito com transparência e responsabilidade</p>
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080808]/85 via-[#080808]/20 to-transparent"
              />
              <div className="absolute bottom-0 left-0 right-0 border-t border-[#292929]/70 bg-[#080808]/92 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-200">
                <span className="font-medium">
                  Parcelas de {settings.financial.minInstallments}x a {settings.financial.maxInstallments}x
                  {settings.financial.amortizationModel === 'TAXA_50_8X' ? ' sem juros' : ''}
                </span>
                <span className="font-mono-num text-[#FFD400] font-semibold">
                  {settings.financial.amortizationModel === 'TAXA_50_8X'
                    ? `Taxa fixa ${settings.financial.fixedFeePercentage}% · Recebe 100% líquido`
                    : `Taxa a partir de ${settings.financial.monthlyInterestRate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}% a.m.`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Como Funciona */}
      <section id="como-funciona" className="border-b border-[#292929] bg-[#080808] py-16 lg:py-20 scroll-mt-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-5">
              <div className="relative h-64 lg:h-full min-h-[260px] overflow-hidden rounded-2xl border border-[#292929] bg-[#171717]">
                {!trustImgFailed ? (
                  <img
                    src={trustImage}
                    alt="Detalhe arquitetônico em pedra escura e metal dourado simbolizando solidez e segurança"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setTrustImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#171717] p-6">
                    <FileCheck2 className="h-12 w-12 text-[#FFD400]" />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080808]/75 via-transparent to-transparent" />
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight text-balance">
                  Como funciona o processo na CREDVANCE
                </h2>
                <p className="mt-2 text-base text-neutral-300 leading-relaxed">
                  Fluxo claro do primeiro cálculo até a conferência final e formalização contratual.
                </p>
              </div>

              <div className="divide-y divide-[#292929] border-y border-[#292929]">
                <div className="py-5">
                  <h3 className="text-lg font-semibold text-white">
                    Simulação transparente de condições
                  </h3>
                  <p className="mt-1.5 text-sm sm:text-base text-neutral-300 leading-relaxed">
                    Escolha o valor e o prazo dentro dos limites disponíveis. O simulador calcula em tempo real juros, encargos legais, valor líquido a receber e Custo Efetivo Total (CET).
                  </p>
                </div>
                <div className="py-5">
                  <h3 className="text-lg font-semibold text-white">
                    Cadastro completo e envio seguro de documentos
                  </h3>
                  <p className="mt-1.5 text-sm sm:text-base text-neutral-300 leading-relaxed">
                    Preencha seus dados pessoais com consentimento LGPD e encaminhe os documentos necessários (RG ou CNH, comprovante de residência e renda) em ambiente protegido.
                  </p>
                </div>
                <div className="py-5">
                  <h3 className="text-lg font-semibold text-white">
                    Análise, formalização e recebimento
                  </h3>
                  <p className="mt-1.5 text-sm sm:text-base text-neutral-300 leading-relaxed">
                    Nossa equipe analisa a proposta. Com aprovação, você acessa o contrato, formaliza eletronicamente e informa sua conta bancária e chave Pix de mesma titularidade.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Simulador Integrado */}
      <section id="simulador" className="border-b border-[#292929] bg-[#080808] py-16 lg:py-20 scroll-mt-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Simulador de empréstimo pessoal
            </h2>
            <p className="mt-2 text-sm sm:text-base text-neutral-400">
              Ajuste valor, quantidade de parcelas e sistema de amortização para visualizar todas as condições antes de enviar sua solicitação.
            </p>
          </div>

          <LoanSimulator
            financial={settings.financial}
            onRequestCredit={(input, result) => onStartApplication(input, result)}
          />
        </div>
      </section>

      {/* Etapas da Contratação */}
      <section className="border-b border-[#292929] bg-[#171717]/40 py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Etapas da contratação
              </h2>
              <p className="mt-2 text-sm sm:text-base text-neutral-400">
                Cada etapa atualiza seu painel individual com notificações reais sobre o andamento da solicitação.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenClientPortal}
              className="min-h-[46px] inline-flex items-center justify-center rounded-lg border border-[#292929] bg-[#171717] px-5 py-2.5 text-sm font-semibold text-white hover:border-[#FFD400] hover:text-[#FFD400] transition-colors cursor-pointer shrink-0 text-center"
            >
              Acompanhar solicitação existente
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                title: 'Solicitação e cadastro',
                desc: 'Escolha do valor, prazo e envio dos dados pessoais.',
              },
              {
                title: 'Documentação',
                desc: 'Envio seguro de foto do documento com foto (RG frente e verso).',
              },
              {
                title: 'Análise cadastral',
                desc: 'Conferência rápida dos dados e liberação das condições reais.',
              },
              {
                title: 'Contrato e assinatura',
                desc: 'Leitura integral do contrato, download em PDF e formalização.',
              },
              {
                title: 'Conta e saque Pix',
                desc: 'Indicação de conta e chave Pix de mesma titularidade para recebimento.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-[#292929] bg-[#171717] p-5 space-y-2 flex flex-col justify-start h-full min-w-0"
              >
                <h3 className="text-base font-bold text-[#FFD400] break-words">{item.title}</h3>
                <p className="text-sm text-neutral-300 leading-relaxed break-words">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Perguntas Frequentes */}
      <section id="perguntas-frequentes" className="border-b border-[#292929] bg-[#080808] py-16 lg:py-20 scroll-mt-20">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Perguntas frequentes
            </h2>
            <p className="mt-2 text-sm sm:text-base text-neutral-400">
              Esclarecimentos objetivos sobre análise, taxas, formalização contratual e proteção de dados.
            </p>
          </div>

          <div className="divide-y divide-[#292929] rounded-2xl border border-[#292929] bg-[#171717]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-white hover:text-[#FFD400] transition-colors cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-[#FFD400] transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 text-sm sm:text-base text-neutral-300 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Atendimento */}
      <section id="atendimento" className="bg-[#080808] py-16 lg:py-20 scroll-mt-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[#292929] bg-[#171717] p-5 sm:p-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6 space-y-4">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Atendimento CREDVANCE
              </h2>
              <p className="text-base text-neutral-300 leading-relaxed">
                {settings.support.autoReplyMessage}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onStartApplication()}
                  className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-6 py-3.5 text-base font-extrabold text-[#080808] hover:bg-[#e6bf00] transition-colors cursor-pointer"
                >
                  Iniciar nova solicitação
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm sm:text-base min-w-0">
              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-[#FFD400] font-semibold">
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>WhatsApp de atendimento</span>
                </div>
                {(() => {
                  const digits = (settings.support.supportWhatsapp || settings.institutional.whatsapp || '').replace(/\D/g, '');
                  const waHref = digits.length >= 10
                    ? `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}`
                    : null;
                  return waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-white font-mono-num hover:text-[#FFD400] transition-colors break-words"
                    >
                      {settings.support.supportWhatsapp}
                    </a>
                  ) : (
                    <p className="text-white font-mono-num break-words">{settings.support.supportWhatsapp}</p>
                  );
                })()}
              </div>

              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-[#FFD400] font-semibold">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>E-mail institucional</span>
                </div>
                <a
                  href={`mailto:${settings.institutional.email}`}
                  className="inline-block text-white break-all hover:text-[#FFD400] transition-colors text-sm"
                >
                  {settings.institutional.email}
                </a>
              </div>

              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-[#FFD400] font-semibold">
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Horário comercial</span>
                </div>
                <p className="text-neutral-300 text-sm leading-relaxed break-words">{settings.support.businessHours}</p>
              </div>

              <div className="rounded-xl border border-[#292929] bg-[#080808] p-4 space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-[#FFD400] font-semibold">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Endereço</span>
                </div>
                <p className="text-neutral-300 text-sm leading-relaxed break-words">{settings.institutional.address}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};
