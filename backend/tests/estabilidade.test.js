/**
 * estabilidade.test.js — reconexão ao MySQL, prontidão, encerramento seguro e
 * preservação de dados nos scripts de banco. Usa somente bancos de teste.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const net = require('net');
const { spawn, execFileSync, spawnSync } = require('child_process');
const mysql = require('mysql2/promise');
const H = require('./helpers');
const db = require('../config/database');

const RAIZ = path.join(__dirname, '..');
const BANCO_CASO = H.NOME_BANCO + '_caso';
const envBase = (extra = {}) => ({ ...process.env, NODE_ENV: 'test', JWT_SECRET: process.env.JWT_SECRET, ...extra });
const node = (script, extra) => spawnSync('node', [path.join(RAIZ, 'scripts', script)], { env: envBase(extra), encoding: 'utf8' });

test.after(async () => {
  const c = await mysql.createConnection(H.dbCfg());
  await c.query(`DROP DATABASE IF EXISTS \`${BANCO_CASO}\``);
  await c.end();
  await db.fechar();
});

test('reconexão: intervalo progressivo com teto', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((i) => db.atrasoTentativa(i, 1000, 30000)), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
});

test('reconexão: falha transitória é repetida até o banco responder', async () => {
  let n = 0;
  const r = await db.aguardarBanco({ baseMs: 1, maxMs: 2, log: () => {}, testar: async () => { if (++n < 3) throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); return { banco: 'ok' }; } });
  assert.equal(r.banco, 'ok'); assert.equal(n, 3);
});

test('reconexão: erro definitivo (senha errada) não fica repetindo', async () => {
  let n = 0;
  await assert.rejects(db.aguardarBanco({ baseMs: 1, log: () => {}, testar: async () => { n++; throw Object.assign(new Error('x'), { code: 'ER_ACCESS_DENIED_ERROR' }); } }), { code: 'ER_ACCESS_DENIED_ERROR' });
  assert.equal(n, 1);
});

test('reconexão: desiste após o limite de tentativas', async () => {
  let n = 0;
  await assert.rejects(db.aguardarBanco({ tentativas: 4, baseMs: 1, maxMs: 1, log: () => {}, testar: async () => { n++; throw Object.assign(new Error('x'), { code: 'ETIMEDOUT' }); } }));
  assert.equal(n, 4);
});

test('erro de banco em requisição vira 503 sem detalhes internos', () => {
  const { tratadorDeErros } = require('../lib/erros');
  for (const code of ['ER_CON_COUNT_ERROR', 'ER_ACCESS_DENIED_ERROR', 'ECONNREFUSED']) {
    let st; let corpo;
    const res = { headersSent: false, status(s) { st = s; return this; }, json(j) { corpo = j; } };
    const orig = console.error; console.error = () => {};
    tratadorDeErros(Object.assign(new Error('senha do root xyz'), { code }), { method: 'GET', originalUrl: '/api/x' }, res);
    console.error = orig;
    assert.equal(st, 503, code); assert.doesNotMatch(JSON.stringify(corpo), /xyz/);
  }
});

function portaLivre() {
  return new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
async function esperarStatus(url, status, ms = 30000) {
  const fim = Date.now() + ms; let ultimo;
  while (Date.now() < fim) {
    try { const r = await fetch(url); ultimo = r.status; if (r.status === status) return r; } catch { ultimo = 'sem resposta'; }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`esperava ${status} em ${url}, último: ${ultimo}`);
}

test('server.js: vivo antes do banco, pronto quando o MySQL volta, e encerra com SIGTERM', { timeout: 60000 }, async () => {
  await H.recriarBanco();
  const portaProxy = await portaLivre();
  const portaApi = await portaLivre();
  const real = H.dbCfg();
  // "MySQL" indisponível: nada escutando em portaProxy por enquanto.
  const filho = spawn('node', [path.join(RAIZ, 'server.js')], {
    env: envBase({ DB_HOST: '127.0.0.1', DB_PORT: String(portaProxy), DB_NAME: H.NOME_BANCO, PORT: String(portaApi), DB_TENTATIVAS: '20', DB_MONITOR_MS: '300' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let saida = ''; filho.stdout.on('data', (d) => { saida += d; }); filho.stderr.on('data', (d) => { saida += d; });
  const base = `http://127.0.0.1:${portaApi}/api`;
  let proxy;
  try {
    await esperarStatus(`${base}/health/live`, 200);
    await esperarStatus(`${base}/health/ready`, 503);
    assert.equal((await fetch(`${base}/estagiarios`)).status, 503, 'rotas de negócio aguardam o banco');
    // MySQL "volta": proxy TCP para o MySQL real
    proxy = net.createServer((c) => { const s = net.connect(real.port, real.host); c.pipe(s).pipe(c); s.on('error', () => c.destroy()); c.on('error', () => s.destroy()); });
    await new Promise((r) => proxy.listen(portaProxy, '127.0.0.1', r));
    await esperarStatus(`${base}/health/ready`, 200, 40000);
    assert.equal((await fetch(`${base}/estagiarios`)).status, 401, 'pronto: rota responde normalmente (exige login)');
    // queda do MySQL depois de pronto: processo continua vivo e fica "not ready"
    proxy.close(); for (const s of await new Promise((r) => proxy.getConnections(() => r([])))) s.destroy();
    proxy = null;
  } finally {
    if (proxy) proxy.close();
  }
  const codigo = await new Promise((r) => { filho.on('exit', r); filho.kill('SIGTERM'); });
  assert.equal(codigo, 0, 'encerramento seguro retorna 0\n' + saida);
  assert.match(saida, /pool de conexões encerrado/);
});

test('preparar-banco recusa DB_USER=root (não mexe na conta administradora)', () => {
  const r = node('preparar-banco.js', { DB_USER: 'root', DB_PASSWORD: 'x' });
  assert.notEqual(r.status, 0); assert.match(r.stderr, /não pode ser o administrador/);
});

test('criar-banco em banco existente é idempotente e não apaga registros', async () => {
  await H.recriarBanco();
  const c = await mysql.createConnection({ ...H.dbCfg(), database: H.NOME_BANCO });
  await c.query("INSERT INTO endereco (cep, logradouro, bairro, cidade, estado) VALUES ('40000000','Rua X','B','Salvador','BA')");
  const r = node('criar-banco.js', { DB_NAME: H.NOME_BANCO });
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await c.query('SELECT COUNT(*) n FROM endereco'))[0][0].n, 1);
  await c.end();
});

test('migração: tabela "tce" (dump do Windows) é renomeada para "TCE" sem perder dados e fica registrada', async (t) => {
  const adm = await mysql.createConnection({ ...H.dbCfg(), multipleStatements: true });
  const [[{ l }]] = await adm.query('SELECT @@lower_case_table_names l');
  if (Number(l) !== 0) { await adm.end(); t.skip('MySQL não diferencia maiúsculas aqui'); return; }
  const fs = require('fs');
  await adm.query(`DROP DATABASE IF EXISTS \`${BANCO_CASO}\`; CREATE DATABASE \`${BANCO_CASO}\`; USE \`${BANCO_CASO}\`;`);
  await adm.query(fs.readFileSync(path.join(RAIZ, 'sql', 'gestagio_banco.sql'), 'utf8').replace(/gestagio_banco/g, BANCO_CASO));
  await adm.query(`USE \`${BANCO_CASO}\``);
  await adm.query("INSERT INTO empresa (nome, cnpj, email) VALUES ('Emp', ?, 'e@x.com')", [H.cnpjValido()]);
  await adm.query("INSERT INTO instituicao_ensino (nome, cnpj, email) VALUES ('Inst', ?, 'i@x.com')", [H.cnpjValido()]);
  await adm.query("INSERT INTO curso (instituicao_id, nome) VALUES (1,'TI')");
  await adm.query("INSERT INTO estagiario (instituicao_id, curso_id, nome, cpf, matricula) VALUES (1,1,'Aluno',?,'M1')", [H.cpfValido()]);
  await adm.query("INSERT INTO TCE (carga_horaria, data_inicio, estagiario_id, instituicao_id, empresa_id) VALUES (20,'2026-01-01',1,1,1)");
  await adm.query('RENAME TABLE `TCE` TO `tce`');

  // antes: o esquema acusa o problema com orientação clara
  const pc = await mysql.createConnection({ ...H.dbCfg(), database: BANCO_CASO });
  const antes = await db.verificarEsquema(pc);
  assert.equal(antes.ok, false); assert.ok(antes.faltando.some((f) => /TCE.*existe como "tce"/.test(f)), antes.faltando.join());
  // criar-banco NÃO cria uma TCE vazia escondendo os dados
  assert.notEqual(node('criar-banco.js', { DB_NAME: BANCO_CASO }).status, 0);

  const saida = execFileSync('node', [path.join(RAIZ, 'scripts', 'migrar-banco.js')], { env: envBase({ DB_NAME: BANCO_CASO }), encoding: 'utf8' });
  assert.match(saida, /"tce" renomeada para "TCE"/);
  assert.equal((await pc.query('SELECT COUNT(*) n FROM TCE'))[0][0].n, 1);
  assert.ok((await db.verificarEsquema(pc)).ok);
  // segunda execução: idempotente, nada muda
  execFileSync('node', [path.join(RAIZ, 'scripts', 'migrar-banco.js')], { env: envBase({ DB_NAME: BANCO_CASO }), encoding: 'utf8' });
  assert.equal((await pc.query('SELECT COUNT(*) n FROM TCE'))[0][0].n, 1);
  const [reg] = await pc.query('SELECT sucesso, concluido_em FROM schema_migracoes ORDER BY migracao_id');
  assert.equal(reg.length, 2); assert.ok(reg.every((r) => r.sucesso === 1 && r.concluido_em));
  await pc.end(); await adm.end();
});
