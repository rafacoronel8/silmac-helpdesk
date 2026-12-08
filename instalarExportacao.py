#!/usr/bin/env python3
# instalarExportacao.py — liga a exportação (Excel/Word/PDF) ao Silmac Help Desk
# Uso (na pasta do projeto, ex.: /usr/silmac-helpdesk):  python3 instalarExportacao.py
# - acrescenta 2 linhas ao server.js, se ainda não existirem (cópia server.js.bak-export)
# - põe/atualiza o botão "Exportar" (com escolha de mês) ao lado de "Novo Ticket" em private/tickets.html
#   (cópia tickets.html.bak-export)
# Pode ser corrido mais do que uma vez: não duplica nada; se o botão já existir, é substituído pela versão nova.

import os
import re
import shutil
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(BASE, 'server.js')
HTML = os.path.join(BASE, 'private', 'tickets.html')
EXPORT = os.path.join(BASE, 'exportTickets.js')

for f in (SERVER, HTML, EXPORT):
    if not os.path.exists(f):
        sys.exit('Ficheiro não encontrado: ' + f + '\nCorre este script dentro da pasta do projeto, com o exportTickets.js lá.')

def guardar_copia(caminho):
    # só cria a cópia na primeira vez, para não perder o ficheiro original
    copia = caminho + '.bak-export'
    if not os.path.exists(copia):
        shutil.copy(caminho, copia)


BOTAO = '''<!-- EXPORTAR TICKETS (Excel / Word / PDF) -->
            <div class="exp-wrap" id="expWrap">
                <button type="button" class="btn-new-ticket exp-btn" id="expBtn">
                    <i class="fas fa-file-export"></i>
                    Exportar
                    <i class="fas fa-chevron-down" style="font-size:10px;"></i>
                </button>
                <div class="exp-menu" id="expMenu">
                    <div class="exp-periodo">
                        <div class="exp-label"><i class="fas fa-calendar-alt"></i> O que exportar?</div>
                        <div class="exp-row">
                            <select id="expMes" aria-label="Período">
                                <option value="">Todos os tickets</option>
                                <option value="01">Janeiro</option>
                                <option value="02">Fevereiro</option>
                                <option value="03">Março</option>
                                <option value="04">Abril</option>
                                <option value="05">Maio</option>
                                <option value="06">Junho</option>
                                <option value="07">Julho</option>
                                <option value="08">Agosto</option>
                                <option value="09">Setembro</option>
                                <option value="10">Outubro</option>
                                <option value="11">Novembro</option>
                                <option value="12">Dezembro</option>
                            </select>
                            <select id="expAno" aria-label="Ano" disabled></select>
                        </div>
                        <div class="exp-hint" id="expHint">A exportar: todos os tickets</div>
                    </div>
                    <a class="exp-item exp-xlsx" data-base="/tickets/export/xlsx" href="/tickets/export/xlsx">
                        <i class="fas fa-file-excel"></i><span>Excel (.xlsx)<small>Resumo + lista com filtros</small></span>
                    </a>
                    <a class="exp-item exp-docx" data-base="/tickets/export/docx" href="/tickets/export/docx">
                        <i class="fas fa-file-word"></i><span>Word (.docx)<small>Relatório para editar e imprimir</small></span>
                    </a>
                    <a class="exp-item exp-pdf" data-base="/tickets/export/pdf" href="/tickets/export/pdf">
                        <i class="fas fa-file-pdf"></i><span>PDF (.pdf)<small>Relatório com gráficos</small></span>
                    </a>
                </div>
            </div>
            <style>
                .exp-wrap { position: relative; display: inline-block; }
                .exp-menu {
                    display: none; position: absolute; right: 0; top: calc(100% + 8px); z-index: 1000; min-width: 290px;
                    background: #fff; border: 1px solid #DDE3EA; border-top: 3px solid #C8A165; border-radius: 10px;
                    box-shadow: 0 10px 30px rgba(16,24,40,.22); overflow: hidden; text-align: left;
                }
                .exp-wrap.open .exp-menu { display: block; }
                .exp-periodo { padding: 14px 16px; background: #F8FAFC; border-bottom: 1px solid #E4E7EC; }
                .exp-label { font-size: 12px; font-weight: 600; color: #0B2A45; margin-bottom: 8px; text-transform: uppercase; letter-spacing: .4px; }
                .exp-label i { color: #C8A165; margin-right: 6px; }
                .exp-row { display: flex; gap: 8px; }
                .exp-row select {
                    flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid #D0D5DD; border-radius: 8px;
                    background: #fff; color: #1D2939; font-size: 13px; font-family: inherit;
                }
                .exp-row select:disabled { background: #F2F4F7; color: #98A2B3; }
                #expAno { max-width: 86px; }
                .exp-hint { margin-top: 8px; font-size: 12px; color: #667085; }
                .exp-item {
                    display: flex; align-items: center; gap: 12px; padding: 12px 16px;
                    color: #1D2939; text-decoration: none; font-size: 14px; border-bottom: 1px solid #F2F4F7;
                }
                .exp-item:last-child { border-bottom: 0; }
                .exp-item:hover { background: #F3F5F8; }
                .exp-item i { font-size: 20px; width: 22px; text-align: center; }
                .exp-item small { display: block; color: #667085; font-size: 12px; margin-top: 1px; }
                .exp-xlsx i { color: #1E7B3F; } .exp-docx i { color: #1D4ED8; } .exp-pdf i { color: #B42318; }
            </style>
            <script>
                (function () {
                    var wrap = document.getElementById('expWrap');
                    var btn = document.getElementById('expBtn');
                    var menu = document.getElementById('expMenu');
                    var selMes = document.getElementById('expMes');
                    var selAno = document.getElementById('expAno');
                    var hint = document.getElementById('expHint');
                    var NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

                    var anoAtual = new Date().getFullYear();
                    for (var a = anoAtual; a >= anoAtual - 3; a--) {
                        var o = document.createElement('option');
                        o.value = a; o.textContent = a;
                        selAno.appendChild(o);
                    }

                    function atualizar() {
                        var escolheuMes = selMes.value !== '';
                        selAno.disabled = !escolheuMes;
                        var qs = escolheuMes ? '?mes=' + selAno.value + '-' + selMes.value : '';
                        hint.textContent = escolheuMes
                            ? 'A exportar: ' + NOMES[parseInt(selMes.value, 10) - 1] + ' de ' + selAno.value
                            : 'A exportar: todos os tickets';
                        wrap.querySelectorAll('.exp-item').forEach(function (a) {
                            a.href = a.getAttribute('data-base') + qs;
                        });
                    }
                    selMes.addEventListener('change', atualizar);
                    selAno.addEventListener('change', atualizar);
                    atualizar();

                    btn.addEventListener('click', function (e) { e.stopPropagation(); wrap.classList.toggle('open'); });
                    menu.addEventListener('click', function (e) { e.stopPropagation(); });
                    document.addEventListener('click', function () { wrap.classList.remove('open'); });
                    wrap.querySelectorAll('.exp-item').forEach(function (a) {
                        a.addEventListener('click', function () {
                            var antes = btn.innerHTML;
                            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A gerar...';
                            setTimeout(function () { btn.innerHTML = antes; wrap.classList.remove('open'); }, 4000);
                        });
                    });
                })();
            </script>
            <!-- /EXPORTAR TICKETS -->'''

# ---------- server.js ----------
s = open(SERVER, encoding='utf8').read()
if 'registarRotasExportacao' in s:
    print('server.js: já tinha a exportação (nada a fazer).')
else:
    ancora_req = "const rateLimit = require('express-rate-limit');"
    if ancora_req not in s:
        sys.exit("server.js: não encontrei a linha do express-rate-limit. Envia-me o ficheiro para eu ajustar.")
    guardar_copia(SERVER)
    s = s.replace(ancora_req, ancora_req + "\nconst { registarRotasExportacao } = require('./exportTickets');", 1)
    chamada = "// =======================\n// EXPORTAR TICKETS (Excel / Word / PDF)\n// =======================\nregistarRotasExportacao(app, db, requireAuth);\n\n"
    m = re.search(r'// =+\r?\n// SERVER\r?\n', s)
    if m:
        s = s[:m.start()] + chamada + s[m.start():]
    elif 'const PORT = process.env.PORT' in s:
        s = s.replace('const PORT = process.env.PORT', chamada + 'const PORT = process.env.PORT', 1)
    else:
        sys.exit('server.js: não encontrei onde ligar as rotas (bloco SERVER).')
    open(SERVER, 'w', encoding='utf8').write(s)
    print('server.js: exportação ligada (cópia em server.js.bak-export).')

# ---------- tickets.html ----------
h = open(HTML, encoding='utf8').read()
bloco_antigo = re.search(r'<!-- EXPORTAR TICKETS \(Excel / Word / PDF\) -->[\s\S]*?</script>(?:\s*<!-- /EXPORTAR TICKETS -->)?', h)
if bloco_antigo:
    guardar_copia(HTML)
    h = h[:bloco_antigo.start()] + BOTAO + h[bloco_antigo.end():]
    open(HTML, 'w', encoding='utf8').write(h)
    print('tickets.html: botão "Exportar" atualizado (agora com escolha de mês). Cópia em tickets.html.bak-export.')
else:
    m = re.search(r'<button class="btn-new-ticket"[^>]*>[\s\S]*?</button>', h)
    if not m:
        sys.exit('tickets.html: não encontrei o botão "Novo Ticket". Envia-me o ficheiro para eu ajustar.')
    guardar_copia(HTML)
    h = h[:m.end()] + '\n            ' + BOTAO + h[m.end():]
    open(HTML, 'w', encoding='utf8').write(h)
    print('tickets.html: botão "Exportar" colocado ao lado de "Novo Ticket" (cópia em tickets.html.bak-export).')

print('\nFalta só: pm2 restart silmac-helpdesk   e   Ctrl+F5 no dashboard.')
