# LeadZero · Painel

Painel do agente de WhatsApp: visão geral, conversas e agenda.

- **`/`**: dados reais, com login. A API do painel fica dentro do `leadzero_api` (`api/src/panel.ts`), numa porta interna separada do webhook. A senha fica só como hash scrypt no banco e a sessão vai num cookie HttpOnly assinado.
- **`/demo`**: os mesmos componentes com dados fictícios (`src/data/demo.ts`), abertos para quem quiser conhecer.

```bash
npm install
npm run dev      # http://localhost:5199 (/demo funciona sem API; / usa LZ_API_URL, padrão http://127.0.0.1:3001)
npm run shots    # com o dev rodando: prints claro e escuro da demo em ./shots
```

## Produção

`Dockerfile` compila o painel e serve com nginx sem root (`nginx.conf`: CSP, `/api` para `leadzero_api:3001`). No servidor, o container só escuta em `127.0.0.1:3400` e o Caddy publica em `leadzero.gcftech.cloud`.

Senha do painel (digitada sem aparecer, só o hash vai para o banco):

```bash
docker exec -it leadzero_api npx tsx src/panel-password.ts
```
