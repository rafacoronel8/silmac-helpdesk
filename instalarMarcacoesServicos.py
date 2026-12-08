#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Instala os botões "Marcações" e "Serviços" no Silmac Help Desk.

Como usar (na pasta do projeto, ex.: /usr/silmac-helpdesk):
    1. Copia para essa pasta os 4 ficheiros:
         marcacoesServicos.js, marcacoes.js, servicos.js, instalarMarcacoesServicos.py
    2. python3 instalarMarcacoesServicos.py
    3. pm2 restart silmac-helpdesk

O script:
  - move marcacoes.js e servicos.js para public/js/
  - altera server.js, exportTickets.js e private/tickets.html
  - guarda cópia de segurança de cada um (*.bak-marcacoes)
  - pode ser corrido mais de uma vez (não duplica nada)
  - se algum ponto de inserção não for encontrado, não altera NENHUM ficheiro
"""
import os
import shutil
import sys

BASE = os.path.dirname(os.path.abspath(__file__))


def caminho(*partes):
    return os.path.join(BASE, *partes)


def ler(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


# (marca de "já aplicado", ponto de inserção (tem de existir 1 vez), texto novo)
SERVER = [
    ('marcacoesServicos',
     'registarRotasExportacao(app, db, requireAuth);',
     "registarRotasExportacao(app, db, requireAuth);\n\n"
     "// =======================\n"
     "// MARCAÇÕES DE TRABALHOS + SERVIÇOS (visitas técnicas / fichas de assistência)\n"
     "// =======================\n"
     "require('./marcacoesServicos').registarRotas(app, db, requireAuth);"),
]

EXPORT = [
    ('buscarMarcacoes(db',
     'meta.materiais = await buscarMateriais(db, filtros);',
     "meta.marcacoes = await require('./marcacoesServicos').buscarMarcacoes(db, filtros);\n"
     "      meta.servicos = await require('./marcacoesServicos').buscarServicos(db, filtros);\n"
     "      meta.materiais = await buscarMateriais(db, filtros);"),
    ('adicionarFolhasExcel(wb',
     'return Buffer.from(await wb.xlsx.writeBuffer());',
     "require('./marcacoesServicos').adicionarFolhasExcel(wb, meta);\n\n"
     "  return Buffer.from(await wb.xlsx.writeBuffer());"),
    ('blocosWord(meta)',
     'const doc = new Document({',
     "filhos.push(...require('./marcacoesServicos').blocosWord(meta));\n\n"
     "  const doc = new Document({"),
    ('paginasPDF(doc',
     '// ---------- Rodapé com numeração ----------',
     "// ---------- Marcações e serviços ----------\n"
     "    require('./marcacoesServicos').paginasPDF(doc, meta);\n\n"
     "    // ---------- Rodapé com numeração ----------"),
]

HTML = [
    ('marcacoesModule.open()',
     '<!-- EXPORTAR TICKETS (Excel / Word / PDF) -->',
     '<!-- MARCAÇÕES e SERVIÇOS -->\n'
     '            <button type="button" class="btn-new-ticket" onclick="marcacoesModule.open()">\n'
     '                <i class="fas fa-calendar-check"></i>\n'
     '                Marcações\n'
     '            </button>\n'
     '            <button type="button" class="btn-new-ticket" onclick="servicosModule.open()">\n'
     '                <i class="fas fa-clipboard-check"></i>\n'
     '                Serviços\n'
     '            </button>\n'
     '            <!-- EXPORTAR TICKETS (Excel / Word / PDF) -->'),
    ('/js/marcacoes.js',
     '<script src="/js/links.js"></script>',
     '<script src="/js/links.js"></script>\n'
     '<script src="/js/marcacoes.js"></script>\n'
     '<script src="/js/servicos.js"></script>'),
]

FICHEIROS = [
    (('server.js',), SERVER),
    (('exportTickets.js',), EXPORT),
    (('private', 'tickets.html'), HTML),
]


def main():
    # 1) ficheiros novos
    if not os.path.exists(caminho('marcacoesServicos.js')):
        sys.exit('ERRO: falta marcacoesServicos.js nesta pasta.')
    for nome in ('marcacoes.js', 'servicos.js'):
        destino = caminho('public', 'js', nome)
        origem = caminho(nome)
        if os.path.exists(origem):
            os.makedirs(os.path.dirname(destino), exist_ok=True)
            shutil.move(origem, destino)
            print(f'  + movido {nome} -> public/js/')
        elif not os.path.exists(destino):
            sys.exit(f'ERRO: não encontrei {nome} (nem aqui, nem em public/js/).')

    # 2) calcular todas as alterações primeiro (tudo ou nada)
    novos = []
    for partes, edicoes in FICHEIROS:
        p = caminho(*partes)
        if not os.path.exists(p):
            sys.exit(f'ERRO: não encontrei {p}. Corre o script dentro da pasta do projeto.')
        texto = ler(p)
        original = texto
        print(partes[-1] + ':')
        for marca, ancora, novo in edicoes:
            if marca in texto:
                print(f'  - já aplicado ({marca})')
                continue
            n = texto.count(ancora)
            if n != 1:
                sys.exit(f'ERRO em {p}: ponto de inserção "{ancora}" encontrado {n} vez(es) (esperava 1). '
                         'Nenhum ficheiro foi alterado.')
            texto = texto.replace(ancora, novo)
            print(f'  + aplicado ({marca})')
        if texto != original:
            novos.append((p, texto))

    # 3) gravar com cópia de segurança
    for p, texto in novos:
        bak = p + '.bak-marcacoes'
        if not os.path.exists(bak):
            shutil.copy2(p, bak)
        with open(p, 'w', encoding='utf-8') as f:
            f.write(texto)

    print('\nConcluído. Falta só reiniciar:  pm2 restart silmac-helpdesk')


if __name__ == '__main__':
    main()
