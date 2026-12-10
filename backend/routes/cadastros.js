/**
 * routes/cadastros.js — empresas, instituições, cursos, estagiários e coordenadores.
 * Todos os relacionamentos usam IDs reais; nada é criado "para contornar" um vínculo inválido.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/database');
const { comTransacao } = require('../lib/db');
const { autenticar, exigirPerfil } = require('../lib/auth');
const { subqueryEstagiarios } = require('../lib/escopo');
const U = require('../lib/util');
const { criarLimitador } = require('../lib/limitador');

const router = express.Router();
const limiteCadastro = criarLimitador({ max: 20, janelaMs: 60 * 60 * 1000 });
const limiteConsultaCnpj = criarLimitador({ max: 60, chave: (req) => req.ip });

const COLUNA_USUARIO = { empresa: 'empresa_id', instituicao: 'instituicao_id', coordenador: 'coordenador_id', estagiario: 'estagiario_id' };

/** Cria a conta de login (senha com bcrypt) ligada à entidade pela FK correta. */
async function criarUsuario(conn, { tipo, codigo, email, senha, nome, refId }) {
  const hash = await bcrypt.hash(senha, 12);
  const col = COLUNA_USUARIO[tipo];
  await conn.query(
    `INSERT INTO usuarios (tipo, codigo, email, senha_hash, nome, ${col}) VALUES (?, ?, ?, ?, ?, ?)`,
    [tipo, codigo, email, hash, nome, refId]
  );
}

async function inserirEndereco(conn, e) {
  const [r] = await conn.query(
    `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, estado, pais) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.estado, e.pais]
  );
  return r.insertId;
}

/* ───────────────────── EMPRESAS / INSTITUIÇÕES ───────────────────── */
router.get('/cnpj/:cnpj', limiteConsultaCnpj, async (req, res) => {
  const cnpj = U.cnpj(req.params.cnpj);
  const resposta = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
  if (!resposta.ok) throw U.httpError(404, 'CNPJ não encontrado.');
  const dados = await resposta.json();
  res.json(dados);
});

router.post('/empresas', limiteCadastro, async (req, res) => {
  const d = req.body || {};
  const nome = U.texto(d.nome, { max: 350, obrigatorio: true, campo: 'Nome da empresa' });
  const cnpj = U.cnpj(d.cnpj);
  const email = U.email(d.email, { obrigatorio: true });
  const senha = U.senha(d.senha);
  const telefone = U.telefone(d.telefone);
  const area = U.texto(d.area_atuacao ?? d.areaAtuacao, { max: 254, campo: 'Área de atuação' });
  const end = U.endereco(d.endereco);

  const out = await comTransacao(async (conn) => {
    const enderecoId = await inserirEndereco(conn, end);
    const [r] = await conn.query(
      `INSERT INTO empresa (endereco_id, nome, cnpj, telefone, email, area_atuacao) VALUES (?, ?, ?, ?, ?, ?)`,
      [enderecoId, nome, cnpj, telefone, email, area]
    );
    await criarUsuario(conn, { tipo: 'empresa', codigo: cnpj, email, senha, nome, refId: r.insertId });
    return { id: String(r.insertId), nome };
  });
  res.status(201).json(out);
});

router.post('/instituicoes', limiteCadastro, async (req, res) => {
  const d = req.body || {};
  const nome = U.texto(d.nome, { max: 254, obrigatorio: true, campo: 'Nome da instituição' });
  const cnpj = U.cnpj(d.cnpj);
  const email = U.email(d.email, { obrigatorio: true });
  const senha = U.senha(d.senha);
  const telefone = U.telefone(d.telefone);
  const end = U.endereco(d.endereco);

  const out = await comTransacao(async (conn) => {
    const enderecoId = await inserirEndereco(conn, end);
    const [r] = await conn.query(
      `INSERT INTO instituicao_ensino (endereco_id, nome, cnpj, telefone, email) VALUES (?, ?, ?, ?, ?)`,
      [enderecoId, nome, cnpj, telefone, email]
    );
    await criarUsuario(conn, { tipo: 'instituicao', codigo: cnpj, email, senha, nome, refId: r.insertId });
    return { id: String(r.insertId), nome };
  });
  res.status(201).json(out);
});

// Listagens para seleção (ex.: TCE). Exigem login e expõem apenas id e nome.
router.get('/empresas', autenticar, async (req, res) => {
  let sql = 'SELECT empresa_id AS id, nome FROM empresa';
  const params = [];
  if (req.user.tipo === 'empresa') {
    sql += ' WHERE empresa_id = ?';
    params.push(req.user.refId);
  } else if (req.user.tipo === 'coordenador') {
    sql += ' WHERE empresa_id = ?';
    params.push(req.user.empresaId);
  } else if (req.user.tipo === 'estagiario') {
    sql += ' WHERE empresa_id IN (SELECT empresa_id FROM TCE WHERE estagiario_id = ?)';
    params.push(req.user.refId);
  }
  sql += ' ORDER BY nome';
  const [rows] = await pool.query(sql, params);
  res.json(rows.map((r) => ({ id: String(r.id), nome: r.nome })));
});

router.get('/instituicoes', autenticar, async (req, res) => {
  let sql = 'SELECT instituicao_id AS id, nome FROM instituicao_ensino';
  const params = [];
  if (req.user.tipo === 'instituicao') {
    sql += ' WHERE instituicao_id = ?';
    params.push(req.user.refId);
  } else if (req.user.tipo === 'estagiario') {
    sql += ' WHERE instituicao_id = ?';
    params.push(req.user.refId);
  }
  sql += ' ORDER BY nome';
  const [rows] = await pool.query(sql, params);
  res.json(rows.map((r) => ({ id: String(r.id), nome: r.nome })));
});

/* ───────────────────────────── CURSOS ───────────────────────────── */
router.get('/cursos', autenticar, exigirPerfil('instituicao'), async (req, res) => {
  const [rows] = await pool.query('SELECT curso_id AS id, nome, grau FROM curso WHERE instituicao_id = ? ORDER BY nome', [req.user.refId]);
  res.json(rows.map((r) => ({ id: String(r.id), nome: r.nome, grau: r.grau })));
});

router.post('/cursos', autenticar, exigirPerfil('instituicao'), async (req, res) => {
  const nome = U.texto(req.body && req.body.nome, { max: 254, obrigatorio: true, campo: 'Nome do curso' });
  const grau = U.texto(req.body && req.body.grau, { max: 254, campo: 'Grau' });
  const [r] = await pool.query('INSERT INTO curso (instituicao_id, nome, grau) VALUES (?, ?, ?)', [req.user.refId, nome, grau]);
  res.status(201).json({ id: String(r.insertId), nome, grau });
});

/**
 * Curso do estagiário SEMPRE dentro da instituição autenticada.
 * Aceita cursoId (validado) ou o nome: se a própria instituição ainda não tem o curso, ele é
 * cadastrado sob ela — a instituição é a dona legítima do curso (nada é criado em outras entidades).
 */
async function resolverCurso(conn, instituicaoId, { cursoId, curso, grau }) {
  if (cursoId !== undefined && cursoId !== null && cursoId !== '') {
    const id = U.idParam(cursoId, 'cursoId');
    const [r] = await conn.query('SELECT curso_id FROM curso WHERE curso_id = ? AND instituicao_id = ?', [id, instituicaoId]);
    if (!r.length) throw U.bad('Curso inválido para a sua instituição.');
    if (grau !== undefined) {
      const grauCurso = U.texto(grau, { max: 254, campo: 'Grau do curso' });
      await conn.query('UPDATE curso SET grau = COALESCE(?, grau) WHERE curso_id = ?', [grauCurso, id]);
    }
    return id;
  }
  const nome = U.texto(curso, { max: 254, obrigatorio: true, campo: 'Curso' });
  const grauCurso = U.texto(grau, { max: 254, campo: 'Grau do curso' });
  const [r] = await conn.query('SELECT curso_id FROM curso WHERE instituicao_id = ? AND nome = ? LIMIT 1', [instituicaoId, nome]);
  if (r.length) {
    if (grauCurso) await conn.query('UPDATE curso SET grau = COALESCE(grau, ?) WHERE curso_id = ?', [grauCurso, r[0].curso_id]);
    return r[0].curso_id;
  }
  const [ins] = await conn.query('INSERT INTO curso (instituicao_id, nome, grau) VALUES (?, ?, ?)', [instituicaoId, nome, grauCurso]);
  return ins.insertId;
}

/* ─────────────────────────── ESTAGIÁRIOS ─────────────────────────── */
const STATUS_ESTAGIARIO = ['pendente', 'ativo', 'finalizado'];
const SELECT_ESTAGIARIO = `
  SELECT e.estagiario_id, e.instituicao_id, i.nome AS instituicao_nome, e.curso_id, c.nome AS curso, c.grau AS curso_grau,
         e.nome, e.cpf, e.email, e.telefone, e.data_nascimento, e.matricula, e.status, e.observacoes, e.inicio
    FROM estagiario e
    JOIN instituicao_ensino i ON i.instituicao_id = e.instituicao_id
    LEFT JOIN curso c ON c.curso_id = e.curso_id`;

const dtoEstagiarioPublico = (r) => ({
  id: String(r.estagiario_id),
  nome: r.nome,
  curso: r.curso || '',
  grauCurso: r.curso_grau || '',
  status: r.status || 'pendente',
  inicio: U.soData(r.inicio),
  instituicaoId: String(r.instituicao_id),
  instituicaoNome: r.instituicao_nome
});
const dtoEstagiario = (r) => ({
  ...dtoEstagiarioPublico(r),
  cursoId: String(r.curso_id),
  cpf: r.cpf,
  matricula: r.matricula,
  email: r.email || '',
  telefone: r.telefone || '',
  dataNascimento: U.soData(r.data_nascimento),
  observacoes: r.observacoes || ''
});
// Empresa e coordenador não recebem CPF, e-mail, telefone, nascimento nem observações internas.
const dtoPara = (user) => (user.tipo === 'estagiario' || user.tipo === 'instituicao' ? dtoEstagiario : dtoEstagiarioPublico);

router.get('/estagiarios', autenticar, async (req, res) => {
  let sql = SELECT_ESTAGIARIO;
  let params = [];
  if (req.user.tipo !== 'empresa') {
    const sub = subqueryEstagiarios(req.user);
    sql += ` WHERE e.estagiario_id IN (${sub.sql})`;
    params = sub.params;
  } else {
    const sub = subqueryEstagiarios(req.user);
    sql += ` WHERE e.estagiario_id IN (${sub.sql})`;
    params = sub.params;
  }
  const limite = Math.min(Math.max(Number(req.query.limit || 100), 1), 500);
  const pagina = Math.max(Number(req.query.page || 1), 1);
  const offset = (pagina - 1) * limite;
  params.push(limite, offset);
  const [rows] = await pool.query(sql + ' ORDER BY e.nome LIMIT ? OFFSET ?', params);
  res.json(rows.map(dtoPara(req.user)));
});

router.get('/estagiarios/:id', autenticar, async (req, res) => {
  const id = U.idParam(req.params.id);
  let sql = SELECT_ESTAGIARIO + ' WHERE e.estagiario_id = ?';
  let params = [id];
  const sub = subqueryEstagiarios(req.user);
  sql += ` AND e.estagiario_id IN (${sub.sql})`;
  params = [id, ...sub.params];
  const [rows] = await pool.query(sql, params);
  if (!rows.length) throw U.httpError(404, 'Estagiário não encontrado.');
  res.json(dtoPara(req.user)(rows[0]));
});

router.post('/estagiarios', autenticar, exigirPerfil('instituicao'), async (req, res) => {
  const d = req.body || {};
  const nome = U.texto(d.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
  const cpf = U.cpf(d.cpf);
  const matricula = U.texto(d.matricula, { max: 250, obrigatorio: true, campo: 'Matrícula' });
  const email = U.email(d.email);
  const telefone = U.telefone(d.telefone);
  const nascimento = U.data(d.dataNascimento ?? d.data_nascimento, { campo: 'Data de nascimento' });
  if (nascimento && nascimento > new Date().toISOString().slice(0, 10)) throw U.bad('Data de nascimento não pode ser futura.');
  const inicio = U.data(d.inicio, { campo: 'Data de início' });
  const status = U.enumerado(d.status, STATUS_ESTAGIARIO, { campo: 'Status', padrao: 'pendente' });
  const observacoes = U.texto(d.observacoes, { max: 5000, campo: 'Observações' });
  const senha = U.senha(d.senha);

  const novoId = await comTransacao(async (conn) => {
    const cursoId = await resolverCurso(conn, req.user.refId, { cursoId: d.cursoId, curso: d.curso, grau: d.grauCurso ?? d.grau });
    const [r] = await conn.query(
      `INSERT INTO estagiario (instituicao_id, curso_id, nome, cpf, email, telefone, data_nascimento, matricula, status, observacoes, inicio)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.refId, cursoId, nome, cpf, email, telefone, nascimento, matricula, status, observacoes, inicio]
    );
    await criarUsuario(conn, { tipo: 'estagiario', codigo: cpf, email, senha, nome, refId: r.insertId });
    return r.insertId;
  });
  const [rows] = await pool.query(SELECT_ESTAGIARIO + ' WHERE e.estagiario_id = ?', [novoId]);
  res.status(201).json(dtoEstagiario(rows[0]));
});

router.put('/estagiarios/:id', autenticar, exigirPerfil('instituicao'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const d = req.body || {};
  await comTransacao(async (conn) => {
    const [atual] = await conn.query('SELECT cpf FROM estagiario WHERE estagiario_id = ? AND instituicao_id = ? FOR UPDATE', [id, req.user.refId]);
    if (!atual.length) throw U.httpError(404, 'Estagiário não encontrado.');
    if (d.cpf !== undefined && U.digits(d.cpf) !== atual[0].cpf) throw U.bad('O CPF não pode ser alterado (é o login do estagiário).');

    const campos = {};
    if (d.nome !== undefined) campos.nome = U.texto(d.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
    if (d.email !== undefined) campos.email = U.email(d.email);
    if (d.telefone !== undefined) campos.telefone = U.telefone(d.telefone);
    if (d.matricula !== undefined) campos.matricula = U.texto(d.matricula, { max: 250, obrigatorio: true, campo: 'Matrícula' });
    if (d.dataNascimento !== undefined) campos.data_nascimento = U.data(d.dataNascimento, { campo: 'Data de nascimento' });
    if (d.inicio !== undefined) campos.inicio = U.data(d.inicio, { campo: 'Data de início' });
    if (d.status !== undefined) campos.status = U.enumerado(d.status, STATUS_ESTAGIARIO, { campo: 'Status' });
    if (d.observacoes !== undefined) campos.observacoes = U.texto(d.observacoes, { max: 5000, campo: 'Observações' });
    if (d.cursoId !== undefined || d.curso) {
      campos.curso_id = await resolverCurso(conn, req.user.refId, { cursoId: d.cursoId, curso: d.curso, grau: d.grauCurso ?? d.grau });
    } else if (d.grauCurso !== undefined || d.grau !== undefined) {
      const [cursoAtual] = await conn.query('SELECT curso_id FROM estagiario WHERE estagiario_id = ? AND instituicao_id = ?', [id, req.user.refId]);
      if (cursoAtual.length) {
        await conn.query('UPDATE curso SET grau = ? WHERE curso_id = ? AND instituicao_id = ?', [
          U.texto(d.grauCurso ?? d.grau, { max: 254, campo: 'Grau do curso' }),
          cursoAtual[0].curso_id,
          req.user.refId
        ]);
      }
    }
    if (!Object.keys(campos).length) throw U.bad('Nenhum campo para atualizar.');

    const sets = Object.keys(campos).map((k) => `\`${k}\` = ?`).join(', ');
    await conn.query(`UPDATE estagiario SET ${sets} WHERE estagiario_id = ?`, [...Object.values(campos), id]);
    // nome e e-mail também ficam na conta de login: mantém os dois em sincronia
    if (campos.nome !== undefined) await conn.query('UPDATE usuarios SET nome = ? WHERE estagiario_id = ?', [campos.nome, id]);
    if (campos.email !== undefined) await conn.query('UPDATE usuarios SET email = ? WHERE estagiario_id = ?', [campos.email, id]);
  });
  const [rows] = await pool.query(SELECT_ESTAGIARIO + ' WHERE e.estagiario_id = ?', [id]);
  res.json(dtoEstagiario(rows[0]));
});

router.delete('/estagiarios/:id', autenticar, exigirPerfil('instituicao'), async (req, res) => {
  const id = U.idParam(req.params.id);
  // O banco recusa (409) se houver TCE, tarefas, relatórios etc.: nenhum dado é apagado em cascata.
  const [r] = await pool.query('DELETE FROM estagiario WHERE estagiario_id = ? AND instituicao_id = ?', [id, req.user.refId]);
  if (!r.affectedRows) throw U.httpError(404, 'Estagiário não encontrado.');
  res.json({ ok: true });
});

/* ────────────────────────── COORDENADORES ────────────────────────── */
const dtoCoordenador = (r) => ({
  id: String(r.coordenador_id),
  empresaId: String(r.empresa_id),
  nome: r.nome,
  email: r.email,
  cpf: r.cpf,
  telefone: r.telefone || '',
  cargo: r.cargo || '',
  departamento: r.departamento || '',
  criadoEm: r.criado_em
});

router.get('/coordenadores', autenticar, async (req, res) => {
  if (!['empresa', 'coordenador'].includes(req.user.tipo)) return res.json([]);
  const [rows] = await pool.query('SELECT * FROM coordenador WHERE empresa_id = ? ORDER BY nome', [req.user.empresaId]);
  res.json(rows.map(dtoCoordenador));
});

router.post('/coordenadores', autenticar, exigirPerfil('empresa'), async (req, res) => {
  const d = req.body || {};
  const nome = U.texto(d.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
  const email = U.email(d.email, { obrigatorio: true });
  const cpf = U.cpf(d.cpf);
  const telefone = U.telefone(d.telefone);
  const cargo = U.texto(d.cargo, { max: 100, campo: 'Cargo' });
  const departamento = U.texto(d.departamento, { max: 100, campo: 'Departamento' });
  const senha = U.senha(d.senha);

  const novoId = await comTransacao(async (conn) => {
    const [r] = await conn.query(
      `INSERT INTO coordenador (empresa_id, nome, email, cpf, telefone, cargo, departamento) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.user.refId, nome, email, cpf, telefone, cargo, departamento]
    );
    await criarUsuario(conn, { tipo: 'coordenador', codigo: cpf, email, senha, nome, refId: r.insertId });
    return r.insertId;
  });
  const [rows] = await pool.query('SELECT * FROM coordenador WHERE coordenador_id = ?', [novoId]);
  res.status(201).json(dtoCoordenador(rows[0]));
});

router.put('/coordenadores/:id', autenticar, exigirPerfil('empresa'), async (req, res) => {
  const id = U.idParam(req.params.id);
  const d = req.body || {};
  await comTransacao(async (conn) => {
    const [atual] = await conn.query('SELECT cpf FROM coordenador WHERE coordenador_id = ? AND empresa_id = ? FOR UPDATE', [id, req.user.refId]);
    if (!atual.length) throw U.httpError(404, 'Coordenador não encontrado.');
    if (d.cpf !== undefined && U.digits(d.cpf) !== atual[0].cpf) throw U.bad('O CPF não pode ser alterado (é o login do coordenador).');
    const campos = {};
    if (d.nome !== undefined) campos.nome = U.texto(d.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
    if (d.email !== undefined) campos.email = U.email(d.email, { obrigatorio: true });
    if (d.telefone !== undefined) campos.telefone = U.telefone(d.telefone);
    if (d.cargo !== undefined) campos.cargo = U.texto(d.cargo, { max: 100, campo: 'Cargo' });
    if (d.departamento !== undefined) campos.departamento = U.texto(d.departamento, { max: 100, campo: 'Departamento' });
    if (!Object.keys(campos).length) throw U.bad('Nenhum campo para atualizar.');
    const sets = Object.keys(campos).map((k) => `\`${k}\` = ?`).join(', ');
    await conn.query(`UPDATE coordenador SET ${sets} WHERE coordenador_id = ?`, [...Object.values(campos), id]);
    if (campos.nome !== undefined) await conn.query('UPDATE usuarios SET nome = ? WHERE coordenador_id = ?', [campos.nome, id]);
    if (campos.email !== undefined) await conn.query('UPDATE usuarios SET email = ? WHERE coordenador_id = ?', [campos.email, id]);
  });
  const [rows] = await pool.query('SELECT * FROM coordenador WHERE coordenador_id = ?', [id]);
  res.json(dtoCoordenador(rows[0]));
});

router.delete('/coordenadores/:id', autenticar, exigirPerfil('empresa'), async (req, res) => {
  const id = U.idParam(req.params.id);
  // a conta de login sai junto (FK ON DELETE CASCADE); tarefas/avaliações ficam com coordenador_id = NULL
  const [r] = await pool.query('DELETE FROM coordenador WHERE coordenador_id = ? AND empresa_id = ?', [id, req.user.refId]);
  if (!r.affectedRows) throw U.httpError(404, 'Coordenador não encontrado.');
  res.json({ ok: true, id: String(id) });
});

router.helpers = { criarUsuario, resolverCurso };
module.exports = router;
