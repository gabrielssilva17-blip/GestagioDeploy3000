/**
 * routes/tce.js — Termo de Compromisso de Estágio e assinaturas tripartites.
 * Empresa, instituição e estagiário são ligados por IDs reais (nada é criado pelo nome).
 * A assinatura só é aceita da própria parte (token do perfil + vínculo com o TCE).
 */
const express = require('express');
const { pool } = require('../config/database');
const { comTransacao } = require('../lib/db');
const { autenticar, exigirPerfil } = require('../lib/auth');
const U = require('../lib/util');

const router = express.Router();
router.use('/tces', autenticar);

const PAPEIS = ['empresa', 'instituicao', 'estagiario'];

const SELECT_TCE = `
  SELECT t.*, e.nome AS empresa_nome, i.nome AS instituicao_nome, c.nome AS curso_nome, es.nome AS estagiario_nome
    FROM TCE t
    JOIN empresa e ON e.empresa_id = t.empresa_id
    JOIN instituicao_ensino i ON i.instituicao_id = t.instituicao_id
    JOIN estagiario es ON es.estagiario_id = t.estagiario_id
    LEFT JOIN curso c ON c.curso_id = es.curso_id`;

/** Condição SQL de visibilidade por perfil. */
function filtroVisibilidade(user) {
  switch (user.tipo) {
    case 'empresa': return { sql: 't.empresa_id = ?', params: [user.refId] };
    case 'coordenador': return { sql: 't.empresa_id = ?', params: [user.empresaId ?? 0] };
    case 'instituicao': return { sql: 't.instituicao_id = ?', params: [user.refId] };
    default: return { sql: 't.estagiario_id = ?', params: [user.refId] };
  }
}

async function montar(rows) {
  if (!rows.length) return [];
  const [ass] = await pool.query('SELECT * FROM tce_assinatura WHERE tce_id IN (?)', [rows.map((r) => r.tce_id)]);
  const porTce = new Map();
  for (const assinatura of ass) {
    if (!porTce.has(assinatura.tce_id)) porTce.set(assinatura.tce_id, new Map());
    porTce.get(assinatura.tce_id).set(assinatura.papel, assinatura);
  }
  return rows.map((t) => {
    const assinaturas = {};
    const doTce = porTce.get(t.tce_id);
    for (const papel of PAPEIS) {
      const a = doTce && doTce.get(papel);
      assinaturas[papel] = { assinado: !!(a && a.assinado), nome: a ? a.nome : '', data: a && a.assinado ? U.dataHoraBR(a.assinado_em) : '' };
    }
    return {
      id: String(t.tce_id),
      idEstagiario: String(t.estagiario_id),
      estagiarioNome: t.estagiario_nome,
      empresaId: String(t.empresa_id),
      instituicaoId: String(t.instituicao_id),
      empresa: t.empresa_nome,
      instituicao: t.instituicao_nome,
      curso: t.curso_nome || '—',
      supervisorEmpresa: t.supervisor_nome || '—',
      orientadorInstituicao: t.orientador_nome || '—',
      dataInicio: U.soData(t.data_inicio),
      dataFim: U.soData(t.data_fim_prevista),
      cargaHoraria: t.carga_horaria ? `${t.carga_horaria}h semanais` : '—',
      jornadaDiaria: t.jornada_diaria,
      bolsa: U.formatMoney(t.bolsa_estagio_valor),
      auxilioTransporte: U.formatMoney(t.valor_auxilio_transporte),
      tipoAtividade: t.tipo_atividade || '',
      status: t.status || 'pendente',
      assinaturas
    };
  });
}

async function buscar(id, user) {
  const f = filtroVisibilidade(user);
  const [rows] = await pool.query(`${SELECT_TCE} WHERE t.tce_id = ? AND ${f.sql}`, [id, ...f.params]);
  if (!rows.length) throw U.httpError(404, 'TCE não encontrado.');
  return (await montar(rows))[0];
}

function lerCampos(d) {
  const horas = U.inteiro(String(d.cargaHoraria ?? '').match(/\d+/)?.[0], { min: 1, max: 44, obrigatorio: true, campo: 'Carga horária semanal' });
  const jornadaDiaria = d.jornadaDiaria === undefined || d.jornadaDiaria === '' ? null : U.inteiro(d.jornadaDiaria, { min: 1, max: 6, campo: 'Jornada diária' });
  const dataInicio = U.data(d.dataInicio, { obrigatorio: true, campo: 'Data de início' });
  const dataFim = U.data(d.dataFim, { campo: 'Data de término' });
  if (dataFim && dataFim < dataInicio) throw U.bad('A data de término não pode ser anterior ao início.');
  return {
    tipo_atividade: U.texto(d.tipoAtividade, { max: 1000, campo: 'Tipo de atividade' }),
    carga_horaria: horas,
    jornada_diaria: jornadaDiaria,
    bolsa_estagio_valor: U.dinheiro(d.bolsa, { campo: 'Bolsa' }),
    valor_auxilio_transporte: U.dinheiro(d.valorAuxilioTransporte ?? d.auxilio, { campo: 'Auxílio-transporte' }),
    data_inicio: dataInicio,
    data_fim_prevista: dataFim,
    supervisor_nome: U.texto(d.supervisorEmpresa, { max: 254, obrigatorio: true, campo: 'Supervisor' }),
    orientador_nome: U.texto(d.orientadorInstituicao, { max: 254, obrigatorio: true, campo: 'Orientador' })
  };
}

router.get('/tces', async (req, res) => {
  const f = filtroVisibilidade(req.user);
  const [rows] = await pool.query(`${SELECT_TCE} WHERE ${f.sql} ORDER BY t.tce_id DESC`, f.params);
  res.json(await montar(rows));
});

router.get('/tces/:id', async (req, res) => res.json(await buscar(U.idParam(req.params.id), req.user)));

router.post('/tces', exigirPerfil('empresa', 'instituicao'), async (req, res) => {
  const d = req.body || {};
  const estagiarioId = U.idParam(d.idEstagiario, 'Estagiário');
  const campos = lerCampos(d);

  const novoId = await comTransacao(async (conn) => {
    const [est] = await conn.query('SELECT instituicao_id FROM estagiario WHERE estagiario_id = ?', [estagiarioId]);
    if (!est.length) throw U.httpError(404, 'Estagiário não encontrado.');
    const instituicaoId = est[0].instituicao_id; // a instituição do TCE é sempre a do estagiário

    let empresaId;
    if (req.user.tipo === 'empresa') {
      empresaId = req.user.refId;
    } else {
      if (instituicaoId !== req.user.refId) throw U.httpError(403, 'Este estagiário não pertence à sua instituição.');
      empresaId = U.idParam(d.empresaId, 'Empresa');
      const [emp] = await conn.query('SELECT 1 FROM empresa WHERE empresa_id = ?', [empresaId]);
      if (!emp.length) throw U.bad('Empresa não encontrada.');
    }
    if (d.empresaId !== undefined && req.user.tipo === 'empresa' && Number(d.empresaId) !== empresaId) {
      throw U.httpError(403, 'A empresa do TCE deve ser a sua.');
    }

    const [r] = await conn.query(
      `INSERT INTO TCE (tipo_atividade, carga_horaria, jornada_diaria, bolsa_estagio_valor, valor_auxilio_transporte, data_inicio, data_fim_prevista,
                        status_estagiario, estagiario_id, instituicao_id, empresa_id, supervisor_nome, orientador_nome, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?, ?, ?, 'pendente')`,
      [campos.tipo_atividade, campos.carga_horaria, campos.jornada_diaria, campos.bolsa_estagio_valor, campos.valor_auxilio_transporte, campos.data_inicio, campos.data_fim_prevista,
       estagiarioId, instituicaoId, empresaId, campos.supervisor_nome, campos.orientador_nome]
    );
    const values = PAPEIS.map(() => '(?, ?)').join(', ');
    await conn.query(
      `INSERT INTO tce_assinatura (tce_id, papel) VALUES ${values}`,
      PAPEIS.flatMap((papel) => [r.insertId, papel])
    );
    return r.insertId;
  });
  res.status(201).json(await buscar(novoId, req.user));
});

/** Só empresa/instituição do próprio TCE alteram ou excluem, e apenas antes da primeira assinatura. */
async function tcePodeSerEditado(id, user) {
  const tce = await buscar(id, user);
  if (!['empresa', 'instituicao'].includes(user.tipo)) throw U.httpError(403, 'Operação não autorizada para o seu perfil.');
  if (PAPEIS.some((p) => tce.assinaturas[p].assinado)) throw U.httpError(409, 'O TCE já possui assinaturas e não pode ser alterado.');
  return tce;
}

router.put('/tces/:id', async (req, res) => {
  const id = U.idParam(req.params.id);
  const campos = lerCampos(req.body || {});
  const sets = Object.keys(campos).map((k) => `\`${k}\` = ?`).join(', ');
  await comTransacao(async (conn) => {
    await tcePodeSerEditado(id, req.user);
    const [trava] = await conn.query('SELECT tce_id FROM TCE WHERE tce_id = ? FOR UPDATE', [id]);
    if (!trava.length) throw U.httpError(404, 'TCE não encontrado.');
    const [assinaturas] = await conn.query('SELECT 1 FROM tce_assinatura WHERE tce_id = ? AND assinado = TRUE LIMIT 1', [id]);
    if (assinaturas.length) throw U.httpError(409, 'O TCE já possui assinaturas e não pode ser alterado.');
    await conn.query(`UPDATE TCE SET ${sets} WHERE tce_id = ?`, [...Object.values(campos), id]);
  });
  res.json(await buscar(id, req.user));
});

router.delete('/tces/:id', async (req, res) => {
  const id = U.idParam(req.params.id);
  await comTransacao(async (conn) => {
    await tcePodeSerEditado(id, req.user);
    const [trava] = await conn.query('SELECT tce_id FROM TCE WHERE tce_id = ? FOR UPDATE', [id]);
    if (!trava.length) throw U.httpError(404, 'TCE não encontrado.');
    const [assinaturas] = await conn.query('SELECT 1 FROM tce_assinatura WHERE tce_id = ? AND assinado = TRUE LIMIT 1', [id]);
    if (assinaturas.length) throw U.httpError(409, 'O TCE já possui assinaturas e não pode ser excluído.');
    await conn.query('DELETE FROM TCE WHERE tce_id = ?', [id]);
  });
  res.json({ ok: true });
});

router.put('/tces/:id/assinaturas/:papel', async (req, res) => {
  const id = U.idParam(req.params.id);
  const papel = U.enumerado(req.params.papel, PAPEIS, { campo: 'Papel' });
  const nome = U.texto(req.body && req.body.nome, { max: 254, obrigatorio: true, campo: 'Nome do assinante' });
  if (req.user.tipo !== papel) throw U.httpError(403, 'Você só pode assinar em nome da sua própria parte.');
  await buscar(id, req.user); // 404 se o TCE não for da parte do usuário

  await comTransacao(async (conn) => {
    // Trava o TCE inteiro: assinaturas simultâneas passam a ser serializadas e a contagem fica correta.
    const [trava] = await conn.query('SELECT tce_id FROM TCE WHERE tce_id = ? FOR UPDATE', [id]);
    if (!trava.length) throw U.httpError(404, 'TCE não encontrado.');
    const [a] = await conn.query('SELECT assinado FROM tce_assinatura WHERE tce_id = ? AND papel = ? FOR UPDATE', [id, papel]);
    if (!a.length) throw U.httpError(404, 'TCE não encontrado.');
    if (a[0].assinado) throw U.httpError(409, 'Esta parte já assinou.');
    await conn.query(
      'UPDATE tce_assinatura SET assinado = TRUE, nome = ?, assinado_em = NOW(), usuario_id = ? WHERE tce_id = ? AND papel = ?',
      [nome, req.user.usuarioId, id, papel]
    );
    const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM tce_assinatura WHERE tce_id = ? AND assinado = TRUE', [id]);
    const status = total === 3 ? 'assinado' : 'aguardando';
    await conn.query('UPDATE TCE SET status = ?, status_estagiario = ? WHERE tce_id = ?', [status, total === 3, id]);
    if (total === 3) {
      await conn.query(`UPDATE estagiario SET status = 'ativo' WHERE estagiario_id = (SELECT estagiario_id FROM TCE WHERE tce_id = ?)`, [id]);
    }
  });
  res.json(await buscar(id, req.user));
});

module.exports = router;
