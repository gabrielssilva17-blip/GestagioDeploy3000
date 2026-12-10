/**
 * manter-api.js — mantém a API (server.js) rodando em segundo plano com reinício automático.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const PORTA = Number(process.env.PORT) || 3000;
const LOG = path.join(__dirname, 'api.log');

function portaEmUso(porta) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port: porta });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.setTimeout(1000, () => { s.destroy(); resolve(false); });
  });
}

function logar(msg) {
  const linha = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 2 * 1024 * 1024) {
      fs.writeFileSync(LOG, '');
    }
    fs.appendFileSync(LOG, linha);
  } catch { /* ignora erro de log */ }
}

async function iniciarLoop() {
  if (await portaEmUso(PORTA)) {
    logar(`Porta ${PORTA} já está em uso; instância ignorada.`);
    process.exit(0);
  }

  const executar = () => {
    logar('Iniciando server.js...');
    const out = fs.openSync(LOG, 'a');
    const filho = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
      cwd: __dirname,
      stdio: ['ignore', out, out],
      windowsHide: true
    });

    filho.on('exit', (code, signal) => {
      try { fs.closeSync(out); } catch { /* noop */ }
      logar(`server.js encerrou (code=${code}, signal=${signal}). Reiniciando em 3s...`);
      setTimeout(executar, 3000);
    });
  };

  executar();
}

iniciarLoop();
