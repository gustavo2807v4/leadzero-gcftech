import { Bot, CalendarDays, LayoutDashboard, LogOut, MessagesSquare, Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildDemo } from './data/demo';
import { hasSession, loadData, login, logout, setHuman, Unauthorized } from './data/live';
import type { Dataset } from './data/types';
import { Agenda } from './pages/Agenda';
import { Conversations } from './pages/Conversations';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';

const REFRESH_MS = 60_000;
const isDemo = () => location.pathname.replace(/\/+$/, '') === '/demo';

type Route = { page: 'overview' | 'conversas' | 'agenda'; id?: string };

function readRoute(): Route {
  const [, page, id] = location.hash.replace(/^#/, '').split('/');
  if (page === 'conversas') return { page: 'conversas', id };
  if (page === 'agenda') return { page: 'agenda', id };
  return { page: 'overview' };
}

function useRoute(): Route {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

function useTheme(): [boolean, () => void] {
  const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const [dark, setDark] = useState(() => {
    const t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : systemDark();
  });
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('lz-theme', next ? 'dark' : 'light');
    } catch {
      /* sem armazenamento: o tema vale só nesta aba */
    }
  };
  return [dark, toggle];
}

const NAV = [
  { page: 'overview', href: '#/', label: 'Visão geral', icon: LayoutDashboard },
  { page: 'conversas', href: '#/conversas', label: 'Conversas', icon: MessagesSquare },
  { page: 'agenda', href: '#/agenda', label: 'Agenda', icon: CalendarDays },
] as const;

export function App() {
  return isDemo() ? <DemoApp /> : <LiveApp />;
}

function DemoApp() {
  const data = useMemo(buildDemo, []);
  return <Shell data={data} demo />;
}

/** Dados reais: pede login, carrega e atualiza a cada minuto. */
function LiveApp() {
  const [state, setState] = useState<'checking' | 'login' | 'ready' | 'error'>('checking');
  const [data, setData] = useState<Dataset | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await loadData());
      setState('ready');
    } catch (err) {
      setState(err instanceof Unauthorized ? 'login' : (s) => (s === 'ready' ? s : 'error'));
    }
  }, []);

  useEffect(() => {
    hasSession()
      .then((ok) => (ok ? refresh() : setState('login')))
      .catch(() => setState('error'));
  }, [refresh]);

  useEffect(() => {
    if (state !== 'ready') return;
    const timer = setInterval(() => document.visibilityState === 'visible' && void refresh(), REFRESH_MS);
    const onFocus = () => void refresh();
    addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', onFocus);
    };
  }, [state, refresh]);

  if (state === 'login') {
    return (
      <Login
        onLogin={async (password) => {
          const err = await login(password);
          if (!err) await refresh();
          return err;
        }}
      />
    );
  }
  if (state === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-[14px] text-ink-2">Não foi possível carregar o painel.</p>
        <button onClick={() => location.reload()} className="cursor-pointer rounded-xl bg-primary px-4 py-2 text-[13.5px] font-semibold text-on-primary">
          Tentar de novo
        </button>
      </div>
    );
  }
  if (!data) return <div className="flex h-full items-center justify-center text-[13.5px] text-ink-3">Carregando…</div>;
  return (
    <Shell
      data={data}
      demo={false}
      onHuman={setHuman}
      onLogout={async () => {
        await logout();
        setData(null);
        setState('login');
      }}
    />
  );
}

function Shell({
  data,
  demo,
  onHuman,
  onLogout,
}: {
  data: Dataset;
  demo: boolean;
  onHuman?: (conversationId: string, human: boolean) => Promise<void>;
  onLogout?: () => void;
}) {
  const route = useRoute();
  const [dark, toggleTheme] = useTheme();
  const unread = data.conversations.reduce((n, c) => n + c.unread, 0);

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <aside className="flex shrink-0 flex-col border-line bg-surface lg:w-[240px] lg:border-r max-lg:border-b">
        <div className="flex items-center gap-2.5 px-5 py-4 lg:py-5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-primary text-on-primary">
            <Bot size={19} aria-hidden />
          </span>
          <div className="leading-tight">
            <div className="text-[16px] font-bold tracking-tight">LeadZero</div>
            <div className="text-[11.5px] text-ink-3">by GCF Tech</div>
          </div>
          <button
            onClick={toggleTheme}
            className="ml-auto inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-surface-2 lg:hidden"
            aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          {onLogout && (
            <button
              onClick={onLogout}
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-surface-2 lg:hidden"
              aria-label="Sair"
            >
              <LogOut size={17} />
            </button>
          )}
        </div>

        <nav className="flex gap-1 px-3 pb-3 lg:flex-col lg:pb-0" aria-label="Principal">
          {NAV.map(({ page, href, label, icon: Icon }) => {
            const active = route.page === page;
            return (
              <a
                key={page}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                  active ? 'bg-primary-soft text-primary' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                }`}
              >
                <Icon size={18} aria-hidden />
                {label}
                {page === 'conversas' && unread > 0 && (
                  <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-bold text-on-primary">{unread}</span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="mt-auto hidden p-3 lg:block">
          <div className="rounded-xl border border-line bg-surface-2 p-3.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-good" />
              </span>
              Agente ativo
            </div>
            <p className="mt-1 text-[12px] leading-snug text-ink-3">Respondendo no WhatsApp 24 horas, com Gemini</p>
          </div>
          <button
            onClick={toggleTheme}
            className="mt-2 flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:bg-surface-2"
          >
            {dark ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
            {dark ? 'Tema claro' : 'Tema escuro'}
          </button>
          {onLogout && (
            <button
              onClick={onLogout}
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:bg-surface-2"
            >
              <LogOut size={17} aria-hidden /> Sair
            </button>
          )}
        </div>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {route.page === 'overview' && <Overview data={data} demo={demo} />}
        {route.page === 'conversas' && <Conversations data={data} selectedId={route.id} onHuman={onHuman} />}
        {route.page === 'agenda' && <Agenda data={data} selectedId={route.id} demo={demo} />}
      </main>
    </div>
  );
}

