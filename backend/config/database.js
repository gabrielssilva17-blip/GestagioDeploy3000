/**
 * database.js — ÚNICA configuração de conexão com o MySQL (pool compartilhado).
 * Todo o backend (server.js, rotas, scripts, testes) importa o pool daqui.
 *
 * Variáveis lidas do .env (dotenv): DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME.
 * Em produção (NODE_ENV=production) nenhuma delas pode faltar: não há valores
 * padrão silenciosos para credenciais.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mysql = require('mysql2/promise');
const ESQUEMA = require('./esquema');

function lerConfig(env = process.env) {
  const producao = env.NODE_ENV === 'production';
  const erros = [];
  const avisos = [];

  const obrigatoria = (nome, padraoDev) => {
    const v = env[nome];
    if (v !== undefined && v !== '') return v;
    if (producao || padraoDev === undefined) {
      erros.push(`${nome} não definida no .env.`);
      return undefined;
    }
    avisos.push(`${nome} não definida: usando "${padraoDev}" (somente permitido fora de produção).`);
    return padraoDev;
  };

  const cfg = {
    host: obrigatoria('DB_HOST', 'localhost'),
    port: Number(env.DB_PORT || 3306),
    user: obrigatoria('DB_USER'),          // nunca tem padrão: credencial obrigatória
    database: obrigatoria('DB_NAME', 'gestagio_banco'),
    password: env.DB_PASSWORD,
    connectionLimit: Number(env.DB_POOL_LIMIT || 10)
  };
  if (!Number.isInteger(cfg.connectionLimit) || cfg.connectionLimit < 1 || cfg.connectionLimit > 100) erros.push('DB_POOL_LIMIT inválido (1 a 100).');

  if (!Number.isInteger(cfg.port) || cfg.port <= 0) erros.push('DB_PORT inválida.');
  if (cfg.password === undefined) {
    if (producao) erros.push('DB_PASSWORD não definida no .env.');
    else avisos.push('DB_PASSWORD não definida: conectando sem senha (somente permitido fora de produção).');
    cfg.password = '';
  } else if (cfg.password === '' && producao) {
    erros.push('DB_PASSWORD vazia não é permitida em produção.');
  }
  return { cfg, erros, avisos, producao };
}

const { cfg, erros: errosConfig, avisos: avisosConfig, producao } = lerConfig();

let _pool = null;

/** Retorna o pool único (criado sob demanda). Lança erro se a configuração for inválida. */
function getPool() {
  if (errosConfig.length) {
    throw new Error('Configuração do banco inválida:\n - ' + errosConfig.join('\n - '));
  }
  if (!_pool) {
    _pool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: cfg.connectionLimit,
      queueLimit: 0,
      connectTimeout: 10000,      // falha rápida quando o MySQL está fora do ar
      enableKeepAlive: true,      // evita conexões ociosas derrubadas por firewall/wait_timeout
      keepAliveInitialDelay: 10000,
      maxIdle: cfg.connectionLimit,
      idleTimeout: 60000,         // descarta conexões ociosas antes do wait_timeout do MySQL
      dateStrings: true,      // DATE/DATETIME como string (sem conversão de fuso)
      decimalNumbers: true,   // DECIMAL como number
      charset: 'utf8mb4',
      timezone: 'Z'
    });
    // Conexões que caem (MySQL reiniciado, rede) são descartadas pelo pool e recriadas
    // na próxima consulta; apenas registramos para diagnóstico em vez de derrubar o processo.
    _pool.pool.on('connection', (c) => {
      c.on('error', (e) => console.warn(`[db] conexão ${c.threadId} descartada (${e.code || e.message})`));
    });
  }
  return _pool;
}

/** Proxy para que `pool.query(...)` funcione sem chamar getPool() em todo lugar. */
const pool = new Proxy({}, {
  get(_t, prop) {
    const p = getPool();
    const v = p[prop];
    return typeof v === 'function' ? v.bind(p) : v;
  }
});

/** Códigos de erro do MySQL/rede que tendem a se resolver sozinhos (vale tentar de novo). */
const ERROS_TRANSITORIOS = new Set([
  'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'EPIPE',
  'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR', 'ER_SERVER_SHUTDOWN', 'ER_SERVER_OFFLINE_MODE'
]);
const erroTransitorio = (e) => Boolean(e && ERROS_TRANSITORIOS.has(e.code));

/** Intervalo progressivo (exponencial) com teto: 1s, 2s, 4s, 8s ... até maxMs. */
function atrasoTentativa(tentativa, baseMs = 1000, maxMs = 30000) {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, tentativa - 1));
}

/**
 * Aguarda o MySQL aceitar conexões, com tentativas limitadas e intervalo progressivo.
 * Erros não transitórios (senha errada, banco inexistente) falham na hora.
 */
async function aguardarBanco({ tentativas = Number(process.env.DB_TENTATIVAS || 30), baseMs = 1000, maxMs = 30000, log = console.warn, testar = testarConexao } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await testar();
    } catch (e) {
      if (!erroTransitorio(e) || i >= tentativas) throw e;
      const ms = atrasoTentativa(i, baseMs, maxMs);
      log(`[db] MySQL indisponível (${e.code}); tentativa ${i}/${tentativas}, nova tentativa em ${Math.round(ms / 1000)}s...`);
      await new Promise((r) => setTimeout(r, ms));
    }
  }
}

async function testarConexao() {
  const [r] = await getPool().query('SELECT VERSION() AS versao, DATABASE() AS banco');
  return { versao: r[0].versao, banco: r[0].banco };
}

/**
 * Compara o banco com config/esquema.js.
 * Retorna { ok, faltando: ['tabela', 'tabela.coluna', ...] }.
 */
async function verificarEsquema(conexao = getPool()) {
  const [linhas] = await conexao.query(
    `SELECT TABLE_NAME AS t, LOWER(COLUMN_NAME) AS c
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`
  );
  // Com lower_case_table_names=0 (MySQL em Linux/Docker) "TCE" e "tce" são tabelas
  // diferentes: um dump vindo do Windows cria "tce" e as consultas a "TCE" falham.
  const [[{ lctn }]] = await conexao.query('SELECT @@lower_case_table_names AS lctn');
  const sensivel = Number(lctn) === 0;
  const existentes = new Map();
  const nomesReais = new Map(); // minúsculo -> nome real
  for (const { t, c } of linhas) {
    const chave = sensivel ? t : t.toLowerCase();
    if (!existentes.has(chave)) existentes.set(chave, new Set());
    existentes.get(chave).add(c);
    nomesReais.set(t.toLowerCase(), t);
  }
  const faltando = [];
  const caixaDivergente = [];
  for (const [tabela, colunas] of Object.entries(ESQUEMA)) {
    const cols = existentes.get(sensivel ? tabela : tabela.toLowerCase());
    if (!cols) {
      const real = nomesReais.get(tabela.toLowerCase());
      if (real) { caixaDivergente.push(`${real} -> ${tabela}`); faltando.push(`${tabela} (existe como "${real}": rode npm run db:migrar)`); }
      else faltando.push(tabela);
      continue;
    }
    for (const col of colunas) if (!cols.has(col.toLowerCase())) faltando.push(`${tabela}.${col}`);
  }
  return { ok: faltando.length === 0, faltando, caixaDivergente };
}

async function fechar() {
  if (_pool) { await _pool.end(); _pool = null; }
}

module.exports = {
  pool, getPool, testarConexao, aguardarBanco, atrasoTentativa, erroTransitorio, verificarEsquema, fechar,
  lerConfig, configAtual: { ...cfg, password: undefined }, avisosConfig, errosConfig, producao
};
