/**
 * helpers.js — infraestrutura dos testes (banco descartável, servidor, geradores de CPF/CNPJ).
 * SEGURANÇA: só opera em bancos cujo nome contém "teste"; nunca toca no banco real.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const NOME_BANCO = process.env.TEST_DB_NAME || 'gestagio_teste';
if (!/teste|test/i.test(NOME_BANCO)) throw new Error(`TEST_DB_NAME "${NOME_BANCO}" não parece um banco de teste.`);
process.env.DB_NAME = NOME_BANCO;           // o pool único do backend passa a apontar para o banco de teste
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste-com-mais-de-32-caracteres-ok';

const dbCfg = () => ({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD ?? '' });

async function recriarBanco(sqlFile = path.join(__dirname, '..', 'sql', 'gestagio_banco.sql'), legado = false) {
  const conn = await mysql.createConnection({ ...dbCfg(), multipleStatements: true });
  await conn.query(`DROP DATABASE IF EXISTS \`${NOME_BANCO}\`; CREATE DATABASE \`${NOME_BANCO}\` DEFAULT CHARACTER SET utf8mb4; USE \`${NOME_BANCO}\`;`);
  if (sqlFile) await conn.query(fs.readFileSync(sqlFile, 'utf8').replace(/gestagio_banco/g, NOME_BANCO));
  await conn.end();
}

async function subirServidor() {
  const { criarApp } = require('../app');
  const servidor = await new Promise((res) => { const s = criarApp().listen(0, () => res(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  return { servidor, base, parar: () => new Promise((r) => servidor.close(r)) };
}

function cliente(base) {
  const chamar = async (metodo, rota, corpo, token) => {
    const r = await fetch(base + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const t = await r.text();
    let json = null; try { json = t ? JSON.parse(t) : null; } catch { /* corpo não JSON */ }
    return { status: r.status, corpo: json };
  };
  return { get: (r, t) => chamar('GET', r, undefined, t), post: (r, c, t) => chamar('POST', r, c, t), put: (r, c, t) => chamar('PUT', r, c, t), del: (r, t) => chamar('DELETE', r, undefined, t) };
}

let semente = Math.floor(Math.random() * 1e6);
function cpfValido() {
  const n = String(++semente).padStart(9, '0').slice(-9).split('').map(Number);
  for (const tam of [9, 10]) {
    let soma = 0; for (let i = 0; i < tam; i++) soma += n[i] * (tam + 1 - i);
    let dv = (soma * 10) % 11; if (dv === 10) dv = 0; n.push(dv);
  }
  return n.join('');
}
function cnpjValido() {
  const n = (String(++semente).padStart(8, '0').slice(-8) + '0001').split('').map(Number);
  for (const pesos of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const soma = pesos.reduce((a, p, i) => a + n[i] * p, 0); const r = soma % 11; n.push(r < 2 ? 0 : 11 - r);
  }
  return n.join('');
}
const enderecoValido = () => ({ cep: '40000000', logradouro: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Salvador', estado: 'BA' });
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

module.exports = { NOME_BANCO, dbCfg, recriarBanco, subirServidor, cliente, cpfValido, cnpjValido, enderecoValido, hoje };
