/** routes/auth.js — login, sessão atual e troca de senha. */
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/database');
const { assinarToken, autenticar, refDoUsuario } = require('../lib/auth');
const { digits, bad, httpError, senha: validarSenha } = require('../lib/util');
const { criarLimitador } = require('../lib/limitador');

const router = express.Router();
const HASH_FALSO = bcrypt.hashSync('hash-para-igualar-tempo-de-resposta', 12);

const limiteLogin = criarLimitador({ max: 10, chave: (req) => `${req.ip}|${digits(req.body && req.body.codigo)}` });

const dtoUsuario = (u) => ({
  id: String(refDoUsuario(u)),
  tipo: u.tipo,
  nome: u.nome,
  email: u.email,
  codigo: u.codigo
});

router.post('/login', limiteLogin, async (req, res) => {
  const codigo = digits(req.body && req.body.codigo);
  const senha = String((req.body && req.body.senha) ?? '');
  if (!codigo || !senha) throw bad('Informe o CPF/CNPJ e a senha.');
  const [rows] = await pool.query('SELECT * FROM usuarios WHERE codigo = ?', [codigo]);
  const u = rows[0];
  const ok = await bcrypt.compare(senha, u ? u.senha_hash : HASH_FALSO); // sempre compara: tempo constante
  if (!u || !ok) throw httpError(401, 'CPF/CNPJ ou senha inválidos.');
  limiteLogin.zerar(req);
  res.json({ token: assinarToken(u), usuario: dtoUsuario(u) });
});

router.get('/me', autenticar, (req, res) => {
  const u = req.user;
  res.json({ id: String(u.refId), tipo: u.tipo, nome: u.nome, email: u.email, codigo: u.codigo, empresaId: u.empresaId ? String(u.empresaId) : null });
});

router.put('/me', autenticar, async (req, res) => {
  const nome = req.body && req.body.nome !== undefined
    ? require('../lib/util').texto(req.body.nome, { max: 254, obrigatorio: true, campo: 'Nome' })
    : req.user.nome;
  const email = req.body && req.body.email !== undefined
    ? require('../lib/util').email(req.body.email, { obrigatorio: true, campo: 'E-mail' })
    : req.user.email;

  await pool.query('UPDATE usuarios SET nome = ?, email = ? WHERE usuario_id = ?', [nome, email, req.user.usuarioId]);
  const coluna = { empresa: 'empresa_id', instituicao: 'instituicao_id', coordenador: 'coordenador_id', estagiario: 'estagiario_id' }[req.user.tipo];
  const tabela = { empresa: 'empresa', instituicao: 'instituicao_ensino', coordenador: 'coordenador', estagiario: 'estagiario' }[req.user.tipo];
  if (coluna && tabela) {
    await pool.query(`UPDATE ${tabela} SET nome = ?, email = ? WHERE ${coluna} = ?`, [nome, email, req.user.refId]);
  }
  res.json({ id: String(req.user.refId), tipo: req.user.tipo, nome, email, codigo: req.user.codigo, empresaId: req.user.empresaId ? String(req.user.empresaId) : null });
});

router.put('/me/senha', autenticar, async (req, res) => {
  const atual = String(req.body && req.body.senhaAtual || '');
  const nova = validarSenha(req.body && req.body.novaSenha, { campo: 'Nova senha' });
  if (!atual) throw bad('Informe a senha atual.');
  if (nova === atual) throw bad('A nova senha deve ser diferente da atual.');
  const [rows] = await pool.query('SELECT usuario_id, senha_hash FROM usuarios WHERE usuario_id = ?', [req.user.usuarioId]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(atual, u.senha_hash))) throw httpError(401, 'Senha atual inválida.');
  await pool.query('UPDATE usuarios SET senha_hash = ? WHERE usuario_id = ?', [await bcrypt.hash(nova, 12), u.usuario_id]);
  res.json({ ok: true });
});

router.get('/me/exportar', autenticar, async (req, res) => {
  const exportar = {
    perfil: {
      usuarioId: req.user.usuarioId,
      tipo: req.user.tipo,
      nome: req.user.nome,
      email: req.user.email,
      codigo: req.user.codigo
    }
  };

  if (req.user.tipo === 'estagiario') {
    const id = req.user.refId;
    const [estagiario] = await pool.query('SELECT * FROM estagiario WHERE estagiario_id = ?', [id]);
    const [tarefas] = await pool.query('SELECT * FROM tarefa WHERE estagiario_id = ?', [id]);
    const [relatorios] = await pool.query('SELECT * FROM relatorio WHERE estagiario_id = ?', [id]);
    const [pontos] = await pool.query('SELECT * FROM ponto WHERE estagiario_id = ?', [id]);
    const [tces] = await pool.query('SELECT * FROM TCE WHERE estagiario_id = ?', [id]);
    const [avaliacoes] = await pool.query('SELECT * FROM autoavaliacao WHERE estagiario_id = ?', [id]);
    exportar.dados = { estagiario: estagiario[0] || null, tarefas, relatorios, pontos, tces, autoavaliacoes: avaliacoes };
  } else if (req.user.tipo === 'coordenador') {
    const id = req.user.refId;
    const [coordenador] = await pool.query('SELECT * FROM coordenador WHERE coordenador_id = ?', [id]);
    const [tarefas] = await pool.query('SELECT * FROM tarefa WHERE coordenador_id = ?', [id]);
    const [avaliacoes] = await pool.query('SELECT * FROM avaliacao WHERE coordenador_id = ?', [id]);
    exportar.dados = { coordenador: coordenador[0] || null, tarefas, avaliacoes };
  } else if (req.user.tipo === 'empresa') {
    const id = req.user.refId;
    const [empresa] = await pool.query('SELECT * FROM empresa WHERE empresa_id = ?', [id]);
    const [coordenadores] = await pool.query('SELECT * FROM coordenador WHERE empresa_id = ?', [id]);
    const [tces] = await pool.query('SELECT * FROM TCE WHERE empresa_id = ?', [id]);
    exportar.dados = { empresa: empresa[0] || null, coordenadores, tces };
  } else if (req.user.tipo === 'instituicao') {
    const id = req.user.refId;
    const [instituicao] = await pool.query('SELECT * FROM instituicao_ensino WHERE instituicao_id = ?', [id]);
    const [estagiarios] = await pool.query('SELECT * FROM estagiario WHERE instituicao_id = ?', [id]);
    const [tces] = await pool.query('SELECT * FROM TCE WHERE instituicao_id = ?', [id]);
    exportar.dados = { instituicao: instituicao[0] || null, estagiarios, tces };
  }

  res.setHeader('Content-Disposition', 'attachment; filename="gestagio-exportacao.json"');
  res.json(exportar);
});

// Troca de senha informando a senha atual (não há envio de e-mail neste sistema).
const limiteSenha = criarLimitador({ max: 5, chave: (req) => `${req.ip}|${digits(req.body && req.body.codigo)}` });
router.post('/senha/alterar', limiteSenha, async (req, res) => {
  const codigo = digits(req.body && req.body.codigo);
  const atual = String((req.body && req.body.senhaAtual) ?? '');
  if (!codigo || !atual) throw bad('Informe o CPF/CNPJ e a senha atual.');
  const nova = validarSenha(req.body && req.body.novaSenha, { campo: 'Nova senha' });
  if (nova === atual) throw bad('A nova senha deve ser diferente da atual.');
  const [rows] = await pool.query('SELECT usuario_id, senha_hash FROM usuarios WHERE codigo = ?', [codigo]);
  const u = rows[0];
  const ok = await bcrypt.compare(atual, u ? u.senha_hash : HASH_FALSO);
  if (!u || !ok) throw httpError(401, 'CPF/CNPJ ou senha atual inválidos.');
  await pool.query('UPDATE usuarios SET senha_hash = ? WHERE usuario_id = ?', [await bcrypt.hash(nova, 12), u.usuario_id]);
  limiteSenha.zerar(req);
  res.json({ ok: true });
});

module.exports = router;
