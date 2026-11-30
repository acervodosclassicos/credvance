import { AlertTriangle, RotateCcw } from 'lucide-react';
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || '');
    return {
      hasError: true,
      message: raw.includes('permission') || raw.includes('PERMISSION_DENIED')
        ? 'Permissão negada ao acessar as configurações no Firebase. Verifique se você entrou com a conta administrativa autorizada.'
        : 'Ocorreu uma instabilidade ao carregar os dados. Recarregue a página para continuar.',
    };
  }

  override componentDidCatch(error: unknown) {
    console.error('CredVance ErrorBoundary:', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-[#080808] text-white flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#171717] p-6 sm:p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-[#FFD400]/15 text-[#FFD400] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-white mb-2">Algo precisa de atenção</h1>
            <p className="text-sm text-neutral-300 leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFD400] hover:bg-[#e6bf00] text-[#080808] font-bold px-5 py-3 text-sm transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recarregar página
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
