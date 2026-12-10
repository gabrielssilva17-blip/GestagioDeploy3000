/**
 * auth.js — tokens JWT, middleware de autenticação e controle de acesso por perfil.
 * A cada requisição o usuário é recarregado do MySQL: um token de usuário removido
 * deixa de funcionar imediatamente e o perfil/vínculos nunca vêm do cliente.
 */
const jwt = require('jsonwebtoken');
const seg = require('../config/seguranca');
const { pool } = require('../config/database');
const { httpError } = require('./util');

const TIPOS = ['empresa', 'instituicao', 'coordenador', 'estagiario'];

function assinarToken(usuario) {
  return jwt.sign({ sub: String(usuario.usuario_id), tipo: usuario.tipo }, seg.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: seg.jwtExpiraEm
  });
}

/** ID da entidade (empresa/instituição/coordenador/estagiário) a que o usuário pertence. */
function refDoUsuario(u) {
  return { empresa: u.empresa_id, instituicao: u.instituicao_id, coordenador: u.coordenador_id, estagiario: u.estagiario_id }[u.tipo];
}

async function autenticar(req, _res, next) {
  try {
    const h = req.headers.authorization || '';
    const m = h.match(/^Bearer (.+)$/i);
    if (!m) throw httpError(401, 'Autenticação necessária.');
    let payload;
    try {
      payload = jwt.verify(m[1], seg.jwtSecret, { algorithms: ['HS256'] });
    } catch (e) {
      throw httpError(401, e.name === 'TokenExpiredError' ? 'Sessão expirada. Entre novamente.' : 'Token inválido.');
    }
    const [rows] = await pool.query(
      `SELECT u.usuario_id, u.tipo, u.codigo, u.email, u.nome, u.empresa_id, u.instituicao_id,
              u.coordenador_id, u.estagiario_id, c.empresa_id AS coord_empresa_id
         FROM usuarios u LEFT JOIN coordenador c ON c.coordenador_id = u.coordenador_id
        WHERE u.usuario_id = ?`,
      [Number(payload.sub)]
    );
    if (!rows.length) throw httpError(401, 'Usuário não encontrado. Entre novamente.');
    const u = rows[0];
    req.user = {
      usuarioId: u.usuario_id,
      tipo: u.tipo,
      refId: refDoUsuario(u),
      nome: u.nome,
      email: u.email,
      codigo: u.codigo,
      // empresa a que o usuário está vinculado (a própria empresa, ou a do coordenador)
      empresaId: u.tipo === 'empresa' ? u.empresa_id : u.tipo === 'coordenador' ? u.coord_empresa_id : null
    };
    next();
  } catch (e) {
    next(e);
  }
}

/** Autoriza apenas os perfis informados (403 caso contrário). */
const exigirPerfil = (...tipos) => (req, _res, next) => {
  if (!req.user) return next(httpError(401, 'Autenticação necessária.'));
  if (!tipos.includes(req.user.tipo)) {
    return next(httpError(403, 'Operação não autorizada para o seu perfil.'));
  }
  next();
};

module.exports = { assinarToken, autenticar, exigirPerfil, refDoUsuario, TIPOS };
