import { ArrowLeft } from 'lucide-react';
import React from 'react';
import { PlatformSettings } from '../shared/types';
import { AppRoute } from './Header';

interface LegalPagesProps {
  page: 'about' | 'privacy' | 'terms';
  settings: PlatformSettings;
  onNavigate: (route: AppRoute) => void;
}

export const LegalPages: React.FC<LegalPagesProps> = ({ page, settings, onNavigate }) => {
  const { institutional } = settings;

  return (
    <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-8">
      <button
        type="button"
        onClick={() => onNavigate('home')}
        className="inline-flex items-center gap-2 text-sm font-medium text-neutral-300 hover:text-[#FFD400] transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Voltar para o início
      </button>

      {page === 'about' && (
        <article className="rounded-2xl border border-[#292929] bg-[#171717] p-6 sm:p-10 space-y-5">
          <h1 className="font-display text-3xl font-bold text-white">Sobre a {institutional.brandName}</h1>
          <p className="text-neutral-300 leading-relaxed">
            A {institutional.brandName} atua com foco em transparência na simulação, análise criteriosa e formalização responsável de operações de crédito pessoal.
          </p>
          <p className="text-neutral-300 leading-relaxed">
            Todas as propostas submetidas em nossa plataforma passam por conferência cadastral e documental manual antes de qualquer aprovação contratual, exibindo de forma clara juros, encargos e Custo Efetivo Total (CET).
          </p>
          <div className="border-t border-[#292929] pt-5 text-sm text-neutral-400 space-y-1.5">
            <p><strong className="text-white">Razão Social:</strong> {institutional.legalName || institutional.brandName}</p>
            <p><strong className="text-white">Nome Fantasia:</strong> {institutional.brandName}</p>
            <p><strong className="text-white">CNPJ:</strong> {institutional.cnpj}{institutional.registrationStatus ? ` (${institutional.registrationStatus})` : ''}</p>
            {institutional.cnae && (
              <p><strong className="text-white">CNAE Principal:</strong> {institutional.cnae}</p>
            )}
            <p><strong className="text-white">Endereço:</strong> {institutional.address}</p>
            <p><strong className="text-white">Contato:</strong> {institutional.email} · WhatsApp {institutional.whatsapp}</p>
          </div>
        </article>
      )}

      {page === 'privacy' && (
        <article className="rounded-2xl border border-[#292929] bg-[#171717] p-6 sm:p-10 space-y-5">
          <h1 className="font-display text-3xl font-bold text-white">Política de Privacidade e LGPD</h1>
          <p className="text-neutral-300 leading-relaxed">
            Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), a {institutional.brandName} coleta exclusivamente os dados pessoais e documentos indispensáveis para análise cadastral, prevenção à fraude e eventual formalização de contrato de crédito.
          </p>
          <h2 className="text-lg font-bold text-white pt-2">1. Dados tratados e finalidade</h2>
          <p className="text-neutral-300 text-sm leading-relaxed">
            Nome completo, CPF, data de nascimento, contatos, endereço, ocupação, renda mensal, documentos de identificação e dados bancários de mesma titularidade são utilizados estritamente para análise da solicitação e cumprimento de obrigações regulatórias.
          </p>
          <h2 className="text-lg font-bold text-white pt-2">2. Segurança e armazenamento</h2>
          <p className="text-neutral-300 text-sm leading-relaxed">
            Documentos pessoais, CPF, credenciais e informações bancárias não são gravados no armazenamento local do navegador (LocalStorage). O acesso administrativo é autenticado e todas as movimentações relevantes geram registro de auditoria.
          </p>
          <h2 className="text-lg font-bold text-white pt-2">3. Direitos do titular</h2>
          <p className="text-neutral-300 text-sm leading-relaxed">
            O titular pode solicitar confirmação de tratamento, atualização ou esclarecimentos pelo e-mail {institutional.email}.
          </p>
        </article>
      )}

      {page === 'terms' && (
        <article className="rounded-2xl border border-[#292929] bg-[#171717] p-6 sm:p-10 space-y-5">
          <h1 className="font-display text-3xl font-bold text-white">Termos de Uso da Plataforma</h1>
          <p className="text-neutral-300 leading-relaxed">
            O uso do simulador e do fluxo de solicitação da {institutional.brandName} está sujeito às condições transparentes descritas abaixo:
          </p>
          <ul className="list-disc pl-5 space-y-2.5 text-sm text-neutral-300 leading-relaxed">
            <li>Os valores exibidos refletem as condições financeiras vigentes configuradas na plataforma {institutional.brandName}.</li>
            <li>O envio de documentos e a validação cadastral são etapas obrigatórias antes da formalização contratual.</li>
            <li>Quando aplicável, eventual taxa de adesão configurada é informada com transparência e 100% reembolsada junto ao depósito do empréstimo via Pix.</li>
            <li>O pagamento do saque aprovado é processado em até 24 horas para conta bancária ou chave Pix de mesma titularidade do contratante.</li>
          </ul>
        </article>
      )}
    </main>
  );
};
