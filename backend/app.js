/** app.js — monta o Express (sem abrir porta): usado por server.js e pelos testes. */
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const seg = require('./config/seguranca');
const registrarRotas = require('./routes');
const { tratadorDeErros, naoEncontrado } = require('./lib/erros');
const { autenticar } = require('./lib/auth');
const { exigirPronto } = require('./lib/estado');

const RAIZ_FRONTEND = path.join(__dirname, '..');

function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  // Atrás de proxy reverso (Caddy/Nginx) defina TRUST_PROXY=1 para o IP real do cliente.
  if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: false
  }));

  app.use(cors({
    origin(origem, cb) {
      // sem Origin (curl, testes, mesma origem) ou origem autorizada em CORS_ORIGENS
      if (!origem || seg.corsOrigens.includes(origem)) return cb(null, true);
      // Fora de produção, aceita file:// ('null'), localhost/127.0.0.1 em qualquer porta e IPs de rede local.
      if (process.env.NODE_ENV !== 'production' && (
        origem === 'null' ||
        /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(origem)
      )) return cb(null, true);
      cb(null, false);
    },
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  }));

  // Enquanto o banco não estiver pronto, /api/* (exceto health) responde 503.
  // Nos testes e na Vercel (index.js) não há etapa de inicialização: API_EXIGIR_PRONTO=0.
  if (process.env.API_EXIGIR_PRONTO === '1') app.use('/api', exigirPronto);

  // Corpo grande somente após autenticação e somente nas rotas que realmente precisam.
  const jsonGrande = express.json({ limit: '24mb' });
  const jsonPadrao = express.json({ limit: '1mb' });
  app.use('/api', (req, res, next) => {
    const rotaGrande = /^\/(tarefas|migracao)(\/|$)/.test(req.path);
    if (rotaGrande && req.method !== 'GET') return autenticar(req, res, () => jsonGrande(req, res, next));
    return jsonPadrao(req, res, next);
  });

  registrarRotas(app);
  app.use('/api', naoEncontrado);

  // Serve o frontend estático diretamente pela mesma origem (http://localhost:3000),
  // expondo apenas arquivos HTML na raiz e as pastas públicas css/ e js/.
  app.use('/css', express.static(path.join(RAIZ_FRONTEND, 'css')));
  app.use('/js', express.static(path.join(RAIZ_FRONTEND, 'js')));
  app.get('/', (_req, res) => res.sendFile(path.join(RAIZ_FRONTEND, 'index.html')));
  app.get(/^\/([A-Za-z0-9_-]+\.html)$/, (req, res, next) => {
    const arquivo = path.join(RAIZ_FRONTEND, req.params[0]);
    res.sendFile(arquivo, (err) => (err ? next() : undefined));
  });

  app.use(tratadorDeErros);
  return app;
}

module.exports = { criarApp };
