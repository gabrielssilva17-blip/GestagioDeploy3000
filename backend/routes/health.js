/** routes/health.js — estado do backend e do banco (sem expor credenciais). */
const express = require('express');
const { testarConexao, verificarEsquema } = require('../config/database');

const { estado } = require('../lib/estado');

const router = express.Router();

router.get('/health/live', (_req, res) => {
  res.status(200).json({ status: 'ok', api: 'alive' });
});

router.get('/health/ready', async (_req, res) => {
  if (process.env.API_EXIGIR_PRONTO === '1' && !estado.pronto) {
    return res.status(503).json({ status: 'not_ready', motivo: estado.motivo });
  }
  try {
    await testarConexao();
    const esq = await verificarEsquema();
    if (!esq.ok) return res.status(503).json({ status: 'not_ready', banco: 'schema_incompleto' });
    return res.status(200).json({ status: 'ready', banco: 'ok' });
  } catch (_e) {
    return res.status(503).json({ status: 'not_ready', banco: 'indisponivel' });
  }
});

router.get('/health', async (_req, res) => {
  const out = { api: 'ok', banco: { conectado: false, esquema: 'desconhecido' } };
  try {
    await testarConexao();
    out.banco.conectado = true;
    const esq = await verificarEsquema();
    out.banco.esquema = esq.ok ? 'ok' : 'incompleto';
  } catch (e) {
    console.error('health:', e.message);
    out.banco.erro = 'Falha ao consultar o banco.';
  }
  const saudavel = out.banco.conectado && out.banco.esquema === 'ok';
  out.status = saudavel ? 'ok' : 'degradado';
  res.status(saudavel ? 200 : 503).json(out);
});

module.exports = router;
