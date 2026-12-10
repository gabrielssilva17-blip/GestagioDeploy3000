/**
 * index.js — entrada da API na Vercel (serviço "backend").
 * Exporta o app Express sem abrir porta; a Vercel o executa como função.
 * Localmente continue usando `npm start` (server.js).
 * As rotas já são registradas com o prefixo /api, e a Vercel entrega o
 * caminho original da requisição (/api/...), então nada precisa ser removido.
 */
module.exports = require('./app').criarApp();
