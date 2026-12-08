// public/js/servicos.js — botão "Serviços": visitas técnicas e fichas de assistência
// Cria o seu próprio modal e estilos; só precisa de ser carregado em tickets.html.
(function () {
    'use strict';

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const KEY = 'silmac-sec-servicos';
    const V = 'Visita', A = 'Assistência';
    const BOTH = [V, A];

    // Campos do formulário (espelham as fichas em papel). t = tipos em que o campo aparece
    const CAMPOS = [
        { k: 'numero', l: 'Nº da ficha', p: 'Ex: 100/26', t: BOTH },
        { k: 'data_servico', l: 'Data', type: 'date', t: BOTH },
        { k: 'seccao', l: 'Secção', t: [V] },
        { k: 'cliente', l: 'Nome do cliente', req: true, t: BOTH },
        { k: 'responsavel', l: 'Responsável', t: [V] },
        { k: 'contacto', l: 'Contacto(s)', t: BOTH },
        { k: 'local_visita', l: 'Local da visita', t: [V] },
        { k: 'tipo_visita', l: 'Tipo de visita', t: [V] },
        { k: 'pontos_fortes', l: 'Pontos fortes (avaliação da envolvente interna)', type: 'textarea', full: true, t: [V] },
        { k: 'pontos_fracos', l: 'Pontos fracos (avaliação da envolvente interna)', type: 'textarea', full: true, t: [V] },
        { k: 'propostas', l: 'Proposta(s) a apresentar ao cliente', type: 'textarea', full: true, t: [V] },
        { k: 'num_cliente', l: 'Nº de cliente', t: [A] },
        { k: 'tipo_sistema', l: 'Tipo de sistema', t: [A] },
        { k: 'ligado_central', l: 'Ligado à central', type: 'check', t: [A] },
        { k: 'data_reclamacao', l: 'Data da reclamação', type: 'date', t: [A] },
        { k: 'origem_nome', l: 'Origem da reclamação — nome', t: [A] },
        { k: 'origem_contacto', l: 'Origem da reclamação — contacto', t: [A] },
        { k: 'modo', l: 'Modo', type: 'select', opts: ['Telefone', 'E-mail', 'Relatório de eventos', 'Contacto presencial'], t: [A] },
        { k: 'descricao', l: 'Descrição da reclamação do cliente', type: 'textarea', full: true, t: [A] },
        { k: 'acao_tomada', l: 'Ação tomada', type: 'textarea', full: true, t: [A] },
        { k: 'folha_servico', l: 'Folha de serviço Nº', t: [A] },
        { k: 'conclusao', l: 'Conclusão', type: 'select', opts: ['Resolvida', 'Não resolvida'], t: [A] },
        { k: 'tecnico', l: 'Técnico', t: [A] },
        { k: 'observacoes', l: 'Observações', type: 'textarea', full: true, t: BOTH }
    ];

    const CSS = `
    .sv-section { margin-top: 24px; }
    .sv-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px; cursor: pointer; user-select: none; }
    .sv-head-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
    .sv-small { padding: 7px 12px; font-size: 12px; }
    .sv-chev { transition: transform .2s; opacity: .7; }
    .sv-section.collapsed .sv-chev { transform: rotate(-90deg); }
    .sv-section.collapsed .sv-body { display: none; }
    .sv-body { padding: 0 18px 16px; border-top: 1px solid var(--border, #E4E7EC); }
    .modal-card.sv-card { max-width: 1000px; width: 96%; max-height: 90vh; overflow: auto; }
    .sv-toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin: 4px 0 14px; }
    .sv-toolbar input, .sv-toolbar select { padding: 8px 10px; border: 1px solid var(--border, #DDE3EA); border-radius: 8px; font-family: inherit; font-size: 13px; background: var(--card, #fff); color: inherit; }
    .sv-toolbar input { flex: 1; min-width: 160px; }
        .sv-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .sv-visita { background: #DBEAFE; color: #1D4ED8; } .sv-assist { background: #EBDDF5; color: #7A3E9D; }
    .sv-ok { background: #DCF2E4; color: #1E7B3F; } .sv-nok { background: #FDE2E2; color: #B42318; }
    .sv-cell { max-width: 300px; white-space: normal; }
    .sv-icon-btn { border: 0; background: transparent; cursor: pointer; font-size: 14px; padding: 4px 8px; color: inherit; }
    .sv-icon-btn.del { color: #B42318; }
    .sv-check { display: flex; align-items: center; gap: 8px; padding-top: 6px; }
    .sv-check input { width: 18px; height: 18px; }
    .sv-erro { color: #B42318; font-size: 13px; margin-top: 8px; min-height: 18px; }
    .sv-sub { font-size: 13px; opacity: .75; margin: -4px 0 12px; }
    `;

    const campoHtml = c => {
        const id = 'sv_' + c.k;
        let ctrl;
        if (c.type === 'textarea') ctrl = `<textarea id="${id}" rows="3" placeholder="${esc(c.p || '')}"></textarea>`;
        else if (c.type === 'select') ctrl = `<select id="${id}"><option value="">—</option>${c.opts.map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
        else if (c.type === 'check') ctrl = `<div class="sv-check"><input type="checkbox" id="${id}"><span>Sim</span></div>`;
        else ctrl = `<input type="${c.type || 'text'}" id="${id}" placeholder="${esc(c.p || '')}">`;
        return `<div class="form-group${c.full ? ' form-group-full' : ''}" data-t="${c.t.join('|')}">
                  <label>${esc(c.l)}${c.req ? ' <span class="req">*</span>' : ''}</label>${ctrl}
                </div>`;
    };

    const SECCAO = `
    <div class="panel sv-section collapsed" id="svSection">
      <div class="sv-head" onclick="servicosModule.toggle()">
        <div class="panel-title">
          <i class="fas fa-clipboard-check" style="color:var(--accent);font-size:14px;"></i>
          Serviços — Visitas Técnicas e Fichas de Assistência
          <span class="panel-count" id="svCount">0</span>
        </div>
        <div class="sv-head-actions">
          <button type="button" class="btn-primary sv-small" onclick="event.stopPropagation();servicosModule.novo('Visita')"><i class="fas fa-route"></i> Nova visita técnica</button>
          <button type="button" class="btn-primary sv-small" onclick="event.stopPropagation();servicosModule.novo('Assistência')"><i class="fas fa-tools"></i> Nova ficha de assistência</button>
          <i class="fas fa-chevron-down sv-chev"></i>
        </div>
      </div>
      <div class="sv-body">
        <div class="sv-toolbar">
          <input type="text" id="svBusca" placeholder="Pesquisar por cliente, local, descrição..." oninput="servicosModule.render()">
          <select id="svFiltroTipo" onchange="servicosModule.render()">
            <option value="">Visitas e assistências</option>
            <option value="Visita">Só visitas técnicas</option>
            <option value="Assistência">Só fichas de assistência</option>
          </select>
        </div>
        <div style="overflow-x:auto;">
          <table class="materials-table">
            <thead><tr>
              <th>Tipo</th><th>Nº</th><th>Data</th><th>Cliente</th><th>Local / Sistema</th><th>Resumo</th><th>Conclusão</th><th></th>
            </tr></thead>
            <tbody id="svBody"></tbody>
          </table>
        </div>
      </div>
    </div>`;

    const MODAL = `
    <div id="svModal" class="modal-overlay">
      <div class="modal-card modal-card-wide sv-card">
        <div class="modal-title">
          <i class="fas fa-clipboard-check" style="color:var(--accent);margin-right:8px;"></i>
          <span id="svTitulo">Serviço</span>
        </div>
        <div class="form-grid">${CAMPOS.map(campoHtml).join('')}</div>
        <div class="sv-erro" id="svErro"></div>
        <div class="modal-actions" style="margin-top:8px;">
          <button class="btn-primary" onclick="servicosModule.guardar()"><i class="fas fa-save"></i> Guardar</button>
          <button class="btn-cancel" onclick="servicosModule.fechar()">Cancelar</button>
        </div>
      </div>
    </div>`;

    async function api(url, opt) {
        const r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' }, cache: 'no-store' }, opt));
        if (r.status === 401) { window.location.href = '/'; throw new Error('Sessão expirada'); }
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Erro no servidor');
        return d;
    }

    const el = id => document.getElementById(id);
    const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const br = s => (s ? s.split('-').reverse().join('/') : '—');
    const corta = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; };

    const s = window.servicosModule = {
        lista: [],
        tipo: V,
        editId: null,

        init() {
            const st = document.createElement('style');
            st.textContent = CSS;
            document.head.appendChild(st);

            // por baixo dos tickets (e das marcações), antes da secção de materiais
            const mat = document.querySelector('.materials-section');
            if (mat) mat.insertAdjacentHTML('beforebegin', SECCAO);
            else (document.querySelector('.page') || document.body).insertAdjacentHTML('beforeend', SECCAO);
            document.body.insertAdjacentHTML('beforeend', MODAL);

            let aberto = false;
            try { aberto = localStorage.getItem(KEY) === 'aberto'; } catch (e) {}
            el('svSection').classList.toggle('collapsed', !aberto);

            el('svModal').addEventListener('click', e => { if (e.target === el('svModal')) s.fechar(); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') s.fechar(); });
            s.carregar();
        },

        // chamado pelo botão do topo: abre a secção e desloca a página até lá
        open() {
            s.expandir(true);
            el('svSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        toggle() { s.expandir(el('svSection').classList.contains('collapsed')); },
        expandir(abrir) {
            el('svSection').classList.toggle('collapsed', !abrir);
            try { localStorage.setItem(KEY, abrir ? 'aberto' : 'fechado'); } catch (e) {}
            if (abrir) s.carregar();
        },
        fechar() { el('svModal').classList.remove('open'); },

        async carregar() {
            try {
                s.lista = await api('/api/servicos');
                s.render();
            } catch (e) {
                el('svBody').innerHTML = `<tr><td colspan="8" class="table-empty">${esc(e.message)}</td></tr>`;
            }
        },

        render() {
            const q = (el('svBusca').value || '').toLowerCase();
            const ft = el('svFiltroTipo').value;
            const rows = s.lista.filter(r =>
                (!ft || r.tipo === ft) &&
                (!q || [r.cliente, r.local_visita, r.tipo_sistema, r.descricao, r.acao_tomada, r.propostas, r.numero, r.responsavel, r.origem_nome]
                    .join(' ').toLowerCase().includes(q)));
            el('svCount').textContent = s.lista.length;

            if (!rows.length) {
                el('svBody').innerHTML = '<tr><td colspan="8" class="table-empty"><i class="fas fa-folder-open"></i><p>Nenhum serviço encontrado.</p></td></tr>';
                return;
            }
            el('svBody').innerHTML = rows.map(r => {
                const visita = r.tipo === V;
                const data = r.data_servico_str || '';
                const concl = r.conclusao
                    ? `<span class="sv-pill ${r.conclusao === 'Resolvida' ? 'sv-ok' : 'sv-nok'}">${esc(r.conclusao)}</span>` : '—';
                return `<tr>
                  <td><span class="sv-pill ${visita ? 'sv-visita' : 'sv-assist'}">${visita ? 'Visita técnica' : 'Assistência'}</span></td>
                  <td>${esc(r.numero || '—')}</td>
                  <td>${br(data)}</td>
                  <td><strong>${esc(r.cliente)}</strong></td>
                  <td>${esc((visita ? r.local_visita : r.tipo_sistema) || '—')}</td>
                  <td class="sv-cell">${esc(corta(visita ? (r.tipo_visita || r.propostas) : r.descricao, 110) || '—')}</td>
                  <td>${visita ? '—' : concl}</td>
                  <td style="white-space:nowrap;">
                    <button class="sv-icon-btn" title="Editar" onclick="servicosModule.editar(${r.id})"><i class="fas fa-pen"></i></button>
                    <button class="sv-icon-btn del" title="Apagar" onclick="servicosModule.apagar(${r.id})"><i class="fas fa-trash"></i></button>
                  </td>
                </tr>`;
            }).join('');
        },

        mostrarCampos() {
            el('svModal').querySelectorAll('[data-t]').forEach(g => {
                g.style.display = g.dataset.t.split('|').includes(s.tipo) ? '' : 'none';
            });
            el('svTitulo').textContent = (s.editId ? 'Editar ' : 'Nova ') + (s.tipo === V ? 'visita técnica' : 'ficha de assistência');
        },

        novo(tipo) {
            s.tipo = tipo;
            s.editId = null;
            CAMPOS.forEach(c => {
                const e = el('sv_' + c.k);
                if (c.type === 'check') e.checked = false; else e.value = '';
            });
            el('sv_data_servico').value = hoje();
            el('svErro').textContent = '';
            s.mostrarCampos();
            el('svModal').classList.add('open');
            setTimeout(() => el('sv_cliente').focus(), 50);
        },

        editar(id) {
            const r = s.lista.find(x => x.id === id);
            if (!r) return;
            s.novo(r.tipo);
            s.editId = id;
            CAMPOS.forEach(c => {
                const e = el('sv_' + c.k);
                if (c.type === 'check') e.checked = !!r[c.k];
                else if (c.k === 'data_servico') e.value = r.data_servico_str || '';
                else if (c.k === 'data_reclamacao') e.value = r.data_reclamacao_str || '';
                else e.value = r[c.k] == null ? '' : r[c.k];
            });
            s.mostrarCampos();
        },

        async guardar() {
            const body = { tipo: s.tipo };
            CAMPOS.filter(c => c.t.includes(s.tipo)).forEach(c => {
                const e = el('sv_' + c.k);
                body[c.k] = c.type === 'check' ? e.checked : e.value.trim();
            });
            if (!body.cliente) { el('svErro').textContent = 'Preenche o nome do cliente.'; return; }
            try {
                if (s.editId) await api('/api/servicos/' + s.editId, { method: 'PUT', body: JSON.stringify(body) });
                else await api('/api/servicos', { method: 'POST', body: JSON.stringify(body) });
                s.fechar();
                s.expandir(true);
            } catch (e) { el('svErro').textContent = e.message; }
        },

        async apagar(id) {
            if (!confirm('Apagar este registo?')) return;
            try { await api('/api/servicos/' + id, { method: 'DELETE' }); await s.carregar(); }
            catch (e) { alert(e.message); }
        }
    };

    s.init();
})();
