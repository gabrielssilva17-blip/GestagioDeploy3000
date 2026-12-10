/** limitador.js — limite simples de tentativas em memória (proteção de login/cadastro). */
const { httpError } = require('./util');

function criarLimitador({ janelaMs = 15 * 60 * 1000, max = 10, chave = (req) => req.ip } = {}) {
  const registros = new Map();
  const timer = setInterval(() => {
    const agora = Date.now();
    for (const [k, v] of registros) if (v.expira <= agora) registros.delete(k);
  }, janelaMs);
  timer.unref();

  const middleware = (req, _res, next) => {
    const k = chave(req);
    const agora = Date.now();
    let r = registros.get(k);
    if (!r || r.expira <= agora) { r = { n: 0, expira: agora + janelaMs }; registros.set(k, r); }
    r.n += 1;
    if (r.n > max) return next(httpError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'));
    next();
  };
  middleware.zerar = (req) => registros.delete(chave(req));
  middleware.limparTudo = () => registros.clear();
  return middleware;
}

module.exports = { criarLimitador };
