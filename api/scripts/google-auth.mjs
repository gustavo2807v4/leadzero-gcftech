// Gera o acesso do LeadZero ao Google Agenda (uma vez só), no PC do Gustavo.
// Uso: node scripts/google-auth.mjs <cliente-oauth.json> [arquivo-de-saida]
// Abre o navegador, você entra na conta Google da agenda e autoriza. As três variáveis
// GOOGLE_* vão para o arquivo de saída; nada secreto aparece na tela.
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Fora do repositório por padrão, para o token nunca ir parar num commit.
const [clientFile, outFile = join(homedir(), '.google', 'leadzero-google.env')] = process.argv.slice(2);
if (!clientFile) {
  console.error('Uso: node scripts/google-auth.mjs <cliente-oauth.json> [arquivo-de-saida]');
  process.exit(1);
}
const json = JSON.parse(readFileSync(clientFile, 'utf8'));
const client = json.installed ?? json.web;
if (!client?.client_id || !client?.client_secret) {
  console.error('Esse arquivo não parece um cliente OAuth do Google (tipo "App para computador").');
  process.exit(1);
}

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(16).toString('hex');

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/') return res.writeHead(404).end();
  const done = (status, text) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(`<p style="font:16px sans-serif">${text}</p>`);
    server.close();
  };
  if (url.searchParams.get('state') !== state) return done(400, 'Pedido inválido. Rode o script de novo.');
  const code = url.searchParams.get('code');
  if (!code) return done(400, `Autorização não concedida (${url.searchParams.get('error') ?? 'sem código'}).`);

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: client.client_id,
      client_secret: client.client_secret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  });
  const token = await tokenRes.json().catch(() => ({}));
  if (!token.refresh_token) {
    console.error(`Falhou: o Google não devolveu o token (${token.error ?? tokenRes.status}).`);
    return done(500, 'Falhou. Veja o terminal.');
  }

  // Confere se dá para ler a agenda principal antes de salvar.
  const check = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1&timeMin=${encodeURIComponent(new Date().toISOString())}`,
    { headers: { authorization: `Bearer ${token.access_token}` } },
  );
  if (!check.ok) {
    console.error(`Token gerado, mas a agenda respondeu HTTP ${check.status}. A Google Calendar API está ativada no projeto?`);
    return done(500, 'A agenda não respondeu. Veja o terminal.');
  }

  const path = resolve(outFile);
  writeFileSync(
    path,
    `GOOGLE_CLIENT_ID=${client.client_id}\nGOOGLE_CLIENT_SECRET=${client.client_secret}\nGOOGLE_REFRESH_TOKEN=${token.refresh_token}\n`,
    { mode: 0o600 },
  );
  console.log(`Pronto. Acesso salvo em ${path} (não compartilhe esse arquivo).`);
  done(200, 'Pronto! Pode fechar esta aba e voltar ao terminal.');
});

let redirectUri = '';
server.listen(0, '127.0.0.1', () => {
  redirectUri = `http://127.0.0.1:${server.address().port}`;
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })}`;
  console.log('Abrindo o navegador. Se não abrir, copie este endereço:\n');
  console.log(url, '\n');
  if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', url]);
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
});
