/** routes.js — registra todas as rotas da API em /api. */
const health = require('./routes/health');

module.exports = function registrarRotas(app) {
  app.use('/api', health);
  app.use('/api', require('./routes/auth'));
  app.use('/api', require('./routes/cadastros'));
  app.use('/api', require('./routes/tce'));
  app.use('/api', require('./routes/modulos'));
  app.use('/api', require('./routes/migracao'));
};
