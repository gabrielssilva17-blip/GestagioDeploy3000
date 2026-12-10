/**
 * Garante que `npm run db:migrar` atualiza um banco no formato ANTIGO (SQL original +
 * tabelas criadas automaticamente pelo servidor antigo) sem perder dados.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const H = require('./helpers');

const LEGADO_EXTRA = `
ALTER TABLE estagiario ADD COLUMN status VARCHAR(20) DEFAULT 'pendente', ADD COLUMN observacoes TEXT NULL, ADD COLUMN inicio DATE NULL;
ALTER TABLE TCE ADD COLUMN supervisor_nome VARCHAR(254) NULL, ADD COLUMN orientador_nome VARCHAR(254) NULL, ADD COLUMN status VARCHAR(20) DEFAULT 'pendente';
CREATE TABLE usuarios (usuario_id INT AUTO_INCREMENT PRIMARY KEY, tipo ENUM('empresa','instituicao','coordenador','estagiario') NOT NULL, codigo VARCHAR(14) NOT NULL, email VARCHAR(254), senha_hash VARCHAR(100) NOT NULL, nome VARCHAR(254), ref_id INT NULL, UNIQUE KEY uq_codigo (codigo));
CREATE TABLE coordenador (coordenador_id INT AUTO_INCREMENT PRIMARY KEY, empresa_id INT NULL, instituicao_id INT NULL, nome VARCHAR(254) NOT NULL, email VARCHAR(254), cpf CHAR(11), telefone VARCHAR(20), cargo VARCHAR(100), departamento VARCHAR(100), criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id), FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id));
CREATE TABLE tarefa (tarefa_id INT AUTO_INCREMENT PRIMARY KEY, estagiario_id INT NULL, titulo VARCHAR(254), descricao TEXT, status VARCHAR(30) DEFAULT 'pendente', prazo DATE NULL, dados JSON NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id));
CREATE TABLE relatorio (relatorio_id INT AUTO_INCREMENT PRIMARY KEY, estagiario_id INT NULL, titulo VARCHAR(254), conteudo TEXT, dados JSON NULL, data_envio TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id));
CREATE TABLE ponto (ponto_id INT AUTO_INCREMENT PRIMARY KEY, estagiario_id INT NOT NULL, dia DATE NOT NULL, hora_entrada TIME NULL, hora_saida TIME NULL, dados JSON NULL, FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id));
CREATE TABLE autoavaliacao (autoavaliacao_id INT AUTO_INCREMENT PRIMARY KEY, estagiario_id INT NOT NULL, satisfacao INT, clareza INT, nota_empresa INT, nota_coordenador INT, comentario TEXT, data_avaliacao DATE, dados JSON NULL, FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id));
CREATE TABLE mensagem (mensagem_id INT AUTO_INCREMENT PRIMARY KEY, remetente_tipo VARCHAR(30), remetente_nome VARCHAR(254), destinatario_id INT, texto TEXT, data_hora DATETIME DEFAULT CURRENT_TIMESTAMP, dados JSON NULL);
CREATE TABLE tce_assinatura (tce_id INT NOT NULL, papel ENUM('empresa','instituicao','estagiario') NOT NULL, assinado BOOLEAN DEFAULT FALSE, nome VARCHAR(254) DEFAULT '', data_assinatura VARCHAR(30) DEFAULT '', PRIMARY KEY (tce_id, papel), FOREIGN KEY (tce_id) REFERENCES TCE(tce_id) ON DELETE CASCADE);
`;

let conn; let cfg;
const q = async (s, p) => (await conn.query(s, p))[0];
const rodarMigracao = () => execFileSync('node', [path.join(__dirname, '..', 'scripts', 'migrar-banco.js')], { env: { ...process.env, DB_NAME: H.NOME_BANCO, NODE_ENV: 'test' }, encoding: 'utf8' });

test.before(async () => {
  await H.recriarBanco(path.join(__dirname, 'fixtures', 'legado_original.sql'));
  cfg = H.dbCfg();
  conn = await mysql.createConnection({ ...cfg, database: H.NOME_BANCO, multipleStatements: true, dateStrings: true });
  await conn.query(LEGADO_EXTRA);
  const hash = await bcrypt.hash('legado123', 10);
  const cpf = H.cpfValido(); const cnpj = H.cnpjValido();
  await q("INSERT INTO empresa (nome, cnpj, email) VALUES ('Empresa Antiga', ?, 'e@antiga.com')", [cnpj]);
  await q("INSERT INTO instituicao_ensino (nome, cnpj, email) VALUES ('Inst Antiga', ?, 'i@antiga.com')", [H.cnpjValido()]);
  await q("INSERT INTO curso (instituicao_id, nome) VALUES (1, 'TI')");
  await q("INSERT INTO estagiario (instituicao_id, curso_id, nome, cpf, matricula, status) VALUES (1, 1, 'Aluno Antigo', ?, 'M1', 'ativo')", [cpf]);
  await q("INSERT INTO usuarios (tipo, codigo, email, senha_hash, nome, ref_id) VALUES ('empresa', ?, 'e@antiga.com', ?, 'Empresa Antiga', 1), ('estagiario', ?, NULL, ?, 'Aluno Antigo', 1), ('estagiario', '99999999999', NULL, ?, 'Órfão', 777)", [cnpj, hash, cpf, hash, hash]);
  await q("INSERT INTO coordenador (empresa_id, nome, email, cpf) VALUES (NULL, 'Coord Sem Empresa', 'c@x.com', ?)", [H.cpfValido()]);
  const anexo = 'data:application/pdf;base64,' + Buffer.from('pdf-antigo').toString('base64');
  await q('INSERT INTO tarefa (estagiario_id, titulo, prazo, dados) VALUES (1, ?, ?, ?)', ['Tarefa antiga', '2025-10-01', JSON.stringify({ prioridade: 'alta', progresso: 55, arquivo: { nome: 'old.pdf', dataUrl: anexo }, entregaArquivos: [{ nome: 'resp.pdf', dataUrl: anexo }] })]);
  await q('INSERT INTO relatorio (estagiario_id, conteudo, dados) VALUES (1, NULL, ?)', [JSON.stringify({ texto: 'Texto que só existia no JSON' })]);
  await q("INSERT INTO ponto (estagiario_id, dia, hora_entrada, hora_saida) VALUES (1,'2025-09-22','08:57',NULL),(1,'2025-09-22','08:57','13:02')");
  await q("INSERT INTO TCE (carga_horaria, data_inicio, estagiario_id, instituicao_id, empresa_id, status) VALUES (30,'2025-09-01',1,1,1,'assinado')");
  await q("INSERT INTO tce_assinatura (tce_id, papel, assinado, nome, data_assinatura) VALUES (1,'empresa',1,'Diretor','22/09/2025, 10:30:15')");
});
test.after(async () => { await conn.end(); await require('../config/database').fechar(); });

test('migração: aplica, preserva dados e relata pendências sem apagar nada', async () => {
  const antes = { ponto: (await q('SELECT COUNT(*) n FROM ponto'))[0].n, usuarios: (await q('SELECT COUNT(*) n FROM usuarios'))[0].n };
  const saida = rodarMigracao();
  assert.match(saida, /pendência/);

  // nada foi apagado
  assert.equal((await q('SELECT COUNT(*) n FROM ponto'))[0].n, antes.ponto);
  assert.equal((await q('SELECT COUNT(*) n FROM usuarios'))[0].n, antes.usuarios);

  // estrutura nova existe
  const { verificarEsquema } = require('../config/database');
  assert.deepEqual((await verificarEsquema()).faltando, []);

  // JSON -> colunas
  const t = (await q('SELECT * FROM tarefa'))[0];
  assert.equal(t.prioridade, 'alta'); assert.equal(t.progresso, 55);
  const arqs = await q('SELECT tipo, nome, tamanho, conteudo FROM tarefa_arquivo ORDER BY arquivo_id');
  assert.deepEqual(arqs.map((a) => a.tipo), ['material', 'entrega']);
  assert.equal(Buffer.from(arqs[0].conteudo).toString(), 'pdf-antigo');
  assert.equal((await q('SELECT conteudo FROM relatorio'))[0].conteudo, 'Texto que só existia no JSON');
  assert.equal((await q('SELECT assinado_em FROM tce_assinatura WHERE papel="empresa"'))[0].assinado_em, '2025-09-22 10:30:15');

  // ref_id -> FKs; órfão reportado
  assert.equal((await q("SELECT empresa_id FROM usuarios WHERE tipo='empresa'"))[0].empresa_id, 1);
  assert.equal((await q("SELECT estagiario_id FROM usuarios WHERE codigo<>'99999999999' AND tipo='estagiario'"))[0].estagiario_id, 1);
  assert.match(saida, /Órfão|99999999999/);

  // restrições: criadas onde possível, recusadas (sem apagar) onde há conflito
  assert.match(saida, /UNIQUE criada: empresa\(cnpj\)/);
  assert.match(saida, /UNIQUE ponto\(estagiario_id, dia\) NÃO criada/);
  assert.match(saida, /Coordenador #1 .*sem empresa/);
});

test('migração é idempotente', async () => {
  const saida = rodarMigracao();
  assert.doesNotMatch(saida, /Coluna adicionada|Tabelas ausentes criadas.*\n.*Coluna/);
  assert.match(saida, /0 alteração|alteração\(ões\) aplicada/);
});

test('API funciona sobre o banco migrado com contas antigas', async () => {
  const srv = await H.subirServidor(); const api = H.cliente(srv.base);
  try {
    const l = await api.post('/login', { codigo: (await q("SELECT codigo FROM usuarios WHERE tipo='estagiario' AND estagiario_id=1"))[0].codigo, senha: 'legado123' });
    assert.equal(l.status, 200, 'senha bcrypt antiga continua valendo');
    const tarefas = await api.get('/tarefas', l.corpo.token);
    assert.equal(tarefas.corpo[0].prioridade, 'alta'); assert.equal(tarefas.corpo[0].arquivo.nome, 'old.pdf'); assert.equal(tarefas.corpo[0].entregaArquivos.length, 1);
    assert.equal((await api.get('/relatorios', l.corpo.token)).corpo[0].texto, 'Texto que só existia no JSON');
    const tces = await api.get('/tces', l.corpo.token);
    assert.equal(tces.corpo[0].assinaturas.empresa.assinado, true);
    // ponto duplicado antigo: o sistema novo continua operando e não cria mais duplicatas
    assert.equal((await api.post('/pontos', { data: H.hoje(), entrada: '08:00' }, l.corpo.token)).status, 201);
    assert.equal((await api.post('/pontos', { data: H.hoje(), entrada: '08:05' }, l.corpo.token)).status, 409);
  } finally { await srv.parar(); }
});
