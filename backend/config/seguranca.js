/**
 * seguranca.js — configuração de autenticação (JWT) e CORS.
 * JWT_SECRET é obrigatório em produção. Fora de produção, se ausente, é gerado um
 * segredo aleatório temporário (com aviso): os logins deixam de valer ao reiniciar.
 */
const crypto = require('crypto');
const { producao } = require('./database');

const avisos = [];
const erros = [];

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (producao) {
    erros.push('JWT_SECRET não definido no .env (obrigatório em produção).');
  } else {
    jwtSecret = crypto.randomBytes(48).toString('hex');
    avisos.push('JWT_SECRET não definido: usando segredo temporário (logins expiram ao reiniciar o servidor). Defina-o no .env.');
  }
} else if (jwtSecret.length < 32) {
  const msg = 'JWT_SECRET deve ter pelo menos 32 caracteres.';
  if (producao) erros.push(msg); else avisos.push(msg);
}

const corsOrigens = (process.env.CORS_ORIGENS || 'http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000')
  .split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  jwtSecret,
  jwtExpiraEm: process.env.JWT_EXPIRA_EM || '8h',
  corsOrigens,
  avisos,
  erros
};
