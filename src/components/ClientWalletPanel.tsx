import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Copy, Gift, RefreshCw, Wallet } from 'lucide-react';
import { formatCurrencyBRL } from '../shared/validation';

type WalletData = {
  availableBalance: number; totalLoanCredits: number; totalReferralRewards: number;
  referralCount: number; referralGoal: number; referralReward: number;
  referralCode: string; referralLink: string;
  transactions: Array<{ id: string; type: string; amount: number; description: string; status: string; createdAt: string }>;
  withdrawals: Array<{ id: string; amount: number; pixKey: string; pixKeyType: string; status: string; createdAt: string }>;
};

export const ClientWalletPanel: React.FC<{ applicationId: string; token: string }> = ({ applicationId, token }) => {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [pixKeyType, setPixKeyType] = useState('CPF');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await fetch(`/api/client/applications/${applicationId}/wallet`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Não foi possível carregar sua carteira.');
      setWallet(data.wallet);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erro ao carregar carteira.'); }
    finally { setLoading(false); }
  }, [applicationId, token]);

  useEffect(() => { void load(); }, [load]);

  const requestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setMessage(''); setSubmitting(true);
    try {
      const res = await fetch(`/api/client/applications/${applicationId}/wallet/withdrawals`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amount: Number(amount.trim().replace(/\./g, '').replace(',', '.')), pixKey, pixKeyType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Não foi possível solicitar o saque.');
      setMessage('Solicitação de saque registrada. Acompanhe o status no histórico.');
      setAmount(''); setPixKey(''); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Erro ao solicitar saque.'); }
    finally { setSubmitting(false); }
  };

  const copyReferral = async () => {
    if (!wallet?.referralLink) return;
    try { await navigator.clipboard.writeText(wallet.referralLink); setMessage('Link de indicação copiado!'); }
    catch { setMessage(wallet.referralLink); }
  };

  return (
    <section className="rounded-2xl border border-[#343434] bg-gradient-to-br from-[#191919] to-[#101010] p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-[#FFD400]/15 p-3 text-[#FFD400]"><Wallet className="h-6 w-6" /></span><div><p className="text-xs uppercase tracking-wider text-neutral-400">Área financeira</p><h2 className="text-xl font-bold">Minha carteira</h2></div></div>
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-[#383838] px-3 py-2 text-sm text-neutral-200 hover:border-[#FFD400]" type="button"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Atualizar</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{error}</p>}
      {message && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">{message}</p>}
      {loading && !wallet ? <p className="text-sm text-neutral-400">Carregando carteira segura...</p> : wallet && <>
        <div className="rounded-xl border border-[#3d3d3d] bg-[#090909] p-4 sm:p-5">
          <p className="text-sm text-neutral-400">Saldo disponível para saque</p>
          <p className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight text-[#FFD400]">{formatCurrencyBRL(wallet.availableBalance)}</p>
          <p className="mt-2 text-[11px] text-neutral-500">Os empréstimos já transferidos via Pix aparecem como histórico e não são somados novamente ao saldo sacável.</p><div className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><p className="text-neutral-500">Empréstimos já transferidos</p><strong>{formatCurrencyBRL(wallet.totalLoanCredits)}</strong></div><div><p className="text-neutral-500">Recompensas</p><strong>{formatCurrencyBRL(wallet.totalReferralRewards)}</strong></div></div>
        </div>
        <div className="rounded-xl border border-[#343434] bg-[#111] p-4 space-y-3">
          <div className="flex items-center gap-2 text-[#FFD400]"><Gift className="h-5 w-5" /><h3 className="font-bold text-white">Indique e Ganhe</h3></div>
          <p className="text-sm text-neutral-300">Complete 20 indicações válidas e receba R$ 200,00 na carteira.</p>
          <div className="flex items-center justify-between text-sm"><strong>{Math.min(wallet.referralCount, 20)} de 20 indicações</strong><strong className="text-[#FFD400]">{Math.round(Math.min(wallet.referralCount, 20) / 20 * 100)}%</strong></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[#303030]"><div className="h-full rounded-full bg-[#FFD400] transition-all" style={{ width: `${Math.min(wallet.referralCount, 20) / 20 * 100}%` }} /></div>
          <div className="flex flex-col sm:flex-row gap-2"><input readOnly value={wallet.referralLink} className="min-w-0 flex-1 rounded-lg border border-[#343434] bg-[#080808] px-3 py-2 text-xs text-neutral-300" /><button type="button" onClick={() => void copyReferral()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-4 py-2 text-sm font-bold text-black"><Copy className="h-4 w-4" />Copiar convite</button></div>
          <p className="text-xs text-neutral-500">A indicação é registrada uma única vez quando o convidado retorna à página de confirmação do processo.</p>
        </div>
        <form onSubmit={requestWithdrawal} className="rounded-xl border border-[#343434] bg-[#111] p-4 space-y-3">
          <div className="flex items-center gap-2"><ArrowDownToLine className="h-5 w-5 text-[#FFD400]" /><h3 className="font-bold">Solicitar saque Pix</h3></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-neutral-400">Valor (mínimo R$ 10)<input required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className="mt-1 w-full rounded-lg border border-[#343434] bg-[#080808] px-3 py-3 text-base text-white" /></label><label className="text-xs text-neutral-400">Tipo de chave<select value={pixKeyType} onChange={e => setPixKeyType(e.target.value)} className="mt-1 w-full rounded-lg border border-[#343434] bg-[#080808] px-3 py-3 text-base text-white"><option>CPF</option><option>CNPJ</option><option>EMAIL</option><option>TELEFONE</option><option>ALEATORIA</option></select></label></div>
          <label className="block text-xs text-neutral-400">Chave Pix<input required value={pixKey} onChange={e => setPixKey(e.target.value)} placeholder="Informe sua chave Pix" className="mt-1 w-full rounded-lg border border-[#343434] bg-[#080808] px-3 py-3 text-base text-white" /></label>
          <button disabled={submitting || !wallet.availableBalance} className="w-full rounded-lg bg-[#FFD400] px-4 py-3 font-extrabold text-black disabled:cursor-not-allowed disabled:opacity-50">{submitting ? 'Enviando solicitação...' : 'Solicitar saque'}</button>
          <p className="text-xs text-neutral-500">O valor solicitado fica reservado até a análise administrativa. Saques rejeitados retornam ao saldo disponível.</p>
        </form>
        <div className="space-y-2"><h3 className="font-bold">Movimentações recentes</h3>{wallet.transactions.length === 0 ? <p className="text-sm text-neutral-500">Nenhuma movimentação registrada.</p> : wallet.transactions.map(t => <div key={t.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#303030] bg-[#0b0b0b] p-3"><div className="min-w-0"><p className="text-sm font-medium">{t.description}</p><p className="text-xs text-neutral-500">{new Date(t.createdAt).toLocaleString('pt-BR')} · {t.status}</p></div><strong className={t.amount >= 0 ? 'text-emerald-300' : 'text-neutral-200'}>{t.amount > 0 ? '+' : ''}{formatCurrencyBRL(t.amount)}</strong></div>)}</div>
        <div className="space-y-2"><h3 className="font-bold">Solicitações de saque</h3>{wallet.withdrawals.length === 0 ? <p className="text-sm text-neutral-500">Nenhum saque solicitado.</p> : wallet.withdrawals.map(w => <div key={w.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#303030] bg-[#0b0b0b] p-3"><div><p className="text-sm">{formatCurrencyBRL(w.amount)} · Pix {w.pixKeyType}</p><p className="text-xs text-neutral-500">{new Date(w.createdAt).toLocaleString('pt-BR')}</p></div><span className="rounded-full bg-[#242424] px-3 py-1 text-xs">{w.status === 'PENDING' ? 'Em análise' : w.status === 'PAID' ? 'Pago' : 'Rejeitado'}</span></div>)}</div>
      </>}
    </section>
  );
};
