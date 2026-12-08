// 🔗 LINKS ÚTEIS — guardados no servidor (tabela links_uteis)
const linksModule = {
    links: [],
    panel: null,
    editId: null,
    search: '',
    loaded: false,

    DEFAULT_CATS: ['Email', 'Rede', 'Segurança', 'Servidores', 'Monitorização', 'Documentação', 'Ferramentas'],

    esc: function (s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    api: async function (url, method = 'GET', body = null) {
        const res = await fetch(url, {
            method,
            cache: 'no-store',
            headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined
        });
        if (res.status === 401) { window.location.href = '/'; return null; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Erro no servidor');
        return data;
    },

    build: function () {
        if (this.panel) return;
        const body = document.querySelector('.tickets-body');
        if (!body) return;

        this.panel = document.createElement('div');
        this.panel.className = 'lk-panel';
        this.panel.style.display = 'none';
        this.panel.innerHTML = `
            <div class="lk-top">
                <div class="lk-search"><i class="fas fa-search"></i>
                    <input type="text" id="lkSearch" placeholder="Pesquisar links..."></div>
                <button type="button" class="lk-btn" id="lkNew"><i class="fas fa-plus"></i> Novo link</button>
            </div>
            <div class="lk-form" id="lkForm">
                <div class="lk-field"><label>Título *</label>
                    <input type="text" id="lkTitle" maxlength="120" placeholder="Ex: MXToolbox"></div>
                <div class="lk-field"><label>URL *</label>
                    <input type="text" id="lkUrl" maxlength="500" placeholder="https://..."></div>
                <div class="lk-field lk-full"><label>Para que serve</label>
                    <textarea id="lkDesc" rows="2" maxlength="500" placeholder="Ex: Verificar SPF, DKIM, DMARC e blacklists de um domínio"></textarea></div>
                <div class="lk-field lk-full"><label>Categoria *</label>
                    <input type="text" id="lkCat" list="lkCats" maxlength="60" placeholder="Escolhe ou escreve uma nova (Email, Rede, Segurança...)">
                    <datalist id="lkCats"></datalist></div>
                <div class="lk-field lk-full lk-form-actions">
                    <button type="button" class="lk-btn" id="lkSave"><i class="fas fa-save"></i> Guardar</button>
                    <button type="button" class="lk-btn sec" id="lkCancel">Cancelar</button>
                </div>
            </div>
            <div id="lkList"></div>`;
        body.appendChild(this.panel);

        document.getElementById('lkNew').onclick = () => this.openForm();
        document.getElementById('lkCancel').onclick = () => this.closeForm();
        document.getElementById('lkSave').onclick = () => this.save();
        document.getElementById('lkSearch').oninput = e => { this.search = e.target.value; this.render(); };
        document.getElementById('lkList').onclick = e => {
            const ed = e.target.closest('[data-edit]');
            const del = e.target.closest('[data-del]');
            if (ed) this.openForm(this.links.find(l => String(l.id) === ed.dataset.edit));
            if (del) this.remove(del.dataset.del);
        };
    },

    load: async function () {
        try {
            const data = await this.api('/api/links');
            if (data) { this.links = data; this.loaded = true; this.render(); }
        } catch (err) {
            console.error('Erro ao carregar links:', err);
            const list = document.getElementById('lkList');
            if (list) list.innerHTML = '<div class="lk-empty"><i class="fas fa-triangle-exclamation"></i><p>Não foi possível carregar os links.</p></div>';
        }
    },

    // chamado pelo dashboard.js
    show: function () {
        this.build();
        if (!this.panel) return;
        const grid = document.getElementById('ticketsGrid');
        if (grid) grid.style.display = 'none';
        this.panel.style.display = 'block';
        if (!this.loaded) this.load();
    },

    hide: function () {
        const grid = document.getElementById('ticketsGrid');
        if (grid) grid.style.display = '';
        if (this.panel) this.panel.style.display = 'none';
    },

    render: function () {
        const list = document.getElementById('lkList');
        if (!list) return;
        const q = this.search.trim().toLowerCase();

        const filtered = this.links.filter(l =>
            !q || [l.titulo, l.url, l.descricao, l.categoria].join(' ').toLowerCase().includes(q));

        const groups = {};
        filtered.forEach(l => (groups[l.categoria] = groups[l.categoria] || []).push(l));
        const cats = Object.keys(groups).sort((a, b) => a.localeCompare(b, 'pt'));

        const allCats = [...new Set([...this.DEFAULT_CATS, ...this.links.map(l => l.categoria)])];
        document.getElementById('lkCats').innerHTML = allCats.map(c => `<option value="${this.esc(c)}">`).join('');

        if (!cats.length) {
            list.innerHTML = `<div class="lk-empty"><i class="fas fa-link"></i>
                <p>${this.links.length ? 'Nenhum link encontrado.' : 'Ainda não há links. Clica em "Novo link" para adicionar o primeiro.'}</p></div>`;
            return;
        }

        list.innerHTML = cats.map(c => `
            <div class="lk-cat">
                <h4><i class="fas fa-folder-open"></i> ${this.esc(c)} <span class="lk-n">${groups[c].length}</span></h4>
                <div class="lk-grid">
                    ${groups[c].map(l => `
                        <div class="lk-card">
                            <a href="${this.esc(l.url)}" target="_blank" rel="noopener noreferrer" class="lk-title">
                                <i class="fas fa-arrow-up-right-from-square"></i> ${this.esc(l.titulo)}
                            </a>
                            ${l.descricao ? `<p class="lk-desc">${this.esc(l.descricao)}</p>` : ''}
                            <div class="lk-url">${this.esc(l.url)}</div>
                            <div class="lk-actions">
                                <button type="button" data-edit="${l.id}"><i class="fas fa-pen"></i> Editar</button>
                                <button type="button" data-del="${l.id}"><i class="fas fa-trash"></i> Apagar</button>
                            </div>
                        </div>`).join('')}
                </div>
            </div>`).join('');
    },

    openForm: function (l) {
        this.editId = l ? l.id : null;
        document.getElementById('lkTitle').value = l ? l.titulo : '';
        document.getElementById('lkUrl').value = l ? l.url : '';
        document.getElementById('lkDesc').value = l && l.descricao ? l.descricao : '';
        document.getElementById('lkCat').value = l ? l.categoria : '';
        document.getElementById('lkForm').classList.add('open');
        document.getElementById('lkTitle').focus();
    },

    closeForm: function () {
        document.getElementById('lkForm').classList.remove('open');
        this.editId = null;
    },

    save: async function () {
        const body = {
            titulo: document.getElementById('lkTitle').value.trim(),
            url: document.getElementById('lkUrl').value.trim(),
            descricao: document.getElementById('lkDesc').value.trim(),
            categoria: document.getElementById('lkCat').value.trim()
        };
        if (!body.titulo || !body.url || !body.categoria) {
            alert('Preenche título, URL e categoria.');
            return;
        }
        try {
            if (this.editId) await this.api('/api/links/' + this.editId, 'PUT', body);
            else await this.api('/api/links', 'POST', body);
            this.closeForm();
            await this.load();
        } catch (err) {
            alert(err.message || 'Erro ao guardar o link.');
        }
    },

    remove: async function (id) {
        if (!confirm('Apagar este link?')) return;
        try {
            await this.api('/api/links/' + id, 'DELETE');
            await this.load();
        } catch (err) {
            alert(err.message || 'Erro ao apagar o link.');
        }
    }
};

window.linksModule = linksModule;
