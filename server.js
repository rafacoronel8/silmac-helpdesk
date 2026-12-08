require('dotenv').config();

const express = require('express');
const mysql = require('mysql2');
const path = require('path');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const { registarRotasExportacao } = require('./exportTickets');
//const helmet = require('helmet');

const app = express();

// =======================
// MIDDLEWARES
// =======================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

//app.use(helmet());

app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    next();
});



// =======================
// SESSÃO
// =======================
app.use(session({
    secret: process.env.SESSION_SECRET || "secret123",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: false,
        maxAge: 8 * 60 * 60 * 1000
    }
}));

// =======================
// RATE LIMIT LOGIN
// =======================
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { success: false, error: "Demasiadas tentativas. Tenta em 15 minutos." }
});

// =======================
// MYSQL (POOL)
// O pool reabre ligações sozinho quando o MySQL as fecha por inatividade
// =======================
const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
});

db.on('error', err => {
    console.error("Erro no pool MySQL:", err);
});

db.getConnection((err, connection) => {
    if (err) {
        console.error("Erro MySQL:", err);
    } else {
        console.log("Ligado ao MySQL");
        connection.release();
    }
});

// =======================
// AUTH
// =======================
function requireAuth(req, res, next) {
    if (req.session && req.session.loggedIn) {
        return next();
    }
    if (req.xhr || req.headers.accept?.includes('application/json') || req.path.startsWith('/tickets')) {
        return res.status(401).json({ error: 'Não autenticado', redirect: '/' });
    }
    return res.redirect('/');
}

// =======================
// LOGIN (bcrypt)
// =======================
app.post('/login', loginLimiter, (req, res) => {
    const { username, password } = req.body;

    db.query(
        "SELECT * FROM users WHERE username = ?",
        [username],
        (err, result) => {
            if (err || result.length === 0) {
                return res.json({ success: false });
            }

            bcrypt.compare(password, result[0].password, (err, match) => {
                if (match) {
                    req.session.loggedIn = true;
                    req.session.username = username;
                    return res.json({ success: true });
                }
                return res.json({ success: false });
            });
        }
    );
});

// =======================
// LOGOUT
// =======================
app.post('/logout', (req, res) => {
    req.session.destroy(() => {
        res.redirect('/');
    });
});

// =======================
// MATERIAIS
// =======================

// GET /materials — listar todos
app.get('/materials', requireAuth, (req, res) => {
    db.query(
        'SELECT * FROM materiais ORDER BY FIELD(urgencia,"Urgente","Normal","Baixa"), data_criacao DESC',
        (err, rows) => {
            if (err) {
                console.error("Erro ao listar materiais:", err);
                return res.status(500).json({ error: "Erro ao listar materiais" });
            }
            res.json(rows);
        }
    );
});

// POST /materials — criar novo
app.post('/materials', requireAuth, (req, res) => {
    const { material, departamento, urgencia, nome, quantidade, observacoes } = req.body;

    db.query(
        'INSERT INTO materiais (material, departamento, urgencia, nome, quantidade, observacoes) VALUES (?,?,?,?,?,?)',
        [material, departamento, urgencia || 'Normal', nome, quantidade || 1, observacoes || null],
        (err, result) => {
            if (err) {
                console.error("Erro ao criar material:", err);
                return res.status(500).json({ error: "Erro ao criar requisição" });
            }
            res.json({ id: result.insertId });
        }
    );
});

// PUT /materials/:id — atualizar estado
app.put('/materials/:id', requireAuth, (req, res) => {
    const { estado } = req.body;

    db.query(
        'UPDATE materiais SET estado = ? WHERE id = ?',
        [estado, req.params.id],
        (err) => {
            if (err) {
                console.error("Erro ao atualizar material:", err);
                return res.status(500).json({ error: "Erro ao atualizar estado" });
            }
            res.json({ ok: true });
        }
    );
});

// DELETE /materials/:id — remover
app.delete('/materials/:id', requireAuth, (req, res) => {
    db.query(
        'DELETE FROM materiais WHERE id = ?',
        [req.params.id],
        (err) => {
            if (err) {
                console.error("Erro ao eliminar material:", err);
                return res.status(500).json({ error: "Erro ao eliminar requisição" });
            }
            res.json({ ok: true });
        }
    );
});

// =======================
// LINKS ÚTEIS
// =======================
function validarLink(body) {
    const titulo = String(body.titulo || '').trim().slice(0, 120);
    const categoria = String(body.categoria || '').trim().slice(0, 60);
    const descricao = String(body.descricao || '').trim().slice(0, 500);
    let url = String(body.url || '').trim().slice(0, 500);

    if (!titulo || !url || !categoria) return { erro: 'Preenche título, URL e categoria.' };
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
    } catch {
        return { erro: 'URL inválido.' };
    }
    return { titulo, url, descricao: descricao || null, categoria };
}

app.get('/api/links', requireAuth, (req, res) => {
    db.query(
        'SELECT id, titulo, url, descricao, categoria, criado_por FROM links_uteis ORDER BY categoria, titulo',
        (err, rows) => {
            if (err) {
                console.error('Erro ao listar links:', err);
                return res.status(500).json({ error: 'Erro ao listar links' });
            }
            res.json(rows);
        }
    );
});

app.post('/api/links', requireAuth, (req, res) => {
    const v = validarLink(req.body);
    if (v.erro) return res.status(400).json({ error: v.erro });

    db.query(
        'INSERT INTO links_uteis (titulo, url, descricao, categoria, criado_por) VALUES (?,?,?,?,?)',
        [v.titulo, v.url, v.descricao, v.categoria, req.session.username || null],
        (err, result) => {
            if (err) {
                console.error('Erro ao criar link:', err);
                return res.status(500).json({ error: 'Erro ao criar link' });
            }
            res.json({ success: true, id: result.insertId });
        }
    );
});

app.put('/api/links/:id', requireAuth, (req, res) => {
    const v = validarLink(req.body);
    if (v.erro) return res.status(400).json({ error: v.erro });

    db.query(
        'UPDATE links_uteis SET titulo=?, url=?, descricao=?, categoria=? WHERE id=?',
        [v.titulo, v.url, v.descricao, v.categoria, req.params.id],
        (err) => {
            if (err) {
                console.error('Erro ao atualizar link:', err);
                return res.status(500).json({ error: 'Erro ao atualizar link' });
            }
            res.json({ success: true });
        }
    );
});

app.delete('/api/links/:id', requireAuth, (req, res) => {
    db.query('DELETE FROM links_uteis WHERE id = ?', [req.params.id], (err) => {
        if (err) {
            console.error('Erro ao apagar link:', err);
            return res.status(500).json({ error: 'Erro ao apagar link' });
        }
        res.json({ success: true });
    });
});

// =======================
// DASHBOARD (PROTEGIDO)
// =======================
app.get('/dashboard', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'private', 'tickets.html'));
});

// =======================
// NOTIFICAÇÕES DE NOVOS TICKETS (usado pelo programa no PC)
// Protegido por token no cabeçalho x-token (NOTIF_TOKEN no .env)
// =======================
app.get('/api/notificacoes/novos', (req, res) => {
    const token = process.env.NOTIF_TOKEN;

    // Se o token não estiver definido no .env, a rota fica sempre bloqueada
    if (!token || req.headers['x-token'] !== token) {
        return res.status(401).json({ erro: 'nao autorizado' });
    }

    const desde = parseInt(req.query.desde, 10) || 0;

    db.query('SELECT MAX(id) AS max_id FROM tickets', (err, maxRows) => {
        if (err) {
            console.error("Erro notificações (max):", err);
            return res.status(500).json({ erro: 'erro na base de dados' });
        }

        db.query(
            `SELECT id, nome, motivo AS problema, descricao, prioridade,
                    data_criacao AS criado_em
             FROM tickets
             WHERE id > ?
             ORDER BY id ASC
             LIMIT 20`,
            [desde],
            (err2, tickets) => {
                if (err2) {
                    console.error("Erro notificações (lista):", err2);
                    return res.status(500).json({ erro: 'erro na base de dados' });
                }
                res.json({ max_id: (maxRows[0] && maxRows[0].max_id) || 0, tickets });
            }
        );
    });
});

// =======================
// CRIAR TICKET (PÚBLICO)
// =======================
app.post('/tickets', (req, res) => {
    const { nome, contacto, anydesk, departamento, ilha, motivo, descricao, prioridade } = req.body;

    const sql = `
        INSERT INTO tickets
        (nome, contacto, anydesk, departamento, ilha, motivo, descricao, prioridade, estado, data_criacao)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Aberto', NOW())
    `;

    db.query(sql, [nome, contacto || null, anydesk || null, departamento, ilha, motivo, descricao, prioridade], (err, result) => {
        if (err) {
            console.error(err);
            return res.status(500).json({ error: "Erro ao criar ticket" });
        }
        res.json({ success: true, id: result.insertId });
    });
});

// =======================
// LISTAR TICKETS (PROTEGIDO)
// =======================
app.get('/tickets', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');

    db.query(
        "SELECT * FROM tickets ORDER BY id DESC",
        (err, result) => {
            if (err) {
                return res.status(500).json({ error: "Erro ao buscar tickets" });
            }
            res.json(result);
        }
    );
});

// =======================
// ATUALIZAR TICKET (ESTADO + SOLUÇÃO)
// =======================
app.put('/tickets/:id', requireAuth, (req, res) => {
    const id = req.params.id;
    const { estado, solucao } = req.body;

    let sql;
    let params;

    if (estado === "Resolvido") {
        sql = "UPDATE tickets SET estado=?, solucao=? WHERE id=?";
        params = [estado, solucao, id];
    } else {
        sql = "UPDATE tickets SET estado=? WHERE id=?";
        params = [estado, id];
    }

    db.query(sql, params, (err) => {
        if (err) {
            console.error(err);
            return res.status(500).json({ error: "Erro ao atualizar ticket" });
        }
        res.json({ success: true });
    });
});

// =======================
// APAGAR TICKET
// =======================
app.delete('/tickets/:id', requireAuth, (req, res) => {
    db.query(
        "DELETE FROM tickets WHERE id = ?",
        [req.params.id],
        (err) => {
            if (err) {
                return res.status(500).json({ error: "Erro ao apagar ticket" });
            }
            res.json({ success: true });
        }
    );
});

// =======================
// EXPORTAR TICKETS (Excel / Word / PDF)
// =======================
registarRotasExportacao(app, db, requireAuth);

// =======================
// MARCAÇÕES DE TRABALHOS + SERVIÇOS (visitas técnicas / fichas de assistência)
// =======================
require('./marcacoesServicos').registarRotas(app, db, requireAuth);

// =======================
// SERVER
// =======================
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor a correr em http://localhost:${PORT}`);
});
