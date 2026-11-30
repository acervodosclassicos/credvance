import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Footer } from './components/Footer';
import { AppRoute, Header } from './components/Header';
import { LandingPage } from './components/LandingPage';
import { DEFAULT_PLATFORM_SETTINGS } from './shared/defaults';
import {
  LoanApplication,
  LoanSimulationInput,
  PlatformSettings,
} from './shared/types';
import { scrollToElementBelowHeader, scrollToTopImmediate } from './utils/scroll';

const ApplicationFlow = lazy(() =>
  import('./components/ApplicationFlow').then((m) => ({ default: m.ApplicationFlow })),
);
const ExclusiveContractFlow = lazy(() =>
  import('./components/ExclusiveContractFlow').then((m) => ({ default: m.ExclusiveContractFlow })),
);
const ClientPortal = lazy(() =>
  import('./components/ClientPortal').then((m) => ({ default: m.ClientPortal })),
);
const LegalPages = lazy(() =>
  import('./components/LegalPages').then((m) => ({ default: m.LegalPages })),
);
const AdminPortal = lazy(() =>
  import('./components/admin/AdminPortal').then((m) => ({ default: m.AdminPortal })),
);

function RouteLoadingFallback() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-14 text-center">
      <div className="rounded-2xl border border-[#292929] bg-[#171717] p-8 text-sm text-neutral-300">
        Carregando...
      </div>
    </main>
  );
}

function isPaymentReturnUrl(pathname: string, search: string): boolean {
  if (pathname.startsWith('/pagamento-confirmado')) return true;
  try {
    const params = new URLSearchParams(search);
    const status = (params.get('pagamento') || params.get('status') || '').toLowerCase();
    return status === 'aprovado' || status === 'approved' || status === 'paid' || status === 'success';
  } catch {
    return false;
  }
}

function routeFromPathname(pathname: string, search = ''): AppRoute {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/cliente')) return 'client';
  if (pathname.startsWith('/contratar') || isPaymentReturnUrl(pathname, search)) return 'exclusive';
  if (pathname.startsWith('/solicitar')) return 'apply';
  if (pathname.startsWith('/sobre')) return 'about';
  if (pathname.startsWith('/privacidade')) return 'privacy';
  if (pathname.startsWith('/termos')) return 'terms';
  return 'home';
}

function referralCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('indicacao')?.trim();
    return raw ? raw.toUpperCase() : null;
  } catch { return null; }
}

function inviteCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('convite')?.trim();
    return raw ? raw.toUpperCase() : null;
  } catch {
    return null;
  }
}

function pathnameFromRoute(route: AppRoute, inviteCode?: string | null, referralCode?: string | null): string {
  switch (route) {
    case 'admin':
      return '/admin';
    case 'client':
      return '/cliente';
    case 'exclusive':
      return `/contratar${inviteCode ? `?convite=${encodeURIComponent(inviteCode)}` : ''}${referralCode ? `${inviteCode ? '&' : '?'}indicacao=${encodeURIComponent(referralCode)}` : ''}`;
    case 'apply':
      return '/solicitar';
    case 'about':
      return '/sobre';
    case 'privacy':
      return '/privacidade';
    case 'terms':
      return '/termos';
    default:
      return '/';
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    routeFromPathname(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      typeof window !== 'undefined' ? window.location.search : '',
    ),
  );
  const [inviteCode, setInviteCode] = useState<string | null>(() =>
    typeof window !== 'undefined' ? inviteCodeFromSearch(window.location.search) : null,
  );
  const [referralCode, setReferralCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const fromUrl = referralCodeFromSearch(window.location.search);
    if (fromUrl) return fromUrl;
    try { return localStorage.getItem('cv_referral_code'); } catch { return null; }
  });
  const [paymentReturn, setPaymentReturn] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isPaymentReturnUrl(window.location.pathname, window.location.search)
      : false,
  );
  useEffect(() => {
    if (!referralCode) return;
    try { sessionStorage.setItem('cv_referral_code', referralCode); localStorage.setItem('cv_referral_code', referralCode); } catch { /* storage unavailable */ }
  }, [referralCode]);

  useEffect(() => {
    if (route === 'exclusive' || paymentReturn) return;
    try { sessionStorage.removeItem('cv_referral_code'); localStorage.removeItem('cv_referral_code'); } catch { /* storage unavailable */ }
    setReferralCode(null);
  }, [route, paymentReturn]);

  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [selectedSimInput, setSelectedSimInput] = useState<LoanSimulationInput>({
    amount: 300,
    installments: 8,
    amortizationModel: DEFAULT_PLATFORM_SETTINGS.financial.amortizationModel,
    preferredDueDay: 10,
  });

  // Client session held strictly in React memory (never localStorage)
  const [clientApplication, setClientApplication] = useState<LoanApplication | null>(null);
  const [clientToken, setClientToken] = useState<string | null>(null);
  const supabaseSettingsRef = useRef<PlatformSettings | null>(null);
  const serverSettingsRef = useRef<PlatformSettings | null>(null);

  const applyMergedPublicSettings = useCallback(() => {
    const remoteSettings = supabaseSettingsRef.current;
    const srv = serverSettingsRef.current;
    if (remoteSettings && srv) {
      const remoteLink = (remoteSettings.financial.serviceFeePaymentLink || '').trim();
      const srvLink = (srv.financial.serviceFeePaymentLink || '').trim();
      const remoteTs = Date.parse(remoteSettings.updatedAt || '') || 0;
      const srvTs = Date.parse(srv.updatedAt || '') || 0;
      if (srvLink && !remoteLink) {
        setSettings(srv);
      } else if (srvLink && remoteLink && srvTs > remoteTs + 2000) {
        setSettings(srv);
      } else if (!srvLink && !remoteLink && srvTs > remoteTs + 2000) {
        setSettings(srv);
      } else {
        setSettings(remoteSettings);
      }
    } else if (remoteSettings) {
      setSettings(remoteSettings);
    } else if (srv) {
      setSettings(srv);
    }
  }, []);

  // Load Supabase Realtime listener asynchronously after initial render so landing page stays fast on all devices
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    import('./services/supabaseStore')
      .then(({ subscribePublicSettingsFromSupabase }) => {
        if (!active) return;
        unsub = subscribePublicSettingsFromSupabase((remoteSettings) => {
          supabaseSettingsRef.current = remoteSettings;
          applyMergedPublicSettings();
        });
      })
      .catch(() => {
        // Server /api/public/settings remains primary fallback
      });

    return () => {
      active = false;
      unsub?.();
    };
  }, [applyMergedPublicSettings]);

  useEffect(() => {
    fetch('/api/public/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings) {
          serverSettingsRef.current = data.settings as PlatformSettings;
          applyMergedPublicSettings();
        }
      })
      .catch(() => {
        // Keep defaults / Supabase snapshot if initial fetch fails transiently
      });
  }, [route, applyMergedPublicSettings]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(routeFromPathname(window.location.pathname, window.location.search));
      setInviteCode(inviteCodeFromSearch(window.location.search));
      const referral = referralCodeFromSearch(window.location.search);
      setReferralCode(referral);
      try { if (referral) { sessionStorage.setItem('cv_referral_code', referral); localStorage.setItem('cv_referral_code', referral); } else { sessionStorage.removeItem('cv_referral_code'); localStorage.removeItem('cv_referral_code'); } } catch { /* storage unavailable */ }
      setPaymentReturn(isPaymentReturnUrl(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleNavigate = useCallback((nextRoute: AppRoute, sectionId?: string) => {
    setRoute(nextRoute);
    setPaymentReturn(false);
    const targetPath = pathnameFromRoute(nextRoute, nextRoute === 'exclusive' ? inviteCode : null, nextRoute === 'exclusive' ? referralCode : null);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    if (sectionId) {
      scrollToElementBelowHeader(document.getElementById(sectionId), 'smooth', 12);
    } else {
      scrollToTopImmediate();
    }
  }, [inviteCode, referralCode]);

  const handleSettingsUpdated = useCallback((updated: PlatformSettings) => {
    setSettings(updated);
  }, []);

  const handleExitAdmin = useCallback(() => {
    handleNavigate('home');
  }, [handleNavigate]);

  const handleStartApplication = (simInput?: LoanSimulationInput) => {
    if (simInput) {
      setSelectedSimInput(simInput);
    }
    handleNavigate('exclusive');
  };

  if (route === 'admin') {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <AdminPortal
          onSettingsUpdated={handleSettingsUpdated}
          onExitAdmin={handleExitAdmin}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#080808] text-white">
      <Header currentRoute={route} onNavigate={handleNavigate} />

      <div className="flex-1">
        {route === 'home' && (
          <LandingPage
            settings={settings}
            onStartApplication={(simInput) => handleStartApplication(simInput)}
            onOpenClientPortal={() => handleNavigate('client')}
          />
        )}

        {route !== 'home' && (
          <Suspense fallback={<RouteLoadingFallback />}>
            {route === 'exclusive' && (
              <ExclusiveContractFlow
                settings={settings}
                inviteCode={inviteCode}
                referralCode={referralCode}
                paymentReturn={paymentReturn}
                initialSimInput={selectedSimInput}
                onNavigate={handleNavigate}
                onClearPaymentReturn={() => {
                  setPaymentReturn(false);
                  window.history.replaceState({}, '', '/contratar');
                }}
                onClearInviteCode={() => {
                  setInviteCode(null);
                  window.history.replaceState({}, '', '/contratar');
                }}
                onApplicationReady={(app, token) => {
                  setClientApplication(app);
                  setClientToken(token);
                  handleNavigate('client');
                }}
              />
            )}

            {route === 'apply' && (
              <ApplicationFlow
                settings={settings}
                initialSimInput={selectedSimInput}
                onNavigate={handleNavigate}
                onApplicationCreated={(app, token) => {
                  setClientApplication(app);
                  setClientToken(token);
                  handleNavigate('client');
                }}
              />
            )}

            {route === 'client' && (
              <ClientPortal
                settings={settings}
                activeApplication={clientApplication}
                clientToken={clientToken}
                onSessionChange={(app, token) => {
                  setClientApplication(app);
                  setClientToken(token);
                }}
              />
            )}

            {(route === 'about' || route === 'privacy' || route === 'terms') && (
              <LegalPages page={route} settings={settings} onNavigate={handleNavigate} />
            )}
          </Suspense>
        )}
      </div>

      <Footer settings={settings} onNavigate={handleNavigate} />
    </div>
  );
}
