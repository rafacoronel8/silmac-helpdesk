#!/usr/bin/env python3
# Acrescenta ao exportTickets.js uma ÚLTIMA página/folha com os materiais requisitados
# (Excel: folha "Materiais" | Word: última página | PDF: última página).
# Respeita o filtro de mês do menu Exportar. Faz backup: exportTickets.js.bak-mat
#
# Uso (dentro de /usr/silmac-helpdesk):   python3 patch_materiais.py
import shutil, subprocess, sys

P = 'exportTickets.js'
s = open(P, encoding='utf-8').read()
if 'buscarMateriais' in s:
    sys.exit('Já instalado (buscarMateriais já existe no exportTickets.js).')


def ins_before(txt, marker, block):
    n = txt.count(marker)
    if n != 1:
        sys.exit('ERRO: marcador encontrado %d vez(es) (esperado 1): %s' % (n, marker.strip()[:70]))
    return txt.replace(marker, block + marker, 1)


# ───────────────────────── 1) dados + helpers ─────────────────────────
BLOCO_DADOS = r'''// ============================================================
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

'''
s = ins_before(s, 'function buscarTickets(db, q) {', BLOCO_DADOS)


# ───────────────────────── 2) Excel: folha final ─────────────────────────
BLOCO_XLSX = r'''  // ---------- Folha final: Materiais requisitados ----------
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

'''
s = ins_before(s, '  return Buffer.from(await wb.xlsx.writeBuffer());', BLOCO_XLSX)


# ───────────────────────── 3) Word: última página ─────────────────────────
BLOCO_DOCX = r'''  // ----- Materiais requisitados (última página) -----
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

'''
s = ins_before(s, '  const doc = new Document({', BLOCO_DOCX)


# ───────────────────────── 4) PDF: última página ─────────────────────────
BLOCO_PDF = r'''    // ---------- Última página: materiais requisitados ----------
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

'''
s = ins_before(s, '    // ---------- Rodapé com numeração ----------', BLOCO_PDF)


# ───────────────────────── 5) rota: ir buscar os materiais ─────────────────────────
s = ins_before(s, '      const buf = await f.gerar(rows, meta);',
               '      meta.materiais = await buscarMateriais(db, filtros);   // mesmo filtro de período dos tickets\n')


# ───────────────────────── 6) modo demo (opcional) ─────────────────────────
demo_old = "const meta = { geradoEm: fData(new Date()), geradoPor: 'demo', filtros: 'todos os tickets' };"
demo_new = ("const meta = { geradoEm: fData(new Date()), geradoPor: 'demo', filtros: 'todos os tickets', materiais: [\n"
            "    { id: 3, material: 'Cabo HDMI', departamento: 'Comercial', urgencia: 'Urgente', nome: 'Joana Mota', quantidade: 2, observacoes: 'Sala de reuniões', estado: 'Pendente', data_criacao: new Date(2026, 10, 24, 9, 30) },\n"
            "    { id: 2, material: 'Teclado', departamento: 'Financeiro', urgencia: 'Normal', nome: 'Maria Alves', quantidade: 1, observacoes: null, estado: 'Em Encomenda', data_criacao: new Date(2026, 10, 12, 14, 5) },\n"
            "    { id: 1, material: 'Memória RAM', departamento: 'Informática / TI', urgencia: 'Baixa', nome: 'Jerry', quantidade: 4, observacoes: 'DDR4 8GB', estado: 'Entregue', data_criacao: new Date(2026, 9, 30, 11, 0) },\n"
            "  ] };")
if s.count(demo_old) == 1:
    s = s.replace(demo_old, demo_new, 1)

# ───────────────────────── gravar + validar ─────────────────────────
shutil.copy(P, P + '.bak-mat')
open(P, 'w', encoding='utf-8').write(s)

chk = subprocess.run(['node', '--check', P], capture_output=True, text=True)
if chk.returncode != 0:
    shutil.copy(P + '.bak-mat', P)
    print(chk.stderr)
    sys.exit('ERRO de sintaxe — o ficheiro original foi restaurado.')

print('OK — exportTickets.js atualizado (backup: exportTickets.js.bak-mat).')
print('Falta só reiniciar:  pm2 restart silmac-helpdesk')
