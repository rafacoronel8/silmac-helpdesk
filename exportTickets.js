// exportTickets.js — exporta os tickets do Silmac Help Desk para Excel, Word e PDF
//
// Instalar:   npm install exceljs pdfkit docx
// Em server.js (depois de definires requireAuth):
//   const { registarRotasExportacao } = require('./exportTickets');
//   registarRotasExportacao(app, db, requireAuth);
//
// Rotas criadas (protegidas por login, como o resto do dashboard):
//   GET /tickets/export/xlsx
//   GET /tickets/export/docx
//   GET /tickets/export/pdf
// Filtros opcionais na própria ligação:  ?estado=Aberto  &ilha=Santiago  &de=2026-09-20  &ate=2026-11-25
// Só um mês:  ?mes=2026-10   (exporta apenas os tickets de Outubro de 2026; nesse caso a página "Problemas por mês" é omitida)
// A tabela "Problemas por mês" usa o ano do ticket mais recente; para outro ano:  ?ano=2025
//
// Teste sem base de dados:   node exportTickets.js --demo   (cria 3 ficheiros de exemplo)

'use strict';

// ============================================================
// CORES E ESTILOS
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
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const p2 = n => String(n).padStart(2, '0');

function corEstado(e) {
  const n = norm(e);
  if (n.startsWith('resolv') || n === 'fechado' || n === 'concluido') return SEM.verde;
  if (n.includes('andamento') || n.includes('curso') || n.includes('progress')) return SEM.azul;
  if (n === 'aberto' || n === 'novo') return SEM.laranja;
  return SEM.cinza;
}
function corPrio(p) {
  const n = norm(p);
  if (n === 'alta') return SEM.vermelho;
  if (n === 'media') return SEM.amarelo;
  return SEM.cinza;
}
const DESC_ESTADO = {
  aberto: 'pedido recebido, ainda não tratado',
  'em andamento': 'a ser tratado pela equipa de TI',
  resolvido: 'problema solucionado (a solução fica registada)',
};
const DESC_PRIO = {
  alta: 'tratada primeiro (ex.: VPN, rede, internet)',
  media: 'tratada a seguir às de prioridade alta',
  baixa: 'tratada quando não há urgências',
};

// ============================================================
// DADOS
// ============================================================
function fData(d, comHora = true) {
  if (!d) return '';
  const x = new Date(d);
  if (isNaN(x)) return String(d);
  const s = `${p2(x.getDate())}/${p2(x.getMonth() + 1)}/${x.getFullYear()}`;
  return comHora ? `${s} ${p2(x.getHours())}:${p2(x.getMinutes())}` : s;
}
const pct = (n, total) => (total ? `${((n / total) * 100).toFixed(1).replace('.', ',')}%` : '0%');

function contar(rows, campo) {
  const m = new Map();
  rows.forEach(r => {
    const k = String(r[campo] == null ? '' : r[campo]).trim() || '—';
    m.set(k, (m.get(k) || 0) + 1);
  });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function preparar(rows) {
  const total = rows.length;
  const datas = rows.map(r => new Date(r.data_criacao)).filter(d => !isNaN(d)).sort((a, b) => a - b);
  const meses = new Map();
  datas.forEach(d => {
    const k = `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    meses.set(k, (meses.get(k) || 0) + 1);
  });
  const porMes = [...meses.entries()].sort().map(([k, n]) => {
    const [a, m] = k.split('-');
    return [`${MESES[parseInt(m, 10) - 1]} ${a}`, n];
  });
  return {
    total,
    abertos: rows.filter(r => norm(r.estado) === 'aberto').length,
    resolvidos: rows.filter(r => norm(r.estado).startsWith('resolv')).length,
    alta: rows.filter(r => norm(r.prioridade) === 'alta').length,
    porEstado: contar(rows, 'estado'),
    porPrio: contar(rows, 'prioridade'),
    porIlha: contar(rows, 'ilha'),
    porDep: contar(rows, 'departamento'),
    porTipo: contar(rows, 'motivo'),
    porMes,
    periodo: datas.length ? `${fData(datas[0], false)} a ${fData(datas[datas.length - 1], false)}` : 'sem tickets',
  };
}

// Cor de "mapa de calor": de branco-quente (poucos) a dourado (muitos)
function mixCor(t) {
  const a = [255, 250, 240], b = [200, 161, 101];
  return a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const intensidade = (n, max) => (n > 0 && max > 0 ? 0.18 + 0.82 * (n / max) : 0);
const OUTROS = 'Outros tipos';

// Tabela Mês x Tipo de problema (12 meses do ano). anoPedido = ano; se vazio usa o ano do ticket mais recente
function matrizMes(rows, anoPedido) {
  const validas = rows.filter(r => !isNaN(new Date(r.data_criacao)));
  const anoDe = r => new Date(r.data_criacao).getFullYear();
  const ano = anoPedido || (validas.length ? Math.max(...validas.map(anoDe)) : new Date().getFullYear());
  const doAno = validas.filter(r => anoDe(r) === ano);
  const tipoDe = r => String(r.motivo == null ? '' : r.motivo).trim() || '—';

  const totais = new Map();
  doAno.forEach(r => totais.set(tipoDe(r), (totais.get(tipoDe(r)) || 0) + 1));
  const ordem = [...totais.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt')).map(e => e[0]);
  const MAX_COLUNAS = 7;
  const resto = ordem.slice(MAX_COLUNAS);
  const colunas = resto.length ? [...ordem.slice(0, MAX_COLUNAS), OUTROS] : ordem;

  const meses = MESES.map((nome, m) => {
    const cont = new Map();
    doAno.filter(r => new Date(r.data_criacao).getMonth() === m)
      .forEach(r => cont.set(tipoDe(r), (cont.get(tipoDe(r)) || 0) + 1));
    const total = [...cont.values()].reduce((a, b) => a + b, 0);
    const celulas = colunas.map(c => (c === OUTROS && resto.length
      ? resto.reduce((acc, k) => acc + (cont.get(k) || 0), 0)
      : (cont.get(c) || 0)));
    const top = [...cont.entries()]
      .sort((a, b) => b[1] - a[1] || ordem.indexOf(a[0]) - ordem.indexOf(b[0])).slice(0, 2);
    const maxN = top.length ? top[0][1] : 0;
    // contorno: colunas que contêm o(s) problema(s) realmente mais frequente(s) do mês
    const destaque = colunas.map(c => (c === OUTROS && resto.length
      ? resto.some(k => (cont.get(k) || 0) === maxN && maxN > 0)
      : maxN > 0 && (cont.get(c) || 0) === maxN));
    return { nome, total, celulas, top, destaque, calor: [] };
  });
  // cor: cada coluna individual usa a escala global; "Outros tipos" (soma) tem escala própria
  const idxOutros = resto.length ? colunas.length - 1 : -1;
  const maxCelula = Math.max(1, ...meses.flatMap(mm => mm.celulas.filter((_, i) => i !== idxOutros)));
  const maxOutros = Math.max(1, ...meses.map(mm => (idxOutros >= 0 ? mm.celulas[idxOutros] : 0)));
  meses.forEach(mm => { mm.calor = mm.celulas.map((n, i) => intensidade(n, i === idxOutros ? maxOutros : maxCelula)); });
  return {
    restoNomes: resto,
    ano, colunas, meses,
    totaisCol: colunas.map((c, i) => meses.reduce((acc, mm) => acc + mm.celulas[i], 0)),
    totalAno: doAno.length,
    maxCelula,
    maxTotal: Math.max(1, ...meses.map(mm => mm.total)),
    foraDoAno: validas.length - doAno.length,
    topAno: ordem.slice(0, 2).map(k => [k, totais.get(k)]),
  };
}

// ============================================================
// MATERIAIS REQUISITADOS (última página/folha dos relatórios)
// ============================================================
function buscarMateriais(db, q) {
  let sql = 'SELECT * FROM materiais WHERE 1=1';
  const params = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || '')) { sql += ' AND DATE(data_criacao) >= ?'; params.push(q.de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || '')) { sql += ' AND DATE(data_criacao) <= ?'; params.push(q.ate); }
  sql += ' ORDER BY data_criacao DESC, id DESC';
  return new Promise(resolve => db.query(sql, params, (e, r) => {
    if (e) { console.error('Erro ao buscar materiais:', e); return resolve([]); }
    resolve(r);
  }));
}

const URG_ORDEM = { urgente: 3, normal: 2, baixa: 1 };
function corUrg(u) {
  const n = norm(u);
  if (n === 'urgente') return SEM.vermelho;
  if (n === 'normal') return SEM.laranja;
  if (n === 'baixa') return SEM.verde;
  return SEM.cinza;
}
function corEstMat(e) {
  const n = norm(e);
  if (n === 'entregue') return SEM.verde;
  if (n.includes('encomenda')) return SEM.laranja;
  return SEM.cinza;
}
function prepararMat(lista) {
  const arr = (lista || []).slice().sort((a, b) =>
    (URG_ORDEM[norm(b.urgencia)] || 0) - (URG_ORDEM[norm(a.urgencia)] || 0)
    || (new Date(b.data_criacao) - new Date(a.data_criacao)) || 0);
  const est = m => norm(m.estado || 'Pendente');
  return {
    lista: arr,
    total: arr.length,
    unidades: arr.reduce((acc, m) => acc + (parseInt(m.quantidade, 10) || 1), 0),
    pendentes: arr.filter(m => est(m) === 'pendente').length,
    encomenda: arr.filter(m => est(m).includes('encomenda')).length,
    entregues: arr.filter(m => est(m) === 'entregue').length,
  };
}

function buscarTickets(db, q) {
  let sql = `SELECT id, nome, contacto, anydesk, departamento, ilha, motivo, descricao,
                    prioridade, estado, solucao, data_criacao
             FROM tickets WHERE 1=1`;
  const params = [];
  if (q.estado) { sql += ' AND estado = ?'; params.push(q.estado); }
  if (q.ilha) { sql += ' AND ilha = ?'; params.push(q.ilha); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.de || '')) { sql += ' AND DATE(data_criacao) >= ?'; params.push(q.de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.ate || '')) { sql += ' AND DATE(data_criacao) <= ?'; params.push(q.ate); }
  sql += ' ORDER BY data_criacao DESC, id DESC';
  return new Promise((resolve, reject) => db.query(sql, params, (e, r) => (e ? reject(e) : resolve(r))));
}

// Converte ?mes=AAAA-MM em intervalo de datas (de / ate)
function normalizarFiltros(q) {
  const f = { ...q };
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(q.mes || ''));
  if (m) {
    const ano = parseInt(m[1], 10), mes = parseInt(m[2], 10);
    f.de = `${m[1]}-${m[2]}-01`;
    f.ate = `${m[1]}-${m[2]}-${p2(new Date(ano, mes, 0).getDate())}`;
    f.mesValido = { ano, mes, texto: `${MESES[mes - 1]} ${ano}`, chave: `${m[1]}-${m[2]}` };
  } else {
    delete f.mes;
  }
  return f;
}

function textoFiltros(q) {
  const f = [];
  if (q.estado) f.push(`estado: ${q.estado}`);
  if (q.ilha) f.push(`ilha: ${q.ilha}`);
  if (q.mesValido) {
    f.push(`mês: ${q.mesValido.texto}`);
  } else {
    if (q.de) f.push(`desde ${q.de}`);
    if (q.ate) f.push(`até ${q.ate}`);
  }
  return f.length ? f.join(' · ') : 'todos os tickets';
}

// textos de ajuda partilhados (Excel / Word / PDF)
const comoLer = meta => [
  'Este relatório reúne os pedidos de apoio técnico submetidos no Silmac Help Desk, organizados do mais recente para o mais antigo.',
  meta.mes
    ? 'A primeira parte mostra os números gerais deste mês (quantos tickets há, quantos estão por resolver e onde estão os problemas). Segue-se a lista completa, ticket a ticket.'
    : 'A primeira parte mostra os números gerais (quantos tickets há, quantos estão por resolver e onde estão os problemas). Segue-se uma tabela mês a mês com os problemas mais frequentes e, por fim, a lista completa, ticket a ticket.',
  'Cada ticket indica quem pediu ajuda, em que ilha e departamento, qual foi o problema, a prioridade, o estado atual e, quando já foi tratado, a solução aplicada.',
];

// ============================================================
// EXCEL
// ============================================================
async function gerarExcel(rows, meta) {
  const ExcelJS = require('exceljs');
  const d = preparar(rows);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Silmac Help Desk';
  wb.created = new Date();

  const argb = hex => 'FF' + hex;
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
  const fino = { style: 'thin', color: { argb: argb(COR.linha) } };
  const bordas = { top: fino, bottom: fino, left: fino, right: fino };

  // ---------- Folha 1: Resumo ----------
  const ws = wb.addWorksheet('Resumo', { views: [{ showGridLines: false }], properties: { tabColor: { argb: argb(COR.navy) } } });
  ws.columns = [{ width: 2 }, { width: 36 }, { width: 12 }, { width: 12 }, { width: 30 }];

  ws.mergeCells('B2:E2');
  const t = ws.getCell('B2');
  t.value = 'Relatório de Tickets — Silmac Help Desk';
  t.font = { name: 'Calibri', size: 20, bold: true, color: { argb: 'FFFFFFFF' } };
  t.fill = fill(COR.navy);
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 38;

  ws.mergeCells('B3:E3');
  const sub = ws.getCell('B3');
  sub.value = `Gerado em ${meta.geradoEm} por ${meta.geradoPor}  ·  Período: ${d.periodo}  ·  Filtro: ${meta.filtros}`;
  sub.font = { name: 'Calibri', size: 10, italic: true, color: { argb: argb(COR.cinza) } };
  sub.alignment = { wrapText: true, vertical: 'middle' };
  ws.getRow(3).height = 30;

  let r = 5;
  const seccao = titulo => {
    ws.mergeCells(`B${r}:E${r}`);
    const c = ws.getCell(`B${r}`);
    c.value = titulo;
    c.font = { name: 'Calibri', size: 13, bold: true, color: { argb: argb(COR.navy) } };
    ['B', 'C', 'D', 'E'].forEach(col => {
      ws.getCell(`${col}${r}`).border = { bottom: { style: 'medium', color: { argb: argb(COR.gold) } } };
    });
    ws.getRow(r).height = 22;
    r++;
  };
  const tabela = (cab, linhas, corFn) => {
    ['B', 'C', 'D', 'E'].forEach((col, i) => {
      const c = ws.getCell(`${col}${r}`);
      c.value = cab[i] || '';
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = fill(COR.navy);
      c.alignment = { vertical: 'middle', horizontal: i === 0 || i === 3 ? 'left' : 'center' };
      c.border = bordas;
    });
    r++;
    linhas.forEach((l, idx) => {
      ['B', 'C', 'D', 'E'].forEach((col, i) => {
        const c = ws.getCell(`${col}${r}`);
        c.value = l[i] === undefined ? '' : l[i];
        c.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.texto) } };
        c.border = bordas;
        c.alignment = { vertical: 'middle', horizontal: i === 0 || i === 3 ? 'left' : 'center' };
        if (idx % 2 === 1) c.fill = fill('F8FAFC');
        if (i === 2 && typeof l[i] === 'number') c.numFmt = '0.0%';
        if (i === 3) c.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.gold) } };
      });
      if (corFn) {
        const s = corFn(l[0]);
        const c = ws.getCell(`B${r}`);
        c.fill = fill(s.bg);
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(s.fg) } };
      }
      r++;
    });
    r++;
  };
  const linhasContagem = dados => {
    const max = Math.max(1, ...dados.map(a => a[1]));
    return dados.map(([n, c]) => [n, c, d.total ? c / d.total : 0, '█'.repeat(Math.max(1, Math.round((20 * c) / max)))]);
  };

  seccao('Como ler este relatório');
  ws.mergeCells(`B${r}:E${r}`);
  const ajuda = ws.getCell(`B${r}`);
  ajuda.value = comoLer(meta).join('\n\n') + '\n\nNa folha «Tickets» pode filtrar e ordenar com as setas do cabeçalho (por ilha, estado, prioridade, etc.).';
  ajuda.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.texto) } };
  ajuda.alignment = { wrapText: true, vertical: 'top' };
  ajuda.fill = fill(COR.claro);
  ws.getRow(r).height = 150;
  r += 2;

  seccao('Indicadores principais');
  tabela(['Indicador', 'Tickets', '% do total', ''], [
    ['Total de tickets', d.total, 1, ''],
    ['Em aberto', d.abertos, d.total ? d.abertos / d.total : 0, ''],
    ['Resolvidos', d.resolvidos, d.total ? d.resolvidos / d.total : 0, ''],
    ['Prioridade alta', d.alta, d.total ? d.alta / d.total : 0, ''],
  ]);
  seccao('Por estado');
  tabela(['Estado', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porEstado), corEstado);
  seccao('Por prioridade');
  tabela(['Prioridade', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porPrio), corPrio);
  seccao('Por ilha');
  tabela(['Ilha', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porIlha));
  seccao('Por departamento');
  tabela(['Departamento', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porDep));
  seccao('Por tipo de problema');
  tabela(['Tipo de problema', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porTipo));
  seccao('Evolução por mês');
  tabela(['Mês', 'Tickets', '% do total', 'Gráfico'], linhasContagem(d.porMes));

  // ---------- Folha 2: Mês x Problema (omitida quando se exporta só um mês) ----------
  if (!meta.mes) {
    const mm = matrizMes(rows, meta.ano);
    const wm = wb.addWorksheet('Mês x Problema', { views: [{ showGridLines: false }], properties: { tabColor: { argb: argb(COR.gold) } } });
    const nc = mm.colunas.length;
    const ultima = String.fromCharCode('A'.charCodeAt(0) + 1 + nc + 3); // B + tipos + Total + 2 colunas
    wm.columns = [{ width: 2 }, { width: 14 }, ...mm.colunas.map(() => ({ width: 15 })), { width: 9 }, { width: 28 }, { width: 28 }];

    wm.mergeCells(`B2:${ultima}2`);
    const tt = wm.getCell('B2');
    tt.value = `Problemas por mês — ${mm.ano}`;
    tt.font = { name: 'Calibri', size: 20, bold: true, color: { argb: 'FFFFFFFF' } };
    tt.fill = fill(COR.navy);
    tt.alignment = { vertical: 'middle', indent: 1 };
    wm.getRow(2).height = 36;

    wm.mergeCells(`B3:${ultima}3`);
    const st = wm.getCell('B3');
    st.value = 'Quantos tickets entraram em cada mês, por tipo de problema. Quanto mais escura a célula, mais tickets; o contorno marca o problema mais frequente do mês.'
      + (mm.foraDoAno ? `  (Só entram tickets de ${mm.ano}; há mais ${mm.foraDoAno} de outros anos.)` : '');
    st.font = { name: 'Calibri', size: 10, italic: true, color: { argb: argb(COR.cinza) } };
    st.alignment = { wrapText: true, vertical: 'middle' };
    wm.getRow(3).height = 30;

    if (!nc) {
      wm.getCell('B5').value = 'Sem tickets neste ano.';
    } else {
      const cab = ['Mês', ...mm.colunas, 'Total', 'Mais frequente', '2.º mais frequente'];
      const hr = wm.getRow(5);
      hr.height = 34;
      cab.forEach((txt, i) => {
        const c = hr.getCell(2 + i);
        c.value = txt;
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = fill(COR.navy);
        c.alignment = { vertical: 'middle', horizontal: i === 0 || i >= cab.length - 2 ? 'left' : 'center', wrapText: true, indent: i === 0 ? 1 : 0 };
        c.border = bordas;
      });
      const destaque = { style: 'medium', color: { argb: 'FF2F6FA8' } };
      mm.meses.forEach((m, r) => {
        const row = wm.getRow(6 + r);
        row.height = 24;
        const vazio = m.total === 0;
        const cm = row.getCell(2);
        cm.value = m.nome;
        cm.font = { name: 'Calibri', size: 11, bold: true, color: { argb: argb(vazio ? 'A0A8B4' : COR.navy) } };
        cm.alignment = { vertical: 'middle', indent: 1 };
        cm.border = bordas;
        if (r % 2 === 1) cm.fill = fill('F8FAFC');
        m.celulas.forEach((n, i) => {
          const c = row.getCell(3 + i);
          c.value = n;
          c.numFmt = '0;-0;"–"';
          const top = m.destaque[i];
          c.font = { name: 'Calibri', size: 11, bold: top, color: { argb: argb(n > 0 ? COR.navy : 'C5CCD6') } };
          c.alignment = { vertical: 'middle', horizontal: 'center' };
          c.border = top ? { top: destaque, bottom: destaque, left: destaque, right: destaque } : bordas;
          if (n > 0) c.fill = fill(mixCor(m.calor[i]));
          else if (r % 2 === 1) c.fill = fill('F8FAFC');
        });
        const ct = row.getCell(3 + nc);
        ct.value = m.total;
        ct.numFmt = '0;-0;"–"';
        ct.font = { name: 'Calibri', size: 11, bold: true, color: { argb: argb(vazio ? 'A0A8B4' : COR.navy) } };
        ct.alignment = { vertical: 'middle', horizontal: 'center' };
        ct.border = bordas;
        [0, 1].forEach(k => {
          const c = row.getCell(4 + nc + k);
          c.value = m.top[k] ? `${m.top[k][0]} (${m.top[k][1]})` : '–';
          c.font = { name: 'Calibri', size: 10, bold: k === 0, color: { argb: argb(m.top[k] ? (k === 0 ? COR.navy : COR.cinza) : 'C5CCD6') } };
          c.alignment = { vertical: 'middle', wrapText: true };
          c.border = bordas;
          if (r % 2 === 1) c.fill = fill('F8FAFC');
        });
      });
      const rt = wm.getRow(6 + 12);
      rt.height = 26;
      const totais = ['Total', ...mm.totaisCol, mm.totalAno,
        mm.topAno[0] ? `${mm.topAno[0][0]} (${mm.topAno[0][1]})` : '–',
        mm.topAno[1] ? `${mm.topAno[1][0]} (${mm.topAno[1][1]})` : '–'];
      totais.forEach((v, i) => {
        const c = rt.getCell(2 + i);
        c.value = v;
        c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: argb(COR.navy) } };
        c.fill = fill('E8D9BF');
        c.alignment = { vertical: 'middle', horizontal: i === 0 || i >= totais.length - 2 ? 'left' : 'center', indent: i === 0 ? 1 : 0, wrapText: true };
        c.border = bordas;
      });
      if (mm.restoNomes.length) {
        wm.mergeCells(`B${6 + 13}:${ultima}${6 + 13}`);
        const nt = wm.getCell(`B${6 + 13}`);
        nt.value = `«${OUTROS}» soma os tipos menos frequentes do ano: ${mm.restoNomes.join(', ')}.`;
        nt.font = { name: 'Calibri', size: 9, italic: true, color: { argb: argb(COR.cinza) } };
        nt.alignment = { wrapText: true, vertical: 'top' };
        wm.getRow(6 + 13).height = 28;
      }
      wm.views = [{ state: 'frozen', xSplit: 2, ySplit: 5, showGridLines: false }];
    }
    wm.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  }

  // ---------- Folha 3: Tickets ----------
  const wt = wb.addWorksheet('Tickets', { properties: { tabColor: { argb: argb(COR.gold) } } });
  const cols = [
    { header: 'Nº', key: 'id', width: 7 },
    { header: 'Data de criação', key: 'data', width: 17 },
    { header: 'Nome', key: 'nome', width: 22 },
    { header: 'Ilha', key: 'ilha', width: 14 },
    { header: 'Departamento', key: 'departamento', width: 16 },
    { header: 'Tipo de problema', key: 'motivo', width: 20 },
    { header: 'Prioridade', key: 'prioridade', width: 12 },
    { header: 'Estado', key: 'estado', width: 13 },
    { header: 'Descrição', key: 'descricao', width: 42 },
    { header: 'Solução', key: 'solucao', width: 42 },
    { header: 'Contacto', key: 'contacto', width: 14 },
    { header: 'AnyDesk', key: 'anydesk', width: 14 },
  ];
  wt.columns = cols;
  const cab = wt.getRow(1);
  cab.height = 26;
  cab.eachCell(c => {
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(COR.navy);
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = bordas;
  });

  rows.forEach((tk, idx) => {
    const x = tk.data_criacao ? new Date(tk.data_criacao) : null;
    // O Excel guarda datas em UTC: reconstruímos com a hora local para não "saltar" de fuso horário
    const dataExcel = x && !isNaN(x)
      ? new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes(), x.getSeconds()))
      : null;
    const linha = wt.addRow({
      id: tk.id, data: dataExcel, nome: tk.nome, ilha: tk.ilha, departamento: tk.departamento, motivo: tk.motivo,
      prioridade: tk.prioridade, estado: tk.estado, descricao: tk.descricao, solucao: tk.solucao || '—',
      contacto: tk.contacto || '', anydesk: tk.anydesk || '',
    });
    linha.eachCell({ includeEmpty: true }, c => {
      c.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.texto) } };
      c.alignment = { vertical: 'top', wrapText: true };
      c.border = bordas;
      if (idx % 2 === 1) c.fill = fill('F8FAFC');
    });
    linha.getCell('data').numFmt = 'dd/mm/yyyy hh:mm';
    ['id', 'prioridade', 'estado'].forEach(k => (linha.getCell(k).alignment = { vertical: 'top', horizontal: 'center', wrapText: true }));
    const se = corEstado(tk.estado), sp = corPrio(tk.prioridade);
    const ce = linha.getCell('estado'), cp = linha.getCell('prioridade');
    ce.fill = fill(se.bg); ce.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(se.fg) } };
    cp.fill = fill(sp.bg); cp.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(sp.fg) } };
  });

  wt.autoFilter = 'A1:L1';
  wt.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];
  wt.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' };

  // ---------- Folha final: Materiais requisitados ----------
  {
    const mt = prepararMat(meta.materiais);
    const wmat = wb.addWorksheet('Materiais', { properties: { tabColor: { argb: argb('1E7B3F') } } });
    wmat.columns = [7, 14, 30, 8, 20, 12, 24, 15, 44].map(w => ({ width: w }));

    wmat.mergeCells('A1:I1');
    const tm = wmat.getCell('A1');
    tm.value = 'Materiais requisitados';
    tm.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
    tm.fill = fill(COR.navy);
    tm.alignment = { vertical: 'middle', indent: 1 };
    wmat.getRow(1).height = 32;

    wmat.mergeCells('A2:I2');
    const rm = wmat.getCell('A2');
    rm.value = mt.total
      ? `${mt.unidades} unidade(s) em ${mt.total} requisição(ões)  ·  Pendentes: ${mt.pendentes}  ·  Em encomenda: ${mt.encomenda}  ·  Entregues: ${mt.entregues}  ·  Filtro: ${meta.filtros}`
      : 'Sem requisições de materiais neste período.';
    rm.font = { name: 'Calibri', size: 10, italic: true, color: { argb: argb(COR.cinza) } };
    rm.alignment = { vertical: 'middle', wrapText: true };
    wmat.getRow(2).height = 22;

    const cabM = ['Nº', 'Data', 'Material', 'Qtd.', 'Departamento', 'Urgência', 'Requisitante', 'Estado', 'Observações'];
    const hrM = wmat.getRow(4);
    hrM.height = 24;
    cabM.forEach((h, i) => {
      const c = hrM.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = fill(COR.navy);
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = bordas;
    });

    mt.lista.forEach((m, idx) => {
      const row = wmat.getRow(5 + idx);
      const x = m.data_criacao ? new Date(m.data_criacao) : null;
      const dataExcel = x && !isNaN(x)
        ? new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes(), x.getSeconds()))
        : null;
      const vals = [m.id, dataExcel, m.material, parseInt(m.quantidade, 10) || 1, m.departamento, m.urgencia, m.nome, m.estado || 'Pendente', m.observacoes || '—'];
      vals.forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.font = { name: 'Calibri', size: 10, color: { argb: argb(COR.texto) } };
        c.alignment = { vertical: 'top', horizontal: [0, 3, 5, 7].includes(i) ? 'center' : 'left', wrapText: true };
        c.border = bordas;
        if (idx % 2 === 1) c.fill = fill('F8FAFC');
      });
      row.getCell(2).numFmt = 'dd/mm/yyyy';
      const su = corUrg(m.urgencia), se = corEstMat(m.estado || 'Pendente');
      const cu = row.getCell(6), ce = row.getCell(8);
      cu.fill = fill(su.bg); cu.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(su.fg) } };
      ce.fill = fill(se.bg); ce.font = { name: 'Calibri', size: 10, bold: true, color: { argb: argb(se.fg) } };
    });

    if (mt.total) wmat.autoFilter = 'A4:I4';
    wmat.views = [{ state: 'frozen', ySplit: 4 }];
    wmat.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
  }

  require('./marcacoesServicos').adicionarFolhasExcel(wb, meta);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ============================================================
// WORD
// ============================================================
async function gerarWord(rows, meta) {
  const {
    Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
    AlignmentType, BorderStyle, PageOrientation, Footer, PageNumber, VerticalAlign,
  } = require('docx');
  const d = preparar(rows);
  const LARG = 15138; // largura útil (A4 horizontal, margens de 1,5 cm) em DXA

  const borda = { style: BorderStyle.SINGLE, size: 4, color: COR.linha };
  const bordas = { top: borda, bottom: borda, left: borda, right: borda };
  const semBorda = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const semBordas = { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda };

  const run = (text, o = {}) => new TextRun({ text: String(text == null ? '' : text), font: 'Calibri', ...o });
  const par = (children, o = {}) => new Paragraph({ children: Array.isArray(children) ? children : [children], ...o });

  const celula = (texto, w, o = {}) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    borders: o.borders || bordas,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 50, bottom: 50, left: 80, right: 80 },
    verticalAlign: VerticalAlign.CENTER,
    children: [par(run(texto, { bold: !!o.bold, color: o.color || COR.texto, size: o.size || 16 }), { alignment: o.align || AlignmentType.LEFT })],
  });

  const titulo = txt => par(run(txt, { bold: true, size: 28, color: COR.navy }), {
    spacing: { before: 280, after: 120 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: COR.gold, space: 4 } },
  });
  const texto = (txt, o = {}) => par(run(txt, { size: 20, color: COR.texto, ...o }), { spacing: { after: 100 } });

  const filhos = [];

  // ----- Faixa de título -----
  filhos.push(new Table({
    width: { size: LARG, type: WidthType.DXA },
    columnWidths: [LARG],
    rows: [new TableRow({ children: [new TableCell({
      width: { size: LARG, type: WidthType.DXA },
      borders: semBordas,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: COR.navy },
      margins: { top: 240, bottom: 240, left: 320, right: 320 },
      children: [
        par(run('Relatório de Tickets', { bold: true, size: 52, color: 'FFFFFF' })),
        par(run('Silmac Help Desk · Apoio técnico em todo o arquipélago', { size: 24, color: 'E8D9BF' })),
        par(run(`Gerado em ${meta.geradoEm} por ${meta.geradoPor}  ·  Período: ${d.periodo}  ·  Filtro: ${meta.filtros}`, { size: 18, color: 'FFFFFF' }), { spacing: { before: 120 } }),
      ],
    })] })],
  }));
  filhos.push(par(run(''), { spacing: { after: 120 } }));

  // ----- Indicadores -----
  const kpis = [
    ['Total de tickets', d.total, COR.navy],
    ['Em aberto', d.abertos, 'B54708'],
    ['Resolvidos', d.resolvidos, '1E7B3F'],
    ['Prioridade alta', d.alta, 'B42318'],
  ];
  const wk = Math.floor(LARG / 4);
  filhos.push(new Table({
    width: { size: wk * 4, type: WidthType.DXA },
    columnWidths: [wk, wk, wk, wk],
    rows: [new TableRow({ children: kpis.map(([lab, val, cor]) => new TableCell({
      width: { size: wk, type: WidthType.DXA },
      borders: { top: semBorda, bottom: semBorda, right: { style: BorderStyle.SINGLE, size: 24, color: 'FFFFFF' }, left: { style: BorderStyle.SINGLE, size: 36, color: cor } },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: COR.claro },
      margins: { top: 120, bottom: 120, left: 200, right: 120 },
      children: [
        par(run(lab, { size: 18, color: COR.cinza })),
        par(run(val, { bold: true, size: 52, color: cor })),
      ],
    })) })],
  }));

  // ----- Como ler -----
  filhos.push(titulo('Como ler este relatório'));
  comoLer(meta).forEach(t => filhos.push(texto(t)));

  filhos.push(par(run('Estados possíveis', { bold: true, size: 20, color: COR.navy }), { spacing: { before: 120, after: 60 } }));
  d.porEstado.forEach(([nome]) => {
    const s = corEstado(nome);
    filhos.push(par([
      run(`  ${nome}  `, { bold: true, size: 18, color: s.fg, shading: { type: ShadingType.CLEAR, color: 'auto', fill: s.bg } }),
      run(DESC_ESTADO[norm(nome)] ? `   ${DESC_ESTADO[norm(nome)]}` : '', { size: 18, color: COR.cinza }),
    ], { spacing: { after: 60 } }));
  });
  filhos.push(par(run('Prioridades', { bold: true, size: 20, color: COR.navy }), { spacing: { before: 120, after: 60 } }));
  d.porPrio.forEach(([nome]) => {
    const s = corPrio(nome);
    filhos.push(par([
      run(`  ${nome}  `, { bold: true, size: 18, color: s.fg, shading: { type: ShadingType.CLEAR, color: 'auto', fill: s.bg } }),
      run(DESC_PRIO[norm(nome)] ? `   ${DESC_PRIO[norm(nome)]}` : '', { size: 18, color: COR.cinza }),
    ], { spacing: { after: 60 } }));
  });

  // ----- Resumos -----
  const tabelaResumo = (cabeca, dados, corFn) => {
    const w = [4200, 1300, 1300, 3600];
    const max = Math.max(1, ...dados.map(a => a[1]));
    const cabRow = new TableRow({ tableHeader: true, children: cabeca.map((h, i) =>
      celula(h, w[i], { bold: true, color: 'FFFFFF', fill: COR.navy, align: i === 1 || i === 2 ? AlignmentType.CENTER : AlignmentType.LEFT })) });
    const corpo = dados.map(([nome, n], idx) => {
      const base = idx % 2 ? 'F8FAFC' : undefined;
      const s = corFn ? corFn(nome) : null;
      return new TableRow({ cantSplit: true, children: [
        celula(nome, w[0], s ? { bold: true, color: s.fg, fill: s.bg } : { fill: base }),
        celula(n, w[1], { align: AlignmentType.CENTER, fill: base }),
        celula(pct(n, d.total), w[2], { align: AlignmentType.CENTER, fill: base }),
        celula('█'.repeat(Math.max(1, Math.round((24 * n) / max))), w[3], { color: COR.gold, fill: base }),
      ] });
    });
    return new Table({ width: { size: w.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: w, rows: [cabRow, ...corpo] });
  };
  const bloco = (tit, cab, dados, corFn) => {
    filhos.push(par(run(tit, { bold: true, size: 22, color: COR.navy }), { spacing: { before: 240, after: 80 }, keepNext: true }));
    filhos.push(tabelaResumo([cab, 'Tickets', '% do total', 'Gráfico'], dados, corFn));
  };

  filhos.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  filhos.push(titulo('Resumo dos números'));
  filhos.push(texto('Estas tabelas mostram como os tickets se distribuem. Quanto maior a barra, mais tickets existem nessa categoria.'));
  bloco('Por estado', 'Estado', d.porEstado, corEstado);
  bloco('Por prioridade', 'Prioridade', d.porPrio, corPrio);
  bloco('Por ilha', 'Ilha', d.porIlha);
  bloco('Por departamento', 'Departamento', d.porDep);
  bloco('Por tipo de problema', 'Tipo de problema', d.porTipo);
  bloco('Evolução por mês', 'Mês', d.porMes);

  // ----- Problemas por mês (omitido quando se exporta só um mês) -----
  if (!meta.mes) {
    const mm = matrizMes(rows, meta.ano);
    const nc = mm.colunas.length;
    filhos.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    filhos.push(titulo(`Problemas por mês — ${mm.ano}`));
    filhos.push(texto('Esta tabela mostra quantos tickets entraram em cada mês, por tipo de problema. Quanto mais escura a célula, mais tickets; o contorno azul marca o problema mais frequente do mês. À direita vê os dois problemas que mais se repetiram em cada mês.'));
    if (mm.foraDoAno) filhos.push(texto(`Nota: só entram tickets de ${mm.ano}; existem mais ${mm.foraDoAno} tickets de outros anos.`, { size: 16, color: COR.cinza }));
    if (!nc) {
      filhos.push(texto('Sem tickets neste ano.'));
    } else {
      const fixos = [1300, 800, 2100, 1900];
      const wc = Math.floor((LARG - fixos.reduce((a, b) => a + b, 0)) / nc);
      const lw = [fixos[0], ...mm.colunas.map(() => wc), fixos[1], fixos[2], fixos[3]];
      lw[lw.length - 1] += LARG - lw.reduce((a, b) => a + b, 0);
      const cab = ['Mês', ...mm.colunas, 'Total', 'Mais frequente', '2.º mais frequente'];
      const destaque = { style: BorderStyle.SINGLE, size: 16, color: '2F6FA8' };
      const linhas = [new TableRow({ tableHeader: true, children: cab.map((h, i) =>
        celula(h, lw[i], { bold: true, color: 'FFFFFF', fill: COR.navy, size: 15, align: i === 0 || i >= cab.length - 2 ? AlignmentType.LEFT : AlignmentType.CENTER })) })];
      mm.meses.forEach((m, r) => {
        const vazio = m.total === 0;
        const base = r % 2 ? 'F8FAFC' : undefined;
        const cels = [celula(m.nome, lw[0], { bold: true, color: vazio ? 'A0A8B4' : COR.navy, fill: base, size: 18 })];
        m.celulas.forEach((n, i) => {
          const top = m.destaque[i];
          cels.push(celula(n > 0 ? n : '–', lw[1 + i], {
            align: AlignmentType.CENTER, bold: top, size: 18, color: n > 0 ? COR.navy : 'C5CCD6',
            fill: n > 0 ? mixCor(m.calor[i]) : base,
            borders: top ? { top: destaque, bottom: destaque, left: destaque, right: destaque } : undefined,
          }));
        });
        cels.push(celula(vazio ? '–' : m.total, lw[1 + nc], { align: AlignmentType.CENTER, bold: true, size: 18, color: vazio ? 'A0A8B4' : COR.navy, fill: base }));
        [0, 1].forEach(k => cels.push(celula(m.top[k] ? `${m.top[k][0]} (${m.top[k][1]})` : '–', lw[2 + nc + k], {
          bold: k === 0, size: 16, color: m.top[k] ? (k === 0 ? COR.navy : COR.cinza) : 'C5CCD6', fill: base,
        })));
        linhas.push(new TableRow({ cantSplit: true, height: { value: 400, rule: 'atLeast' }, children: cels }));
      });
      const totais = ['Total', ...mm.totaisCol, mm.totalAno,
        mm.topAno[0] ? `${mm.topAno[0][0]} (${mm.topAno[0][1]})` : '–',
        mm.topAno[1] ? `${mm.topAno[1][0]} (${mm.topAno[1][1]})` : '–'];
      linhas.push(new TableRow({ cantSplit: true, children: totais.map((v, i) =>
        celula(v, lw[i], { bold: true, color: COR.navy, fill: 'E8D9BF', size: i >= totais.length - 2 ? 16 : 18,
          align: i === 0 || i >= totais.length - 2 ? AlignmentType.LEFT : AlignmentType.CENTER })) }));
      filhos.push(new Table({ width: { size: LARG, type: WidthType.DXA }, columnWidths: lw, rows: linhas }));

      const leg = [run('Menos  ', { size: 16, color: COR.cinza })];
      for (let i = 0; i < 5; i++) leg.push(run('      ', { size: 16, shading: { type: ShadingType.CLEAR, color: 'auto', fill: mixCor(0.18 + 0.82 * (i / 4)) } }));
      leg.push(run('  Mais        Contorno azul = problema mais frequente do mês', { size: 16, color: COR.cinza }));
      filhos.push(par(leg, { spacing: { before: 140 } }));
      if (mm.restoNomes.length) filhos.push(par(run(`«${OUTROS}» soma os tipos menos frequentes do ano: ${mm.restoNomes.join(', ')}.`, { size: 16, color: COR.cinza, italics: true }), { spacing: { before: 60 } }));
    }
  }

  // ----- Lista completa -----
  const w = [500, 1400, 1500, 1200, 1400, 1500, 850, 1100, 2900, 2788];
  const cabLista = ['Nº', 'Data', 'Nome', 'Ilha', 'Departamento', 'Problema', 'Prior.', 'Estado', 'Descrição', 'Solução'];
  const linhasLista = [new TableRow({ tableHeader: true, children: cabLista.map((h, i) =>
    celula(h, w[i], { bold: true, color: 'FFFFFF', fill: COR.navy, size: 16 })) })];
  rows.forEach((t, idx) => {
    const base = idx % 2 ? 'F8FAFC' : undefined;
    const se = corEstado(t.estado), sp = corPrio(t.prioridade);
    linhasLista.push(new TableRow({ cantSplit: true, children: [
      celula(t.id, w[0], { fill: base, size: 15, align: AlignmentType.CENTER }),
      celula(fData(t.data_criacao), w[1], { fill: base, size: 15 }),
      celula(t.nome, w[2], { fill: base, size: 15 }),
      celula(t.ilha, w[3], { fill: base, size: 15 }),
      celula(t.departamento, w[4], { fill: base, size: 15 }),
      celula(t.motivo, w[5], { fill: base, size: 15 }),
      celula(t.prioridade, w[6], { fill: sp.bg, color: sp.fg, bold: true, size: 15, align: AlignmentType.CENTER }),
      celula(t.estado, w[7], { fill: se.bg, color: se.fg, bold: true, size: 15, align: AlignmentType.CENTER }),
      celula(t.descricao || '', w[8], { fill: base, size: 15 }),
      celula(t.solucao || '—', w[9], { fill: base, size: 15 }),
    ] }));
  });
  filhos.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  filhos.push(titulo(`Lista completa de tickets (${d.total})`));
  filhos.push(new Table({ width: { size: LARG, type: WidthType.DXA }, columnWidths: w, rows: linhasLista }));

  // ----- Materiais requisitados (última página) -----
  {
    const mt = prepararMat(meta.materiais);
    filhos.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    filhos.push(titulo(`Materiais requisitados (${mt.total})`));
    filhos.push(texto(mt.total
      ? `${mt.unidades} unidade(s) em ${mt.total} requisição(ões)  ·  Pendentes: ${mt.pendentes}  ·  Em encomenda: ${mt.encomenda}  ·  Entregues: ${mt.entregues}`
      : 'Sem requisições de materiais neste período.'));
    if (mt.total) {
      const wm = [600, 1400, 3000, 700, 1700, 1200, 1900, 1400, 3238];
      const cabM = ['Nº', 'Data', 'Material', 'Qtd.', 'Departamento', 'Urgência', 'Requisitante', 'Estado', 'Observações'];
      const linhasM = [new TableRow({ tableHeader: true, children: cabM.map((h, i) =>
        celula(h, wm[i], { bold: true, color: 'FFFFFF', fill: COR.navy, size: 16, align: i === 0 || i === 3 ? AlignmentType.CENTER : AlignmentType.LEFT })) })];
      mt.lista.forEach((m, idx) => {
        const base = idx % 2 ? 'F8FAFC' : undefined;
        const su = corUrg(m.urgencia), se = corEstMat(m.estado || 'Pendente');
        linhasM.push(new TableRow({ cantSplit: true, children: [
          celula(m.id, wm[0], { fill: base, size: 15, align: AlignmentType.CENTER }),
          celula(fData(m.data_criacao, false), wm[1], { fill: base, size: 15 }),
          celula(m.material, wm[2], { fill: base, size: 15, bold: true }),
          celula(parseInt(m.quantidade, 10) || 1, wm[3], { fill: base, size: 15, align: AlignmentType.CENTER }),
          celula(m.departamento, wm[4], { fill: base, size: 15 }),
          celula(m.urgencia, wm[5], { fill: su.bg, color: su.fg, bold: true, size: 15, align: AlignmentType.CENTER }),
          celula(m.nome, wm[6], { fill: base, size: 15 }),
          celula(m.estado || 'Pendente', wm[7], { fill: se.bg, color: se.fg, bold: true, size: 15, align: AlignmentType.CENTER }),
          celula(m.observacoes || '—', wm[8], { fill: base, size: 15 }),
        ] }));
      });
      filhos.push(new Table({ width: { size: LARG, type: WidthType.DXA }, columnWidths: wm, rows: linhasM }));
    }
  }

  filhos.push(...require('./marcacoesServicos').blocosWord(meta));

  const doc = new Document({
    creator: 'Silmac Help Desk',
    title: 'Relatório de Tickets — Silmac Help Desk',
    styles: { default: { document: { run: { font: 'Calibri', size: 20 } } } },
    sections: [{
      properties: { page: {
        size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
        margin: { top: 850, bottom: 850, left: 850, right: 850 },
      } },
      footers: { default: new Footer({ children: [par([
        run('Silmac Help Desk · Relatório de tickets · Página ', { size: 16, color: COR.cinza }),
        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: COR.cinza, font: 'Calibri' }),
        run(' de ', { size: 16, color: COR.cinza }),
        new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: COR.cinza, font: 'Calibri' }),
      ], { alignment: AlignmentType.CENTER })] }) },
      children: filhos,
    }],
  });
  return Packer.toBuffer(doc);
}

// ============================================================
// PDF
// ============================================================
function gerarPDF(rows, meta) {
  const PDFDocument = require('pdfkit');
  const d = preparar(rows);
  const H = c => '#' + c;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', layout: 'landscape', margin: 30, bufferPages: true,
      info: { Title: 'Relatório de Tickets — Silmac Help Desk', Author: 'Silmac Help Desk' },
    });
    const partes = [];
    doc.on('data', c => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const PW = doc.page.width;
    const W = PW - 60;

    const pilula = (x, y, txt, s) => {
      doc.font('Helvetica-Bold').fontSize(8);
      const w = doc.widthOfString(txt) + 16;
      doc.roundedRect(x, y, w, 16, 8).fill(H(s.bg));
      doc.fillColor(H(s.fg)).text(txt, x + 8, y + 4.5, { lineBreak: false });
      return w;
    };

    // ---------- Página 1: capa + indicadores + explicação ----------
    doc.rect(0, 0, PW, 92).fill(H(COR.navy));
    doc.rect(0, 92, PW, 4).fill(H(COR.gold));
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(24).text('Relatório de Tickets', 30, 22, { lineBreak: false });
    doc.font('Helvetica').fontSize(11).fillColor('#E8D9BF').text('Silmac Help Desk · Apoio técnico em todo o arquipélago', 30, 54, { lineBreak: false });
    doc.fontSize(9).fillColor('#FFFFFF').text(`Gerado em ${meta.geradoEm} por ${meta.geradoPor}`, 30, 72, { lineBreak: false });
    doc.fontSize(9).fillColor('#FFFFFF').text(`Período: ${d.periodo}  ·  Filtro: ${meta.filtros}`, 30, 72, { width: W, align: 'right', lineBreak: false });

    const kpis = [['Total de tickets', d.total, COR.navy], ['Em aberto', d.abertos, 'B54708'], ['Resolvidos', d.resolvidos, '1E7B3F'], ['Prioridade alta', d.alta, 'B42318']];
    const gap = 14, cw = (W - gap * 3) / 4;
    kpis.forEach(([lab, val, cor], i) => {
      const x = 30 + i * (cw + gap);
      doc.roundedRect(x, 116, cw, 66, 6).fill(H(COR.claro));
      doc.rect(x, 116, 5, 66).fill(H(cor));
      doc.fillColor(H(COR.cinza)).font('Helvetica').fontSize(9).text(lab, x + 16, 127, { width: cw - 20, lineBreak: false });
      doc.fillColor(H(cor)).font('Helvetica-Bold').fontSize(26).text(String(val), x + 16, 142, { width: cw - 20, lineBreak: false });
    });

    let y = 205;
    doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(14).text('Como ler este relatório', 30, y, { lineBreak: false });
    doc.moveTo(30, y + 20).lineTo(30 + W, y + 20).lineWidth(1.2).strokeColor(H(COR.gold)).stroke();
    y += 30;
    doc.font('Helvetica').fontSize(10).fillColor(H(COR.texto));
    comoLer(meta).forEach(t => {
      doc.text(t, 30, y, { width: W });
      y = doc.y + 6;
    });

    y += 10;
    const colW = W / 2;
    doc.font('Helvetica-Bold').fontSize(11).fillColor(H(COR.navy));
    doc.text('Estados possíveis', 30, y, { lineBreak: false });
    doc.text('Prioridades', 30 + colW + 10, y, { lineBreak: false });
    let ye = y + 22, yp = y + 22;
    d.porEstado.forEach(([nome]) => {
      const s = corEstado(nome);
      const w = pilula(30, ye, nome, s);
      doc.font('Helvetica').fontSize(8.5).fillColor(H(COR.cinza)).text(DESC_ESTADO[norm(nome)] || '', 30 + w + 10, ye + 4, { width: colW - w - 20, lineBreak: false });
      ye += 24;
    });
    d.porPrio.forEach(([nome]) => {
      const s = corPrio(nome);
      const w = pilula(30 + colW + 10, yp, nome, s);
      doc.font('Helvetica').fontSize(8.5).fillColor(H(COR.cinza)).text(DESC_PRIO[norm(nome)] || '', 30 + colW + 10 + w + 10, yp + 4, { width: colW - w - 20, lineBreak: false });
      yp += 24;
    });

    // ---------- Página 2: gráficos ----------
    const barras = (x, y0, w, tit, dados, cor) => {
      doc.font('Helvetica-Bold').fontSize(11).fillColor(H(COR.navy)).text(tit, x, y0, { lineBreak: false });
      doc.moveTo(x, y0 + 16).lineTo(x + w, y0 + 16).lineWidth(1).strokeColor(H(COR.gold)).stroke();
      const max = Math.max(1, ...dados.map(a => a[1]));
      const labW = 130, valW = 80, barMax = w - labW - valW;
      dados.forEach(([nome, n], i) => {
        const yy = y0 + 26 + i * 20;
        const bw = Math.max(3, (barMax * n) / max);
        doc.font('Helvetica').fontSize(9).fillColor('#344054').text(String(nome), x, yy + 2, { width: labW - 8, lineBreak: false, ellipsis: true });
        doc.roundedRect(x + labW, yy, bw, 13, 3).fill(H(cor));
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#344054').text(`${n}  (${pct(n, d.total)})`, x + labW + bw + 6, yy + 2, { lineBreak: false });
      });
    };

    doc.addPage();
    doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(16).text('Resumo visual', 30, 30, { lineBreak: false });
    doc.font('Helvetica').fontSize(9).fillColor(H(COR.cinza)).text('Quanto maior a barra, mais tickets existem nessa categoria.', 30, 52, { lineBreak: false });
    const cw2 = (W - 30) / 2;
    const gx = [30, 30 + cw2 + 30];
    const graficos = [
      ['Por estado', d.porEstado, '2F6FA8'],
      ['Por prioridade', d.porPrio, 'C8A165'],
      ['Por ilha', d.porIlha.slice(0, 6), '2F6FA8'],
      ['Por departamento', d.porDep.slice(0, 6), 'C8A165'],
      ['Por tipo de problema', d.porTipo.slice(0, 6), '2F6FA8'],
      ['Evolução por mês', d.porMes.slice(-6), 'C8A165'],
    ];
    graficos.forEach(([tit, dados, cor], i) => {
      barras(gx[i % 2], 80 + Math.floor(i / 2) * 156, cw2, tit, dados.slice(0, 6), cor);
    });

    // ---------- Página: problemas por mês (omitida quando se exporta só um mês) ----------
    if (!meta.mes) {
      const mm = matrizMes(rows, meta.ano);
      doc.addPage();
      doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(16).text(`Problemas por mês — ${mm.ano}`, 30, 30, { lineBreak: false });
      doc.font('Helvetica').fontSize(9).fillColor(H(COR.cinza)).text('Quantos tickets entraram em cada mês, por tipo de problema. Quanto mais escura a célula, mais tickets. O contorno azul marca o problema mais frequente do mês.', 30, 52, { lineBreak: false });
      if (!mm.colunas.length) {
        doc.font('Helvetica').fontSize(11).fillColor(H(COR.texto)).text('Sem tickets neste ano.', 30, 90, { lineBreak: false });
      } else {
        const nc = mm.colunas.length;
        const mesW = 66, totW = 44, t1W = 104, t2W = 92;
        const cW = (W - mesW - totW - t1W - t2W) / nc;
        const y0 = 80, hh = 36, rh = 27;

        // cabeçalho
        doc.rect(30, y0, W, hh).fill(H(COR.navy));
        const cab = ['Mês', ...mm.colunas, 'Total', 'Mais frequente', '2.º mais frequente'];
        const lw = [mesW, ...mm.colunas.map(() => cW), totW, t1W, t2W];
        let hx = 30;
        cab.forEach((txt, i) => {
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
          const th = doc.heightOfString(txt, { width: lw[i] - 6 });
          doc.text(txt, hx + 3, y0 + (hh - th) / 2, { width: lw[i] - 6, align: i === 0 || i >= cab.length - 2 ? 'left' : 'center' });
          hx += lw[i];
        });

        // 12 meses
        mm.meses.forEach((m, r) => {
          const y = y0 + hh + r * rh;
          const vazio = m.total === 0;
          if (r % 2 === 1) doc.rect(30, y, W, rh).fill('#F8FAFC');
          doc.font('Helvetica-Bold').fontSize(9).fillColor(H(vazio ? 'A0A8B4' : COR.navy)).text(m.nome, 36, y + (rh - 10) / 2, { width: mesW - 8, lineBreak: false });

          m.celulas.forEach((n, i) => {
            const cx = 30 + mesW + i * cW;
            if (n > 0) doc.rect(cx, y, cW, rh).fill(H(mixCor(m.calor[i])));
            doc.font(m.destaque[i] ? 'Helvetica-Bold' : 'Helvetica').fontSize(n > 0 ? 10 : 9)
              .fillColor(H(n > 0 ? COR.navy : 'C5CCD6'))
              .text(n > 0 ? String(n) : '–', cx, y + (rh - 10) / 2, { width: cW, align: 'center', lineBreak: false });
            if (m.destaque[i]) doc.rect(cx + 1, y + 1, cW - 2, rh - 2).lineWidth(1.6).strokeColor('#2F6FA8').stroke();
          });

          const tx = 30 + mesW + nc * cW;
          doc.font('Helvetica-Bold').fontSize(10).fillColor(H(vazio ? 'A0A8B4' : COR.navy)).text(vazio ? '–' : String(m.total), tx, y + 5, { width: totW, align: 'center', lineBreak: false });
          if (!vazio) doc.roundedRect(tx + 6, y + rh - 8, Math.max(2, ((totW - 12) * m.total) / mm.maxTotal), 3, 1.5).fill(H(COR.gold));

          [0, 1].forEach(k => {
            const px = tx + totW + (k === 0 ? 0 : t1W);
            const w = k === 0 ? t1W : t2W;
            const it = m.top[k];
            if (!it) {
              doc.font('Helvetica').fontSize(8).fillColor('#C5CCD6').text('–', px + 4, y + (rh - 9) / 2, { width: w - 8, lineBreak: false });
              return;
            }
            const txt = `${it[0]} (${it[1]})`;
            doc.font(k === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor(H(k === 0 ? COR.navy : COR.cinza));
            const th = doc.heightOfString(txt, { width: w - 8 });
            doc.text(txt, px + 4, y + (rh - th) / 2, { width: w - 8 });
          });
          doc.moveTo(30, y + rh).lineTo(30 + W, y + rh).lineWidth(0.5).strokeColor(H(COR.linha)).stroke();
        });

        // linha de totais
        const yt = y0 + hh + 12 * rh;
        doc.rect(30, yt, W, 26).fill('#E8D9BF');
        doc.font('Helvetica-Bold').fontSize(9).fillColor(H(COR.navy)).text('Total', 36, yt + 8, { width: mesW - 8, lineBreak: false });
        mm.totaisCol.forEach((v, i) => doc.text(String(v), 30 + mesW + i * cW, yt + 8, { width: cW, align: 'center', lineBreak: false }));
        const tx2 = 30 + mesW + nc * cW;
        doc.text(String(mm.totalAno), tx2, yt + 8, { width: totW, align: 'center', lineBreak: false });
        [0, 1].forEach(k => {
          const it = mm.topAno[k];
          doc.font('Helvetica-Bold').fontSize(8).fillColor(H(COR.navy)).text(it ? `${it[0]} (${it[1]})` : '–', tx2 + totW + (k === 0 ? 0 : t1W) + 4, yt + 9, { width: (k === 0 ? t1W : t2W) - 8, lineBreak: false, ellipsis: true });
        });

        // legenda
        const yl = yt + 26 + 14;
        doc.font('Helvetica').fontSize(8).fillColor(H(COR.cinza)).text('Menos', 30, yl + 2, { lineBreak: false });
        for (let i = 0; i < 5; i++) doc.rect(62 + i * 22, yl, 22, 12).fill(H(mixCor(0.18 + 0.82 * (i / 4))));
        doc.font('Helvetica').fontSize(8).fillColor(H(COR.cinza)).text('Mais', 62 + 5 * 22 + 6, yl + 2, { lineBreak: false });
        doc.rect(250, yl, 22, 12).lineWidth(1.6).strokeColor('#2F6FA8').stroke();
        doc.font('Helvetica').fontSize(8).fillColor(H(COR.cinza)).text('Problema mais frequente do mês', 278, yl + 2, { lineBreak: false });
        let yn = yl + 20;
        doc.font('Helvetica').fontSize(8).fillColor(H(COR.cinza));
        if (mm.restoNomes.length) { doc.text(`«${OUTROS}» soma os tipos menos frequentes do ano: ${mm.restoNomes.join(', ')}.`, 30, yn, { width: W }); yn = doc.y + 4; }
        if (mm.foraDoAno) doc.text(`Nota: só entram tickets de ${mm.ano}; existem mais ${mm.foraDoAno} tickets de outros anos.`, 30, yn, { width: W });
      }
    }

    // ---------- Lista completa ----------
    const cols = [
      ['Nº', 28], ['Data', 62], ['Nome', 80], ['Ilha', 62], ['Departamento', 70],
      ['Problema', 80], ['Prior.', 44], ['Estado', 52], ['Descrição', 150], ['Solução', 154],
    ];
    const cabecalhoTabela = yy => {
      doc.rect(30, yy, W, 20).fill(H(COR.navy));
      let x = 30;
      cols.forEach(([nome, w]) => {
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF').text(nome, x + 4, yy + 6, { width: w - 8, lineBreak: false });
        x += w;
      });
      return yy + 20;
    };

    doc.addPage();
    doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(14).text(`Lista completa de tickets (${d.total})`, 30, 30, { lineBreak: false });
    let ty = cabecalhoTabela(52);

    rows.forEach((t, idx) => {
      const celulas = [
        String(t.id), fData(t.data_criacao), t.nome || '', t.ilha || '', t.departamento || '',
        t.motivo || '', t.prioridade || '', t.estado || '', t.descricao || '', t.solucao || '—',
      ];
      doc.font('Helvetica').fontSize(7.5);
      let alt = 0;
      celulas.forEach((txt, i) => { alt = Math.max(alt, doc.heightOfString(txt, { width: cols[i][1] - 8 })); });
      const rh = Math.max(18, alt + 8);

      if (ty + rh > doc.page.height - 45) {
        doc.addPage();
        ty = cabecalhoTabela(30);
      }
      if (idx % 2 === 1) doc.rect(30, ty, W, rh).fill('#F8FAFC');

      let x = 30;
      celulas.forEach((txt, i) => {
        const w = cols[i][1];
        if (i === 6 || i === 7) {
          const s = i === 6 ? corPrio(t.prioridade) : corEstado(t.estado);
          doc.rect(x, ty, w, rh).fill(H(s.bg));
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor(H(s.fg)).text(txt, x + 4, ty + 5, { width: w - 8 });
        } else {
          doc.font('Helvetica').fontSize(7.5).fillColor(H(COR.texto)).text(txt, x + 4, ty + 5, { width: w - 8 });
        }
        x += w;
      });
      doc.moveTo(30, ty + rh).lineTo(30 + W, ty + rh).lineWidth(0.5).strokeColor(H(COR.linha)).stroke();
      ty += rh;
    });

    // ---------- Última página: materiais requisitados ----------
    {
      const mt = prepararMat(meta.materiais);
      doc.addPage();
      doc.fillColor(H(COR.navy)).font('Helvetica-Bold').fontSize(14).text(`Materiais requisitados (${mt.total})`, 30, 30, { lineBreak: false });
      doc.font('Helvetica').fontSize(9).fillColor(H(COR.cinza)).text(
        mt.total
          ? `${mt.unidades} unidade(s) em ${mt.total} requisição(ões)  ·  Pendentes: ${mt.pendentes}  ·  Em encomenda: ${mt.encomenda}  ·  Entregues: ${mt.entregues}`
          : 'Sem requisições de materiais neste período.',
        30, 52, { lineBreak: false });

      if (mt.total) {
        const mcols = [['Nº', 28], ['Data', 56], ['Material', 150], ['Qtd.', 34], ['Departamento', 90],
          ['Urgência', 56], ['Requisitante', 100], ['Estado', 66], ['Observações', 202]];
        const cabM = yy => {
          doc.rect(30, yy, W, 20).fill(H(COR.navy));
          let hx = 30;
          mcols.forEach(([nome, w]) => {
            doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF').text(nome, hx + 4, yy + 6, { width: w - 8, lineBreak: false });
            hx += w;
          });
          return yy + 20;
        };
        let my = cabM(72);
        mt.lista.forEach((m, idx) => {
          const cel = [String(m.id), fData(m.data_criacao, false), m.material || '', String(parseInt(m.quantidade, 10) || 1),
            m.departamento || '', m.urgencia || '', m.nome || '', m.estado || 'Pendente', m.observacoes || '—'];
          doc.font('Helvetica').fontSize(7.5);
          let alt = 0;
          cel.forEach((txt, i) => { alt = Math.max(alt, doc.heightOfString(txt, { width: mcols[i][1] - 8 })); });
          const rhM = Math.max(18, alt + 8);
          if (my + rhM > doc.page.height - 45) {
            doc.addPage();
            my = cabM(30);
          }
          if (idx % 2 === 1) doc.rect(30, my, W, rhM).fill('#F8FAFC');
          let cx = 30;
          cel.forEach((txt, i) => {
            const w = mcols[i][1];
            if (i === 5 || i === 7) {
              const sc = i === 5 ? corUrg(m.urgencia) : corEstMat(m.estado || 'Pendente');
              doc.rect(cx, my, w, rhM).fill(H(sc.bg));
              doc.font('Helvetica-Bold').fontSize(7.5).fillColor(H(sc.fg)).text(txt, cx + 4, my + 5, { width: w - 8 });
            } else {
              doc.font(i === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor(H(COR.texto)).text(txt, cx + 4, my + 5, { width: w - 8 });
            }
            cx += w;
          });
          doc.moveTo(30, my + rhM).lineTo(30 + W, my + rhM).lineWidth(0.5).strokeColor(H(COR.linha)).stroke();
          my += rhM;
        });
      }
    }

    // ---------- Marcações e serviços ----------
    require('./marcacoesServicos').paginasPDF(doc, meta);

    // ---------- Rodapé com numeração ----------
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // evita que o rodapé crie uma página nova
      doc.font('Helvetica').fontSize(8).fillColor(H(COR.cinza))
        .text(`Silmac Help Desk · Relatório de tickets · Página ${i + 1} de ${range.count}`, 30, doc.page.height - 24, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

// ============================================================
// ROTAS EXPRESS
// ============================================================
const FORMATOS = {
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', gerar: gerarExcel },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', gerar: gerarWord },
  pdf: { mime: 'application/pdf', gerar: gerarPDF },
};

function registarRotasExportacao(app, db, requireAuth) {
  app.get('/tickets/export/:formato', requireAuth, async (req, res) => {
    const formato = String(req.params.formato || '').toLowerCase();
    const f = FORMATOS[formato];
    if (!f) return res.status(400).json({ error: 'Formato inválido. Usa xlsx, docx ou pdf.' });
    try {
      const filtros = normalizarFiltros(req.query);
      const rows = await buscarTickets(db, filtros);
      const agora = new Date();
      const meta = {
        geradoEm: `${fData(agora, true)}`,
        geradoPor: (req.session && req.session.username) || 'utilizador',
        filtros: textoFiltros(filtros),
        mes: filtros.mesValido ? filtros.mesValido.chave : null,
        ano: filtros.mesValido ? filtros.mesValido.ano
          : (/^\d{4}$/.test(req.query.ano || '') ? parseInt(req.query.ano, 10) : null), // tabela mês x problema: ?ano=2026
      };
      meta.marcacoes = await require('./marcacoesServicos').buscarMarcacoes(db, filtros);
      meta.servicos = await require('./marcacoesServicos').buscarServicos(db, filtros);
      meta.materiais = await buscarMateriais(db, filtros);   // mesmo filtro de período dos tickets
      const buf = await f.gerar(rows, meta);
      const nome = meta.mes
        ? `tickets-silmac-${meta.mes}.${formato}`
        : `tickets-silmac-${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}.${formato}`;
      res.set({
        'Content-Type': f.mime,
        'Content-Disposition': `attachment; filename="${nome}"`,
        'Content-Length': buf.length,
      });
      res.send(buf);
    } catch (e) {
      console.error('Erro ao exportar tickets:', e);
      res.status(500).json({ error: 'Erro ao exportar tickets' });
    }
  });
}

module.exports = { registarRotasExportacao, gerarExcel, gerarWord, gerarPDF };

// ============================================================
// MODO DEMO:  node exportTickets.js --demo
// ============================================================
if (require.main === module && process.argv.includes('--demo')) {
  const fs = require('fs');
  const nomes = ['Jaciana', 'Joana Mota', 'Maria Alves', 'Sandra', 'Jerry', 'Tiziana Aniceto'];
  const ilhas = ['Santiago', 'São Vicente', 'Fogo', 'Santo Antão'];
  const tipos = ['VPN', 'Email não funciona', 'Hardware', 'Internet/Rede', 'Senha', 'Outro', 'Primavera', 'Silgest', 'Software', 'Telefone'];
  const prios = ['Alta', 'Media', 'Baixa'];
  const estados = ['Aberto', 'Resolvido', 'Em andamento'];
  const demo = Array.from({ length: 150 }, (_, i) => ({
    id: 150 - i, nome: nomes[i % 6], contacto: '', anydesk: '', departamento: ['Comercial', 'Financeiro', 'RH', 'Outro'][i % 4],
    ilha: ilhas[i % 4], motivo: tipos[(i * 7 + (i >> 2) + (i % 5 === 0 ? 3 : 0)) % tipos.length], prioridade: prios[i % 3], estado: estados[i % 3],
    descricao: 'Descrição de exemplo do problema número ' + (150 - i) + ', com algum texto para testar a quebra de linha na tabela.',
    solucao: i % 3 === 1 ? 'Solução de exemplo aplicada pela equipa de TI.' : null,
    data_criacao: new Date(2026, (i * 5 + (i % 3)) % 11, 1 + ((i * 3) % 27), 8 + (i % 8), (i * 7) % 60),
  }));
  const meta = { geradoEm: fData(new Date()), geradoPor: 'demo', filtros: 'todos os tickets', materiais: [
    { id: 3, material: 'Cabo HDMI', departamento: 'Comercial', urgencia: 'Urgente', nome: 'Joana Mota', quantidade: 2, observacoes: 'Sala de reuniões', estado: 'Pendente', data_criacao: new Date(2026, 10, 24, 9, 30) },
    { id: 2, material: 'Teclado', departamento: 'Financeiro', urgencia: 'Normal', nome: 'Maria Alves', quantidade: 1, observacoes: null, estado: 'Em Encomenda', data_criacao: new Date(2026, 10, 12, 14, 5) },
    { id: 1, material: 'Memória RAM', departamento: 'Informática / TI', urgencia: 'Baixa', nome: 'Jerry', quantidade: 4, observacoes: 'DDR4 8GB', estado: 'Entregue', data_criacao: new Date(2026, 9, 30, 11, 0) },
  ] };
  (async () => {
    fs.writeFileSync('demo-tickets.xlsx', await gerarExcel(demo, meta));
    fs.writeFileSync('demo-tickets.docx', await gerarWord(demo, meta));
    fs.writeFileSync('demo-tickets.pdf', await gerarPDF(demo, meta));
    console.log('Criados: demo-tickets.xlsx, demo-tickets.docx, demo-tickets.pdf');
  })().catch(e => { console.error(e); process.exit(1); });
}
