/**
 * E2E do frontend: páginas reais (HTML + JS) rodando em jsdom, falando com a API real e o MySQL.
 * Verifica que cada formulário envia os campos certos e que o dado de fato foi gravado no banco.
 */
const PORTA_ESTATICA = Number(process.env.TEST_STATIC_PORT || 5599);
process.env.CORS_ORIGENS = `http://127.0.0.1:${PORTA_ESTATICA}`;

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const H = require('./helpers');

let JSDOM; try { ({ JSDOM } = require('jsdom')); } catch { /* sem jsdom: testes pulados */ }
const RAIZ = path.join(__dirname, '..', '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

let estatico; let srv; let api; let alertas = [];
const S = 'senha123';
const ctx = {};

const esperar = async (fn, ms = 6000, msg = 'condição') => {
  const fim = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* tenta de novo */ }
    if (Date.now() > fim) throw new Error('Tempo esgotado esperando: ' + msg);
    await new Promise((r) => setTimeout(r, 40));
  }
};

async function abrir(pagina, { sessao, apiUrl, query = '' } = {}) {
  const dom = await JSDOM.fromURL(`http://127.0.0.1:${PORTA_ESTATICA}/${pagina}${query}`, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.API_URL = apiUrl || srv.base;
      w.fetch = (u, o) => fetch(u, o);
      w.alert = (m) => alertas.push(String(m));
      w.confirm = () => true;
      w.prompt = () => 'Assinante Teste';
      w.crypto = require('crypto').webcrypto;
      w.scrollTo = () => {};
      if (sessao) {
        w.sessionStorage.setItem('gestagio_token', sessao.token);
        w.sessionStorage.setItem('gestagio_usuario', JSON.stringify(sessao.usuario));
      }
    }
  });
  await new Promise((r) => (dom.window.document.readyState === 'complete' ? r() : dom.window.addEventListener('load', r)));
  return dom;
}
const set = (d, id, v) => { const el = d.window.document.getElementById(id); assert.ok(el, `campo #${id} existe`); el.value = v; };
const click = (d, sel) => { const el = d.window.document.querySelector(sel); assert.ok(el, `elemento ${sel} existe`); el.click(); };
const texto = (d, sel) => (d.window.document.querySelector(sel)?.textContent || '');
const sessaoDe = async (codigo) => { const r = await api.post('/login', { codigo, senha: S }); assert.equal(r.status, 200); return r.corpo; };

test.before(async () => {
  if (!JSDOM) return;
  await H.recriarBanco();
  srv = await H.subirServidor(); api = H.cliente(srv.base);
  estatico = http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => estatico.listen(PORTA_ESTATICA, '127.0.0.1', r));
});
test.after(async () => {
  if (estatico) await new Promise((r) => estatico.close(r));
  if (srv) await srv.parar();
  await require('../config/database').fechar();
});
const pular = !JSDOM && 'jsdom não instalado (npm install)';

test('cadastro de empresa e de instituição pelas telas gravam no MySQL', { skip: pular }, async () => {
  ctx.cnpjE = H.cnpjValido(); ctx.cnpjI = H.cnpjValido();
  for (const [pagina, cnpj, nome, form] of [['cadastroEmpresa.html', ctx.cnpjE, 'Empresa UI', '.cadastro-empresa'], ['cadastroInstituicao.html', ctx.cnpjI, 'Instituição UI', null]]) {
    alertas = [];
    const d = await abrir(pagina);
    for (const [id, v] of [['cnpj', cnpj], ['empresa', nome], ['telefone', '(71) 3333-4444'], ['email', `${nome.split(' ')[0].toLowerCase()}@ui.com`], ['senha', S], ['cep', '40000-000'], ['rua', 'Rua UI'], ['numero', '5'], ['bairro', 'Centro'], ['cidade', 'Salvador'], ['estado', 'ba']]) {
      if (d.window.document.getElementById(id)) set(d, id, v);
    }
    if (d.window.document.getElementById('area_atuacao')) set(d, 'area_atuacao', 'Tecnologia');
    const f = d.window.document.querySelector(form || 'form');
    f.dispatchEvent(new d.window.Event('submit', { cancelable: true, bubbles: true }));
    await esperar(() => alertas.some((a) => /sucesso/i.test(a)), 6000, `alerta de sucesso (${pagina}): ${alertas}`);
    d.window.close();
  }
  const e = await sessaoDe(ctx.cnpjE); const i = await sessaoDe(ctx.cnpjI);
  assert.equal(e.usuario.tipo, 'empresa'); assert.equal(i.usuario.tipo, 'instituicao');
  ctx.sEmp = e; ctx.sInst = i;
  const { pool } = require('../config/database');
  const [[emp]] = await pool.query('SELECT e.telefone, e.area_atuacao, d.estado, d.cep FROM empresa e JOIN endereco d ON d.endereco_id=e.endereco_id WHERE e.cnpj=?', [ctx.cnpjE]);
  assert.equal(emp.telefone, '7133334444'); assert.equal(emp.area_atuacao, 'Tecnologia'); assert.equal(emp.estado, 'BA'); assert.equal(emp.cep, '40000000');
});

test('cadastro com CNPJ inválido é recusado e mostra erro ao usuário', { skip: pular }, async () => {
  alertas = [];
  const d = await abrir('cadastroEmpresa.html');
  for (const [id, v] of [['cnpj', '12345678000190'], ['empresa', 'X'], ['email', 'x@x.com'], ['senha', S], ['cep', '40000000'], ['rua', 'R'], ['numero', '1'], ['bairro', 'B'], ['cidade', 'C'], ['estado', 'BA']]) set(d, id, v);
  d.window.document.querySelector('.cadastro-empresa').dispatchEvent(new d.window.Event('submit', { cancelable: true, bubbles: true }));
  await esperar(() => alertas.some((a) => /inválido/i.test(a)), 3000, 'alerta de CNPJ inválido');
  d.window.close();
});

test('login pela tela: sucesso guarda só o token; senha errada mostra erro; sem senha no navegador', { skip: pular }, async () => {
  const d = await abrir('index.html');
  const doc = d.window.document;
  doc.querySelector('input[type="text"]').value = ctx.cnpjE;
  doc.querySelector('input[type="password"]').value = 'errada!!';
  doc.querySelector('form').dispatchEvent(new d.window.Event('submit', { cancelable: true, bubbles: true }));
  await esperar(() => /inválidos/.test(texto(d, '.mensagem-erro')), 4000, 'mensagem de erro de login');

  doc.querySelector('input[type="password"]').value = S;
  doc.querySelector('form').dispatchEvent(new d.window.Event('submit', { cancelable: true, bubbles: true }));
  await esperar(() => d.window.sessionStorage.getItem('gestagio_token'), 4000, 'token de sessão');
  const guardado = JSON.stringify({ ...d.window.sessionStorage }) + JSON.stringify({ ...d.window.localStorage });
  assert.ok(!guardado.includes(S), 'a senha não pode ficar no navegador');
  assert.equal(JSON.parse(d.window.sessionStorage.getItem('gestagio_usuario')).tipo, 'empresa');
  assert.equal(d.window.localStorage.getItem('app-state'), null);
  assert.equal(d.window.localStorage.getItem('usuarios'), null, 'nenhuma conta/demonstração criada no navegador');
  d.window.close();
});

test('instituição cadastra estagiário pela tela (todos os campos chegam ao banco)', { skip: pular }, async () => {
  alertas = [];
  const d = await abrir('instituicao.html', { sessao: ctx.sInst });
  await esperar(() => /Nenhum estagiário/.test(texto(d, '#inst-list')), 6000, 'lista vazia vinda do banco');
  click(d, '#inst-add');
  ctx.cpfEst = H.cpfValido();
  for (const [id, v] of [['nome-estagiario', 'Carla Souza'], ['curso-estagiario', 'Sistemas'], ['cpf-estagiario', ctx.cpfEst], ['matricula-estagiario', 'M-77'], ['email-estagiario', 'carla@uni.edu'], ['telefone-estagiario', '(71) 98888-7777'], ['nascimento-estagiario', '2002-04-15'], ['senha-estagiario', S], ['obs-estagiario', 'Turma noturna']]) set(d, id, v);
  click(d, '#modal-salvar-estagiario');
  await esperar(() => /Carla Souza/.test(texto(d, '#inst-list')), 6000, 'estagiário na lista');
  assert.ok(alertas.some((a) => /Senha para acesso/.test(a)));
  const { pool } = require('../config/database');
  const [[e]] = await pool.query('SELECT * FROM estagiario WHERE cpf = ?', [ctx.cpfEst]);
  assert.equal(e.telefone, '71988887777'); assert.equal(e.data_nascimento, '2002-04-15'); assert.equal(e.matricula, 'M-77'); assert.equal(e.email, 'carla@uni.edu'); assert.equal(e.observacoes, 'Turma noturna');
  ctx.estId = String(e.estagiario_id);
  d.window.close();
  ctx.sEst = await sessaoDe(ctx.cpfEst);
});

test('estagiário sem e-mail informado fica sem e-mail (nada inventado)', { skip: pular }, async () => {
  const cpf = H.cpfValido();
  const r = await api.post('/estagiarios', { nome: 'Sem Email', cpf, matricula: 'M-78', curso: 'Sistemas', senha: S }, ctx.sInst.token);
  assert.equal(r.status, 201); assert.equal(r.corpo.email, '');
  const { pool } = require('../config/database');
  const [[e]] = await pool.query('SELECT email FROM estagiario WHERE cpf = ?', [cpf]);
  assert.equal(e.email, null);
});

test('empresa cadastra coordenador pela tela', { skip: pular }, async () => {
  alertas = [];
  const d = await abrir('empresa.html', { sessao: ctx.sEmp });
  await esperar(() => /Nenhum coordenador/.test(texto(d, '#coord-list')), 6000, 'lista vazia');
  await esperar(() => /Carla Souza/.test(texto(d, '#company-interns')), 6000, 'estagiários disponíveis (dados públicos)');
  click(d, '#company-add');
  ctx.cpfCoord = H.cpfValido();
  for (const [id, v] of [['nome-coordenador', 'Marcos Lima'], ['email-coordenador', 'marcos@ui.com'], ['cpf-coordenador', ctx.cpfCoord], ['telefone-coordenador', '(71) 97777-6666'], ['cargo-coordenador', 'Supervisor'], ['departamento-coordenador', 'TI']]) set(d, id, v);
  click(d, '#modal-salvar-coordenador');           // sem senha: a tela gera uma senha forte
  await esperar(() => /Marcos Lima/.test(texto(d, '#coord-list')), 6000, 'coordenador na lista');
  const msg = alertas.find((a) => /Senha para acesso/.test(a));
  assert.ok(msg, 'mostra a senha gerada');
  ctx.senhaCoord = /Senha para acesso: (\S+)/.exec(msg)[1];
  assert.ok(ctx.senhaCoord.length >= 10, 'senha temporária forte (não 4 dígitos)');
  const { pool } = require('../config/database');
  const [[c]] = await pool.query('SELECT * FROM coordenador WHERE cpf = ?', [ctx.cpfCoord]);
  assert.equal(c.cargo, 'Supervisor'); assert.equal(c.departamento, 'TI'); assert.equal(c.telefone, '71977776666'); assert.equal(String(c.empresa_id), ctx.sEmp.usuario.id);
  d.window.close();
  const l = await api.post('/login', { codigo: ctx.cpfCoord, senha: ctx.senhaCoord });
  assert.equal(l.status, 200); ctx.sCoord = l.corpo;
});

test('TCE pela tela: criado com IDs reais e assinado por cada parte (e só por ela)', { skip: pular }, async () => {
  let d = await abrir('tce.html', { sessao: ctx.sEmp, query: `?novo=${ctx.estId}` });
  await esperar(() => d.window.document.getElementById('modal-novo-tce').style.display === 'flex', 6000, 'modal aberto via ?novo=');
  await esperar(() => d.window.document.getElementById('empresa-modal').value === ctx.sEmp.usuario.id, 6000, 'empresa logada pré-selecionada');
  assert.equal(d.window.document.getElementById('estagiario-modal').value, ctx.estId, 'estagiário pré-selecionado');
  assert.equal(d.window.document.getElementById('instituicao-modal').value, 'Instituição UI', 'instituição derivada do estagiário');
  for (const [id, v] of [['supervisor-modal', 'Rafael Nunes'], ['orientador-modal', 'Profa. Ana'], ['carga-modal', '30h'], ['bolsa-modal', 'R$ 1.500,00'], ['tipo-atividade-modal', 'Desenvolvimento de software'], ['fim-modal', '2031-12-31']]) set(d, id, v);
  click(d, '#modal-salvar');
  await esperar(() => /Carla Souza/.test(texto(d, '#tce-list')), 6000, 'TCE na lista');
  const { pool } = require('../config/database');
  const [[t]] = await pool.query('SELECT * FROM TCE');
  assert.equal(String(t.empresa_id), ctx.sEmp.usuario.id); assert.equal(String(t.instituicao_id), ctx.sInst.usuario.id); assert.equal(String(t.estagiario_id), ctx.estId);
  assert.equal(t.carga_horaria, 30); assert.equal(t.bolsa_estagio_valor, 1500); assert.equal(t.tipo_atividade, 'Desenvolvimento de software'); assert.equal(t.supervisor_nome, 'Rafael Nunes');
  // empresa assina por si
  await esperar(() => d.window.document.querySelector('[data-assinar="empresa"]'), 4000, 'botão assinar (empresa)');
  assert.ok(!d.window.document.querySelector('[data-assinar="instituicao"]'), 'empresa não vê botão para assinar pela instituição');
  click(d, '[data-assinar="empresa"]');
  await esperar(() => /Assinado eletronicamente/.test(texto(d, '#tce-detail')), 6000, 'assinatura da empresa');
  d.window.close();
  for (const [sess, papel] of [[ctx.sInst, 'instituicao'], [ctx.sEst, 'estagiario']]) {
    d = await abrir('tce.html', { sessao: sess });
    await esperar(() => d.window.document.querySelector(`[data-assinar="${papel}"]`), 6000, `botão assinar (${papel})`);
    click(d, `[data-assinar="${papel}"]`);
    await esperar(async () => (await api.get('/tces', sess.token)).corpo[0].assinaturas[papel].assinado, 6000, `assinatura ${papel} no banco`);
    d.window.close();
  }
  const [[fim]] = await pool.query('SELECT t.status, e.status AS est FROM TCE t JOIN estagiario e ON e.estagiario_id=t.estagiario_id');
  assert.equal(fim.status, 'assinado'); assert.equal(fim.est, 'ativo');
});

test('coordenador cria tarefa e avaliação pela tela', { skip: pular }, async () => {
  const d = await abrir('coordenador.html', { sessao: ctx.sCoord });
  await esperar(() => d.window.document.getElementById('coord-add-task'), 6000, 'tela do coordenador');
  await esperar(() => d.window.document.getElementById('gestagio-db-status')?.dataset.online === 'true', 6000, 'dados carregados do banco');
  click(d, '#coord-add-task');
  await esperar(() => d.window.document.getElementById('estagiario-tarefa').options.length > 1, 6000, 'estagiários com TCE na lista');
  set(d, 'titulo-tarefa', 'Implementar login'); set(d, 'descricao-tarefa', 'Tela + API');
  set(d, 'estagiario-tarefa', ctx.estId); set(d, 'prazo-tarefa', '2031-01-20'); set(d, 'prioridade-tarefa', 'alta');
  click(d, '#modal-salvar-tarefa');
  await esperar(async () => (await api.get('/tarefas', ctx.sCoord.token)).corpo.length === 1, 6000, 'tarefa gravada');
  const t = (await api.get('/tarefas', ctx.sCoord.token)).corpo[0];
  assert.equal(t.titulo, 'Implementar login'); assert.equal(t.prioridade, 'alta'); assert.equal(t.idEstagiario, ctx.estId); assert.equal(t.prazo, '2031-01-20');
  ctx.tarefaId = t.id;

  click(d, '#coord-add-avaliacao');
  await esperar(() => d.window.document.getElementById('estagiario-avaliacao').options.length > 1, 4000, 'select de avaliação');
  set(d, 'estagiario-avaliacao', ctx.estId); set(d, 'periodo-avaliacao', '2031-1');
  set(d, 'pontualidade-avaliacao', '4'); set(d, 'postura-avaliacao', '5'); set(d, 'desempenho-avaliacao', '3'); set(d, 'observacao-avaliacao', 'Evoluindo bem');
  click(d, '#modal-salvar-avaliacao');
  await esperar(async () => (await api.get('/avaliacoes', ctx.sCoord.token)).corpo.length === 1, 6000, 'avaliação gravada');
  const a = (await api.get('/avaliacoes', ctx.sCoord.token)).corpo[0];
  assert.equal(a.pontualidade, 4); assert.equal(a.postura, 5); assert.equal(a.desempenho, 3); assert.equal(a.observacao, 'Evoluindo bem'); assert.equal(a.periodo, '2031-1');
  d.window.close();
});

test('estagiário: ponto (entrada e saída no mesmo registro), relatório e conclusão de tarefa', { skip: pular }, async () => {
  const d = await abrir('estagiario.html', { sessao: ctx.sEst });
  await esperar(() => /Implementar login/.test(texto(d, '#intern-tasks')), 6000, 'tarefa do estagiário');
  assert.ok(!/Hack|Outra/.test(texto(d, '#intern-tasks')));
  await esperar(() => d.window.document.getElementById('btn-bater-entrada'), 4000, 'botão de entrada');
  click(d, '#btn-bater-entrada');
  await esperar(() => d.window.document.getElementById('btn-bater-saida'), 6000, 'botão de saída após entrada');
  assert.equal((await api.get('/pontos', ctx.sEst.token)).corpo.length, 1);
  click(d, '#btn-bater-saida');
  await esperar(async () => (await api.get('/pontos', ctx.sEst.token)).corpo[0].saida !== '', 6000, 'saída gravada');
  assert.equal((await api.get('/pontos', ctx.sEst.token)).corpo.length, 1, 'continua 1 registro (sem duplicar)');

  set(d, 'report-text', 'Finalizei o módulo de login.');
  click(d, '#send-report');
  await esperar(async () => (await api.get('/relatorios', ctx.sEst.token)).corpo.length === 1, 6000, 'relatório gravado');
  assert.equal((await api.get('/relatorios', ctx.sEst.token)).corpo[0].texto, 'Finalizei o módulo de login.');
  assert.equal((await api.get('/relatorios', ctx.sCoord.token)).corpo.length, 1, 'coordenador vê o relatório');

  click(d, '[data-acao="toggle-status"]');
  await esperar(async () => (await api.get('/tarefas', ctx.sEst.token)).corpo[0].status === 'finalizado', 6000, 'tarefa concluída no banco');
  d.window.close();
});

test('API indisponível: a tela avisa o erro e NÃO mostra lista vazia como se fosse resultado', { skip: pular }, async () => {
  const d = await abrir('instituicao.html', { sessao: ctx.sInst, apiUrl: 'http://127.0.0.1:1/api' });
  await esperar(() => /Não foi possível carregar/.test(texto(d, '#inst-list')), 6000, 'aviso de falha');
  assert.ok(!/Nenhum estagiário cadastrado/.test(texto(d, '#inst-list')));
  d.window.close();

  alertas = [];
  const e = await abrir('instituicao.html', { sessao: ctx.sInst, apiUrl: 'http://127.0.0.1:1/api' });
  await esperar(() => e.window.document.getElementById('inst-add'), 4000, 'tela');
  click(e, '#inst-add');
  for (const [id, v] of [['nome-estagiario', 'Offline'], ['curso-estagiario', 'X'], ['cpf-estagiario', H.cpfValido()], ['matricula-estagiario', 'M-1'], ['senha-estagiario', S]]) set(e, id, v);
  click(e, '#modal-salvar-estagiario');
  await esperar(() => alertas.some((a) => /Não foi possível cadastrar/.test(a) && /conectar/.test(a)), 6000, 'erro explícito ao cadastrar offline');
  assert.ok(!/Offline/.test(texto(e, '#inst-list')), 'nada aparece na lista sem confirmação do banco');
  e.window.close();
});

test('migração controlada: analisa sem gravar, migra sem duplicar, ignora demonstração', { skip: pular }, async () => {
  const cpf = H.cpfValido();
  const estado = {
    estagiarios: [{ id: 'i1', nome: 'Demo', cpf: '111.222.333-44' }, { id: 'i999', nome: 'Antigo Aluno', cpf, matricula: 'OLD-1', curso: 'Sistemas', email: 'old@uni.edu', status: 'ativo' }, { id: 'i998', nome: 'Sem Senha', cpf: H.cpfValido(), matricula: 'OLD-2', curso: 'Sistemas' }, { id: 'i997', nome: 'CPF Ruim', cpf: '123', matricula: 'OLD-3', curso: 'Sistemas' }],
    mensagens: [{ remetenteTipo: 'instituicao', destinatarioId: 'i999', texto: 'Mensagem antiga' }]
  };
  const usuarios = [{ codigo: cpf, senha: 'antiga123', tipo: 'estagiario' }];
  const corpo = { estado, usuarios };
  const seco = await api.post('/migracao/local', { ...corpo, confirmar: false }, ctx.sInst.token);
  assert.equal(seco.status, 200); assert.equal(seco.corpo.simulacao, true);
  const { pool } = require('../config/database');
  assert.equal((await pool.query('SELECT 1 FROM estagiario WHERE cpf=?', [cpf]))[0].length, 0, 'análise não gravou nada');
  const res = seco.corpo.itens.reduce((m, i) => ({ ...m, [i.registro]: i.resultado }), {});
  assert.equal(res['Demo'], 'ignorado_demo'); assert.equal(res['Antigo Aluno'], 'migrado'); assert.equal(res['Sem Senha'], 'nao_migrado'); assert.equal(res['CPF Ruim'], 'nao_migrado');

  const real = await api.post('/migracao/local', { ...corpo, confirmar: true }, ctx.sInst.token);
  assert.equal(real.corpo.resumo.migrado, 2, 'aluno + mensagem');
  assert.equal((await api.post('/login', { codigo: cpf, senha: 'antiga123' })).status, 200, 'conta recriada com a senha antiga (agora em bcrypt)');
  const de_novo = await api.post('/migracao/local', { ...corpo, confirmar: true }, ctx.sInst.token);
  assert.equal(de_novo.corpo.resumo.migrado, 0, 'segunda execução não duplica');
  assert.equal(de_novo.corpo.resumo.ja_existe, 2);
  assert.equal((await pool.query('SELECT 1 FROM estagiario WHERE cpf=?', [cpf]))[0].length, 1);
  assert.equal((await api.post('/migracao/local', { ...corpo, confirmar: true })).status, 401);
});
