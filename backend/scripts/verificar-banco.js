#!/usr/bin/env node
/** verificar-banco.js — confere conexão e se o esquema atende ao backend (config/esquema.js). */
const { testarConexao, verificarEsquema, fechar } = require('../config/database');
(async () => {
  const info = await testarConexao();
  console.log(`✅ Conectado: ${info.banco} (${info.versao})`);
  const r = await verificarEsquema();
  if (r.ok) console.log('✅ Esquema completo.');
  else {
    console.error('❌ Esquema incompleto. Itens ausentes:\n - ' + r.faltando.join('\n - '));
    console.error('\nBanco novo: npm run db:criar   |   Banco existente: npm run db:migrar');
    process.exitCode = 1;
  }
  await fechar();
})().catch((e) => { console.error('❌', e.message); process.exit(1); });
