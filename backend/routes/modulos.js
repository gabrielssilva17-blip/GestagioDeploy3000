/**
 * routes/modulos.js — tarefas (+ anexos), relatórios, pontos, avaliações,
 * autoavaliações e mensagens. Cada rota valida o corpo, aplica o perfil e
 * restringe os dados aos estagiários que o usuário pode enxergar (lib/escopo.js).
 */
const express = require('express');
const path = require('path');
const { pool } = require('../config/database');
const { comTransacao } = require('../lib/db');
const { autenticar, exigirPerfil } = require('../lib/auth');
const { subqueryEstagiarios, podeVerEstagiario } = require('../lib/escopo');
const U = require('../lib/util');

const router = express.Router();
router.use(['/tarefas', '/relatorios', '/pontos', '/avaliacoes', '/autoavaliacoes', '/mensagens'], autenticar);

const hojeUTC = () => new Date().toISOString().slice(0, 10);
const somarDias = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

/** Data e hora atuais do servidor no fuso de São Paulo (nunca confiar no relógio do navegador). */
function agoraSP() {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { dia: `${partes.year}-${partes.month}-${partes.day}`, hora: `${partes.hour}:${partes.minute}:${partes.second}` };
}

/** Data enviada pelo navegador (fuso local do usuário): aceita no máximo 1 dia de diferença do servidor. */
function dataDoCliente(v, campo = 'Data') {
  const d = U.data(v, { campo });
  if (!d) return hojeUTC();
  const hoje = hojeUTC();
  if (d < somarDias(hoje, -1) || d > somarDias(hoje, 1)) throw U.bad(`${campo} fora do intervalo permitido (hoje ±1 dia).`);
  return d;
}

/* ═══════════════════════════ TAREFAS ═══════════════════════════ */
const STATUS_TAREFA = ['pendente', 'emandamento', 'finalizado'];
const PRIORIDADES = ['baixa', 'media', 'alta'];
const LIMITE_ARQUIVO = 8 * 1024 * 1024;
// Extensão -> MIME fixo (o MIME enviado pelo navegador é ignorado). Formatos antigos de Office e .rar removidos.
const MIME_POR_EXTENSAO = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain', '.csv': 'text/csv',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.zip': 'application/zip'
};
const NOME_ARQUIVO_VALIDO = /^[\p{L}\p{N}_ .()\-]+$/u;

/** { nome, tipo, dataUrl } enviado pelo navegador -> { nome, mime, tamanho, buffer } validado. */
function lerArquivo(a) {
  if (!a || typeof a !== 'object') throw U.bad('Arquivo inválido.');
  const nome = path.basename(String(a.nome || '').replace(/\\/g, '/')).slice(0, 255);
  if (!nome) throw U.bad('Nome do arquivo é obrigatório.');
  const ext = path.extname(nome).toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MIME_POR_EXTENSAO, ext)) throw U.bad('Tipo de arquivo não permitido.');
  if (!NOME_ARQUIVO_VALIDO.test(nome)) throw U.bad('Nome do arquivo inválido: use apenas letras, números, espaço e . _ - ( ).');
  const m = /^data:([^;,]*)(?:;base64)?,([\s\S]*)$/.exec(String(a.dataUrl || ''));
  if (!m) throw U.bad('Conteúdo do arquivo inválido.');
  const buffer = Buffer.from(m[2], 'base64');
  if (!buffer.length) throw U.bad('Arquivo vazio.');
  if (buffer.length > LIMITE_ARQUIVO) throw U.bad('O arquivo deve ter no máximo 8 MB.');
  const assinaturas = {
    '.pdf': (b) => b.subarray(0, 5).toString('ascii') === '%PDF-',
    '.jpg': (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
    '.jpeg': (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
    '.png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A])),
    '.gif': (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString('ascii')),
    '.webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
    '.zip': (b) => b[0] === 0x50 && b[1] === 0x4B,
    '.docx': (b) => b[0] === 0x50 && b[1] === 0x4B,
    '.xlsx': (b) => b[0] === 0x50 && b[1] === 0x4B,
    '.pptx': (b) => b[0] === 0x50 && b[1] === 0x4B
  };
  if (assinaturas[ext] && !assinaturas[ext](buffer)) {
    throw U.bad('O conteúdo do arquivo não corresponde à extensão informada.');
  }
  if (ext === '.txt' || ext === '.csv') {
    if (buffer.includes(0)) throw U.bad('Arquivo de texto inválido.');
  }
  return { nome, mime: MIME_POR_EXTENSAO[ext], tamanho: buffer.length, buffer };
}

const dtoArquivo = (f) => ({
  id: String(f.arquivo_id),
  nome: f.nome,
  tipo: f.mime,
  tamanho: f.tamanho,
  data: U.dataHoraBR(f.enviado_em)
});

async function montarTarefas(rows) {
  if (!rows.length) return [];
  const [arqs] = await pool.query(
    'SELECT arquivo_id, tarefa_id, tipo, nome, mime, tamanho, enviado_em FROM tarefa_arquivo WHERE tarefa_id IN (?) ORDER BY arquivo_id',
    [rows.map((r) => r.tarefa_id)]
  );
  const porTarefa = new Map();
  for (const arquivo of arqs) {
    if (!porTarefa.has(arquivo.tarefa_id)) porTarefa.set(arquivo.tarefa_id, []);
    porTarefa.get(arquivo.tarefa_id).push(arquivo);
  }
  return rows.map((t) => {
    const meus = porTarefa.get(t.tarefa_id) || [];
    const material = meus.find((a) => a.tipo === 'material');
    const entregas = meus.filter((a) => a.tipo === 'entrega').map(dtoArquivo);
    return {
      id: String(t.tarefa_id),
      idEstagiario: String(t.estagiario_id),
      titulo: t.titulo,
      descricao: t.descricao || '',
      status: t.status,
      prioridade: t.prioridade || 'media',
      prazo: U.soData(t.prazo),
      progresso: t.progresso ?? 0,
      respostaEm: t.resposta_em || null,
      arquivo: material ? dtoArquivo(material) : null,
      entregaArquivos: entregas,
      respostaArquivo: entregas[0] || null
    };
  });
}

async function buscarTarefa(id, user) {
  const sub = subqueryEstagiarios(user);
  const [rows] = await pool.query(
    `SELECT * FROM tarefa WHERE tarefa_id = ? AND estagiario_id IN (${sub.sql})`, [id, ...sub.params]
  );
  if (!rows.length) throw U.httpError(404, 'Tarefa não encontrada.');
  return rows[0];
}

const progressoCoerente = (status, progresso) =>
  status === 'finalizado' ? 100 : status === 'pendente' ? 0 : Math.min(99, Math.max(1, Number(progresso) || 1));

async function exigirEstagiarioDaEmpresa(user, estagiarioId) {
  if (!(await podeVerEstagiario(user, estagiarioId))) {
    throw U.httpError(403, 'Estagiário não vinculado à sua empresa. Cadastre um TCE antes de atribuir tarefas ou avaliações.');
  }
}

router.get('/tarefas', async (req, res) => {
  const sub = subqueryEstagiarios(req.user);
  const limite = Math.min(Math.max(Number(req.query.limit || 100), 1), 500);
  const pagina = Math.max(Number(req.query.page || 1), 1);
  const offset = (pagina - 1) * limite;
  const params = [...sub.params, limite, offset];
  const [rows] = await pool.query(`SELECT * FROM tarefa WHERE estagiario_id IN (${sub.sql}) ORDER BY tarefa_id DESC LIMIT ? OFFSET ?`, params);
  res.json(await montarTarefas(rows));
});

router.get('/tarefas/:id', async (req, res) => {
  const t = await buscarTarefa(U.idParam(req.params.id), req.user);
  res.json((await montarTarefas([t]))[0]);
});

router.get('/tarefas/:id/arquivos/:arquivoId', async (req, res) => {
  const tarefaId = U.idParam(req.params.id, 'Tarefa');
  const arquivoId = U.idParam(req.params.arquivoId, 'Arquivo');
  await buscarTarefa(tarefaId, req.user);
  const [rows] = await pool.query(
    'SELECT nome, mime, conteudo FROM tarefa_arquivo WHERE tarefa_id = ? AND arquivo_id = ?',
    [tarefaId, arquivoId]
  );
  if (!rows.length) throw U.httpError(404, 'Arquivo não encontrado.');
  const safeName = rows[0].nome.replace(/[^\p{L}\p{N}_ .()\-]/gu, '_');
  res.setHeader('Content-Type', rows[0].mime);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(rows[0].conteudo);
});

router.post('/tarefas', exigirPerfil('coordenador'), async (req, res) => {
  const d = req.body || {};
  const titulo = U.texto(d.titulo, { max: 254, obrigatorio: true, campo: 'Título' });
  const descricao = U.texto(d.descricao, { max: 5000, campo: 'Descrição' });
  const estagiarioId = U.idParam(d.idEstagiario, 'Estagiário');
  const prazo = U.data(d.prazo, { obrigatorio: true, campo: 'Prazo' });
  const prioridade = U.enumerado(d.prioridade, PRIORIDADES, { campo: 'Prioridade', padrao: 'media' });
  const status = U.enumerado(d.status, STATUS_TAREFA, { campo: 'Status', padrao: 'pendente' });
  const arquivo = d.arquivo ? lerArquivo(d.arquivo) : null;
  await exigirEstagiarioDaEmpresa(req.user, estagiarioId);

  const novoId = await comTransacao(async (conn) => {
    const [r] = await conn.query(
      `INSERT INTO tarefa (estagiario_id, coordenador_id, titulo, descricao, status, prioridade, prazo, progresso)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [estagiarioId, req.user.refId, titulo, descricao, status, prioridade, prazo, progressoCoerente(status, d.progresso)]
    );
    if (arquivo) {
      await conn.query(
        `INSERT INTO tarefa_arquivo (tarefa_id, tipo, nome, mime, tamanho, conteudo) VALUES (?, 'material', ?, ?, ?, ?)`,
        [r.insertId, arquivo.nome, arquivo.mime, arquivo.tamanho, arquivo.buffer]
      );
    }
    return r.insertId;
  });
  res.status(201).json((await montarTarefas([await buscarTarefa(novoId, req.user)]))[0]);
});

router.put('/tarefas/:id', exigirPerfil('coordenador', 'estagiario'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const d = req.body || {};
  const atual = await buscarTarefa(id, req.user);

  if (req.user.tipo === 'estagiario') {
    // o estagiário só conclui/reabre a própria tarefa; o restante é do coordenador
    const proibidos = ['titulo', 'descricao', 'idEstagiario', 'prazo', 'prioridade', 'arquivo'].filter((k) => d[k] !== undefined);
    if (proibidos.length) throw U.httpError(403, 'O estagiário só pode alterar o status e o progresso da tarefa.');
  }

  const campos = {};
  if (req.user.tipo === 'coordenador') {
    if (d.titulo !== undefined) campos.titulo = U.texto(d.titulo, { max: 254, obrigatorio: true, campo: 'Título' });
    if (d.descricao !== undefined) campos.descricao = U.texto(d.descricao, { max: 5000, campo: 'Descrição' });
    if (d.prazo !== undefined) campos.prazo = U.data(d.prazo, { obrigatorio: true, campo: 'Prazo' });
    if (d.prioridade !== undefined) campos.prioridade = U.enumerado(d.prioridade, PRIORIDADES, { campo: 'Prioridade' });
    if (d.idEstagiario !== undefined) {
      campos.estagiario_id = U.idParam(d.idEstagiario, 'Estagiário');
      await exigirEstagiarioDaEmpresa(req.user, campos.estagiario_id);
    }
  }
  if (d.status !== undefined || d.progresso !== undefined) {
    const status = d.status !== undefined ? U.enumerado(d.status, STATUS_TAREFA, { campo: 'Status' }) : atual.status;
    campos.status = status;
    campos.progresso = progressoCoerente(status, d.progresso !== undefined ? U.inteiro(d.progresso, { min: 0, max: 100, campo: 'Progresso' }) : atual.progresso);
  }
  const novoArquivo = req.user.tipo === 'coordenador' && d.arquivo ? lerArquivo(d.arquivo) : null;
  const removerArquivo = req.user.tipo === 'coordenador' && d.arquivo === null;
  if (!Object.keys(campos).length && !novoArquivo && !removerArquivo) throw U.bad('Nenhum campo para atualizar.');

  await comTransacao(async (conn) => {
    if (Object.keys(campos).length) {
      const sets = Object.keys(campos).map((k) => `\`${k}\` = ?`).join(', ');
      await conn.query(`UPDATE tarefa SET ${sets} WHERE tarefa_id = ?`, [...Object.values(campos), id]);
    }
    if (novoArquivo || removerArquivo) {
      await conn.query(`DELETE FROM tarefa_arquivo WHERE tarefa_id = ? AND tipo = 'material'`, [id]);
    }
    if (novoArquivo) {
      await conn.query(
        `INSERT INTO tarefa_arquivo (tarefa_id, tipo, nome, mime, tamanho, conteudo) VALUES (?, 'material', ?, ?, ?, ?)`,
        [id, novoArquivo.nome, novoArquivo.mime, novoArquivo.tamanho, novoArquivo.buffer]
      );
    }
  });
  res.json((await montarTarefas([await buscarTarefa(id, req.user)]))[0]);
});

router.delete('/tarefas/:id', exigirPerfil('coordenador'), async (req, res) => {
  const id = U.idParam(req.params.id);
  await buscarTarefa(id, req.user);              // 404 se fora do escopo
  await pool.query('DELETE FROM tarefa WHERE tarefa_id = ?', [id]); // anexos saem por ON DELETE CASCADE
  res.json({ ok: true });
});

// Entregas (respostas) do estagiário na própria tarefa
router.post('/tarefas/:id/entregas', exigirPerfil('estagiario'), async (req, res) => {
  const id = U.idParam(req.params.id);
  await buscarTarefa(id, req.user);
  const f = lerArquivo(req.body && req.body.arquivo);
  await comTransacao(async (conn) => {
    await conn.query(
      `INSERT INTO tarefa_arquivo (tarefa_id, tipo, nome, mime, tamanho, conteudo) VALUES (?, 'entrega', ?, ?, ?, ?)`,
      [id, f.nome, f.mime, f.tamanho, f.buffer]
    );
    await conn.query('UPDATE tarefa SET resposta_em = NOW() WHERE tarefa_id = ?', [id]);
  });
  res.status(201).json((await montarTarefas([await buscarTarefa(id, req.user)]))[0]);
});

router.delete('/tarefas/:id/entregas/:arquivoId', exigirPerfil('estagiario'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const arquivoId = U.idParam(req.params.arquivoId, 'arquivoId');
  await buscarTarefa(id, req.user);
  await comTransacao(async (conn) => {
    const [r] = await conn.query(`DELETE FROM tarefa_arquivo WHERE arquivo_id = ? AND tarefa_id = ? AND tipo = 'entrega'`, [arquivoId, id]);
    if (!r.affectedRows) throw U.httpError(404, 'Arquivo não encontrado.');
    const [[{ restam }]] = await conn.query(`SELECT COUNT(*) AS restam FROM tarefa_arquivo WHERE tarefa_id = ? AND tipo = 'entrega'`, [id]);
    if (!restam) await conn.query('UPDATE tarefa SET resposta_em = NULL WHERE tarefa_id = ?', [id]);
  });
  res.json((await montarTarefas([await buscarTarefa(id, req.user)]))[0]);
});

/* ═════════════════════════ RELATÓRIOS ═════════════════════════ */
const dtoRelatorio = (r) => ({
  id: String(r.relatorio_id),
  idEstagiario: String(r.estagiario_id),
  titulo: r.titulo || '',
  texto: r.conteudo,
  data: U.soData(r.data_envio),
  dataHora: r.data_envio
});

router.get('/relatorios', async (req, res) => {
  const sub = subqueryEstagiarios(req.user);
  const [rows] = await pool.query(`SELECT * FROM relatorio WHERE estagiario_id IN (${sub.sql}) ORDER BY relatorio_id DESC`, sub.params);
  res.json(rows.map(dtoRelatorio));
});

router.post('/relatorios', exigirPerfil('estagiario'), async (req, res) => {
  const d = req.body || {};
  const conteudo = U.texto(d.texto ?? d.conteudo, { max: 10000, obrigatorio: true, campo: 'Conteúdo do relatório' });
  const titulo = U.texto(d.titulo, { max: 254, campo: 'Título' });
  const [r] = await pool.query('INSERT INTO relatorio (estagiario_id, titulo, conteudo) VALUES (?, ?, ?)', [req.user.refId, titulo, conteudo]);
  const [rows] = await pool.query('SELECT * FROM relatorio WHERE relatorio_id = ?', [r.insertId]);
  res.status(201).json(dtoRelatorio(rows[0]));
});

router.put('/relatorios/:id', exigirPerfil('estagiario'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const conteudo = U.texto(req.body && (req.body.texto ?? req.body.conteudo), { max: 10000, obrigatorio: true, campo: 'Conteúdo do relatório' });
  const [r] = await pool.query('UPDATE relatorio SET conteudo = ? WHERE relatorio_id = ? AND estagiario_id = ?', [conteudo, id, req.user.refId]);
  if (!r.affectedRows) throw U.httpError(404, 'Relatório não encontrado.');
  const [rows] = await pool.query('SELECT * FROM relatorio WHERE relatorio_id = ?', [id]);
  res.json(dtoRelatorio(rows[0]));
});

router.delete('/relatorios/:id', exigirPerfil('estagiario'), async (req, res) => {
  const [r] = await pool.query('DELETE FROM relatorio WHERE relatorio_id = ? AND estagiario_id = ?', [U.idParam(req.params.id), req.user.refId]);
  if (!r.affectedRows) throw U.httpError(404, 'Relatório não encontrado.');
  res.json({ ok: true });
});

/* ═══════════════════════════ PONTOS ═══════════════════════════ */
const dtoPonto = (p) => ({
  id: String(p.ponto_id),
  idEstagiario: String(p.estagiario_id),
  data: U.soData(p.dia),
  entrada: U.hhmm(p.hora_entrada),
  saida: U.hhmm(p.hora_saida)
});

router.get('/pontos', async (req, res) => {
  const sub = subqueryEstagiarios(req.user);
  const [rows] = await pool.query(`SELECT * FROM ponto WHERE estagiario_id IN (${sub.sql}) ORDER BY dia DESC, ponto_id DESC`, sub.params);
  res.json(rows.map(dtoPonto));
});

router.post('/pontos', exigirPerfil('estagiario'), async (req, res) => {
  const d = req.body || {};
  // Dia e hora vêm do servidor; o corpo da requisição é ignorado.
  const { dia, hora: entrada } = agoraSP();
  const [existe] = await pool.query('SELECT 1 FROM ponto WHERE estagiario_id = ? AND dia = ?', [req.user.refId, dia]);
  if (existe.length) throw U.httpError(409, 'O ponto deste dia já foi registrado.');
  const [r] = await pool.query('INSERT INTO ponto (estagiario_id, dia, hora_entrada) VALUES (?, ?, ?)', [req.user.refId, dia, entrada]);
  const [rows] = await pool.query('SELECT * FROM ponto WHERE ponto_id = ?', [r.insertId]);
  res.status(201).json(dtoPonto(rows[0]));
});

router.put('/pontos/:id', exigirPerfil('estagiario'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const saida = agoraSP().hora;
  await comTransacao(async (conn) => {
    const [rows] = await conn.query('SELECT * FROM ponto WHERE ponto_id = ? AND estagiario_id = ? FOR UPDATE', [id, req.user.refId]);
    if (!rows.length) throw U.httpError(404, 'Registro de ponto não encontrado.');
    const p = rows[0];
    if (p.hora_saida) throw U.httpError(409, 'A saída deste dia já foi registrada.');
    if (!p.hora_entrada) throw U.bad('Não há entrada registrada para este dia.');
    if (saida < p.hora_entrada) throw U.bad('A saída não pode ser anterior à entrada.');
    await conn.query('UPDATE ponto SET hora_saida = ? WHERE ponto_id = ?', [saida, id]);
  });
  const [rows] = await pool.query('SELECT * FROM ponto WHERE ponto_id = ?', [id]);
  res.json(dtoPonto(rows[0]));
});

/* ═══════════════════ AVALIAÇÕES DO COORDENADOR ═══════════════════ */
const dtoAvaliacao = (a) => ({
  id: String(a.avaliacao_id),
  idEstagiario: String(a.estagiario_id),
  tceId: String(a.tce_id),
  periodo: a.periodo,
  pontualidade: a.pontualidade,
  postura: a.postura,
  desempenho: a.desempenho,
  observacao: a.observacao || '',
  data: U.soData(a.data_avaliacao)
});

router.get('/avaliacoes', async (req, res) => {
  const sub = subqueryEstagiarios(req.user);
  const [rows] = await pool.query(`SELECT * FROM avaliacao WHERE estagiario_id IN (${sub.sql}) ORDER BY avaliacao_id DESC`, sub.params);
  res.json(rows.map(dtoAvaliacao));
});

router.post('/avaliacoes', exigirPerfil('coordenador'), async (req, res) => {
  const d = req.body || {};
  const estagiarioId = U.idParam(d.idEstagiario, 'Estagiário');
  const periodo = U.texto(d.periodo, { max: 20, obrigatorio: true, campo: 'Período' });
  const nota = (v, campo) => U.inteiro(v, { min: 1, max: 5, obrigatorio: true, campo });
  const pontualidade = nota(d.pontualidade, 'Pontualidade');
  const postura = nota(d.postura, 'Postura profissional');
  const desempenho = nota(d.desempenho, 'Desempenho');
  const observacao = U.texto(d.observacao, { max: 5000, campo: 'Observação' });
  const dia = dataDoCliente(d.data, 'Data da avaliação');
  await exigirEstagiarioDaEmpresa(req.user, estagiarioId);

  // a avaliação fica ligada ao TCE do estagiário com a empresa do coordenador (preferindo o assinado)
  const [tces] = await pool.query(
    `SELECT tce_id FROM TCE WHERE estagiario_id = ? AND empresa_id = ? ORDER BY (status = 'assinado') DESC, tce_id DESC LIMIT 1`,
    [estagiarioId, req.user.empresaId]
  );
  if (!tces.length) throw U.httpError(403, 'Estagiário sem TCE com a sua empresa.');

  const [r] = await pool.query(
    `INSERT INTO avaliacao (tce_id, estagiario_id, coordenador_id, periodo, pontualidade, postura, desempenho, observacao, data_avaliacao)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tces[0].tce_id, estagiarioId, req.user.refId, periodo, pontualidade, postura, desempenho, observacao, dia]
  );
  const [rows] = await pool.query('SELECT * FROM avaliacao WHERE avaliacao_id = ?', [r.insertId]);
  res.status(201).json(dtoAvaliacao(rows[0]));
});

/* ═════════════════════════ AUTOAVALIAÇÕES ═════════════════════════ */
const dtoAutoavaliacao = (a) => ({
  id: String(a.autoavaliacao_id),
  idEstagiario: String(a.estagiario_id),
  data: U.soData(a.data_avaliacao),
  satisfacao: a.satisfacao,
  clareza: a.clareza,
  notaEmpresa: a.nota_empresa,
  notaCoordenador: a.nota_coordenador,
  comentario: a.comentario || ''
});

// Autoavaliação é do estagiário; a instituição acompanha os seus estudantes. Empresa/coordenador não veem.
router.get('/autoavaliacoes', async (req, res) => {
  if (!['estagiario', 'instituicao'].includes(req.user.tipo)) return res.json([]);
  const sub = subqueryEstagiarios(req.user);
  const [rows] = await pool.query(`SELECT * FROM autoavaliacao WHERE estagiario_id IN (${sub.sql}) ORDER BY autoavaliacao_id DESC`, sub.params);
  res.json(rows.map(dtoAutoavaliacao));
});

router.post('/autoavaliacoes', exigirPerfil('estagiario'), async (req, res) => {
  const d = req.body || {};
  const nota = (v, campo) => U.inteiro(v, { min: 1, max: 5, obrigatorio: true, campo });
  const satisfacao = nota(d.satisfacao, 'Satisfação');
  const clareza = nota(d.clareza, 'Clareza das atividades');
  const notaEmpresa = nota(d.notaEmpresa, 'Avaliação da empresa');
  const notaCoordenador = nota(d.notaCoordenador, 'Avaliação do coordenador');
  const comentario = U.texto(d.comentario, { max: 5000, campo: 'Comentário' });
  const dia = dataDoCliente(d.data, 'Data');
  const [r] = await pool.query(
    `INSERT INTO autoavaliacao (estagiario_id, satisfacao, clareza, nota_empresa, nota_coordenador, comentario, data_avaliacao)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [req.user.refId, satisfacao, clareza, notaEmpresa, notaCoordenador, comentario, dia]
  );
  const [rows] = await pool.query('SELECT * FROM autoavaliacao WHERE autoavaliacao_id = ?', [r.insertId]);
  res.status(201).json(dtoAutoavaliacao(rows[0]));
});

/* ═══════════════════════════ MENSAGENS ═══════════════════════════ */
const dtoMensagem = (m) => ({
  id: String(m.mensagem_id),
  remetenteTipo: m.remetente_tipo,
  remetenteNome: m.remetente_nome || '',
  destinatarioId: String(m.destinatario_id),
  texto: m.texto,
  dataHora: m.data_hora,
  dataHoraFormatada: U.dataHoraBR(m.data_hora)
});

// A instituição vê o que enviou; o estagiário vê o que recebeu; os demais perfis não têm mensagens.
router.get('/mensagens', async (req, res) => {
  let sql; let params;
  if (req.user.tipo === 'instituicao') { sql = 'SELECT * FROM mensagem WHERE remetente_usuario_id = ?'; params = [req.user.usuarioId]; }
  else if (req.user.tipo === 'estagiario') { sql = 'SELECT * FROM mensagem WHERE destinatario_id = ?'; params = [req.user.refId]; }
  else return res.json([]);
  const [rows] = await pool.query(sql + ' ORDER BY mensagem_id DESC', params);
  res.json(rows.map(dtoMensagem));
});

router.post('/mensagens', exigirPerfil('instituicao'), async (req, res) => {
  const d = req.body || {};
  const destinatarioId = U.idParam(d.destinatarioId, 'Destinatário');
  const texto = U.texto(d.texto, { max: 2000, obrigatorio: true, campo: 'Mensagem' });
  const [est] = await pool.query('SELECT 1 FROM estagiario WHERE estagiario_id = ? AND instituicao_id = ?', [destinatarioId, req.user.refId]);
  if (!est.length) throw U.httpError(403, 'O destinatário não é um estagiário da sua instituição.');
  const [r] = await pool.query(
    'INSERT INTO mensagem (remetente_tipo, remetente_nome, remetente_usuario_id, destinatario_id, texto) VALUES (?, ?, ?, ?, ?)',
    ['instituicao', req.user.nome, req.user.usuarioId, destinatarioId, texto]
  );
  const [rows] = await pool.query('SELECT * FROM mensagem WHERE mensagem_id = ?', [r.insertId]);
  res.status(201).json(dtoMensagem(rows[0]));
});

module.exports = router;
