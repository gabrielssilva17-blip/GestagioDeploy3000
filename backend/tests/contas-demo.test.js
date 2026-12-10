const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const U = require('../lib/util');
const { gerarCpf, gerarCnpj } = require('../scripts/criar-contas-demo');

test('identificadores demo gerados são CPFs/CNPJs válidos para cadastro', () => {
  for (let i = 0; i < 20; i++) {
    const cpf = gerarCpf();
    const cnpj = gerarCnpj();
    assert.equal(U.cpf(cpf), cpf);
    assert.equal(U.cnpj(cnpj), cnpj);
  }
});

test('script demo recusa NODE_ENV=production sem conectar ao MySQL', () => {
  const script = path.join(__dirname, '..', 'scripts', 'criar-contas-demo.js');
  const env = { ...process.env, NODE_ENV: 'production' };
  const resultado = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });

  assert.notEqual(resultado.status, 0);
  assert.match(resultado.stderr, /somente com NODE_ENV=development ou NODE_ENV=test/);
});
