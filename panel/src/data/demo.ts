import type { Author, Conversation, Dataset, Meeting, MeetingFormat, Message, Notice, Stage } from './types';

/**
 * Dados de demonstração. Pessoas, empresas e números são fictícios; as conversas seguem
 * o comportamento real do agente (uma pergunta por vez, sem preço, convite só depois de entender).
 */

const MIN = 60_000;
const DAY = 86_400_000;

function baseNow(): Date {
  const d = new Date();
  d.setHours(15, 42, 0, 0);
  return d;
}

/** n-ésimo dia útil a partir de amanhã (n = 0 é o próximo dia útil). */
function businessDay(from: Date, n: number, hh: number, mm: number): Date {
  const d = new Date(from);
  let left = n + 1;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  d.setHours(hh, mm, 0, 0);
  return d;
}

type Line = [Author, number, string, Message['event']?];

function thread(id: string, now: Date, startMinAgo: number, lines: Line[]): Message[] {
  let t = now.getTime() - startMinAgo * MIN;
  return lines.map(([author, gapMin, text, event], i) => {
    t += gapMin * MIN;
    return { id: `${id}-${i}`, author, text, sentAt: new Date(t), event };
  });
}

const fmtDay = (d: Date) =>
  new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(d).replace('.', '');
const fmtHour = (d: Date) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(d);
const when = (d: Date) => `${fmtDay(d)} às ${fmtHour(d)}`;
const formatLabel = (f: MeetingFormat) => (f === 'MEET' ? 'Google Meet' : 'Ligação no WhatsApp');

export function buildDemo(): Dataset {
  const now = baseNow();

  // Reuniões que aparecem nas conversas detalhadas
  const mJuliana = businessDay(now, 0, 10, 0);
  const mRicardo = businessDay(now, 0, 17, 0);
  const mFernanda = businessDay(now, 1, 14, 30);
  const mFernandaAntes = businessDay(now, 0, 9, 30);

  const conversations: Conversation[] = [];
  const meetings: Meeting[] = [];
  const notices: Notice[] = [];

  const add = (
    c: Omit<Conversation, 'messages' | 'unread' | 'humanUntil'> & { unread?: number; humanUntil?: Date | null },
    startMinAgo: number,
    lines: Line[],
  ) => {
    conversations.push({ unread: 0, humanUntil: null, ...c, messages: thread(c.id, now, startMinAgo, lines) });
  };

  add(
    { id: 'c1', name: 'Juliana Ramos', phone: '+55 11 9•••• 4821', business: 'Clínica Bella Pele', segment: 'Estética', stage: 'reuniao' },
    48,
    [
      ['CUSTOMER', 0, 'Oi, boa tarde! Vi o Instagram de vocês'],
      ['AI', 0.1, 'Olá! Seja muito bem-vinda à GCF Tech 😊 Me conta, você está buscando alguma solução específica para sua empresa?'],
      ['CUSTOMER', 2, 'Tenho uma clínica de estética e chega muita mensagem no WhatsApp, a gente demora pra responder'],
      ['AI', 0.1, 'Entendi! E hoje quem responde essas mensagens, e em que momento do dia elas mais se acumulam?'],
      ['CUSTOMER', 3, 'É a recepcionista, mas ela também atende no balcão. À noite e no fim de semana ninguém responde'],
      ['AI', 0.1, 'Faz sentido. Você sente que perde agendamentos por causa dessa demora?'],
      ['CUSTOMER', 2, 'Com certeza, muita gente desiste e procura outra clínica'],
      ['AI', 0.1, 'Pelo que você contou, o desafio é responder rápido mesmo quando a equipe está ocupada ou fora do horário. Um atendente com IA pode cuidar desse primeiro contato e já deixar o horário encaminhado.'],
      ['AI', 0.1, 'Topa uma conversa rápida com o Gustavo, nosso fundador, para ele entender sua operação e avaliar o que faz sentido?'],
      ['CUSTOMER', 4, 'Topo sim'],
      ['AI', 0.1, `Ótimo! Tenho ${fmtDay(mJuliana)} às 10:00 ou às 15:00. Prefere ligação aqui pelo WhatsApp ou vídeo no Google Meet?`],
      ['CUSTOMER', 3, '10h por Meet, pode ser?'],
      ['AI', 0.1, 'Perfeito! Para eu deixar registrado, qual é o seu nome?'],
      ['CUSTOMER', 1, 'Juliana'],
      [
        'AI',
        0.1,
        `Prontinho, Juliana! Reunião marcada para ${when(mJuliana)}, pelo Google Meet. O Gustavo vai te mandar o link aqui antes da reunião e já terá um resumo do que conversamos.`,
        { kind: 'reuniao', label: `Reunião marcada · ${when(mJuliana)} · Google Meet` },
      ],
      ['CUSTOMER', 1, 'Obrigada!! 🙏'],
      ['AI', 0.1, 'Eu que agradeço! Até lá 😊'],
    ],
  );
  meetings.push({
    id: 'm1',
    conversationId: 'c1',
    startsAt: mJuliana,
    format: 'MEET',
    name: 'Juliana Ramos',
    business: 'Clínica Bella Pele',
    need: 'Responder rápido o WhatsApp, inclusive à noite e no fim de semana',
    summary: {
      Segmento: 'Estética',
      Cargo: 'Dona',
      Problema: 'Demora para responder; recepcionista também atende o balcão',
      'Processo atual': 'Recepcionista responde quando dá',
      Impacto: 'Clientes desistem e procuram outra clínica',
      'Solução de interesse': 'Atendente com IA no WhatsApp',
    },
  });

  add(
    { id: 'c2', name: 'Ricardo Alves', phone: '+55 48 9•••• 1377', business: 'Academia Movimento', segment: 'Academia', stage: 'reuniao', unread: 0 },
    190,
    [
      ['CUSTOMER', 0, 'Oi'],
      ['AI', 0.1, 'Olá! Seja muito bem-vindo à GCF Tech 😊 Me conta, o que te trouxe até aqui?'],
      ['CUSTOMER', 1, 'Eu tenho uma academia'],
      ['AI', 0.1, 'Que legal! E como vocês fazem hoje o controle dos alunos e dos novos contatos?'],
      ['CUSTOMER', 1, 'Tudo por uma planilha'],
      ['AI', 0.1, 'Entendi. O que mais toma tempo nesse controle pela planilha?'],
      ['CUSTOMER', 2, 'Ter que cadastrar aluno por aluno, queria algo que não tomasse tanto tempo'],
      ['AI', 0.1, 'Faz sentido. Dá para automatizar boa parte desse cadastro. Topa conversar com o Gustavo para ver como isso funcionaria na sua academia?'],
      ['CUSTOMER', 1, 'Podemos sim!'],
      ['AI', 0.1, `Tenho ${fmtDay(mRicardo)} às 09:00 ou às 14:00. Qual fica melhor?`],
      ['CUSTOMER', 1, 'Pode ser às 17?'],
      ['AI', 0.1, 'Pode sim! Prefere ligação aqui pelo WhatsApp ou vídeo pelo Google Meet?'],
      ['CUSTOMER', 1, 'WhatsApp'],
      ['AI', 0.1, 'Antes de confirmar, qual é o seu nome?'],
      ['CUSTOMER', 1, 'Ricardo'],
      [
        'AI',
        0.1,
        `Prontinho, Ricardo! Reunião marcada para ${when(mRicardo)}. O Gustavo vai te ligar aqui pelo WhatsApp, deste mesmo número.`,
        { kind: 'reuniao', label: `Reunião marcada · ${when(mRicardo)} · WhatsApp` },
      ],
    ],
  );
  meetings.push({
    id: 'm2',
    conversationId: 'c2',
    startsAt: mRicardo,
    format: 'WHATSAPP',
    name: 'Ricardo Alves',
    business: 'Academia Movimento',
    need: 'Automatizar o cadastro de alunos',
    summary: { Segmento: 'Academia', 'Processo atual': 'Planilha', Problema: 'Cadastro manual, aluno por aluno' },
  });

  add(
    {
      id: 'c3',
      name: 'Pedro Henrique',
      phone: '+55 47 9•••• 9054',
      business: 'Construtora Alfa',
      segment: 'Construção civil',
      stage: 'qualificando',
      humanUntil: new Date(now.getTime() + 10 * 60 * MIN),
    },
    95,
    [
      ['CUSTOMER', 0, 'Boa tarde. Quero falar direto com o Gustavo, sou o Pedro da Construtora Alfa'],
      [
        'AI',
        0.1,
        'Boa tarde, Pedro! Deixei registrado para o Gustavo, ele vai ver. Se quiser, também posso marcar uma conversa rápida com ele.',
        { kind: 'recado', label: 'Recado para o Gustavo · pedido de contato' },
      ],
      ['CUSTOMER', 2, 'Ok, aguardo'],
      ['HUMAN', 34, 'Oi Pedro, Gustavo aqui! Vi sua mensagem. Me conta o que você está precisando?'],
      ['CUSTOMER', 5, 'Precisamos de um sistema para acompanhar as obras e os orçamentos, hoje é tudo no papel'],
      ['HUMAN', 3, 'Entendi. Consigo te ligar amanhã cedo para entender melhor?'],
    ],
  );
  notices.push({
    id: 'n3',
    conversationId: 'c3',
    kind: 'pedido_de_contato',
    title: 'Cliente quer falar com você',
    detail: 'Pedro, da Construtora Alfa, pediu para falar direto com o Gustavo.',
    createdAt: new Date(now.getTime() - 95 * MIN),
  });

  add(
    { id: 'c4', name: 'Camila Souza', phone: '+55 21 9•••• 6610', business: 'Pizzaria Forno Nobre', segment: 'Alimentação', stage: 'qualificando', unread: 1 },
    22,
    [
      ['CUSTOMER', 0, 'Oi, tenho uma pizzaria'],
      ['AI', 0.1, 'Olá, seja bem-vinda à GCF Tech! 😊 Como funciona hoje o atendimento dos pedidos por aí?'],
      ['CUSTOMER', 2, '[áudio]'],
      ['AI', 0.1, 'Consegue me escrever em texto? Por aqui eu não consigo ouvir áudio 😊'],
      ['CUSTOMER', 3, 'Os pedidos chegam pelo WhatsApp e pelo telefone, no fim de semana fica uma loucura'],
      ['AI', 0.1, 'Imagino! Nesses picos, o que mais dá trabalho: anotar os pedidos ou responder as dúvidas do cardápio?'],
      ['CUSTOMER', 4, 'Responder. Quanto custa um robô desses?'],
      [
        'AI',
        0.1,
        'Os projetos são definidos de acordo com a necessidade de cada empresa, então não existe um valor fixo. Numa conversa rápida, o Gustavo entende seu cenário e avalia o que faz sentido para você. Topa?',
      ],
    ],
  );

  add(
    { id: 'c5', name: 'Marcos Lima', phone: '+55 31 9•••• 2290', business: 'Lima Imóveis', segment: 'Imobiliária', stage: 'convidado' },
    310,
    [
      ['CUSTOMER', 0, 'Bom dia, vocês fazem site?'],
      ['AI', 0.1, 'Bom dia! Fazemos sim 😊 Me conta um pouco do seu negócio: o que a sua empresa faz?'],
      ['CUSTOMER', 6, 'Imobiliária, aluguel e venda'],
      ['AI', 0.1, 'Legal! E hoje como os interessados chegam até vocês?'],
      ['CUSTOMER', 4, 'Pelos portais e indicação. Mas não temos site próprio, os imóveis ficam só no Instagram'],
      ['AI', 0.1, 'Entendi. Ter os imóveis num site próprio, com contato direto pelo WhatsApp, costuma ajudar a não depender só dos portais. Topa uma conversa com o Gustavo para ver o que faz sentido para a Lima Imóveis?'],
      ['CUSTOMER', 12, 'Vou ver com meu sócio e te falo'],
      ['AI', 0.1, 'Claro, sem pressa! Fico à disposição por aqui 😊'],
    ],
  );

  add(
    { id: 'c6', name: 'Fernanda Costa', phone: '+55 41 9•••• 8132', business: 'FC Contabilidade', segment: 'Contabilidade', stage: 'reuniao' },
    1500,
    [
      ['CUSTOMER', 0, 'Olá! Queria entender como automação pode ajudar um escritório de contabilidade'],
      ['AI', 0.1, 'Olá! Ótima pergunta 😊 Hoje, qual tarefa do escritório mais consome o tempo da equipe?'],
      ['CUSTOMER', 5, 'Cobrar documentos dos clientes todo mês. É tudo manual, um por um'],
      ['AI', 0.1, 'Entendi, e quantos clientes vocês atendem mais ou menos?'],
      ['CUSTOMER', 3, 'Uns 180'],
      ['AI', 0.1, 'É bastante cobrança manual todo mês. Esse tipo de rotina costuma ser um bom ponto para automatizar. Topa conversar com o Gustavo sobre isso?'],
      ['CUSTOMER', 2, 'Sim'],
      ['AI', 0.1, `Tenho ${fmtDay(mFernandaAntes)} às 09:30 ou às 16:00. Prefere ligação pelo WhatsApp ou Google Meet?`],
      ['CUSTOMER', 2, '9h30 pelo Meet. Fernanda'],
      ['AI', 0.1, `Prontinho, Fernanda! Reunião marcada para ${when(mFernandaAntes)}, pelo Google Meet.`, { kind: 'reuniao', label: `Reunião marcada · ${when(mFernandaAntes)} · Google Meet` }],
      ['CUSTOMER', 1260, 'Oi, surgiu um imprevisto. Dá pra passar para depois de amanhã à tarde?'],
      ['AI', 0.1, `Claro! ${fmtDay(mFernanda)} tenho 14:30 ou 16:00. Qual prefere?`],
      ['CUSTOMER', 2, '14:30'],
      ['AI', 0.1, `Feito! Sua reunião passou para ${when(mFernanda)}, continua pelo Google Meet.`, { kind: 'remarcada', label: `Reunião remarcada · ${when(mFernanda)} · Google Meet` }],
    ],
  );
  meetings.push({
    id: 'm6',
    conversationId: 'c6',
    startsAt: mFernanda,
    format: 'MEET',
    name: 'Fernanda Costa',
    business: 'FC Contabilidade',
    need: 'Automatizar a cobrança mensal de documentos dos clientes',
    summary: { Segmento: 'Contabilidade', 'Processo atual': 'Cobrança manual, cliente por cliente', Impacto: 'Cerca de 180 clientes por mês' },
  });

  add(
    {
      id: 'c7',
      name: 'Rafael Nunes',
      phone: '+55 51 9•••• 3745',
      business: 'Nunes Moda',
      segment: 'Varejo',
      stage: 'qualificando',
      humanUntil: new Date(now.getTime() + 6 * 60 * MIN),
    },
    140,
    [
      ['CUSTOMER', 0, 'O site da loja que vocês fizeram tá fora do ar desde ontem, to perdendo venda'],
      [
        'AI',
        0.1,
        'Poxa, Rafael, sinto muito pelo transtorno, ainda mais com vendas em jogo. Deixei registrado para o Gustavo com prioridade, ele vai ver.',
        { kind: 'recado', label: 'Recado para o Gustavo · reclamação' },
      ],
      ['HUMAN', 18, 'Rafael, já estou olhando aqui. Foi o certificado do domínio, em 10 minutos volta.'],
      ['CUSTOMER', 9, 'Voltou! Valeu'],
    ],
  );
  notices.push({
    id: 'n7',
    conversationId: 'c7',
    kind: 'reclamacao',
    title: 'Reclamação',
    detail: 'Site da Nunes Moda fora do ar desde ontem; cliente perdendo vendas.',
    createdAt: new Date(now.getTime() - 140 * MIN),
  });

  add(
    { id: 'c8', name: 'Beatriz Martins', phone: '+55 19 9•••• 5506', business: 'Speak Up Idiomas', segment: 'Educação', stage: 'sem_interesse' },
    2900,
    [
      ['CUSTOMER', 0, 'Oi, só queria conhecer o trabalho de vocês'],
      ['AI', 0.1, 'Olá! Que bom ter você aqui 😊 Você tem alguma empresa ou projeto em mente?'],
      ['CUSTOMER', 5, 'Tenho uma escola de idiomas, mas por enquanto está tudo certo'],
      ['AI', 0.1, 'Sem problemas! Obrigado pela atenção. Se surgir alguma necessidade de tecnologia ou automação, estamos à disposição.'],
    ],
  );

  add(
    { id: 'c9', name: 'Lucas Pereira', phone: '+55 62 9•••• 7718', business: 'Auto Center Pereira', segment: 'Automotivo', stage: 'novo', unread: 1 },
    3,
    [
      ['CUSTOMER', 0, 'Boa tarde'],
      ['AI', 0.1, 'Boa tarde! Seja muito bem-vindo à GCF Tech 😊 Você está buscando alguma solução específica para sua empresa ou quer entender como a tecnologia pode ajudar no seu negócio?'],
      ['CUSTOMER', 2, 'Tenho uma oficina e queria organizar os orçamentos'],
    ],
  );

  // Conversas curtas para encher a lista e a agenda
  const extra: [string, string, string, Stage, number, string, string][] = [
    ['Aline Duarte', 'Doce Aline Confeitaria', 'Alimentação', 'reuniao', 420, 'Quero automatizar os pedidos de encomenda', 'Fechado, quinta às 11h!'],
    ['Thiago Rocha', 'Rocha Advocacia', 'Jurídico', 'reuniao', 760, 'Preciso organizar os contatos que chegam pelo site', 'Combinado, até lá'],
    ['Patrícia Gomes', 'Clínica Sorriso', 'Odontologia', 'reuniao', 980, 'Os pacientes faltam muito nas consultas', 'Perfeito, obrigada'],
    ['Eduardo Melo', 'Melo Transportes', 'Logística', 'qualificando', 65, 'Hoje controlamos as entregas por planilha', 'Umas 40 por dia'],
    ['Vanessa Prado', 'Studio V Pilates', 'Bem-estar', 'convidado', 530, 'Queria um site com agendamento', 'Vou pensar e te aviso'],
    ['Gabriel Torres', 'GT Assistência Técnica', 'Serviços', 'reuniao', 1210, 'Muita gente pergunta status do conserto', 'Pode ser terça'],
    ['Larissa Campos', 'Ateliê Campos', 'Moda', 'qualificando', 180, 'Vendo pelo Instagram e me perco nas mensagens', 'Sim, todo dia'],
    ['Felipe Barros', 'Barros Engenharia', 'Engenharia', 'reuniao', 1650, 'Queria um CRM simples para a equipe comercial', 'Ok, quarta às 16h'],
    ['Renata Dias', 'Pet Shop Amigo Fiel', 'Pet', 'novo', 12, 'Vocês fazem robô para WhatsApp?', 'Vocês fazem robô para WhatsApp?'],
    ['André Silva', 'Silva Materiais', 'Varejo', 'sem_interesse', 3600, 'Só curiosidade mesmo', 'Valeu, por enquanto não'],
  ];
  const extraSlots: [number, number, number, MeetingFormat][] = [
    [2, 11, 0, 'WHATSAPP'],
    [1, 10, 30, 'MEET'],
    [0, 13, 30, 'WHATSAPP'],
    [3, 9, 0, 'MEET'],
    [2, 16, 0, 'MEET'],
  ];
  let slot = 0;
  extra.forEach(([name, business, segment, stage, ago, first, last], i) => {
    const id = `x${i}`;
    const lines: Line[] = [
      ['CUSTOMER', 0, first],
      ['AI', 0.1, 'Entendi! Me conta um pouco mais de como isso funciona hoje?'],
    ];
    if (last !== first) lines.push(['CUSTOMER', 3, last]);
    if (stage === 'reuniao') {
      const [n, hh, mm, format] = extraSlots[slot++ % extraSlots.length]!;
      const at = businessDay(now, n, hh, mm);
      lines.push(['AI', 0.1, `Prontinho! Reunião marcada para ${when(at)}.`, { kind: 'reuniao', label: `Reunião marcada · ${when(at)} · ${formatLabel(format)}` }]);
      meetings.push({ id: `mx${i}`, conversationId: id, startsAt: at, format, name, business, need: first, summary: { Segmento: segment } });
    }
    const phone = `+55 ${11 + ((i * 7) % 80)} 9•••• ${String(1000 + ((i * 7919) % 9000)).padStart(4, '0')}`;
    add({ id, name, phone, business, segment, stage }, ago, lines);
  });

  for (const [i, m] of meetings.entries()) {
    // Link fictício, no formato dos que o Google Agenda cria.
    if (m.format === 'MEET') m.meetLink = `https://meet.google.com/${['qtv', 'hmr', 'bzk', 'wpe'][i % 4]}-${['xnad', 'kfro', 'pmtu'][i % 3]}-${['ycw', 'gse', 'lob'][i % 3]}`;
    notices.push({
      id: `n-${m.id}`,
      conversationId: m.conversationId,
      kind: 'reuniao',
      title: 'Nova reunião',
      detail: `${m.name} · ${m.business} · ${when(m.startsAt)} · ${formatLabel(m.format)}`,
      createdAt: [...conversations.find((c) => c.id === m.conversationId)!.messages].reverse().find((x) => x.event)?.sentAt ?? now,
    });
  }
  notices.push({
    id: 'n-duvida',
    conversationId: 'c5',
    kind: 'duvida',
    title: 'Dúvida para você',
    detail: 'Marcos quer saber se o site pode puxar os imóveis direto dos portais.',
    createdAt: new Date(now.getTime() - 300 * MIN),
  });

  conversations.sort((a, b) => +b.messages.at(-1)!.sentAt - +a.messages.at(-1)!.sentAt);
  notices.sort((a, b) => +b.createdAt - +a.createdAt);
  meetings.sort((a, b) => +a.startsAt - +b.startsAt);

  // Últimos 14 dias (mais antigo primeiro). Fim de semana mais fraco, como no real.
  const leads = [5, 7, 6, 8, 4, 1, 2, 7, 9, 8, 10, 6, 2, 3];
  const booked = [1, 2, 1, 3, 1, 0, 0, 2, 3, 2, 3, 2, 0, 1];
  const daily = leads.map((l, i) => ({ day: new Date(now.getTime() - (13 - i) * DAY), leads: l, meetings: booked[i]! }));

  return {
    now,
    conversations,
    meetings,
    notices,
    daily,
    funnel: [
      { label: 'Conversas iniciadas', value: 78 },
      { label: 'Negócio e necessidade entendidos', value: 52 },
      { label: 'Aceitaram conversar', value: 27 },
      { label: 'Reunião marcada', value: 21 },
    ],
    aiResponseSeconds: 2.1,
    afterHoursShare: 0.38,
    previous: previousPeriod,
  };
}

export const previousPeriod = { leads: 61, meetings: 13, aiResponseSeconds: 2.6 };
