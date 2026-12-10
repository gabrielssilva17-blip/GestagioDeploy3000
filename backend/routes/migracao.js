/**
 * routes/migracao.js — migração CONTROLADA de dados que ficaram no localStorage do navegador.
 *
 *  POST /api/migracao/local  { confirmar: false, estado, usuarios }  -> só analisa (nada é gravado)
 *  POST /api/migracao/local  { confirmar: true,  estado, usuarios }  -> grava o que for válido
 *
 * Regras: dados de demonstração (ESTADO_INICIAL antigo) são ignorados; nada é duplicado
 * (checagem por chave natural); cada perfil só migra o que pode criar pela API normal;
 * a resposta lista cada registro como migrado / já existe / não migrado (com o motivo).
 * O navegador só apaga os dados locais depois que o usuário confirmar.
 */
const express = require('express');
const { pool } = require('../config/database');
const { autenticar } = require('../lib/auth');
const { podeVerEstagiario } = require('../lib/escopo');
const U = require('../lib/util');
const cadastros = require('./cadastros');

const router = express.Router();
const { criarUsuario, resolverCurso } = cadastros.helpers;

const SEMENTES = {
  estagiarios: ['i1', 'i2', 'i3'], coordenadores: ['c1', 'c2'], tarefas: ['t1', 't2', 't3'],
  tces: ['tce1'], relatorios: ['r1', 'r2', 'r3'], pontos: ['p1', 'p2'], avaliacoesCoordenador: ['av1']
};
const ehDemo = (colecao, item) => (SEMENTES[colecao] || []).includes(String(item.id));

class Sentinela extends Error {}

router.post('/migracao/local', autenticar, async (req, res) => {
  const confirmar = req.body && req.body.confirmar === true;
  const local = (req.body && req.body.estado) || {};
  const contas = Array.isArray(req.body && req.body.usuarios) ? req.body.usuarios : [];
  const itens = [];
  const reg = (tipo, rotulo, resultado, motivo = '') => itens.push({ tipo, registro: rotulo, resultado, motivo });

  const senhaLocal = (cpfOuCnpj) => {
    const c = contas.find((u) => U.digits(u.codigo) === cpfOuCnpj && u.senha);
    return c ? String(c.senha) : null;
  };
  const estLocal = (id) => (local.estagiarios || []).find((e) => String(e.id) === String(id));

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // estagiário do banco correspondente a um id local (por CPF) e visível para o usuário
    const resolverEstagiario = async (idLocal) => {
      const e = estLocal(idLocal);
      let dbId = null;
      if (e && U.digits(e.cpf)) {
        const [r] = await conn.query('SELECT estagiario_id FROM estagiario WHERE cpf = ?', [U.digits(e.cpf)]);
        if (r.length) dbId = r[0].estagiario_id;
      } else if (/^\d+$/.test(String(idLocal))) dbId = Number(idLocal);
      if (!dbId) return null;
      return (await podeVerEstagiario(req.user, dbId, conn)) ? dbId : null;
    };

    const tentar = async (tipo, rotulo, fn) => {
      await conn.query('SAVEPOINT item');
      try {
        const r = await fn();
        await conn.query('RELEASE SAVEPOINT item');
        reg(tipo, rotulo, r.jaExiste ? 'ja_existe' : 'migrado', r.jaExiste ? 'Já existe no banco.' : '');
      } catch (e) {
        await conn.query('ROLLBACK TO SAVEPOINT item');
        reg(tipo, rotulo, 'nao_migrado', e.status && e.status < 500 ? e.message : 'Erro interno ao migrar este registro.');
      }
    };
    const colecao = async (nome, tipo, rotuloDe, fn) => {
      for (const item of local[nome] || []) {
        if (ehDemo(nome, item)) { reg(tipo, rotuloDe(item), 'ignorado_demo', 'Dado de demonstração do sistema antigo.'); continue; }
        await tentar(tipo, rotuloDe(item), () => fn(item));
      }
    };
    const tipo = req.user.tipo;

    if (tipo === 'instituicao') {
      await colecao('estagiarios', 'estagiário', (e) => e.nome || String(e.id), async (e) => {
        const cpf = U.cpf(e.cpf);
        const [ex] = await conn.query('SELECT 1 FROM estagiario WHERE cpf = ?', [cpf]);
        if (ex.length) return { jaExiste: true };
        const senha = senhaLocal(cpf);
        if (!senha) throw U.bad('Sem senha no navegador: cadastre este estagiário pela tela, definindo uma senha.');
        U.senha(senha);
        const nome = U.texto(e.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
        const email = U.email(e.email);
        const cursoId = await resolverCurso(conn, req.user.refId, { curso: e.curso });
        const [r] = await conn.query(
          `INSERT INTO estagiario (instituicao_id, curso_id, nome, cpf, email, matricula, status, observacoes, inicio)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.user.refId, cursoId, nome, cpf, email, U.texto(e.matricula, { max: 250, obrigatorio: true, campo: 'Matrícula' }),
           U.enumerado(e.status, ['pendente', 'ativo', 'finalizado'], { padrao: 'pendente' }), U.texto(e.observacoes, { max: 5000 }), U.data(e.inicio)]
        );
        await criarUsuario(conn, { tipo: 'estagiario', codigo: cpf, email, senha, nome, refId: r.insertId });
        return {};
      });
      for (const m of local.mensagens || []) {
        if (m.remetenteTipo !== 'instituicao') continue;
        await tentar('mensagem', (m.texto || '').slice(0, 40), async () => {
          const dest = await resolverEstagiario(m.destinatarioId);
          if (!dest) throw U.bad('Destinatário não encontrado no banco.');
          const texto = U.texto(m.texto, { max: 2000, obrigatorio: true, campo: 'Mensagem' });
          const [ex] = await conn.query('SELECT 1 FROM mensagem WHERE destinatario_id = ? AND texto = ? AND remetente_usuario_id = ?', [dest, texto, req.user.usuarioId]);
          if (ex.length) return { jaExiste: true };
          await conn.query('INSERT INTO mensagem (remetente_tipo, remetente_nome, remetente_usuario_id, destinatario_id, texto) VALUES (?, ?, ?, ?, ?)',
            ['instituicao', req.user.nome, req.user.usuarioId, dest, texto]);
          return {};
        });
      }
    }

    if (tipo === 'empresa') {
      await colecao('coordenadores', 'coordenador', (c) => c.nome || String(c.id), async (c) => {
        const cpf = U.cpf(c.cpf);
        const [ex] = await conn.query('SELECT 1 FROM coordenador WHERE cpf = ?', [cpf]);
        if (ex.length) return { jaExiste: true };
        const senha = senhaLocal(cpf);
        if (!senha) throw U.bad('Sem senha no navegador: cadastre este coordenador pela tela, definindo uma senha.');
        U.senha(senha);
        const nome = U.texto(c.nome, { max: 254, obrigatorio: true, campo: 'Nome' });
        const email = U.email(c.email, { obrigatorio: true });
        const [r] = await conn.query(
          'INSERT INTO coordenador (empresa_id, nome, email, cpf, telefone, cargo, departamento) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [req.user.refId, nome, email, cpf, U.telefone(c.telefone), U.texto(c.cargo, { max: 100 }), U.texto(c.departamento, { max: 100 })]
        );
        await criarUsuario(conn, { tipo: 'coordenador', codigo: cpf, email, senha, nome, refId: r.insertId });
        return {};
      });
      await colecao('tces', 'TCE', (t) => `${t.empresa || ''} / ${t.idEstagiario}`, async (t) => {
        if (String(t.empresa || '').trim().toLowerCase() !== String(req.user.nome || '').trim().toLowerCase()) {
          throw U.bad('A empresa do TCE local não é a sua. Assinaturas antigas não são migradas: cada parte deve assinar de novo.');
        }
        const e = estLocal(t.idEstagiario);
        const [est] = await conn.query('SELECT estagiario_id, instituicao_id FROM estagiario WHERE cpf = ?', [U.digits(e && e.cpf)]);
        if (!est.length) throw U.bad('Estagiário do TCE não existe no banco (cadastre-o antes).');
        const inicio = U.data(t.dataInicio, { obrigatorio: true, campo: 'Data de início' });
        const [ex] = await conn.query('SELECT 1 FROM TCE WHERE estagiario_id = ? AND empresa_id = ? AND data_inicio = ?', [est[0].estagiario_id, req.user.refId, inicio]);
        if (ex.length) return { jaExiste: true };
        const [r] = await conn.query(
          `INSERT INTO TCE (tipo_atividade, carga_horaria, bolsa_estagio_valor, data_inicio, data_fim_prevista, status_estagiario,
                            estagiario_id, instituicao_id, empresa_id, supervisor_nome, orientador_nome, status)
           VALUES (?, ?, ?, ?, ?, FALSE, ?, ?, ?, ?, ?, 'pendente')`,
          [U.texto(t.tipoAtividade, { max: 1000 }), U.inteiro(String(t.cargaHoraria || '').match(/\d+/)?.[0], { min: 1, max: 44, obrigatorio: true, campo: 'Carga horária' }),
           U.dinheiro(t.bolsa), inicio, U.data(t.dataFim), est[0].estagiario_id, est[0].instituicao_id, req.user.refId,
           U.texto(t.supervisorEmpresa, { max: 254 }), U.texto(t.orientadorInstituicao, { max: 254 })]
        );
        for (const p of ['empresa', 'instituicao', 'estagiario']) await conn.query('INSERT INTO tce_assinatura (tce_id, papel) VALUES (?, ?)', [r.insertId, p]);
        return {};
      });
    }

    if (tipo === 'coordenador') {
      await colecao('tarefas', 'tarefa', (t) => t.titulo || String(t.id), async (t) => {
        const est = await resolverEstagiario(t.idEstagiario);
        if (!est) throw U.bad('Estagiário da tarefa não encontrado entre os vinculados à sua empresa.');
        const titulo = U.texto(t.titulo, { max: 254, obrigatorio: true, campo: 'Título' });
        const prazo = U.data(t.prazo, { obrigatorio: true, campo: 'Prazo' });
        const [ex] = await conn.query('SELECT 1 FROM tarefa WHERE estagiario_id = ? AND titulo = ? AND prazo = ?', [est, titulo, prazo]);
        if (ex.length) return { jaExiste: true };
        const status = U.enumerado(t.status, ['pendente', 'emandamento', 'finalizado'], { padrao: 'pendente' });
        await conn.query(
          'INSERT INTO tarefa (estagiario_id, coordenador_id, titulo, descricao, status, prioridade, prazo, progresso) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [est, req.user.refId, titulo, U.texto(t.descricao, { max: 5000 }), status, U.enumerado(t.prioridade, ['baixa', 'media', 'alta'], { padrao: 'media' }),
           prazo, status === 'finalizado' ? 100 : status === 'pendente' ? 0 : 50]
        );
        return {};
      });
      await colecao('avaliacoesCoordenador', 'avaliação', (a) => `${a.periodo || ''} / ${a.idEstagiario}`, async (a) => {
        const est = await resolverEstagiario(a.idEstagiario);
        if (!est) throw U.bad('Estagiário da avaliação não encontrado entre os vinculados à sua empresa.');
        const periodo = U.texto(a.periodo, { max: 20, obrigatorio: true, campo: 'Período' });
        const dia = U.data(a.data, { obrigatorio: true, campo: 'Data' });
        const [ex] = await conn.query('SELECT 1 FROM avaliacao WHERE estagiario_id = ? AND periodo = ? AND data_avaliacao = ?', [est, periodo, dia]);
        if (ex.length) return { jaExiste: true };
        const [tce] = await conn.query('SELECT tce_id FROM TCE WHERE estagiario_id = ? AND empresa_id = ? ORDER BY tce_id DESC LIMIT 1', [est, req.user.empresaId]);
        if (!tce.length) throw U.bad('Estagiário sem TCE com a sua empresa.');
        const n = (v, c) => U.inteiro(v, { min: 1, max: 5, obrigatorio: true, campo: c });
        await conn.query(
          `INSERT INTO avaliacao (tce_id, estagiario_id, coordenador_id, periodo, pontualidade, postura, desempenho, observacao, data_avaliacao)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [tce[0].tce_id, est, req.user.refId, periodo, n(a.pontualidade, 'Pontualidade'), n(a.postura, 'Postura'), n(a.desempenho, 'Desempenho'), U.texto(a.observacao, { max: 5000 }), dia]
        );
        return {};
      });
    }

    if (tipo === 'estagiario') {
      const meu = (idLocal) => { const e = estLocal(idLocal); return !!e && U.digits(e.cpf) === req.user.codigo; };
      const proprios = (nome) => (local[nome] || []).filter((x) => ehDemo(nome, x) || meu(x.idEstagiario));
      for (const x of proprios('relatorios')) {
        if (ehDemo('relatorios', x)) { reg('relatório', String(x.id), 'ignorado_demo', 'Dado de demonstração do sistema antigo.'); continue; }
        await tentar('relatório', (x.texto || '').slice(0, 40), async () => {
          const texto = U.texto(x.texto, { max: 10000, obrigatorio: true, campo: 'Relatório' });
          const [ex] = await conn.query('SELECT 1 FROM relatorio WHERE estagiario_id = ? AND conteudo = ?', [req.user.refId, texto]);
          if (ex.length) return { jaExiste: true };
          await conn.query('INSERT INTO relatorio (estagiario_id, conteudo, data_envio) VALUES (?, ?, ?)', [req.user.refId, texto, `${U.data(x.data, { obrigatorio: true })} 12:00:00`]);
          return {};
        });
      }
      for (const x of proprios('pontos')) {
        if (ehDemo('pontos', x)) { reg('ponto', String(x.id), 'ignorado_demo', 'Dado de demonstração do sistema antigo.'); continue; }
        await tentar('ponto', `${x.data || ''}`, async () => {
          const dia = U.data(x.data, { obrigatorio: true, campo: 'Data' });
          const [ex] = await conn.query('SELECT 1 FROM ponto WHERE estagiario_id = ? AND dia = ?', [req.user.refId, dia]);
          if (ex.length) return { jaExiste: true };
          await conn.query('INSERT INTO ponto (estagiario_id, dia, hora_entrada, hora_saida) VALUES (?, ?, ?, ?)',
            [req.user.refId, dia, U.hora(x.entrada, { obrigatorio: true }), U.hora(x.saida)]);
          return {};
        });
      }
      for (const x of proprios('autoavaliacoes')) {
        await tentar('autoavaliação', `${x.data || ''}`, async () => {
          const dia = U.data(x.data, { obrigatorio: true, campo: 'Data' });
          const [ex] = await conn.query('SELECT 1 FROM autoavaliacao WHERE estagiario_id = ? AND data_avaliacao = ? AND IFNULL(comentario,\'\') = ?', [req.user.refId, dia, x.comentario || '']);
          if (ex.length) return { jaExiste: true };
          const n = (v, c) => U.inteiro(v, { min: 1, max: 5, obrigatorio: true, campo: c });
          await conn.query(
            'INSERT INTO autoavaliacao (estagiario_id, satisfacao, clareza, nota_empresa, nota_coordenador, comentario, data_avaliacao) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.user.refId, n(x.satisfacao, 'Satisfação'), n(x.clareza, 'Clareza'), n(x.notaEmpresa, 'Empresa'), n(x.notaCoordenador, 'Coordenador'), U.texto(x.comentario, { max: 5000 }), dia]
          );
          return {};
        });
      }
    }

    if (confirmar) await conn.commit(); else throw new Sentinela();
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* conexão será liberada */ }
    if (!(e instanceof Sentinela)) { conn.release(); throw e; }
  }
  conn.release();

  const resumo = { migrado: 0, ja_existe: 0, nao_migrado: 0, ignorado_demo: 0 };
  itens.forEach((i) => { resumo[i.resultado] += 1; });
  res.json({ simulacao: !confirmar, resumo, itens });
});

module.exports = router;
