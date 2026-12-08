// public/js/marcacoes.js — secção "Marcações de Trabalhos" (por baixo dos tickets, colapsável)
// Cria a secção, os estilos e o formulário sozinho; só precisa de ser carregado em tickets.html.
(function () {
    'use strict';

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const EST = ['Pendente', 'Agendado', 'Concluído'];
    const COR = {
        Urgente: 'mk-red', Normal: 'mk-orange', Baixa: 'mk-green',
        Funcional: 'mk-blue', 'Estético': 'mk-yellow',
        Pendente: 'mk-orange', Agendado: 'mk-blue', 'Concluído': 'mk-green'
    };
    const KEY = 'silmac-sec-marcacoes';

    const CSS = `
    .mk-section { margin-top: 24px; }
    .mk-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px; cursor: pointer; user-select: none; }
    .mk-head-actions { display: flex; align-items: center; gap: 12px; }
    .mk-small { padding: 7px 12px; font-size: 12px; }
    .mk-chev { transition: transform .2s; opacity: .7; }
    .mk-section.collapsed .mk-chev { transform: rotate(-90deg); }
    .mk-section.collapsed .mk-body { display: none; }
    .mk-body { padding: 0 18px 16px; border-top: 1px solid var(--border, #E4E7EC); }
    .mk-sub { font-size: 12px; font-weight: 500; opacity: .7; margin-left: 8px; }
    .mk-toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin: 14px 0; }
    .mk-toolbar input, .mk-toolbar select { padding: 8px 10px; border: 1px solid var(--border, #DDE3EA); border-radius: 8px; font-family: inherit; font-size: 13px; background: var(--card, #fff); color: inherit; }
    .mk-toolbar input { flex: 1; min-width: 160px; }
    .mk-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .mk-red { background: #FDE2E2; color: #B42318; } .mk-orange { background: #FFE9D1; color: #B54708; }
    .mk-yellow { background: #FEF3C7; color: #92400E; } .mk-green { background: #DCF2E4; color: #1E7B3F; }
    .mk-blue { background: #DBEAFE; color: #1D4ED8; }
    .mk-opts { display: flex; gap: 8px; flex-wrap: wrap; }
    .mk-opt { padding: 9px 14px; border: 1px solid var(--border, #DDE3EA); border-radius: 8px; background: transparent; color: inherit; cursor: pointer; font-family: inherit; font-size: 13px; }
    .mk-opt.active { border-color: var(--accent, #C8A165); background: rgba(200,161,101,.18); font-weight: 600; }
    .mk-cell-obj { max-width: 320px; white-space: normal; }
    .mk-icon-btn { border: 0; background: transparent; cursor: pointer; color: #B42318; font-size: 14px; padding: 4px 8px; }
    .mk-estado { padding: 4px 6px; border-radius: 6px; border: 1px solid var(--border, #DDE3EA); font-size: 12px; font-family: inherit; background: var(--card, #fff); color: inherit; }
    .mk-erro { color: #B42318; font-size: 13px; margin-top: 8px; min-height: 18px; }
    `;

    const SECCAO = `
    <div class="panel mk-section collapsed" id="marcSection">
      <div class="mk-head" onclick="marcacoesModule.toggle()">
        <div class="panel-title">
          <i class="fas fa-calendar-check" style="color:var(--accent);font-size:14px;"></i>
          Marcações de Trabalhos
          <span class="panel-count" id="marcCount">0</span>
          <span class="mk-sub" id="marcPend"></span>
        </div>
        <div class="mk-head-actions">
          <button type="button" class="btn-primary mk-small" onclick="event.stopPropagation();marcacoesModule.novo()"><i class="fas fa-plus"></i> Nova marcação</button>
          <i class="fas fa-chevron-down mk-chev"></i>
        </div>
      </div>
      <div class="mk-body">
        <div class="mk-toolbar">
          <input type="text" id="marcBusca" placeholder="Pesquisar por pessoa, local ou objetivo..." oninput="marcacoesModule.render()">
          <select id="marcFiltroEstado" onchange="marcacoesModule.render()">
            <option value="">Todos os estados</option>
            <option>Pendente</option><option>Agendado</option><option>Concluído</option>
          </select>
          <select id="marcFiltroUrg" onchange="marcacoesModule.render()">
            <option value="">Todas as urgências</option>
            <option>Urgente</option><option>Normal</option><option>Baixa</option>
          </select>
        </div>
        <div style="overflow-x:auto;">
          <table class="materials-table">
            <thead><tr>
              <th>#</th><th>Pessoa que pediu</th><th>Local</th><th>Objetivo</th><th>Urgência</th>
              <th>Tipo</th><th>Data prevista</th><th>Estado</th><th></th>
            </tr></thead>
            <tbody id="marcBody"></tbody>
          </table>
        </div>
      </div>
    </div>`;

    const MODAL = `
    <div id="marcModal" class="modal-overlay">
      <div class="modal-card modal-card-wide">
        <div class="modal-title">
          <i class="fas fa-calendar-check" style="color:var(--accent);margin-right:8px;"></i>
          Nova Marcação de Trabalho
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label>Nome da pessoa que pediu <span class="req">*</span></label>
            <input type="text" id="marcNome" placeholder="Ex: Maria Alves">
          </div>
          <div class="form-group">
            <label>Local onde vai ser feito <span class="req">*</span></label>
            <input type="text" id="marcLocal" placeholder="Ex: Receção, 1.º andar">
          </div>
          <div class="form-group form-group-full">
            <label>Objetivo do trabalho <span class="req">*</span></label>
            <textarea id="marcObjetivo" rows="3" placeholder="O que é preciso fazer?"></textarea>
          </div>
          <div class="form-group">
            <label>Urgência <span class="req">*</span></label>
            <div class="mk-opts" id="marcUrg">
              <button type="button" class="mk-opt" data-v="Urgente" onclick="marcacoesModule.setUrg('Urgente')"><i class="fas fa-fire"></i> Urgente</button>
              <button type="button" class="mk-opt active" data-v="Normal" onclick="marcacoesModule.setUrg('Normal')"><i class="fas fa-clock"></i> Normal</button>
              <button type="button" class="mk-opt" data-v="Baixa" onclick="marcacoesModule.setUrg('Baixa')"><i class="fas fa-leaf"></i> Baixa</button>
            </div>
          </div>
          <div class="form-group">
            <label>Tipo de trabalho <span class="req">*</span></label>
            <div class="mk-opts" id="marcNat">
              <button type="button" class="mk-opt" data-v="Funcional" onclick="marcacoesModule.setNat('Funcional')"><i class="fas fa-wrench"></i> Funcional</button>
              <button type="button" class="mk-opt" data-v="Estético" onclick="marcacoesModule.setNat('Estético')"><i class="fas fa-paint-roller"></i> Estético</button>
            </div>
          </div>
          <div class="form-group">
            <label>Data prevista (opcional)</label>
            <input type="date" id="marcData">
          </div>
        </div>
        <div class="mk-erro" id="marcErro"></div>
        <div class="modal-actions" style="margin-top:8px;">
          <button class="btn-primary" onclick="marcacoesModule.guardar()"><i class="fas fa-save"></i> Guardar marcação</button>
          <button class="btn-cancel" onclick="marcacoesModule.fechar()">Cancelar</button>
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

    const m = window.marcacoesModule = {
        lista: [],
        urg: 'Normal',
        nat: '',

        init() {
            const st = document.createElement('style');
            st.textContent = CSS;
            document.head.appendChild(st);

            // por baixo dos tickets, antes da secção de materiais
            const mat = document.querySelector('.materials-section');
            if (mat) mat.insertAdjacentHTML('beforebegin', SECCAO);
            else (document.querySelector('.page') || document.body).insertAdjacentHTML('beforeend', SECCAO);
            document.body.insertAdjacentHTML('beforeend', MODAL);

            let aberto = false;
            try { aberto = localStorage.getItem(KEY) === 'aberto'; } catch (e) {}
            el('marcSection').classList.toggle('collapsed', !aberto);

            el('marcModal').addEventListener('click', e => { if (e.target === el('marcModal')) m.fechar(); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') m.fechar(); });
            m.carregar();
        },

        // chamado pelo botão do topo: abre a secção e desloca a página até lá
        open() {
            m.expandir(true);
            el('marcSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        toggle() { m.expandir(el('marcSection').classList.contains('collapsed')); },
        expandir(abrir) {
            el('marcSection').classList.toggle('collapsed', !abrir);
            try { localStorage.setItem(KEY, abrir ? 'aberto' : 'fechado'); } catch (e) {}
            if (abrir) m.carregar();
        },

        async carregar() {
            try {
                m.lista = await api('/api/marcacoes');
                m.render();
            } catch (e) {
                el('marcBody').innerHTML = `<tr><td colspan="9" class="table-empty">${esc(e.message)}</td></tr>`;
            }
        },

        render() {
            const q = (el('marcBusca').value || '').toLowerCase();
            const fe = el('marcFiltroEstado').value;
            const fu = el('marcFiltroUrg').value;
            const rows = m.lista.filter(r =>
                (!fe || r.estado === fe) && (!fu || r.urgencia === fu) &&
                (!q || [r.nome, r.local_trabalho, r.objetivo].join(' ').toLowerCase().includes(q)));

            el('marcCount').textContent = m.lista.length;
            const pend = m.lista.filter(r => r.estado !== 'Concluído').length;
            el('marcPend').textContent = pend ? `${pend} por concluir` : '';

            if (!rows.length) {
                el('marcBody').innerHTML = '<tr><td colspan="9" class="table-empty"><i class="fas fa-calendar-times"></i><p>Nenhuma marcação encontrada.</p></td></tr>';
                return;
            }
            el('marcBody').innerHTML = rows.map(r => `
                <tr>
                  <td>${r.id}</td>
                  <td><strong>${esc(r.nome)}</strong></td>
                  <td>${esc(r.local_trabalho)}</td>
                  <td class="mk-cell-obj">${esc(r.objetivo)}</td>
                  <td><span class="mk-pill ${COR[r.urgencia] || ''}">${esc(r.urgencia)}</span></td>
                  <td><span class="mk-pill ${COR[r.natureza] || ''}">${esc(r.natureza)}</span></td>
                  <td>${r.data_prevista_str ? r.data_prevista_str.split('-').reverse().join('/') : '—'}</td>
                  <td>
                    <select class="mk-estado" onchange="marcacoesModule.mudarEstado(${r.id}, this.value)">
                      ${EST.map(s => `<option${s === r.estado ? ' selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </td>
                  <td><button class="mk-icon-btn" title="Apagar" onclick="marcacoesModule.apagar(${r.id})"><i class="fas fa-trash"></i></button></td>
                </tr>`).join('');
        },

        novo() {
            ['marcNome', 'marcLocal', 'marcObjetivo', 'marcData'].forEach(id => { el(id).value = ''; });
            el('marcErro').textContent = '';
            m.setUrg('Normal');
            m.nat = '';
            el('marcNat').querySelectorAll('.mk-opt').forEach(b => b.classList.remove('active'));
            el('marcModal').classList.add('open');
            setTimeout(() => el('marcNome').focus(), 50);
        },
        fechar() { el('marcModal').classList.remove('open'); },

        setUrg(v) {
            m.urg = v;
            el('marcUrg').querySelectorAll('.mk-opt').forEach(b => b.classList.toggle('active', b.dataset.v === v));
        },
        setNat(v) {
            m.nat = v;
            el('marcNat').querySelectorAll('.mk-opt').forEach(b => b.classList.toggle('active', b.dataset.v === v));
        },

        async guardar() {
            const body = {
                nome: el('marcNome').value.trim(),
                local_trabalho: el('marcLocal').value.trim(),
                objetivo: el('marcObjetivo').value.trim(),
                urgencia: m.urg,
                natureza: m.nat,
                data_prevista: el('marcData').value || null
            };
            if (!body.nome || !body.local_trabalho || !body.objetivo) { el('marcErro').textContent = 'Preenche o nome, o local e o objetivo.'; return; }
            if (!body.natureza) { el('marcErro').textContent = 'Escolhe se o trabalho é estético ou funcional.'; return; }
            try {
                await api('/api/marcacoes', { method: 'POST', body: JSON.stringify(body) });
                m.fechar();
                m.expandir(true);
            } catch (e) { el('marcErro').textContent = e.message; }
        },

        async mudarEstado(id, estado) {
            try { await api('/api/marcacoes/' + id, { method: 'PUT', body: JSON.stringify({ estado }) }); await m.carregar(); }
            catch (e) { alert(e.message); }
        },

        async apagar(id) {
            if (!confirm('Apagar esta marcação?')) return;
            try { await api('/api/marcacoes/' + id, { method: 'DELETE' }); await m.carregar(); }
            catch (e) { alert(e.message); }
        }
    };

    m.init();
})();
