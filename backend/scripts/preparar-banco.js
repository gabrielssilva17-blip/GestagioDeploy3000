#!/usr/bin/env node
/**
 * preparar-banco.js — cria o banco e o usuário da aplicação (DB_USER/DB_PASSWORD/DB_NAME do .env)
 * usando uma conta ADMINISTRADORA do MySQL (normalmente root).
 *
 * Uso:   npm run db:preparar
 * Admin: DB_ADMIN_USER (padrão "root") e DB_ADMIN_PASSWORD (padrão vazio), lidos do ambiente
 *        ou do .env. Exemplo (PowerShell):
 *          $env:DB_ADMIN_PASSWORD="senha_do_root"; npm run db:preparar
 * Idempotente: pode rodar várias vezes. Não altera a senha de um usuário que já existe,
 * a menos que DB_REDEFINIR_SENHA=1. Recusa DB_USER=root (a aplicação deve ter usuário próprio).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || 'localhost';
const port = Number(process.env.DB_PORT || 3306);
const appUser = process.env.DB_USER;
const appPass = process.env.DB_PASSWORD;
const banco = process.env.DB_NAME || 'gestagio_banco';
const admUser = process.env.DB_ADMIN_USER || 'root';
const admPass = process.env.DB_ADMIN_PASSWORD || '';

(async () => {
  if (!appUser || appPass === undefined) { console.error('❌ Defina DB_USER e DB_PASSWORD no .env.'); process.exit(1); }
  if (!/^[A-Za-z0-9_]+$/.test(banco)) { console.error('❌ DB_NAME inválido (use letras, números e _).'); process.exit(1); }
  if (!/^[A-Za-z0-9_]+$/.test(appUser)) { console.error('❌ DB_USER inválido (use letras, números e _).'); process.exit(1); }
  if (appUser.toLowerCase() === 'root' || appUser === admUser) {
    console.error('❌ DB_USER não pode ser o administrador ("root"): este script alteraria permissões/senha da conta administradora.');
    console.error('   Use um usuário próprio da aplicação (ex.: DB_USER=gestagio_app) no backend/.env.');
    process.exit(1);
  }
  const redefinir = process.env.DB_REDEFINIR_SENHA === '1';

  const conn = await mysql.createConnection({ host, port, user: admUser, password: admPass });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    for (const h of new Set(['localhost', '127.0.0.1', host])) {
      const [existe] = await conn.query('SELECT 1 FROM mysql.user WHERE User = ? AND Host = ?', [appUser, h]);
      if (!existe.length) await conn.query('CREATE USER ?@? IDENTIFIED BY ?', [appUser, h, appPass]);
      else if (redefinir) { await conn.query('ALTER USER ?@? IDENTIFIED BY ?', [appUser, h, appPass]); console.log(`   senha de ${appUser}@${h} redefinida (DB_REDEFINIR_SENHA=1).`); }
      else console.log(`   ${appUser}@${h} já existe: senha mantida (use DB_REDEFINIR_SENHA=1 para alterar).`);
      await conn.query(`GRANT ALL PRIVILEGES ON \`${banco}\`.* TO ?@?`, [appUser, h]);
    }
    await conn.query('FLUSH PRIVILEGES');
    console.log(`✅ Banco "${banco}" e usuário "${appUser}" prontos em ${host}:${port}.`);
    console.log('   Próximos passos: npm run db:criar  →  npm start');
  } finally {
    await conn.end();
  }
})().catch((e) => {
  console.error('❌ Falha ao preparar o banco:', e.message);
  if (e.code === 'ER_ACCESS_DENIED_ERROR') console.error(`   A conta admin "${admUser}" foi recusada. Informe a senha: $env:DB_ADMIN_PASSWORD="..."; npm run db:preparar`);
  process.exit(1);
});
