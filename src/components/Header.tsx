import { Menu, X } from 'lucide-react';
import React, { useState } from 'react';
import { BrandLogo } from './BrandLogo';

export type AppRoute =
  | 'home'
  | 'apply'
  | 'exclusive'
  | 'client'
  | 'admin'
  | 'about'
  | 'privacy'
  | 'terms';

interface HeaderProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute, sectionId?: string) => void;
}

export const Header: React.FC<HeaderProps> = ({ currentRoute, onNavigate }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLinkClick = (route: AppRoute, sectionId?: string) => {
    setMobileMenuOpen(false);
    onNavigate(route, sectionId);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#292929] bg-[#080808]/[0.98]">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 xl:gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#inicio"
          onClick={(e) => {
            e.preventDefault();
            handleLinkClick('home', 'inicio');
          }}
          className="whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FFD400] rounded-sm"
          aria-label="CREDVANCE Página Inicial"
        >
          <BrandLogo variant="dark" size="md" />
        </a>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-6 text-sm xl:text-[15px] font-medium text-neutral-300 min-w-0" aria-label="Navegação principal">
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('home', 'inicio');
            }}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#FFD400] ${
              currentRoute === 'home' ? 'text-white' : ''
            }`}
          >
            Início
          </a>
          <a
            href="#simulador"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('home', 'simulador');
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#FFD400]"
          >
            Simular empréstimo
          </a>
          <a
            href="#como-funciona"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('home', 'como-funciona');
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#FFD400]"
          >
            Como funciona
          </a>
          <a
            href="#perguntas-frequentes"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('home', 'perguntas-frequentes');
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#FFD400]"
          >
            Perguntas frequentes
          </a>
          <a
            href="#atendimento"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('home', 'atendimento');
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#FFD400]"
          >
            Contato
          </a>
        </nav>

        {/* Zone 3: 1 Primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleLinkClick('client')}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#FFD400] px-4 py-2.5 text-sm font-bold text-[#080808] transition-colors hover:bg-[#e6bf00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] whitespace-nowrap shrink-0 min-h-[44px] cursor-pointer"
          >
            Acessar minha solicitação
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex lg:hidden items-center justify-center rounded-lg border border-[#292929] bg-[#171717] p-2.5 text-white hover:border-[#FFD400] min-h-[44px] min-w-[44px] cursor-pointer"
            aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[#292929] bg-[#080808] px-4 py-4">
          <nav className="flex flex-col gap-2" aria-label="Menu móvel">
            <button
              type="button"
              onClick={() => handleLinkClick('home', 'inicio')}
              className="w-full text-left rounded-lg px-3.5 py-3 text-base font-medium text-neutral-200 hover:bg-[#171717] hover:text-[#FFD400]"
            >
              Início
            </button>
            <button
              type="button"
              onClick={() => handleLinkClick('home', 'simulador')}
              className="w-full text-left rounded-lg px-3.5 py-3 text-base font-medium text-neutral-200 hover:bg-[#171717] hover:text-[#FFD400]"
            >
              Simular empréstimo
            </button>
            <button
              type="button"
              onClick={() => handleLinkClick('home', 'como-funciona')}
              className="w-full text-left rounded-lg px-3.5 py-3 text-base font-medium text-neutral-200 hover:bg-[#171717] hover:text-[#FFD400]"
            >
              Como funciona
            </button>
            <button
              type="button"
              onClick={() => handleLinkClick('home', 'perguntas-frequentes')}
              className="w-full text-left rounded-lg px-3.5 py-3 text-base font-medium text-neutral-200 hover:bg-[#171717] hover:text-[#FFD400]"
            >
              Perguntas frequentes
            </button>
            <button
              type="button"
              onClick={() => handleLinkClick('home', 'atendimento')}
              className="w-full text-left rounded-lg px-3.5 py-3 text-base font-medium text-neutral-200 hover:bg-[#171717] hover:text-[#FFD400]"
            >
              Contato
            </button>
            <button
              type="button"
              onClick={() => handleLinkClick('client')}
              className="mt-2 w-full rounded-lg bg-[#FFD400] px-4 py-3.5 text-center text-base font-extrabold text-[#080808] hover:bg-[#e6bf00]"
            >
              Acessar minha solicitação
            </button>
          </nav>
        </div>
      )}
    </header>
  );
};
