// marcacoesServicos.js — Marcações de trabalhos + Serviços (visitas técnicas e fichas de assistência)
//
// Usado por server.js:        require('./marcacoesServicos').registarRotas(app, db, requireAuth);
// Usado por exportTickets.js: buscarMarcacoes / buscarServicos / adicionarFolhasExcel / blocosWord / paginasPDF
//
// As tabelas "marcacoes" e "servicos" são criadas automaticamente no arranque (CREATE TABLE IF NOT EXISTS).
//
// Rotas (todas protegidas por login):
//   GET/POST  /api/marcacoes        PUT (só estado) /api/marcacoes/:id        DELETE /api/marcacoes/:id
//   GET/POST  /api/servicos         PUT /api/servicos/:id                     DELETE /api/servicos/:id

'use strict';

// ============================================================
// CORES / UTILITÁRIOS (iguais aos do exportTickets.js)
// ============================================================
const COR = { navy: '0B2A45', gold: 'C8A165', cinza: '667085', claro: 'F3F5F8', linha: 'DDE3EA', texto: '1D2939' };
const SEM = {
  vermelho: { bg: 'FDE2E2', fg: 'B42318' },
  laranja:  { bg: 'FFE9D1', fg: 'B54708' },
  amarelo:  { bg: 'FEF3C7', fg: '92400E' },
  verde:    { bg: 'DCF2E4', fg: '1E7B3F' },
  azul:     { bg: 'DBEAFE', fg: '1D4ED8' },
  cinza:    { bg: 'E5E9EF', fg: '475467' },
};
const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const p2 = n => String(n).padStart(2, '0');
const sn = v => (v == null || String(v).trim() === '' ? '—' : String(v));

function fData(d, comHora = true) {
  if (!d) return '';
  const x = new Date(d);
  if (isNaN(x)) return String(d);
  const s = `${p2(x.getDate())}/${p2(x.getMonth() + 1)}/${x.getFullYear()}`;
  return comHora ? `${s} ${p2(x.getHours())}:${p2(x.getMinutes())}` : s;
}
// O Excel guarda datas em UTC: reconstruímos com a hora local para não "saltar" de fuso horário
function dExcel(d) {
  if (!d) return null;
  const x = new Date(d);
  if (isNaN(x)) return null;
  return new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes(), x.getSeconds()));
}

function corUrg(u) {
  const n = norm(u);
  if (n === 'urgente') return SEM.vermelho;
  if (n === 'normal') return SEM.laranja;
  if (n === 'baixa') return SEM.verde;
  return SEM.cinza;
}
function corNat(v) {
  const n = norm(v);
  if (n === 'funcional') return SEM.azul;
  if (n === 'estetico') return SEM.amarelo;
  return SEM.cinza;
}
function corEstMarc(e) {
  const n = norm(e);
  if (n === 'concluido') return SEM.verde;
  if (n === 'agendado') return SEM.azul;
  return SEM.laranja;
}
function corConclusao(c) {
  const n = norm(c);
  if (!n) return null;
  if (n.startsWith('nao')) return SEM.vermelho;
  if (n.startsWith('resolv')) return SEM.verde;
  return SEM.cinza;
}

// ============================================================
// BASE DE DADOS
// ============================================================
const SQL_MARCACOES = `CREATE TABLE IF NOT EXISTS marcacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  local_trabalho VARCHAR(200) NOT NULL,
  objetivo TEXT NOT NULL,
  urgencia VARCHAR(20) NOT NULL DEFAULT 'Normal',
  natureza VARCHAR(20) NOT NULL,
  data_prevista DATE NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'Pendente',
  criado_por VARCHAR(80) NULL,
  data_criacao DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

const SQL_SERVICOS = `CREATE TABLE IF NOT EXISTS servicos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  numero VARCHAR(30) NULL,
  seccao VARCHAR(30) NULL,
  data_servico DATE NULL,
  cliente VARCHAR(150) NOT NULL,
  num_cliente VARCHAR(30) NULL,
  contacto VARCHAR(60) NULL,
  responsavel VARCHAR(120) NULL,
  local_visita VARCHAR(200) NULL,
  tipo_visita VARCHAR(120) NULL,
  tipo_sistema VARCHAR(60) NULL,
  ligado_central TINYINT(1) NOT NULL DEFAULT 0,
  data_reclamacao DATE NULL,
  origem_nome VARCHAR(120) NULL,
  origem_contacto VARCHAR(60) NULL,
  modo VARCHAR(40) NULL,
  descricao TEXT NULL,
  acao_tomada TEXT NULL,
  folha_servico VARCHAR(30) NULL,
  conclusao VARCHAR(30) NULL,
  pontos_fortes TEXT NULL,
  pontos_fracos TEXT NULL,
  propostas TEXT NULL,
  observacoes TEXT NULL,
  tecnico VARCHAR(120) NULL,
  criado_por VARCHAR(80) NULL,
  data_criacao DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

// ============================================================
// VALIDAÇÃO
// ============================================================
const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const dataOuNull = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);

const URGENCIAS = ['Urgente', 'Normal', 'Baixa'];
const NATUREZAS = ['Funcional', 'Estético'];
const ESTADOS_MARC = ['Pendente', 'Agendado', 'Concluído'];
const TIPOS_SERVICO = ['Visita', 'Assistência'];
const MODOS = ['Telefone', 'E-mail', 'Relatório de eventos', 'Contacto presencial'];
const CONCLUSOES = ['Resolvida', 'Não resolvida'];

function validarMarcacao(b) {
  const nome = txt(b.nome, 120);
  const local_trabalho = txt(b.local_trabalho, 200);
  const objetivo = txt(b.objetivo, 1000);
  if (!nome || !local_trabalho || !objetivo) return { erro: 'Preenche o nome, o local e o objetivo.' };
  if (!NATUREZAS.includes(b.natureza)) return { erro: 'Escolhe se o trabalho é estético ou funcional.' };
  return {
    nome, local_trabalho, objetivo,
    urgencia: URGENCIAS.includes(b.urgencia) ? b.urgencia : 'Normal',
    natureza: b.natureza,
    data_prevista: dataOuNull(b.data_prevista),
    estado: ESTADOS_MARC.includes(b.estado) ? b.estado : 'Pendente',
  };
}

// campo → tamanho máximo
const CAMPOS_SERV = {
  numero: 30, seccao: 30, cliente: 150, num_cliente: 30, contacto: 60, responsavel: 120, local_visita: 200,
  tipo_visita: 120, tipo_sistema: 60, origem_nome: 120, origem_contacto: 60, folha_servico: 30, tecnico: 120,
  descricao: 2000, acao_tomada: 2000, pontos_fortes: 2000, pontos_fracos: 2000, propostas: 2000, observacoes: 2000,
};

function validarServico(b) {
  if (!TIPOS_SERVICO.includes(b.tipo)) return { erro: 'Tipo de serviço inválido.' };
  const v = { tipo: b.tipo };
  Object.keys(CAMPOS_SERV).forEach(k => { v[k] = txt(b[k], CAMPOS_SERV[k]) || null; });
  if (!v.cliente) return { erro: 'Preenche o nome do cliente.' };
  v.data_servico = dataOuNull(b.data_servico);
  v.data_reclamacao = dataOuNull(b.data_reclamacao);
  v.ligado_central = (b.ligado_central === true || b.ligado_central === 1 || b.ligado_central === '1' || b.ligado_central === 'true') ? 1 : 0;
  v.modo = MODOS.includes(b.modo) ? b.modo : null;
  v.conclusao = CONCLUSOES.includes(b.conclusao) ? b.conclusao : null;
  return v;
}

// ============================================================
// ROTAS
// ============================================================
function registarRotas(app, db, requireAuth) {
  db.query(SQL_MARCACOES, e => { if (e) console.error('Erro ao criar tabela marcacoes:', e); });
  db.query(SQL_SERVICOS, e => { if (e) console.error('Erro ao criar tabela servicos:', e); });

  const falha = (res, msg, e) => { console.error(msg, e); return res.status(500).json({ error: msg }); };

  // ---------- MARCAÇÕES ----------
  app.get('/api/marcacoes', requireAuth, (req, res) => {
    db.query(
      `SELECT m.*, DATE_FORMAT(m.data_prevista, '%Y-%m-%d') AS data_prevista_str
       FROM marcacoes m
       ORDER BY FIELD(m.estado, 'Pendente', 'Agendado', 'Concluído'),
                FIELD(m.urgencia, 'Urgente', 'Normal', 'Baixa'), m.data_criacao DESC`,
      (e, rows) => (e ? falha(res, 'Erro ao listar marcações', e) : res.json(rows))
    );
  });

  app.post('/api/marcacoes', requireAuth, (req, res) => {
    const v = validarMarcacao(req.body || {});
    if (v.erro) return res.status(400).json({ error: v.erro });
    db.query(
      `INSERT INTO marcacoes (nome, local_trabalho, objetivo, urgencia, natureza, data_prevista, estado, criado_por)
       VALUES (?,?,?,?,?,?,?,?)`,
      [v.nome, v.local_trabalho, v.objetivo, v.urgencia, v.natureza, v.data_prevista, v.estado, (req.session && req.session.username) || null],
      (e, r) => (e ? falha(res, 'Erro ao criar marcação', e) : res.json({ success: true, id: r.insertId }))
    );
  });

  app.put('/api/marcacoes/:id', requireAuth, (req, res) => {
    const estado = (req.body || {}).estado;
    if (!ESTADOS_MARC.includes(estado)) return res.status(400).json({ error: 'Estado inválido.' });
    db.query('UPDATE marcacoes SET estado = ? WHERE id = ?', [estado, req.params.id],
      e => (e ? falha(res, 'Erro ao atualizar marcação', e) : res.json({ success: true })));
  });

  app.delete('/api/marcacoes/:id', requireAuth, (req, res) => {
    db.query('DELETE FROM marcacoes WHERE id = ?', [req.params.id],
      e => (e ? falha(res, 'Erro ao apagar marcação', e) : res.json({ success: true })));
  });

  // ---------- SERVIÇOS ----------
  app.get('/api/servicos', requireAuth, (req, res) => {
    db.query(
      `SELECT s.*, DATE_FORMAT(s.data_servico, '%Y-%m-%d') AS data_servico_str,
              DATE_FORMAT(s.data_reclamacao, '%Y-%m-%d') AS data_reclamacao_str
       FROM servicos s
       ORDER BY COALESCE(s.data_servico, DATE(s.data_criacao)) DESC, s.id DESC`,
      (e, rows) => (e ? falha(res, 'Erro ao listar serviços', e) : res.json(rows))
    );
  });

  app.post('/api/servicos', requireAuth, (req, res) => {
    const v = validarServico(req.body || {});
    if (v.erro) return res.status(400).json({ error: v.erro });
    const cols = Object.keys(v);
    db.query(
      `INSERT INTO servicos (${cols.join(', ')}, criado_por) VALUES (${cols.map(() => '?').join(', ')}, ?)`,
      [...cols.map(c => v[c]), (req.session && req.session.username) || null],
      (e, r) => (e ? falha(res, 'Erro ao criar serviço', e) : res.json({ success: true, id: r.insertId }))
    );
  });

  app.put('/api/servicos/:id', requireAuth, (req, res) => {
    const v = validarServico(req.body || {});
    if (v.erro) return res.status(400).json({ error: v.erro });
    const cols = Object.keys(v);
    db.query(
      `UPDATE servicos SET ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`,
      [...cols.map(c => v[c]), req.params.id],
      e => (e ? falha(res, 'Erro ao atualizar serviço', e) : res.json({ success: true }))
    );
  });

  app.delete('/api/servicos/:id', requireAuth, (req, res) => {
    db.query('DELETE FROM servicos WHERE id = ?', [req.params.id],
      e => (e ? falha(res, 'Erro ao apagar serviço', e) : res.json({ success: true })));
  });
}

// ============================================================
// EXPORTAÇÃO — dados (mesmo filtro de período "de"/"ate" dos tickets)
// ============================================================
function buscarMarcacoes(db, q) {
  let sql = 'SELECT * FROM marcacoes WHERE 1=1';
  const params = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || '')) { sql += ' AND DATE(data_criacao) >= ?'; params.push(q.de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || '')) { sql += ' AND DATE(data_criacao) <= ?'; params.push(q.ate); }
  sql += ' ORDER BY data_criacao DESC, id DESC';
  return new Promise(resolve => db.query(sql, params, (e, r) => {
    if (e) { console.error('Erro ao buscar marcações:', e); return resolve([]); }
    resolve(r);
  }));
}

function buscarServicos(db, q) {
  let sql = 'SELECT * FROM servicos WHERE 1=1';
  const params = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || '')) { sql += ' AND COALESCE(data_servico, DATE(data_criacao)) >= ?'; params.push(q.de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || '')) { sql += ' AND COALESCE(data_servico, DATE(data_criacao)) <= ?'; params.push(q.ate); }
  sql += ' ORDER BY COALESCE(data_servico, DATE(data_criacao)) DESC, id DESC';
  return new Promise(resolve => db.query(sql, params, (e, r) => {
    if (e) { console.error('Erro ao buscar serviços:', e); return resolve([]); }
    resolve(r);
  }));
}

// ============================================================
// EXPORTAÇÃO — colunas partilhadas por Excel / Word / PDF
//   h = cabeçalho · w = largura relativa · c = centrado · t = texto · d/fmt = data real (Excel) · sem = cor
// ============================================================
const COLS_MARC = [
  { h: 'Nº', w: 6, c: true, t: r => r.id },
  { h: 'Pedido em', w: 15, d: r => r.data_criacao, fmt: 'dd/mm/yyyy hh:mm', t: r => fData(r.data_criacao) },
  { h: 'Pessoa que pediu', w: 20, t: r => sn(r.nome) },
  { h: 'Local do trabalho', w: 22, t: r => sn(r.local_trabalho) },
  { h: 'Objetivo', w: 40, t: r => sn(r.objetivo) },
  { h: 'Urgência', w: 11, c: true, t: r => sn(r.urgencia), sem: r => corUrg(r.urgencia) },
  { h: 'Tipo', w: 11, c: true, t: r => sn(r.natureza), sem: r => corNat(r.natureza) },
  { h: 'Data prevista', w: 12, c: true, d: r => r.data_prevista, fmt: 'dd/mm/yyyy', t: r => (r.data_prevista ? fData(r.data_prevista, false) : '—') },
  { h: 'Estado', w: 12, c: true, t: r => sn(r.estado), sem: r => corEstMarc(r.estado) },
];

const COLS_VISITA = [
  { h: 'Nº', w: 6, c: true, t: r => sn(r.numero) },
  { h: 'Data', w: 11, c: true, d: r => r.data_servico, fmt: 'dd/mm/yyyy', t: r => (r.data_servico ? fData(r.data_servico, false) : '—') },
  { h: 'Secção', w: 8, c: true, t: r => sn(r.seccao) },
  { h: 'Cliente', w: 22, t: r => sn(r.cliente) },
  { h: 'Responsável', w: 16, t: r => sn(r.responsavel) },
  { h: 'Contacto', w: 12, t: r => sn(r.contacto) },
  { h: 'Local da visita', w: 18, t: r => sn(r.local_visita) },
  { h: 'Tipo de visita', w: 16, t: r => sn(r.tipo_visita) },
  { h: 'Pontos fortes', w: 24, t: r => sn(r.pontos_fortes) },
  { h: 'Pontos fracos', w: 24, t: r => sn(r.pontos_fracos) },
  { h: 'Proposta(s) ao cliente', w: 26, t: r => sn(r.propostas) },
  { h: 'Observações', w: 22, t: r => sn(r.observacoes) },
];

const COLS_ASSIST = [
  { h: 'Ficha nº', w: 7, c: true, t: r => sn(r.numero) },
  { h: 'Data', w: 10, c: true, d: r => r.data_servico, fmt: 'dd/mm/yyyy', t: r => (r.data_servico ? fData(r.data_servico, false) : '—') },
  { h: 'Cliente', w: 20, t: r => sn(r.cliente) },
  { h: 'Nº cliente', w: 8, c: true, t: r => sn(r.num_cliente) },
  { h: 'Tipo de sistema', w: 9, c: true, t: r => sn(r.tipo_sistema) },
  { h: 'Ligado à central', w: 8, c: true, t: r => (r.ligado_central ? 'Sim' : 'Não') },
  { h: 'Data da reclamação', w: 11, c: true, d: r => r.data_reclamacao, fmt: 'dd/mm/yyyy', t: r => (r.data_reclamacao ? fData(r.data_reclamacao, false) : '—') },
  { h: 'Origem da reclamação', w: 18, t: r => {
    const l = [r.origem_nome, r.origem_contacto, r.modo].filter(x => x && String(x).trim());
    return l.length ? l.join('\n') : '—';
  } },
  { h: 'Descrição da reclamação', w: 28, t: r => sn(r.descricao) },
  { h: 'Ação tomada', w: 28, t: r => sn(r.acao_tomada) },
  { h: 'Folha de serviço', w: 8, c: true, t: r => sn(r.folha_servico) },
  { h: 'Conclusão', w: 11, c: true, t: r => sn(r.conclusao), sem: r => corConclusao(r.conclusao) },
  { h: 'Técnico', w: 12, t: r => sn(r.tecnico) },
  { h: 'Observações', w: 20, t: r => sn(r.observacoes) },
];

const URG_ORDEM = { urgente: 3, normal: 2, baixa: 1 };

function secoes(meta) {
  const filtro = meta.filtros ? `  ·  Filtro: ${meta.filtros}` : '';
  const marc = (meta.marcacoes || []).slice().sort((a, b) =>
    ((norm(a.estado) === 'concluido' ? 1 : 0) - (norm(b.estado) === 'concluido' ? 1 : 0))
    || ((URG_ORDEM[norm(b.urgencia)] || 0) - (URG_ORDEM[norm(a.urgencia)] || 0))
    || (new Date(b.data_criacao) - new Date(a.data_criacao)) || 0);
  const serv = meta.servicos || [];
  const visitas = serv.filter(s => norm(s.tipo).startsWith('visita'));
  const assist = serv.filter(s => norm(s.tipo).startsWith('assist'));
  const n = (arr, f) => arr.filter(f).length;

  return [
    {
      nome: 'Marcações', titulo: 'Marcações de trabalhos', tab: 'B54708', cols: COLS_MARC, lista: marc,
      resumo: marc.length
        ? `${marc.length} marcação(ões)  ·  Pendentes: ${n(marc, m => norm(m.estado) === 'pendente')}  ·  Agendadas: ${n(marc, m => norm(m.estado) === 'agendado')}  ·  Concluídas: ${n(marc, m => norm(m.estado) === 'concluido')}  ·  Urgentes: ${n(marc, m => norm(m.urgencia) === 'urgente')}  ·  Funcionais: ${n(marc, m => norm(m.natureza) === 'funcional')}  ·  Estéticos: ${n(marc, m => norm(m.natureza) === 'estetico')}${filtro}`
        : 'Sem marcações de trabalhos neste período.',
    },
    {
      nome: 'Visitas técnicas', titulo: 'Visitas técnicas', tab: '2F6FA8', cols: COLS_VISITA, lista: visitas,
      resumo: visitas.length ? `${visitas.length} ficha(s) de visita técnica${filtro}` : 'Sem visitas técnicas neste período.',
    },
    {
      nome: 'Fichas de assistência', titulo: 'Fichas de assistência', tab: '7A3E9D', cols: COLS_ASSIST, lista: assist,
      resumo: assist.length
        ? `${assist.length} ficha(s) de assistência  ·  Resolvidas: ${n(assist, a => norm(a.conclusao) === 'resolvida')}  ·  Não resolvidas: ${n(assist, a => norm(a.conclusao).startsWith('nao'))}  ·  Sem conclusão: ${n(assist, a => !norm(a.conclusao))}${filtro}`
        : 'Sem fichas de assistência neste período.',
    },
  ];
}

// ============================================================
// EXCEL — acrescenta 3 folhas: Marcações · Visitas técnicas · Fichas de assistência
// ============================================================
function adicionarFolhasExcel(wb, meta) {
  const argb = hex => 'FF' + hex;
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
  const fino = { style: 'thin', color: { argb: argb(COR.linha) } };
  const bordas = { top: fino, bottom: fino, left: fino, right: fino };

  secoes(meta).forEach(s => {
    const n = s.cols.length;
    const ws = wb.addWorksheet(s.nome, { properties: { tabColor: { argb: argb(s.tab) } } });
    ws.columns = s.cols.map(c => ({ width: c.w + 2 }));

    ws.mergeCells(1, 1, 1, n);
    const t = ws.getCell(1, 1);
    t.value = s.titulo;
    t.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
    t.fill = fill(COR.navy);
    t.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(1).height = 32;

    ws.mergeCells(2, 1, 2, n);
    const r2 = ws.getCell(2, 1);
    r2.value = s.resumo;
    r2.font = { name: 'Calibri', size: 10, italic: true, color: { argb: argb(COR.cinza) } };
    r2.alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(2).height = 22;

    const hr = ws.getRow(4);
    hr.height = 30;
    s.cols.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = c.h;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill(COR.navy);
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = bordas;
    });

    s.lista.forEach((r, idx) => {
      const row = ws.getRow(5 + idx);
      s.cols.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.value = c.d ? (dExcel(c.d(r)) || '—') : c.t(r);
        if (c.d && cell.value !== '—') cell.numFmt = c.fmt;
        cell.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.texto) } };
        cell.alignment = { vertical: 'top', horizontal: c.c ? 'center' : 'left', wrapText: true };
        cell.border = bordas;
        if (idx % 2 === 1) cell.fill = fill('F8FAFC');
        const sem = c.sem ? c.sem(r) : null;
        if (sem) {
          cell.fill = fill(sem.bg);
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(sem.fg) } };
        }
      });
    });

    if (s.lista.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: n } };
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
  });
}

// ============================================================
// WORD — devolve os blocos (uma página por secção) para juntar a "filhos"
// ============================================================
function blocosWord(meta) {
  const {
    Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
    AlignmentType, BorderStyle, VerticalAlign,
  } = require('docx');
  const LARG = 15138; // largura útil (A4 horizontal, margens de 1,5 cm)
  const borda = { style: BorderStyle.SINGLE, size: 4, color: COR.linha };
  const bordas = { top: borda, bottom: borda, left: borda, right: borda };

  const celula = (texto, w, o = {}) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    borders: bordas,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 50, bottom: 50, left: 80, right: 80 },
    verticalAlign: VerticalAlign.CENTER,
    children: String(texto == null ? '' : texto).split('\n').map(l => new Paragraph({
      alignment: o.align || AlignmentType.LEFT,
      children: [new TextRun({ text: l, font: 'Calibri', bold: !!o.bold, color: o.color || COR.texto, size: o.size || 15 })],
    })),
  });
  const titulo = txt2 => new Paragraph({
    children: [new TextRun({ text: txt2, font: 'Calibri', bold: true, size: 28, color: COR.navy })],
    spacing: { before: 280, after: 120 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: COR.gold, space: 4 } },
  });
  const texto = txt2 => new Paragraph({
    children: [new TextRun({ text: txt2, font: 'Calibri', size: 20, color: COR.texto })],
    spacing: { after: 100 },
  });

  const out = [];
  secoes(meta).forEach(s => {
    out.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    out.push(titulo(`${s.titulo} (${s.lista.length})`));
    out.push(texto(s.resumo));
    if (!s.lista.length) return;

    const soma = s.cols.reduce((a, c) => a + c.w, 0);
    const lw = s.cols.map(c => Math.floor((c.w / soma) * LARG));
    lw[lw.length - 1] += LARG - lw.reduce((a, b) => a + b, 0);

    const linhas = [new TableRow({ tableHeader: true, children: s.cols.map((c, i) =>
      celula(c.h, lw[i], { bold: true, color: 'FFFFFF', fill: COR.navy, size: 15, align: AlignmentType.CENTER })) })];
    s.lista.forEach((r, idx) => {
      const base = idx % 2 ? 'F8FAFC' : undefined;
      linhas.push(new TableRow({ cantSplit: true, children: s.cols.map((c, i) => {
        const sem = c.sem ? c.sem(r) : null;
        return celula(c.t(r), lw[i], {
          fill: sem ? sem.bg : base, color: sem ? sem.fg : COR.texto, bold: !!sem, size: 14,
          align: c.c ? AlignmentType.CENTER : AlignmentType.LEFT,
        });
      }) }));
    });
    out.push(new Table({ width: { size: LARG, type: WidthType.DXA }, columnWidths: lw, rows: linhas }));
  });
  return out;
}

// ============================================================
// PDF — acrescenta 3 secções (cada uma começa numa página nova)
// ============================================================
function paginasPDF(doc, meta) {
  const H = c => '#' + c;
  const W = doc.page.width - 60;
  const FS = 7;

  secoes(meta).forEach(s => {
    doc.addPage();
    doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(14).text(`${s.titulo} (${s.lista.length})`, 30, 30, { lineBreak: false });
    doc.font('Helvetica').fontSize(9).fillColor(H(COR.cinza)).text(s.resumo, 30, 52, { width: W, lineBreak: false, ellipsis: true });
    if (!s.lista.length) return;

    const soma = s.cols.reduce((a, c) => a + c.w, 0);
    const ws = s.cols.map(c => (c.w / soma) * W);

    const cabecalho = yy => {
      const hh = 26;
      doc.rect(30, yy, W, hh).fill(H(COR.navy));
      let x = 30;
      s.cols.forEach((c, i) => {
        doc.font('Helvetica-Bold').fontSize(FS).fillColor('#FFFFFF');
        const th = doc.heightOfString(c.h, { width: ws[i] - 8 });
        doc.text(c.h, x + 4, yy + (hh - th) / 2, { width: ws[i] - 8, align: c.c ? 'center' : 'left' });
        x += ws[i];
      });
      return yy + hh;
    };

    let y = cabecalho(72);
    s.lista.forEach((r, idx) => {
      const cel = s.cols.map(c => String(c.t(r)));
      doc.font('Helvetica').fontSize(FS);
      let alt = 0;
      cel.forEach((t, i) => { alt = Math.max(alt, doc.heightOfString(t, { width: ws[i] - 8 })); });
      const rh = Math.max(18, alt + 8);
      if (y + rh > doc.page.height - 45) {
        doc.addPage();
        y = cabecalho(30);
      }
      if (idx % 2 === 1) doc.rect(30, y, W, rh).fill('#F8FAFC');
      let x = 30;
      cel.forEach((t, i) => {
        const c = s.cols[i];
        const sem = c.sem ? c.sem(r) : null;
        if (sem) {
          doc.rect(x, y, ws[i], rh).fill(H(sem.bg));
          doc.font('Helvetica-Bold').fontSize(FS).fillColor(H(sem.fg));
        } else {
          doc.font('Helvetica').fontSize(FS).fillColor(H(COR.texto));
        }
        doc.text(t, x + 4, y + 5, { width: ws[i] - 8, align: c.c ? 'center' : 'left' });
        x += ws[i];
      });
      doc.moveTo(30, y + rh).lineTo(30 + W, y + rh).lineWidth(0.5).strokeColor(H(COR.linha)).stroke();
      y += rh;
    });
  });
}

module.exports = { registarRotas, buscarMarcacoes, buscarServicos, adicionarFolhasExcel, blocosWord, paginasPDF };
