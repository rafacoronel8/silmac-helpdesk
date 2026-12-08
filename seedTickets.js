// seedTickets.js — gera 100 tickets (seg-sex, 20/09/2026 a 25/11/2026) no silmac-helpdesk
//
// Uso (na pasta do projeto, onde existe node_modules com mysql2):
//   node seedTickets.js            -> simulação (mostra resumo, grava seed_preview.csv, NÃO insere)
//   node seedTickets.js --apply    -> insere mesmo na base de dados
//
// ANTES DE CORRER: confirma o nome da tabela/colunas (ver bloco CONFIG) com:
//   (colunas confirmadas pelo server.js)

const fs = require('fs');
try { require('dotenv').config(); } catch (_) {}
const APPLY = process.argv.includes('--apply');

// ====================== CONFIG (ajusta ao teu schema) ======================
const DB = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
};
const TABLE = 'tickets';
// chave = campo do script ; valor = nome da coluna na tua tabela (null = não preencher)
const COLS = {
  nome: 'nome',
  contacto: 'contacto',
  anydesk: 'anydesk',
  departamento: 'departamento',
  ilha: 'ilha',
  tipo: 'motivo',
  descricao: 'descricao',
  prioridade: 'prioridade',
  estado: 'estado',
  criado: 'data_criacao',
  solucao: 'solucao',      // só preenchida nos tickets "Resolvido"
  resolvido: null,         // a tabela não tem data de resolução
};
const ESTADO_ABERTO = 'Aberto';
const ESTADO_RESOLVIDO = 'Resolvido';
const DIAS_PARA_FICAR_ABERTO = 7;   // tickets dos últimos 7 dias ficam abertos
const DATA_INICIO = [2026, 9, 20];  // ano, mês, dia
const DATA_FIM = [2026, 11, 25];
// ===========================================================================

// Categorias: texto do "tipo de problema" (deve coincidir com as opções do formulário), prioridade e descrições
const CAT = {
  vpn: { tipo: 'VPN', prio: 'Alta', d: [
    'VPN muito lenta hoje.', 'A VPN demora imenso a ligar.', 'VPN lenta, o Primavera nem abre.',
    'VPN lenta e a cair de vez em quando.', 'Não consigo trabalhar, VPN lentíssima.',
    'VPN com muita latência desde manhã.', 'Ficheiros da rede demoram a abrir pela VPN.',
    'VPN lenta depois das 10h.', 'A VPN liga mas tudo fica lento.', 'Velocidade da VPN muito baixa.',
    'VPN desliga sozinha e está lenta.', 'Pasta partilhada muito lenta via VPN.', 'Lentidão na VPN o dia todo.' ] },
  email_conexao: { tipo: 'Email não funciona', prio: 'Media', d: [
    'Outlook não liga ao servidor.', 'Sem conseguir enviar emails.', 'Outlook pede password sem parar.',
    'Emails não chegam à caixa de entrada.', 'Erro de ligação no Outlook.', 'Outlook fica em "a tentar ligar".',
    'Não recebo emails desde ontem.', 'Email desligado no Outlook.' ] },
  password_esquecida: { tipo: 'Senha', prio: 'Media', d: [
    'Esqueci a password do computador.', 'Não consigo entrar no PC, password esquecida.',
    'Password do Windows não funciona.', 'Preciso de reset da password do computador.',
    'Conta bloqueada, esqueci a password.' ] },
  trocar_password: { tipo: 'Senha', prio: 'Media', d: [
    'Preciso de trocar a password.', 'Pedido de alteração de password.', 'Quero mudar a minha password.',
    'Password expirou, preciso de nova.' ] },
  pasta_temp: { tipo: 'Outro', prio: 'Baixa', d: [
    'Não consigo aceder à pasta temporária.', 'Pasta temporária não abre.',
    'Erro ao ligar à pasta temporária.', 'Sem ligação à pasta de troca temporária.',
    'Pasta temporária pede credenciais e falha.' ] },
  troca_temp: { tipo: 'Outro', prio: 'Baixa', d: [
    'Sem acesso à troca temporária.', 'Não tenho acesso à pasta trocaDocumentos.',
    'Falta de acesso à troca temporária.', 'Preciso de acesso à troca temporária.',
    'Acesso negado na troca temporária.', 'Não consigo enviar ficheiros para a troca temporária.' ] },
  lentidao_pc: { tipo: 'Hardware', prio: 'Media', d: [
    'Computador muito lento.', 'PC demora muito a arrancar.', 'Programas demoram a abrir.',
    'Computador a bloquear com frequência.', 'PC lento depois da atualização.',
    'Lentidão geral no computador.' ] },
  toner: { tipo: 'Hardware', prio: 'Media', d: [
    'Impressora sem toner.', 'Falta toner na impressora.', 'Toner acabou, impressões ficam em branco.' ] },
  impressora: { tipo: 'Hardware', prio: 'Media', d: [
    'Impressora não imprime.', 'Impressora offline.', 'Documentos presos na fila de impressão.',
    'Impressão sai com riscos.', 'Impressora não é reconhecida no PC.', 'Papel encravado na impressora.' ] },
  silgest: { tipo: 'Silgest', prio: 'Baixa', d: [
    'SILGEST não funciona.', 'SILGEST dá erro ao abrir.', 'Não consigo entrar no SILGEST.', 'SILGEST muito lento.' ] },
  primavera: { tipo: 'Primavera', prio: 'Media', d: [
    'Sem ligação ao Primavera.', 'Primavera não abre.', 'Primavera dá erro de ligação à base de dados.',
    'Primavera muito lento.', 'Não consigo entrar no Primavera.' ] },
  regid: { tipo: 'Software', prio: 'Media', d: [
    'Problema com o Regid.', 'Regid não abre.', 'Regid dá erro ao iniciar.', 'Não consigo aceder ao Regid.' ] },
  email_org: { tipo: 'Outro', prio: 'Baixa', d: [
    'Preciso de organizar a minha conta de email.', 'Emails desapareceram da caixa de entrada.',
    'Não encontro emails antigos.', 'Pastas de email desorganizadas.', 'Emails não encontrados na pesquisa.',
    'Ajuda a organizar a caixa de email.', 'Falta um email importante, não aparece.',
    'Preciso de ajuda a arquivar emails.', 'Email enviado não aparece em Enviados.',
    'Pesquisa do Outlook não encontra nada.', 'Pasta de emails sumiu.', 'Emails apagados por engano.',
    'Quero reorganizar as pastas do Outlook.' ] },
  rede: { tipo: 'Internet/Rede', prio: 'Alta', d: [
    'Sem internet no computador.', 'Rede muito lenta.', 'Ligação de rede instável.',
    'Cabo de rede sem ligação.', 'Sem acesso à rede interna.', 'Rede cai de vez em quando.' ] },
  hikvision: { tipo: 'Outro', prio: 'Baixa', d: [
    'Sem acesso ao painel Hikvision.', 'Painel Hikvision não abre.', 'Não consigo entrar no painel das câmaras.' ] },
  monitor: { tipo: 'Hardware', prio: 'Media', d: [
    'PC não dá imagem no monitor.', 'Monitor sem sinal.', 'Falha na ligação entre o PC e o monitor.' ] },
  config_rede_pc: { tipo: 'Outro', prio: 'Baixa', d: [
    'Configurar rede e computador novo.', 'Preciso de configurar o PC e a rede.',
    'Configurações de rede no computador.' ] },
};


// Soluções (só para tickets resolvidos)
const SOL = {
  vpn: ['Reiniciado o cliente VPN e verificada a ligação.', 'Ajustada a configuração da VPN, ligação normalizada.', 'Problema na ligação à internet do utilizador, resolvido.'],
  email_conexao: ['Reconfigurada a conta no Outlook.', 'Perfil do Outlook recriado, email a funcionar.', 'Password atualizada no Outlook.'],
  password_esquecida: ['Password reposta e utilizador autenticado.', 'Reset da password efetuado.'],
  trocar_password: ['Password alterada conforme pedido.', 'Nova password definida.'],
  pasta_temp: ['Permissões de acesso à pasta corrigidas.', 'Reposta a ligação à pasta partilhada.'],
  troca_temp: ['Acesso à troca temporária concedido.', 'Permissões atribuídas na partilha.'],
  lentidao_pc: ['Limpeza de ficheiros temporários e programas de arranque.', 'Computador reiniciado e atualizado.'],
  toner: ['Toner substituído.', 'Toner novo entregue e instalado.'],
  impressora: ['Impressora reiniciada e reinstalada no PC.', 'Fila de impressão limpa.'],
  silgest: ['SILGEST reconfigurado, a funcionar.', 'Ligação do SILGEST reposta.'],
  primavera: ['Ligação ao Primavera reposta.', 'Reconfigurado o acesso ao Primavera.'],
  regid: ['Regid reinstalado e a funcionar.', 'Acesso ao Regid reposto.'],
  email_org: ['Pastas de email reorganizadas e emails localizados.', 'Pesquisa reindexada, emails encontrados.'],
  rede: ['Cabo e porta de rede verificados, ligação reposta.', 'Configuração de rede corrigida.'],
  hikvision: ['Acesso ao painel Hikvision reposto.', 'Credenciais do painel atualizadas.'],
  monitor: ['Cabo do monitor substituído.', 'Ligação PC/monitor reposta.'],
  config_rede_pc: ['Rede e computador configurados.', 'Configurações aplicadas ao PC.'],
};

// Utilizadores e respetivos tickets (número de tickets = % pedida, total 100)
const U = [
  ['Jaciana', 'Santiago', 'Comercial', { vpn: 20, email_conexao: 5 }],
  ['Joana Mota', 'Santiago', 'Financeiro', { vpn: 8, password_esquecida: 2 }],
  ['Cristiano Centeio', 'Fogo', 'Outro', { pasta_temp: 4, email_conexao: 1 }],
  ['Modi Vaz', 'Santiago', 'Comercial', { lentidao_pc: 4, email_conexao: 1 }],
  ['Jerry', 'São Nicolau', 'Outro', { troca_temp: 5 }],
  ['Jisiano', 'Santo Antão', 'Outro', { troca_temp: 4, toner: 1 }],
  ['Sandra', 'Santiago', 'Outro', { vpn: 3, trocar_password: 1, silgest: 1 }],
  ['Maria Alves', 'São Vicente', 'RH', { email_org: 13 }],
  ['Tiziana Aniceto', 'São Vicente', 'Financeiro', { email_org: 9, impressora: 1 }],
  ['Mitzy', 'São Vicente', 'Comercial', { lentidao_pc: 1, rede: 1 }],
  ['Leandro', 'São Vicente', 'Outro', { rede: 1 }],
  ['Otniel', 'São Vicente', 'Outro', { rede: 1 }],
  ['Anibal', 'São Vicente', 'Outro', { hikvision: 1 }],
  ['Jeni', 'São Vicente', 'Outro', { impressora: 1 }],
  ['Célia', 'São Vicente', 'Outro', { rede: 2, lentidao_pc: 1 }],
  ['Jorge', 'São Vicente', 'Vigilancia', { monitor: 1 }],
  ['Mileidy', 'São Vicente', 'RH', { config_rede_pc: 1 }],
  ['Manuela', 'São Vicente', 'RH', { primavera: 2 }],
  ['Eduardo', 'São Vicente', 'Contabilidade', { regid: 1, primavera: 1 }],
  ['Natalino', 'São Vicente', 'Contabilidade', { regid: 1, primavera: 1 }],
];

// ---------- aleatório reprodutível ----------
let seed = 20260920;
function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// descrições sem repetir até esgotar a lista de cada categoria
const bags = {};
function descricao(cat) {
  if (!bags[cat] || bags[cat].length === 0) bags[cat] = shuffle([...CAT[cat].d]);
  return bags[cat].pop();
}

// ---------- dias úteis ----------
const dias = [];
for (let d = Date.UTC(...[DATA_INICIO[0], DATA_INICIO[1] - 1, DATA_INICIO[2]]);
     d <= Date.UTC(DATA_FIM[0], DATA_FIM[1] - 1, DATA_FIM[2]); d += 86400000) {
  const dow = new Date(d).getUTCDay();
  if (dow >= 1 && dow <= 5) dias.push(d);
}

const p2 = n => String(n).padStart(2, '0');
const fmt = ms => { const x = new Date(ms); return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())} ${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}:${p2(x.getUTCSeconds())}`; };

// ---------- construir tickets ----------
let tickets = [];
for (const [nome, ilha, dep, mix] of U)
  for (const [cat, n] of Object.entries(mix))
    for (let i = 0; i < n; i++) tickets.push({ nome, ilha, dep, cat });

if (tickets.length !== 100) throw new Error('Total de tickets = ' + tickets.length + ' (esperado 100)');

const limiteAberto = Date.UTC(DATA_FIM[0], DATA_FIM[1] - 1, DATA_FIM[2]) - DIAS_PARA_FICAR_ABERTO * 86400000;
tickets.forEach(t => {
  const dia = dias[ri(0, dias.length - 1)];
  const criado = dia + ri(8 * 60, 16 * 60 + 29) * 60000 + ri(0, 59) * 1000; // 08:00 a 16:30
  t.criado = criado;
  t.resolvido = Math.min(criado + ri(30, 300) * 60000, dia + (17 * 60) * 60000);
  t.estado = dia < limiteAberto ? ESTADO_RESOLVIDO : ESTADO_ABERTO;
  t.descricao = descricao(t.cat);
  t.solucao = t.estado === ESTADO_RESOLVIDO ? SOL[t.cat][ri(0, SOL[t.cat].length - 1)] : null;
});
tickets.sort((a, b) => a.criado - b.criado);

// ---------- resumo / CSV ----------
const porNome = {};
tickets.forEach(t => porNome[t.nome] = (porNome[t.nome] || 0) + 1);
console.log(`Dias úteis disponíveis: ${dias.length} (${fmt(dias[0]).slice(0, 10)} a ${fmt(dias[dias.length - 1]).slice(0, 10)})`);
console.log('Tickets por utilizador:', porNome);
const csv = ['criado;nome;ilha;departamento;tipo;prioridade;estado;descricao',
  ...tickets.map(t => [fmt(t.criado), t.nome, t.ilha, t.dep, CAT[t.cat].tipo, CAT[t.cat].prio, t.estado, t.descricao].join(';'))].join('\n');
fs.writeFileSync('seed_preview.csv', csv, 'utf8');
console.log('Pré-visualização gravada em seed_preview.csv');

// ---------- inserir ----------
(async () => {
  if (!APPLY) { console.log('\nSimulação concluída. Para inserir: node seedTickets.js --apply'); return; }
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection(DB);
  const campos = Object.entries(COLS).filter(([, col]) => col);
  const sql = `INSERT INTO \`${TABLE}\` (${campos.map(([, c]) => '`' + c + '`').join(',')}) VALUES (${campos.map(() => '?').join(',')})`;
  await conn.beginTransaction();
  try {
    for (const t of tickets) {
      const v = {
        nome: t.nome, contacto: null, anydesk: null, departamento: t.dep, ilha: t.ilha,
        tipo: CAT[t.cat].tipo, descricao: t.descricao, prioridade: CAT[t.cat].prio,
        estado: t.estado, solucao: t.solucao, criado: fmt(t.criado), resolvido: t.estado === ESTADO_RESOLVIDO ? fmt(t.resolvido) : null,
      };
      await conn.execute(sql, campos.map(([k]) => v[k]));
    }
    await conn.commit();
    console.log(`✔ ${tickets.length} tickets inseridos em "${TABLE}".`);
  } catch (e) { await conn.rollback(); console.error('Erro, nada foi inserido:', e.message); }
  await conn.end();
})();
