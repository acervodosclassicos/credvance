import { Building2, Clock, Mail, MapPin, MessageSquare, ShieldCheck } from 'lucide-react';
import React from 'react';
import { PlatformSettings } from '../shared/types';
import { BrandLogo } from './BrandLogo';
import { AppRoute } from './Header';

interface FooterProps {
  settings: PlatformSettings;
  onNavigate: (route: AppRoute, sectionId?: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ settings, onNavigate }) => {
  const { institutional, support } = settings;
  const whatsappDigits = (institutional.whatsapp || support.supportWhatsapp || '').replace(/\D/g, '');
  const whatsappUrl = whatsappDigits.length >= 10
    ? `https://wa.me/${whatsappDigits.startsWith('55') ? whatsappDigits : `55${whatsappDigits}`}`
    : null;

  return (
    <footer className="border-t border-[#292929] bg-[#080808] text-neutral-300">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-4 space-y-4">
            <BrandLogo variant="dark" size="lg" />
            <p className="text-base font-medium text-white">
              Crédito com transparência e responsabilidade.
            </p>
            <p className="text-sm text-neutral-400 leading-relaxed">
              Todas as solicitações passam por conferência cadastral, validação documental e formalização contratual transparente, com depósito via Pix em até 24 horas após o pedido de saque.
            </p>
            {institutional.registrationStatus && (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 max-w-full">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words">
                  CNPJ {institutional.registrationStatus}
                  {institutional.openedAt ? ` · Abertura ${institutional.openedAt}` : ''}
                </span>
              </div>
            )}
          </div>

          <div className="md:col-span-3 space-y-3 min-w-0">
            <h3 className="text-sm font-semibold text-white">Institucional</h3>
            <ul className="space-y-2 text-sm text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about')}
                  className="hover:text-[#FFD400] transition-colors cursor-pointer"
                >
                  Sobre nós
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="hover:text-[#FFD400] transition-colors cursor-pointer"
                >
                  Política de privacidade
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('terms')}
                  className="hover:text-[#FFD400] transition-colors cursor-pointer"
                >
                  Termos de uso
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'perguntas-frequentes')}
                  className="hover:text-[#FFD400] transition-colors cursor-pointer"
                >
                  Perguntas frequentes
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'atendimento')}
                  className="hover:text-[#FFD400] transition-colors cursor-pointer"
                >
                  Contato
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-5 space-y-3 text-sm text-neutral-400 min-w-0">
            <h3 className="text-sm font-semibold text-white">Informações da Instituição</h3>
            <div className="rounded-xl border border-[#292929] bg-[#171717] p-4 space-y-2.5 text-xs sm:text-sm min-w-0">
              <div className="flex items-start gap-2.5 min-w-0">
                <Building2 className="h-4 w-4 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-white font-semibold break-words">
                    {institutional.legalName || institutional.brandName}
                  </p>
                  <p className="text-neutral-400 text-xs break-words">
                    Nome Fantasia: <strong className="text-neutral-200">{institutional.brandName}</strong>
                    {institutional.companySize ? ` · ${institutional.companySize}` : ''}
                  </p>
                </div>
              </div>

              <p className="text-neutral-300 font-mono-num break-words">
                <span className="text-neutral-400">CNPJ:</span> {institutional.cnpj}
              </p>

              {institutional.cnae && (
                <p className="text-xs text-neutral-400 leading-relaxed break-words">
                  <span className="text-neutral-300 font-medium">Atividade principal (CNAE):</span> {institutional.cnae}
                </p>
              )}

              <div className="flex items-start gap-2 text-xs text-neutral-400 pt-1 min-w-0">
                <MapPin className="h-3.5 w-3.5 text-[#FFD400] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="break-words">{institutional.address}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#292929] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="h-3.5 w-3.5 text-[#FFD400] shrink-0" aria-hidden="true" />
                  {whatsappUrl ? (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-white font-semibold hover:text-[#FFD400] transition-colors font-mono-num break-words"
                    >
                      WhatsApp: {institutional.whatsapp}
                    </a>
                  ) : (
                    <span className="text-white font-mono-num break-words">WhatsApp: {institutional.whatsapp}</span>
                  )}
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="h-3.5 w-3.5 text-[#FFD400] shrink-0" aria-hidden="true" />
                  <a
                    href={`mailto:${institutional.email}`}
                    className="text-neutral-300 hover:text-[#FFD400] transition-colors truncate"
                  >
                    {institutional.email}
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-neutral-500 pt-1 min-w-0">
                <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="break-words">{support.businessHours}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-t border-[#292929] pt-6 text-xs text-neutral-500">
          <p>
            © {new Date().getFullYear()} {institutional.brandName} ({institutional.legalName || institutional.brandName} · CNPJ {institutional.cnpj}). Todos os direitos reservados.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="text-neutral-500 hover:text-neutral-300 transition-colors cursor-pointer"
          >
            Acesso administrativo restrito
          </button>
        </div>
      </div>
    </footer>
  );
};
