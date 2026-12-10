/**
 * estado.js — prontidão da API (separada da "vida" do processo).
 *  - vivo:   o processo Node responde (GET /api/health/live)
 *  - pronto: banco conectado e esquema verificado (GET /api/health/ready)
 * Enquanto não está pronta, as rotas de negócio respondem 503 em vez de erros confusos.
 */
const estado = { pronto: false, motivo: 'iniciando', desde: new Date().toISOString() };

function marcarPronto() { estado.pronto = true; estado.motivo = 'ok'; estado.desde = new Date().toISOString(); }
function marcarNaoPronto(motivo) { estado.pronto = false; estado.motivo = motivo; estado.desde = new Date().toISOString(); }

/** Middleware: bloqueia /api/* (exceto health) com 503 enquanto a API não está pronta. */
function exigirPronto(req, res, next) {
  if (estado.pronto || /^\/health(\/|$)/.test(req.path)) return next();
  res.set('Retry-After', '5');
  return res.status(503).json({ erro: 'Serviço iniciando ou banco de dados indisponível. Tente novamente em instantes.' });
}

module.exports = { estado, marcarPronto, marcarNaoPronto, exigirPronto };
