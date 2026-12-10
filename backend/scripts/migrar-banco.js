#!/usr/bin/env node
/**
 * migrar-banco.js — atualiza um banco EXISTENTE para o esquema atual SEM apagar dados.
 *
 *  1. cria as tabelas que faltam (sql/gestagio_banco.sql usa CREATE ... IF NOT EXISTS);
 *  2. adiciona as colunas que faltam (sempre aceitando NULL, para não quebrar linhas antigas);
 *  3. copia informações que estavam só no JSON `dados` (tarefas, anexos, relatórios) para colunas reais;
 *  4. preenche os novos vínculos de usuarios a partir do antigo ref_id;
 *  5. cria chaves UNIQUE / FOREIGN KEY apenas se os dados atuais permitirem — se houver
 *     duplicados ou órfãos, NADA é apagado: eles são listados no final para correção manual.
 *
 * É idempotente (pode rodar várias vezes). Faça backup antes:  mysqldump -u USUARIO -p gestagio_banco > backup.sql
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { lerConfig, errosConfig } = require('../config/database');

const feito = []; const pendencias = [];
const ok = (m) => { feito.push(m); console.log('  ✔', m); };
const pend = (m) => { pendencias.push(m); console.log('  ⚠', m); };
let registro = null;
async function finalizarRegistro(sucesso, extra) {
  if (!registro) return;
  try {
    await registro.conn.query('UPDATE schema_migracoes SET concluido_em = NOW(), sucesso = ?, alteracoes = ?, pendencias = ? WHERE migracao_id = ?',
      [sucesso ? 1 : 0, feito.join('\n').slice(0, 60000), [...pendencias, ...(extra ? [extra] : [])].join('\n').slice(0, 60000), registro.id]);
  } catch (e) { console.error('  (não foi possível gravar schema_migracoes:', e.message + ')'); }
}

(async () => {
  if (errosConfig.length) { console.error('Configuração inválida:\n - ' + errosConfig.join('\n - ')); process.exit(1); }
  const { cfg } = lerConfig();
  const db = cfg.database;
  const conn = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, multipleStatements: true, dateStrings: true });
  console.log(`Migrando o banco "${db}"...\n`);

  const q = async (sql, p) => (await conn.query(sql, p))[0];
  const temTabela = async (t) => (await q('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) = LOWER(?)', [db, t])).length > 0;
  const temColuna = async (t, c) => (await q('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) = LOWER(?) AND COLUMN_NAME = ?', [db, t, c])).length > 0;

  let sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'gestagio_banco.sql'), 'utf8').replace(/gestagio_banco/g, db);

  // 0) registro rastreável das execuções da migração (tabela própria, nunca apagada)
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4`);
  await conn.query(`USE \`${db}\``);
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migracoes (
      migracao_id INT AUTO_INCREMENT PRIMARY KEY,
      script VARCHAR(100) NOT NULL,
      versao VARCHAR(20) NULL,
      iniciado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      concluido_em DATETIME NULL,
      sucesso TINYINT(1) NULL,
      alteracoes TEXT NULL,
      pendencias TEXT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const versao = require('../package.json').version;
  const [reg] = await conn.query('INSERT INTO schema_migracoes (script, versao) VALUES (?, ?)', ['migrar-banco.js', versao]);
  registro = { conn, id: reg.insertId };

  // 0.1) nomes de tabela com caixa diferente (ex.: dump do Windows "tce" restaurado no
  //      Linux/Docker, onde o código consulta "TCE"). RENAME TABLE preserva dados e índices.
  const [[{ lctn }]] = await conn.query('SELECT @@lower_case_table_names AS lctn');
  if (Number(lctn) === 0) {
    const esperadas = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS `([^`]+)`/g)].map((m) => m[1]);
    const reais = (await q('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [db])).map((r) => r.t);
    for (const nome of esperadas) {
      if (reais.includes(nome)) continue;
      const outra = reais.filter((r) => r.toLowerCase() === nome.toLowerCase());
      if (outra.length === 1) {
        await conn.query(`RENAME TABLE \`${outra[0]}\` TO \`${nome}\``);
        ok(`Tabela "${outra[0]}" renomeada para "${nome}" (dados preservados; o código usa "${nome}").`);
      } else if (outra.length > 1) {
        pend(`Há mais de uma tabela equivalente a "${nome}" (${outra.join(', ')}): nada foi alterado, revise manualmente.`);
      }
    }
  }

  // 1) tabelas que faltam
  await conn.query(sql);
  await conn.query(`USE \`${db}\``);
  ok('Tabelas ausentes criadas (as existentes não foram alteradas).');

  // 2) colunas que faltam
  const COLUNAS = [
    ['empresa', 'criado_em', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'],
    ['instituicao_ensino', 'criado_em', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'],
    ['estagiario', 'status', "VARCHAR(20) DEFAULT 'pendente'"], ['estagiario', 'observacoes', 'TEXT NULL'], ['estagiario', 'inicio', 'DATE NULL'],
    ['TCE', 'supervisor_nome', 'VARCHAR(254) NULL'], ['TCE', 'orientador_nome', 'VARCHAR(254) NULL'],
    ['TCE', 'status', "VARCHAR(20) DEFAULT 'pendente'"], ['TCE', 'criado_em', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'],
    ['tce_assinatura', 'assinado_em', 'DATETIME NULL'], ['tce_assinatura', 'usuario_id', 'INT NULL'],
    ['usuarios', 'empresa_id', 'INT NULL'], ['usuarios', 'instituicao_id', 'INT NULL'],
    ['usuarios', 'coordenador_id', 'INT NULL'], ['usuarios', 'estagiario_id', 'INT NULL'],
    ['usuarios', 'criado_em', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'],
    ['tarefa', 'coordenador_id', 'INT NULL'], ['tarefa', 'prioridade', "VARCHAR(10) NOT NULL DEFAULT 'media'"],
    ['tarefa', 'progresso', 'TINYINT UNSIGNED NOT NULL DEFAULT 0'], ['tarefa', 'resposta_em', 'DATETIME NULL'],
    ['tarefa', 'atualizado_em', 'TIMESTAMP NULL DEFAULT NULL'],
    ['avaliacao', 'coordenador_id', 'INT NULL'], ['avaliacao', 'periodo', 'VARCHAR(20) NULL'],
    ['avaliacao', 'pontualidade', 'TINYINT NULL'], ['avaliacao', 'postura', 'TINYINT NULL'],
    ['avaliacao', 'desempenho', 'TINYINT NULL'], ['avaliacao', 'observacao', 'TEXT NULL'],
    ['mensagem', 'remetente_usuario_id', 'INT NULL']
  ];
  for (const [t, c, def] of COLUNAS) {
    if (!(await temTabela(t))) continue;
    if (!(await temColuna(t, c))) { await conn.query(`ALTER TABLE \`${t}\` ADD COLUMN \`${c}\` ${def}`); ok(`Coluna adicionada: ${t}.${c}`); }
  }

  // 3) JSON `dados` -> colunas reais
  if (await temColuna('tarefa', 'dados')) {
    const tarefas = await q('SELECT tarefa_id, prioridade, progresso, status, dados FROM tarefa WHERE dados IS NOT NULL');
    let n = 0; let arqs = 0;
    for (const t of tarefas) {
      let d; try { d = typeof t.dados === 'string' ? JSON.parse(t.dados) : t.dados; } catch { continue; }
      if (!d || typeof d !== 'object') continue;
      const prioridade = ['baixa', 'media', 'alta'].includes(d.prioridade) ? d.prioridade : null;
      const progresso = Number.isInteger(d.progresso) && d.progresso >= 0 && d.progresso <= 100 ? d.progresso : null;
      if (prioridade || progresso !== null) {
        await q('UPDATE tarefa SET prioridade = COALESCE(?, prioridade), progresso = COALESCE(?, progresso) WHERE tarefa_id = ?', [prioridade, progresso, t.tarefa_id]); n++;
      }
      const [{ c }] = await q('SELECT COUNT(*) AS c FROM tarefa_arquivo WHERE tarefa_id = ?', [t.tarefa_id]);
      if (!c) {
        const lista = [];
        if (d.arquivo && d.arquivo.dataUrl) lista.push(['material', d.arquivo]);
        (d.entregaArquivos || []).forEach((a) => a && a.dataUrl && lista.push(['entrega', a]));
        for (const [tipo, a] of lista) {
          const m = /^data:([^;,]*)(?:;base64)?,([\s\S]*)$/.exec(a.dataUrl);
          if (!m) continue;
          const buf = Buffer.from(m[2], 'base64');
          await q('INSERT INTO tarefa_arquivo (tarefa_id, tipo, nome, mime, tamanho, conteudo) VALUES (?, ?, ?, ?, ?, ?)',
            [t.tarefa_id, tipo, String(a.nome || 'arquivo').slice(0, 255), m[1] || 'application/octet-stream', buf.length, buf]); arqs++;
        }
      }
    }
    if (n || arqs) ok(`Tarefas: ${n} registro(s) com prioridade/progresso recuperados do JSON; ${arqs} anexo(s) movidos para tarefa_arquivo.`);
  }
  if (await temColuna('relatorio', 'dados')) {
    const rels = await q("SELECT relatorio_id, dados FROM relatorio WHERE (conteudo IS NULL OR conteudo = '') AND dados IS NOT NULL");
    let n = 0;
    for (const r of rels) {
      let d; try { d = typeof r.dados === 'string' ? JSON.parse(r.dados) : r.dados; } catch { continue; }
      if (d && d.texto) { await q('UPDATE relatorio SET conteudo = ? WHERE relatorio_id = ?', [String(d.texto), r.relatorio_id]); n++; }
    }
    if (n) ok(`Relatórios: ${n} texto(s) recuperado(s) do JSON para a coluna conteudo.`);
  }
  if (await temColuna('tce_assinatura', 'data_assinatura')) {
    const as = await q("SELECT tce_id, papel, data_assinatura FROM tce_assinatura WHERE assinado = 1 AND assinado_em IS NULL AND data_assinatura <> ''");
    let n = 0;
    for (const a of as) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})[, ]+(\d{2}:\d{2}(?::\d{2})?)/.exec(a.data_assinatura);
      if (m) { await q('UPDATE tce_assinatura SET assinado_em = ? WHERE tce_id = ? AND papel = ?', [`${m[3]}-${m[2]}-${m[1]} ${m[4].length === 5 ? m[4] + ':00' : m[4]}`, a.tce_id, a.papel]); n++; }
      else pend(`tce_assinatura (tce ${a.tce_id}, ${a.papel}): data "${a.data_assinatura}" não reconhecida; assinado_em ficou vazio.`);
    }
    if (n) ok(`Assinaturas: ${n} data(s) convertida(s) para DATETIME.`);
  }

  // 4) usuarios.ref_id -> FKs reais
  if (await temColuna('usuarios', 'ref_id')) {
    const mapa = [['empresa', 'empresa', 'empresa_id'], ['instituicao', 'instituicao_ensino', 'instituicao_id'], ['coordenador', 'coordenador', 'coordenador_id'], ['estagiario', 'estagiario', 'estagiario_id']];
    for (const [tipo, tab, pk] of mapa) {
      const r = await q(`UPDATE usuarios u JOIN \`${tab}\` x ON x.${pk} = u.ref_id SET u.${pk} = u.ref_id WHERE u.tipo = ? AND u.${pk} IS NULL`, [tipo]);
      if (r.affectedRows) ok(`usuarios: ${r.affectedRows} conta(s) de ${tipo} ligada(s) pela FK ${pk}.`);
    }
    const orf = await q('SELECT usuario_id, tipo, codigo FROM usuarios WHERE empresa_id IS NULL AND instituicao_id IS NULL AND coordenador_id IS NULL AND estagiario_id IS NULL');
    orf.forEach((o) => pend(`usuarios #${o.usuario_id} (${o.tipo}, ${o.codigo}) não aponta para nenhuma entidade existente: essa conta não consegue entrar até ser corrigida.`));
  }

  // 5) restrições — só se os dados permitirem
  const indiceUnico = async (t, cols) => {
    const idx = await q('SELECT INDEX_NAME, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) = LOWER(?) AND NON_UNIQUE = 0 GROUP BY INDEX_NAME', [db, t]);
    return idx.some((i) => i.cols === cols.join(','));
  };
  const unico = async (t, nome, cols) => {
    if (!(await temTabela(t)) || (await indiceUnico(t, cols))) return;
    const lista = cols.map((c) => `\`${c}\``).join(', ');
    const dup = await q(`SELECT ${lista}, COUNT(*) AS n FROM \`${t}\` WHERE ${cols.map((c) => `\`${c}\` IS NOT NULL`).join(' AND ')} GROUP BY ${lista} HAVING COUNT(*) > 1`);
    if (dup.length) return pend(`UNIQUE ${t}(${cols.join(', ')}) NÃO criada: ${dup.length} grupo(s) duplicado(s) (ex.: ${JSON.stringify(dup[0])}). Corrija manualmente e rode de novo.`);
    await conn.query(`ALTER TABLE \`${t}\` ADD UNIQUE KEY \`${nome}\` (${lista})`); ok(`UNIQUE criada: ${t}(${cols.join(', ')})`);
  };
  const fk = async (t, col, refT, refCol, acao) => {
    if (!(await temTabela(t)) || !(await temColuna(t, col))) return;
    const ja = await q('SELECT 1 FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) = LOWER(?) AND COLUMN_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL', [db, t, col]);
    if (ja.length) return;
    const orf = await q(`SELECT COUNT(*) AS n FROM \`${t}\` x WHERE x.\`${col}\` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM \`${refT}\` r WHERE r.\`${refCol}\` = x.\`${col}\`)`);
    if (orf[0].n) return pend(`FK ${t}.${col} -> ${refT} NÃO criada: ${orf[0].n} registro(s) órfão(s) (apontam para ${refT} inexistente). Corrija manualmente e rode de novo.`);
    await conn.query(`ALTER TABLE \`${t}\` ADD CONSTRAINT \`fk_${t}_${col}\` FOREIGN KEY (\`${col}\`) REFERENCES \`${refT}\`(\`${refCol}\`)${acao ? ' ON DELETE ' + acao : ''}`);
    ok(`FK criada: ${t}.${col} -> ${refT}.${refCol}`);
  };

  await unico('empresa', 'uq_empresa_cnpj', ['cnpj']);
  await unico('instituicao_ensino', 'uq_instituicao_cnpj', ['cnpj']);
  await unico('coordenador', 'uq_coordenador_cpf', ['cpf']);
  await unico('estagiario', 'uq_estagiario_cpf', ['cpf']);
  await unico('estagiario', 'uq_estagiario_matricula', ['instituicao_id', 'matricula']);
  await unico('curso', 'uq_curso_instituicao_nome', ['instituicao_id', 'nome']);
  await unico('usuarios', 'uq_usuarios_codigo', ['codigo']);
  await unico('usuarios', 'uq_usuarios_email', ['email']);
  await unico('ponto', 'uq_ponto_estagiario_dia', ['estagiario_id', 'dia']);
  await unico('TCE', 'uq_tce_estagiario_empresa_inicio', ['estagiario_id', 'empresa_id', 'data_inicio']);

  await fk('usuarios', 'empresa_id', 'empresa', 'empresa_id', 'CASCADE');
  await fk('usuarios', 'instituicao_id', 'instituicao_ensino', 'instituicao_id', 'CASCADE');
  await fk('usuarios', 'coordenador_id', 'coordenador', 'coordenador_id', 'CASCADE');
  await fk('usuarios', 'estagiario_id', 'estagiario', 'estagiario_id', 'CASCADE');
  await fk('tce_assinatura', 'usuario_id', 'usuarios', 'usuario_id', 'SET NULL');
  await fk('tarefa', 'estagiario_id', 'estagiario', 'estagiario_id');
  await fk('tarefa', 'coordenador_id', 'coordenador', 'coordenador_id', 'SET NULL');
  await fk('avaliacao', 'tce_id', 'TCE', 'tce_id');
  await fk('avaliacao', 'coordenador_id', 'coordenador', 'coordenador_id', 'SET NULL');
  await fk('mensagem', 'remetente_usuario_id', 'usuarios', 'usuario_id', 'SET NULL');
  await fk('mensagem', 'destinatario_id', 'estagiario', 'estagiario_id');
  await fk('relatorio', 'estagiario_id', 'estagiario', 'estagiario_id');
  await fk('ponto', 'estagiario_id', 'estagiario', 'estagiario_id');
  await fk('autoavaliacao', 'estagiario_id', 'estagiario', 'estagiario_id');

  // 6) pontos que exigem decisão humana
  const semEmpresa = await q('SELECT coordenador_id, nome FROM coordenador WHERE empresa_id IS NULL');
  semEmpresa.forEach((c) => pend(`Coordenador #${c.coordenador_id} (${c.nome}) sem empresa vinculada: atribua uma empresa (UPDATE coordenador SET empresa_id = ... ). Enquanto isso ele não vê estagiários.`));
  const dupPonto = await q('SELECT estagiario_id, dia, COUNT(*) AS n FROM ponto GROUP BY estagiario_id, dia HAVING COUNT(*) > 1');
  if (dupPonto.length) pend(`${dupPonto.length} dia(s) de ponto duplicados (o sistema antigo gravava a saída como novo registro). Nada foi apagado.`);
  const tceSemTexto = await q("SELECT COUNT(*) AS n FROM TCE WHERE carga_horaria IS NULL OR data_inicio IS NULL");
  if (tceSemTexto[0].n) pend(`${tceSemTexto[0].n} TCE(s) sem carga horária ou data de início.`);

  console.log(`\n${feito.length} alteração(ões) aplicada(s); ${pendencias.length} pendência(s) para revisão manual.`);
  await finalizarRegistro(true);
  await conn.end();
})().catch(async (e) => {
  console.error('\n❌ Falha na migração:', e.message);
  await finalizarRegistro(false, 'ERRO: ' + e.message);
  process.exit(1);
});
