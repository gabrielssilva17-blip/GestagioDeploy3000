const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { configAtual, errosConfig } = require('../config/database');

if (errosConfig.length) {
  console.error('Configuração inválida:\n - ' + errosConfig.join('\n - '));
  process.exit(1);
}

const diretorio = path.join(__dirname, '..', 'backups');
fs.mkdirSync(diretorio, { recursive: true });
const stamp = new Date().toISOString().replace(/[:]/g, '-').replace(/\..*/, '');
const destino = path.join(diretorio, `gestagio_${stamp}.sql`);

const args = [
  '-h', configAtual.host,
  '-P', String(configAtual.port),
  '-u', configAtual.user,
  '--single-transaction',
  '--routines',
  '--triggers',
  configAtual.database
];

const saida = fs.createWriteStream(destino);
const processo = spawn('mysqldump', args, {
  env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' },
  stdio: ['ignore', saida, 'inherit']
});

processo.on('error', (erro) => {
  console.error('mysqldump indisponível:', erro.message);
  process.exit(1);
});

processo.on('exit', (codigo) => {
  if (codigo === 0) console.log(`Backup criado: ${destino}`);
  else process.exit(codigo || 1);
});
