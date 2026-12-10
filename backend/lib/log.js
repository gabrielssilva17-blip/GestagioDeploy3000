/**
 * log.js — logs de uma linha com data, nível e origem (config | db | http | req | processo),
 * para saber rapidamente se a falha é de configuração, banco, servidor ou requisição.
 * LOG_FORMATO=json gera JSON por linha (útil em Render/Railway).
 */
const json = process.env.LOG_FORMATO === 'json';

function escrever(nivel, origem, msg, erro) {
  const ts = new Date().toISOString();
  const detalhe = erro ? (erro.stack || erro.message || String(erro)) : undefined;
  if (json) {
    const linha = JSON.stringify({ ts, nivel, origem, msg, ...(erro ? { codigo: erro.code, erro: detalhe } : {}) });
    (nivel === 'erro' ? console.error : console.log)(linha);
    return;
  }
  const txt = `[${ts}] ${nivel.toUpperCase().padEnd(5)} [${origem}] ${msg}`;
  if (nivel === 'erro') console.error(txt, detalhe ? '\n' + detalhe : '');
  else if (nivel === 'aviso') console.warn(txt);
  else console.log(txt);
}

module.exports = {
  info: (o, m) => escrever('info', o, m),
  aviso: (o, m) => escrever('aviso', o, m),
  erro: (o, m, e) => escrever('erro', o, m, e)
};
