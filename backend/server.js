/**
 * server.js — inicialização da API do Gestágio.
 *
 * Ordem:
 *  1. valida a configuração (.env / variáveis do servidor) — erro aqui encerra o processo;
 *  2. abre a porta HTTP já respondendo /api/health/live (processo vivo);
 *  3. aguarda o MySQL com tentativas e intervalo progressivo (DB_TENTATIVAS, teto de 30s);
 *  4. verifica o esquema (config/esquema.js) — NÃO cria nem altera tabelas;
 *  5. só então marca a API como pronta (/api/health/ready = 200).
 * Se o MySQL cair depois, um monitor marca a API como não pronta e volta a ficar
 * pronta quando o banco retorna, sem reiniciar o processo.
 */
// Executando pelo server.js, a API só atende rotas de negócio depois de pronta.
if (process.env.API_EXIGIR_PRONTO === undefined) process.env.API_EXIGIR_PRONTO = '1';
const db = require('./config/database');
const seg = require('./config/seguranca');
const { criarApp } = require('./app');
const { marcarPronto, marcarNaoPronto, estado } = require('./lib/estado');
const log = require('./lib/log');

const INTERVALO_MONITOR_MS = Number(process.env.DB_MONITOR_MS || 15000);

function explicarErroBanco(e) {
  if (e.code === 'ER_ACCESS_DENIED_ERROR') {
    log.erro('db', 'usuário/senha do .env não aceitos por este MySQL. Crie o usuário da aplicação: npm run db:preparar');
  } else if (e.code === 'ER_BAD_DB_ERROR') {
    log.erro('db', 'o banco DB_NAME não existe neste MySQL. Banco novo: npm run db:preparar e npm run db:criar');
  }
  log.erro('config', `confira DB_HOST=${db.configAtual.host} DB_PORT=${db.configAtual.port} DB_USER=${db.configAtual.user} DB_NAME=${db.configAtual.database}`);
}

async function iniciar() {
  const erros = [...db.errosConfig, ...seg.erros];
  if (erros.length) {
    log.erro('config', 'configuração inválida:\n - ' + erros.join('\n - '));
    process.exit(1);
  }
  [...db.avisosConfig, ...seg.avisos].forEach((a) => log.aviso('config', a));
  log.info('config', `ambiente=${process.env.NODE_ENV || 'development'} banco=${db.configAtual.user}@${db.configAtual.host}:${db.configAtual.port}/${db.configAtual.database}`);

  const porta = Number(process.env.PORT) || 3000;
  const servidor = criarApp().listen(porta, () => log.info('http', `escutando na porta ${porta} (live: /api/health/live, ready: /api/health/ready)`));
  servidor.requestTimeout = 30 * 1000;
  servidor.headersTimeout = 35 * 1000;
  servidor.keepAliveTimeout = 65 * 1000; // maior que o keepalive do proxy (Nginx/Render)
  servidor.on('error', (e) => { log.erro('http', `não foi possível abrir a porta ${porta}: ${e.message}`); process.exit(1); });

  let monitor = null;
  let encerrando = false;
  const encerrar = (sinal) => {
    if (encerrando) return;
    encerrando = true;
    log.info('processo', `${sinal} recebido: encerrando com segurança...`);
    marcarNaoPronto('encerrando');
    if (monitor) clearInterval(monitor);
    const limite = setTimeout(() => { log.erro('processo', 'encerramento excedeu 10s; forçando saída.'); process.exit(1); }, 10 * 1000);
    limite.unref();
    servidor.close(async () => {
      try { await db.fechar(); log.info('db', 'pool de conexões encerrado.'); } catch (e) { log.erro('db', `falha ao fechar pool: ${e.message}`); }
      clearTimeout(limite);
      process.exit(0);
    });
  };
  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));

  try {
    const info = await db.aguardarBanco({ log: (m) => log.aviso('db', m) });
    log.info('db', `conectado ao banco "${info.banco}" (${info.versao}).`);
  } catch (e) {
    log.erro('db', `não foi possível conectar ao MySQL (${e.code || 'erro'}): ${e.message}`);
    explicarErroBanco(e);
    process.exit(1);
  }

  const esq = await db.verificarEsquema();
  if (!esq.ok) {
    log.erro('db', 'o banco não tem a estrutura exigida. Itens ausentes:\n - ' + esq.faltando.join('\n - '));
    log.erro('db', 'banco novo: npm run db:criar   |   banco existente: npm run db:migrar (não apaga dados)');
    process.exit(1);
  }
  log.info('db', 'esquema do banco verificado.');
  marcarPronto();
  log.info('http', 'API pronta para receber requisições.');

  // Monitor: detecta queda do MySQL e recuperação, sem derrubar o processo.
  monitor = setInterval(async () => {
    try {
      await db.testarConexao();
      if (!estado.pronto && !encerrando) { marcarPronto(); log.info('db', 'MySQL voltou: API pronta novamente.'); }
    } catch (e) {
      if (estado.pronto) log.erro('db', `MySQL indisponível (${e.code || e.message}): API marcada como não pronta.`);
      marcarNaoPronto('banco_indisponivel');
    }
  }, INTERVALO_MONITOR_MS);
  monitor.unref();
}

process.on('unhandledRejection', (erro) => {
  log.erro('processo', 'promessa rejeitada sem tratamento', erro);
});

process.on('uncaughtException', (erro) => {
  log.erro('processo', 'exceção não tratada: encerrando (o Docker/gerenciador reinicia o processo)', erro);
  process.exit(1);
});

iniciar().catch((e) => { log.erro('processo', 'falha ao iniciar', e); process.exit(1); });
