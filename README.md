# LeadZero

**Agente de IA que atende os leads da GCF Tech no WhatsApp, entende o negócio do cliente e agenda a reunião consultiva, sem prometer o que não pode cumprir.**

Em produção numa VPS própria, atendendo os contatos que chegam pelo WhatsApp da [GCF Tech](https://gcftech.cloud).

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-000000?logo=fastify&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Google Calendar](https://img.shields.io/badge/Google_Calendar-4285F4?logo=googlecalendar&logoColor=white)

## O problema

Lead que chega no WhatsApp e espera horas por resposta esfria. Mas um bot de menu ("digite 1") afasta, e uma IA solta inventa preço, promete prazo e confirma reunião que não existe.

## Como funciona

```
WhatsApp ──► Evolution API ──webhook──► API (Fastify) ──► IA (Gemini ou outro compatível com OpenAI)
                                           │   ▲
                                           ▼   │ ferramentas: agendar, remarcar,
                                       PostgreSQL   cancelar, encaminhar ao Gustavo
                                           │   ▲
                                           │   └──── Google Agenda: horários ocupados do Gustavo
                                           │         ──► evento da reunião + link do Google Meet
                                           ▼
                              Avisos no WhatsApp do Gustavo (resumo do lead + reunião)
```

1. O cliente escreve; a Evolution API entrega a mensagem por webhook.
2. A API monta o histórico da conversa e pede a resposta à IA, com um prompt comercial consultivo: entender o negócio antes de oferecer qualquer coisa.
3. Quando o cliente topa, a IA **agenda a reunião** dentro das regras de horário (dias úteis, sem cruzar o almoço, sem feriados, só horários que o cliente escolheu) e **sem bater com os compromissos do Gustavo no Google Agenda**.
4. A reunião vira um **evento no Google Agenda**. Se o cliente escolheu vídeo, o evento já nasce com **link do Google Meet**, que vai para o cliente na confirmação e de novo no lembrete, 2 horas antes.
5. O Gustavo recebe um **aviso com o resumo do lead** e os dados da reunião.

## Decisões técnicas que valem a leitura

- **Travas contra promessas falsas.** Antes de enviar, a resposta é checada: a IA não pode dizer que repassou algo sem ter chamado a ferramenta de encaminhar, nem confirmar reunião que não existe no banco, nem prometer ação fora de uma reunião marcada. Se a resposta falha na checagem, ela volta para a IA corrigir; se insistir no erro, a mentira é trocada por uma frase neutra e segura. → [`api/src/assistant.ts`](api/src/assistant.ts)
- **Mensagem de WhatsApp, não e-mail.** Respostas com mais de uma pergunta, mais de 4 frases ou texto grande voltam para a IA encurtar (texto longo é chato, mas não é perigoso: depois das tentativas, ele passa).
- **Nunca fala preço.** O prompt proíbe orçar pelo WhatsApp: preço é assunto da reunião.
- **Humano assume quando quiser.** Se alguém da equipe responde pelo celular, o bot pausa naquela conversa por algumas horas (`HUMAN_PAUSE_HOURS`). O eco das mensagens do próprio bot é filtrado para não parecer uma pessoa respondendo.
- **Uma resposta por vez, na ordem.** Várias mensagens seguidas do cliente viram uma resposta só, sem atropelar a conversa.
- **Mídia sem fingir.** Áudio, imagem e documento chegam como rótulos (`[áudio]`); a IA pede com gentileza que o cliente escreva, em vez de fingir que entendeu.
- **Provedor de IA trocável.** Cliente genérico para qualquer endpoint compatível com OpenAI, com novas tentativas em falha passageira e suporte à "assinatura de raciocínio" do Gemini. → [`api/src/ai.ts`](api/src/ai.ts)
- **Google Agenda como fonte da disponibilidade.** Compromissos marcados como "ocupado" (inclusive de dia inteiro e de outras agendas) bloqueiam horários; os marcados como "livre", os recusados e os eventos criados pelo próprio LeadZero não contam. A lista de horários do prompt usa um cache curto, mas na hora de marcar a agenda é lida de novo, para não marcar em cima de um compromisso recém-criado. → [`api/src/gcal.ts`](api/src/gcal.ts)
- **Banco como verdade, agenda sincronizada.** Marcar, remarcar e cancelar gravam primeiro no PostgreSQL e deixam a reunião "a sincronizar"; uma rodada a cada minuto cria, atualiza ou apaga o evento. Se o Google cair, a conversa segue normal e a agenda se acerta sozinha depois. Remarcar no mesmo formato mantém o mesmo link do Meet; trocar de formato refaz o evento.
- **Link do Meet que não se inventa.** O link só existe se o Google criou. Se a IA esquece o link na confirmação, o sistema acrescenta; se ela escreve um link do Meet que não é o da reunião, a resposta volta para correção. Integração por REST e OAuth (token do próprio Gustavo), sem SDK. O token é gerado uma vez no PC por [`api/scripts/google-auth.mjs`](api/scripts/google-auth.mjs) e nunca entra no repositório.
- **Fuso e datas sem surpresa.** Toda a agenda em horário de Brasília; datas impossíveis (30/02) são recusadas em vez de virarem março. → [`api/src/agenda.ts`](api/src/agenda.ts)
- **Privacidade nos logs.** O corpo do webhook (que traz a chave da Evolution e dados do cliente) e as mensagens de erro do banco nunca vão para o log.
- **Operação.** Docker Compose na VPS, backup diário do Postgres, Redis com AOF e cópia dos backups para fora do servidor. [Política de privacidade](https://leadzero.gcftech.cloud/privacidade) pública, exigida pelo Google para o acesso à agenda.

## Estrutura

| Pasta | O que tem |
|---|---|
| [`api/`](api) | Webhook, agente, agenda, avisos (Fastify + Prisma + PostgreSQL) |
| [`panel/`](panel) | Painel de acompanhamento: visão geral, conversas e agenda (React + Recharts), com dados de demonstração |
| [`infra/evolution/`](infra/evolution) | Evolution API, PostgreSQL e Redis em Docker |
| [`infra/backup/`](infra/backup) | Backup diário e cópia para o PC |

## Rodando

```bash
# Infra do WhatsApp (Evolution API + Postgres + Redis)
cp infra/evolution/.env.example infra/evolution/.env   # preencha
docker compose -f infra/evolution/docker-compose.yml up -d

# API
cd api
cp .env.example .env      # AI_API_KEY, EVOLUTION_*, DATABASE_URL, NOTIFY_NUMBER...
npm install
npx prisma migrate deploy
npm run dev

# Painel (dados de demonstração)
cd ../panel && npm install && npm run dev   # http://localhost:5199
```

`ALLOWED_NUMBERS` limita o bot a números de teste enquanto você valida o fluxo.

### Google Agenda (opcional)

Sem as variáveis `GOOGLE_*`, o LeadZero agenda só pelo banco e o link do Meet fica por conta do Gustavo. Para ligar:

1. No Google Cloud, ative a **Google Calendar API**, crie um cliente OAuth do tipo **App para computador** e publique o app em **Produção** (em "Teste", o acesso vence em 7 dias).
2. Gere o acesso uma vez, entrando com a conta da agenda:
   ```bash
   cd api
   node scripts/google-auth.mjs caminho/do/cliente-oauth.json
   ```
   As três variáveis (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`) vão para `~/.google/leadzero-google.env`, fora do repositório.
3. Copie as três para o `api/.env`. Opcionais: `GOOGLE_CALENDAR_ID` (onde os eventos são criados; padrão, a agenda principal) e `GOOGLE_BUSY_CALENDARS` (agendas que bloqueiam horários, separadas por vírgula).

## Sobre

Desenvolvido por **Gustavo Farias** ([LinkedIn](https://www.linkedin.com/in/gustavo-fariasdev/)), fundador da GCF Tech.
