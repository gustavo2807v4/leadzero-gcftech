import { Bot, LockKeyhole } from 'lucide-react';
import { useState, type FormEvent } from 'react';

export function Login({ onLogin }: { onLogin: (password: string) => Promise<string | null> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    const err = await onLogin(password);
    setBusy(false);
    if (err) {
      setError(err);
      setPassword('');
    }
  }

  return (
    <main className="flex min-h-full items-center justify-center bg-bg px-5 py-10">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-primary text-on-primary">
            <Bot size={21} aria-hidden />
          </span>
          <div className="leading-tight">
            <div className="text-[18px] font-bold tracking-tight">LeadZero</div>
            <div className="text-[12px] text-ink-3">by GCF Tech</div>
          </div>
        </div>
        <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-6">
          <h1 className="text-[18px] font-bold tracking-tight">Entrar no painel</h1>
          <p className="mt-1 text-[13px] text-ink-3">Conversas e reuniões reais do seu atendimento.</p>
          <label className="mt-5 block text-[13px] font-medium text-ink-2" htmlFor="password">
            Senha
          </label>
          <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-line bg-bg px-3 py-2.5 focus-within:border-primary">
            <LockKeyhole size={16} className="text-ink-3" aria-hidden />
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-transparent text-[14px] outline-none"
              aria-invalid={!!error}
              aria-describedby={error ? 'login-error' : undefined}
            />
          </div>
          {error && (
            <p id="login-error" role="alert" className="mt-2 text-[12.5px] text-bad">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy || !password}
            className="mt-5 w-full cursor-pointer rounded-xl bg-primary px-4 py-2.5 text-[14px] font-semibold text-on-primary transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <p className="mt-4 text-center text-[12.5px] text-ink-3">
          Quer só conhecer? <a href="/demo" className="font-semibold text-primary hover:underline">Veja a demonstração</a>
        </p>
      </div>
    </main>
  );
}
