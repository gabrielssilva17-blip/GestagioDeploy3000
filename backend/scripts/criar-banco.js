#!/usr/bin/env node
/**
 * criar-banco.js — cria um banco NOVO a partir de sql/gestagio_banco.sql.
 * Usa DB_* do .env. O nome do banco do arquivo é trocado por DB_NAME.
 * Só cria o que não existe (CREATE ... IF NOT EXISTS): nunca apaga nada.
 * Para bancos existentes use: npm run db:migrar
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { configAtual, errosConfig, lerConfig } = require('../config/database');

(async () => {
  if (errosConfig.length) { console.error('Configuração inválida:\n - ' + errosConfig.join('\n - ')); process.exit(1); }
  const { cfg } = lerConfig();
  const nome = cfg.database;
  if (!/^[A-Za-z0-9_]+$/.test(nome)) { console.error('DB_NAME inválido (use letras, números e _).'); process.exit(1); }
  let sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'gestagio_banco.sql'), 'utf8');
  sql = sql.replace(/gestagio_banco/g, nome);
  const conn = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, multipleStatements: true });
  try {
    // Proteção: em MySQL sensível a maiúsculas (Linux/Docker), um banco restaurado do Windows
    // pode ter "tce" em vez de "TCE". Criar "TCE" vazia esconderia os dados: use db:migrar.
    const [[{ lctn }]] = await conn.query('SELECT @@lower_case_table_names AS lctn');
    if (Number(lctn) === 0) {
      const esperadas = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS `([^`]+)`/g)].map((m) => m[1]);
      const [reais] = await conn.query('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [nome]);
      const nomes = reais.map((r) => r.t);
      const divergentes = esperadas.filter((e) => !nomes.includes(e) && nomes.some((n) => n.toLowerCase() === e.toLowerCase()));
      if (divergentes.length) {
        console.error(`❌ O banco "${nome}" já tem tabela(s) com outra caixa (${divergentes.join(', ')}). Nada foi criado.`);
        console.error('   Rode: npm run db:migrar  (renomeia sem perder dados).');
        process.exitCode = 1;
        return;
      }
    }
    await conn.query(sql);
    console.log(`✅ Estrutura criada/confirmada no banco "${nome}" (${configAtual.host}:${configAtual.port}).`);
  } finally {
    await conn.end();
  }
})().catch((e) => { console.error('❌ Falha ao criar o banco:', e.message); process.exit(1); });
