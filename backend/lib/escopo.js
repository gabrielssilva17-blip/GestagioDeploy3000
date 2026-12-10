/**
 * escopo.js — quais estagiários cada perfil pode enxergar (regra aplicada no backend).
 *  estagiario  -> somente ele mesmo
 *  instituicao -> os estagiários da própria instituição
 *  empresa     -> estagiários com TCE com a própria empresa
 *  coordenador -> estagiários com TCE com a empresa do coordenador
 */
const { pool } = require('../config/database');

/** { sql, params } de uma subconsulta que devolve estagiario_id visíveis ao usuário. */
function subqueryEstagiarios(user) {
  switch (user.tipo) {
    case 'estagiario':
      return { sql: 'SELECT estagiario_id FROM estagiario WHERE estagiario_id = ?', params: [user.refId] };
    case 'instituicao':
      return { sql: 'SELECT estagiario_id FROM estagiario WHERE instituicao_id = ?', params: [user.refId] };
    case 'empresa':
    case 'coordenador':
      return { sql: 'SELECT estagiario_id FROM TCE WHERE empresa_id = ?', params: [user.empresaId ?? 0] };
    default:
      return { sql: 'SELECT estagiario_id FROM estagiario WHERE 1 = 0', params: [] };
  }
}

async function podeVerEstagiario(user, estagiarioId, conn = pool) {
  const sub = subqueryEstagiarios(user);
  const [r] = await conn.query(
    `SELECT 1 FROM estagiario WHERE estagiario_id = ? AND estagiario_id IN (${sub.sql})`,
    [estagiarioId, ...sub.params]
  );
  return r.length > 0;
}

module.exports = { subqueryEstagiarios, podeVerEstagiario };
