const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let srv; let api;
const S = 'senha123';
const ctx = {};
const login = async (codigo, senha = S) => (await api.post('/login', { codigo, senha })).corpo;

test.before(async () => { await H.recriarBanco(); srv = await H.subirServidor(); api = H.cliente(srv.base); });
test.after(async () => { await srv.parar(); await require('../config/database').fechar(); });

test('1. health: API, conexão e esquema', async () => {
  const r = await api.get('/health');
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'ok');
  assert.equal(r.corpo.banco.conectado, true);
  assert.equal(r.corpo.banco.esquema, 'ok');
  assert.ok(!JSON.stringify(r.corpo).toLowerCase().includes('password'));
});

test('2. rotas protegidas exigem autenticação (401) e rota inexistente dá 404', async () => {
  for (const rota of ['/estagiarios', '/tarefas', '/tces', '/relatorios', '/pontos', '/mensagens', '/me']) {
    assert.equal((await api.get(rota)).status, 401, rota);
  }
  assert.equal((await api.get('/estagiarios', 'token-falso')).status, 401);
  assert.equal((await api.get('/nao-existe')).status, 404);
});

test('3. cadastro de empresa e instituição: validações e duplicidade', async () => {
  const cnpjE = H.cnpjValido(); const cnpjI = H.cnpjValido();
  const base = { nome: 'TechNova', cnpj: cnpjE, email: 'rh@technova.com', senha: S, telefone: '71999998888', area_atuacao: 'TI', endereco: H.enderecoValido() };
  assert.equal((await api.post('/empresas', { ...base, cnpj: '12345678000190' })).status, 400, 'CNPJ inválido');
  assert.equal((await api.post('/empresas', { ...base, senha: '123' })).status, 400, 'senha curta');
  assert.equal((await api.post('/empresas', { ...base, endereco: { ...H.enderecoValido(), estado: 'Bahia' } })).status, 400, 'UF inválida');
  assert.equal((await api.post('/empresas', { ...base, endereco: { ...H.enderecoValido(), cep: '123' } })).status, 400, 'CEP inválido');
  assert.equal((await api.post('/empresas', { ...base, email: 'x' })).status, 400, 'e-mail inválido');
  const ok = await api.post('/empresas', base);
  assert.equal(ok.status, 201); ctx.empresa = { id: ok.corpo.id, cnpj: cnpjE };
  assert.equal((await api.post('/empresas', { ...base, email: 'outro@x.com' })).status, 409, 'CNPJ duplicado');
  assert.equal((await api.post('/empresas', { ...base, cnpj: H.cnpjValido() })).status, 409, 'e-mail duplicado');

  const i = await api.post('/instituicoes', { nome: 'IFBA', cnpj: cnpjI, email: 'ifba@ifba.edu', senha: S, endereco: H.enderecoValido() });
  assert.equal(i.status, 201); ctx.inst = { id: i.corpo.id, cnpj: cnpjI };
  assert.equal((await api.post('/instituicoes', { nome: 'IFBA', cnpj: cnpjE, email: 'z@z.com', senha: S, endereco: H.enderecoValido() })).status, 409, 'CNPJ já usado por empresa');
});

test('4. login: sucesso, senha errada, sem hash vazando', async () => {
  const e = await api.post('/login', { codigo: ctx.empresa.cnpj, senha: S });
  assert.equal(e.status, 200); assert.equal(e.corpo.usuario.tipo, 'empresa'); assert.ok(e.corpo.token);
  assert.ok(!JSON.stringify(e.corpo).includes('senha_hash'));
  ctx.tEmpresa = e.corpo.token;
  ctx.tInst = (await login(ctx.inst.cnpj)).token;
  assert.equal((await api.post('/login', { codigo: ctx.empresa.cnpj, senha: 'errada' })).status, 401);
  assert.equal((await api.post('/login', { codigo: '00000000000', senha: S })).status, 401);
  assert.equal((await api.post('/login', { codigo: '', senha: '' })).status, 400);
  const me = await api.get('/me', ctx.tEmpresa);
  assert.equal(me.corpo.tipo, 'empresa');
});

test('5. instituição cadastra estagiários (curso dentro da própria instituição)', async () => {
  const mk = (extra = {}) => ({ nome: 'Bruno Costa', cpf: H.cpfValido(), matricula: 'M1', curso: 'Engenharia', senha: S, email: 'bruno@uni.edu', telefone: '71988887777', dataNascimento: '2003-05-10', inicio: H.hoje(), ...extra });
  const a = mk(); const r = await api.post('/estagiarios', a, ctx.tInst);
  assert.equal(r.status, 201); assert.equal(r.corpo.curso, 'Engenharia'); assert.equal(r.corpo.dataNascimento, '2003-05-10'); assert.equal(r.corpo.telefone, '71988887777');
  ctx.est1 = { id: r.corpo.id, cpf: a.cpf };
  assert.equal((await api.post('/estagiarios', mk({ cpf: a.cpf, matricula: 'M9' }), ctx.tInst)).status, 409, 'CPF duplicado');
  assert.equal((await api.post('/estagiarios', mk({ cpf: H.cpfValido(), email: 'o@o.com' }), ctx.tInst)).status, 409, 'matrícula repetida na instituição');
  assert.equal((await api.post('/estagiarios', mk({ cpf: '11111111111' }), ctx.tInst)).status, 400, 'CPF inválido');
  assert.equal((await api.post('/estagiarios', mk({ cpf: H.cpfValido(), matricula: 'M3', senha: '' }), ctx.tInst)).status, 400, 'sem senha');
  assert.equal((await api.post('/estagiarios', mk({ cpf: H.cpfValido(), matricula: 'M3', curso: '' }), ctx.tInst)).status, 400, 'sem curso');
  const b = mk({ nome: 'Ana Silva', cpf: H.cpfValido(), matricula: 'M2', email: 'ana@uni.edu', curso: 'Engenharia' });
  const r2 = await api.post('/estagiarios', b, ctx.tInst);
  assert.equal(r2.status, 201); ctx.est2 = { id: r2.corpo.id, cpf: b.cpf };
  const cursos = await api.get('/cursos', ctx.tInst);
  assert.equal(cursos.corpo.filter((c) => c.nome === 'Engenharia').length, 1, 'curso reutilizado, não duplicado');
  const lista = await api.get('/estagiarios', ctx.tInst);
  assert.equal(lista.corpo.length, 2);
  const u = await api.put(`/estagiarios/${ctx.est2.id}`, { status: 'ativo', observacoes: 'ok' }, ctx.tInst);
  assert.equal(u.corpo.status, 'ativo');
  assert.equal((await api.put(`/estagiarios/${ctx.est2.id}`, { status: 'xyz' }, ctx.tInst)).status, 400);
  await api.put(`/estagiarios/${ctx.est2.id}`, { status: 'pendente' }, ctx.tInst);
});

test('6. empresa cadastra coordenador; perfis sem permissão recebem 403', async () => {
  const cpf = H.cpfValido();
  const r = await api.post('/coordenadores', { nome: 'Lucas Pereira', email: 'lucas@technova.com', cpf, senha: S, cargo: 'Supervisor', departamento: 'RH', telefone: '71977776666' }, ctx.tEmpresa);
  assert.equal(r.status, 201); assert.equal(r.corpo.cargo, 'Supervisor'); assert.equal(r.corpo.departamento, 'RH');
  ctx.coord = { id: r.corpo.id, cpf };
  ctx.tCoord = (await login(cpf)).token;
  ctx.tEst1 = (await login(ctx.est1.cpf)).token;
  ctx.tEst2 = (await login(ctx.est2.cpf)).token;
  assert.equal((await api.post('/coordenadores', { nome: 'X', email: 'x@x.com', cpf: H.cpfValido(), senha: S }, ctx.tCoord)).status, 403);
  assert.equal((await api.post('/coordenadores', { nome: 'X', email: 'x@x.com', cpf: H.cpfValido(), senha: S }, ctx.tInst)).status, 403);
  assert.equal((await api.post('/estagiarios', { nome: 'X' }, ctx.tEst1)).status, 403);
  assert.equal((await api.post('/tarefas', { titulo: 'x' }, ctx.tEmpresa)).status, 403);
  assert.equal((await api.post('/cursos', { nome: 'x' }, ctx.tEmpresa)).status, 403);
  assert.equal((await api.post('/coordenadores', { nome: 'Dup', email: 'dup@x.com', cpf, senha: S }, ctx.tEmpresa)).status, 409);
  const lista = await api.get('/coordenadores', ctx.tEmpresa);
  assert.equal(lista.corpo.length, 1);
});

test('7. empresa vê estagiários só com dados públicos; instituição vê completos', async () => {
  const emp = await api.get('/estagiarios', ctx.tEmpresa);
  assert.equal(emp.corpo.length, 2);
  for (const e of emp.corpo) { assert.equal(e.cpf, undefined); assert.equal(e.email, undefined); assert.equal(e.telefone, undefined); }
  const inst = await api.get('/estagiarios', ctx.tInst);
  assert.ok(inst.corpo[0].cpf);
  const proprio = await api.get('/estagiarios', ctx.tEst1);
  assert.equal(proprio.corpo.length, 1); assert.equal(proprio.corpo[0].id, ctx.est1.id);
  assert.equal((await api.get(`/estagiarios/${ctx.est2.id}`, ctx.tEst1)).status, 404, 'estagiário não vê outro estagiário');
  assert.equal((await api.get('/estagiarios', ctx.tCoord)).corpo.length, 0, 'coordenador só vê quem tem TCE com a empresa');
});

test('8. coordenador não atribui tarefa a estagiário sem TCE com a empresa', async () => {
  const r = await api.post('/tarefas', { titulo: 'T', idEstagiario: ctx.est1.id, prazo: '2030-01-01' }, ctx.tCoord);
  assert.equal(r.status, 403);
});

test('9. TCE: criação com IDs reais, permissões e assinatura tripartite', async () => {
  const corpo = { idEstagiario: ctx.est1.id, supervisorEmpresa: 'Rafael Nunes', orientadorInstituicao: 'Profa. Beatriz', cargaHoraria: '30h', bolsa: 'R$ 1.200,50', tipoAtividade: 'Desenvolvimento web', dataInicio: '2030-01-10', dataFim: '2030-07-10' };
  assert.equal((await api.post('/tces', { ...corpo, cargaHoraria: '' }, ctx.tEmpresa)).status, 400, 'carga obrigatória');
  assert.equal((await api.post('/tces', { ...corpo, dataFim: '2029-01-01' }, ctx.tEmpresa)).status, 400, 'fim antes do início');
  assert.equal((await api.post('/tces', corpo, ctx.tCoord)).status, 403);
  assert.equal((await api.post('/tces', corpo, ctx.tEst1)).status, 403);
  assert.equal((await api.post('/tces', { ...corpo, idEstagiario: 99999 }, ctx.tEmpresa)).status, 404);
  const r = await api.post('/tces', corpo, ctx.tEmpresa);
  assert.equal(r.status, 201);
  assert.equal(r.corpo.empresaId, ctx.empresa.id); assert.equal(r.corpo.instituicaoId, ctx.inst.id);
  assert.equal(r.corpo.bolsa, 'R$ 1.200,50'); assert.equal(r.corpo.cargaHoraria, '30h semanais'); assert.equal(r.corpo.tipoAtividade, 'Desenvolvimento web');
  assert.equal(r.corpo.status, 'pendente');
  assert.equal((await api.post('/tces', corpo, ctx.tEmpresa)).status, 409, 'TCE duplicado');
  ctx.tce = r.corpo.id;

  // outra empresa e instituição não enxergam nem assinam
  const cnpj2 = H.cnpjValido();
  await api.post('/empresas', { nome: 'Outra', cnpj: cnpj2, email: 'o@o.com', senha: S, endereco: H.enderecoValido() });
  ctx.tOutra = (await login(cnpj2)).token;
  assert.equal((await api.get('/tces', ctx.tOutra)).corpo.length, 0);
  assert.equal((await api.put(`/tces/${ctx.tce}/assinaturas/empresa`, { nome: 'Invasor' }, ctx.tOutra)).status, 404);

  // cada um só assina por si
  assert.equal((await api.put(`/tces/${ctx.tce}/assinaturas/instituicao`, { nome: 'Fraude' }, ctx.tEmpresa)).status, 403);
  assert.equal((await api.put(`/tces/${ctx.tce}/assinaturas/empresa`, { nome: 'X' }, ctx.tCoord)).status, 403);
  assert.equal((await api.put(`/tces/${ctx.tce}/assinaturas/empresa`, { nome: '' }, ctx.tEmpresa)).status, 400);
  let t = await api.put(`/tces/${ctx.tce}/assinaturas/empresa`, { nome: 'Diretor TechNova' }, ctx.tEmpresa);
  assert.equal(t.status, 200); assert.equal(t.corpo.status, 'aguardando'); assert.equal(t.corpo.assinaturas.empresa.assinado, true);
  assert.equal((await api.put(`/tces/${ctx.tce}/assinaturas/empresa`, { nome: 'Outra vez' }, ctx.tEmpresa)).status, 409);
  assert.equal((await api.put(`/tces/${ctx.tce}`, corpo, ctx.tEmpresa)).status, 409, 'TCE assinado parcialmente não pode ser editado');
  await api.put(`/tces/${ctx.tce}/assinaturas/instituicao`, { nome: 'Orientadora' }, ctx.tInst);
  assert.equal((await api.get(`/estagiarios/${ctx.est1.id}`, ctx.tInst)).corpo.status, 'pendente');
  t = await api.put(`/tces/${ctx.tce}/assinaturas/estagiario`, { nome: 'Bruno Costa' }, ctx.tEst1);
  assert.equal(t.corpo.status, 'assinado');
  assert.equal((await api.get(`/estagiarios/${ctx.est1.id}`, ctx.tInst)).corpo.status, 'ativo', 'estagiário ativado');
  assert.equal((await api.get('/tces', ctx.tCoord)).corpo.length, 1, 'coordenador vê TCE da sua empresa');
  assert.equal((await api.get('/tces', ctx.tEst2)).corpo.length, 0);
});

test('10. tarefas: coordenador cria com anexo; estagiário conclui e entrega; isolamento', async () => {
  const anexo = { nome: 'briefing.pdf', tipo: 'application/pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nconteudo-pdf').toString('base64') };
  assert.equal((await api.post('/tarefas', { titulo: '', idEstagiario: ctx.est1.id, prazo: '2030-02-01' }, ctx.tCoord)).status, 400);
  assert.equal((await api.post('/tarefas', { titulo: 'T', idEstagiario: ctx.est1.id, prazo: '2030-02-31' }, ctx.tCoord)).status, 400, 'data impossível');
  assert.equal((await api.post('/tarefas', { titulo: 'T', idEstagiario: ctx.est1.id, prazo: '2030-02-01', arquivo: { ...anexo, nome: 'virus.exe' } }, ctx.tCoord)).status, 400, 'extensão bloqueada');
  const r = await api.post('/tarefas', { titulo: 'Módulo X', descricao: 'Detalhes', idEstagiario: ctx.est1.id, prazo: '2030-02-01', prioridade: 'alta', arquivo: anexo }, ctx.tCoord);
  assert.equal(r.status, 201); assert.equal(r.corpo.prioridade, 'alta'); assert.equal(r.corpo.arquivo.nome, 'briefing.pdf');
  assert.equal(r.corpo.arquivo.nome, 'briefing.pdf');
  assert.equal(r.corpo.arquivo.dataUrl, undefined, 'a listagem não expõe o conteúdo base64');
  ctx.tarefa = r.corpo.id;

  assert.equal((await api.get('/tarefas', ctx.tEst1)).corpo.length, 1);
  assert.equal((await api.get('/tarefas', ctx.tEst2)).corpo.length, 0, 'outro estagiário não vê');
  assert.equal((await api.get('/tarefas', ctx.tOutra)).corpo.length, 0, 'outra empresa não vê');
  assert.equal((await api.put(`/tarefas/${ctx.tarefa}`, { status: 'finalizado' }, ctx.tEst2)).status, 404);
  assert.equal((await api.put(`/tarefas/${ctx.tarefa}`, { titulo: 'Hack' }, ctx.tEst1)).status, 403, 'estagiário não edita o título');
  assert.equal((await api.del(`/tarefas/${ctx.tarefa}`, ctx.tEst1)).status, 403);

  const c = await api.put(`/tarefas/${ctx.tarefa}`, { status: 'finalizado' }, ctx.tEst1);
  assert.equal(c.corpo.status, 'finalizado'); assert.equal(c.corpo.progresso, 100);
  const e = await api.post(`/tarefas/${ctx.tarefa}/entregas`, { arquivo: { nome: 'resp.txt', tipo: 'text/plain', dataUrl: 'data:text/plain;base64,' + Buffer.from('ola').toString('base64') } }, ctx.tEst1);
  assert.equal(e.status, 201); assert.equal(e.corpo.entregaArquivos.length, 1); assert.ok(e.corpo.respostaEm);
  assert.equal((await api.post(`/tarefas/${ctx.tarefa}/entregas`, { arquivo: { nome: 'a.txt', dataUrl: 'data:text/plain;base64,' + Buffer.from('x').toString('base64') } }, ctx.tCoord)).status, 403);
  const vistoCoord = await api.get(`/tarefas/${ctx.tarefa}`, ctx.tCoord);
  assert.equal(vistoCoord.corpo.entregaArquivos[0].nome, 'resp.txt');
  const rem = await api.del(`/tarefas/${ctx.tarefa}/entregas/${e.corpo.entregaArquivos[0].id}`, ctx.tEst1);
  assert.equal(rem.corpo.entregaArquivos.length, 0);
  const edit = await api.put(`/tarefas/${ctx.tarefa}`, { titulo: 'Módulo X v2', arquivo: null }, ctx.tCoord);
  assert.equal(edit.corpo.titulo, 'Módulo X v2'); assert.equal(edit.corpo.arquivo, null);
  // tarefa com arquivo de ~7 MB (limite do frontend é 8 MB)
  const grande = Buffer.alloc(7 * 1024 * 1024, 7);
  grande[0] = 0x50;
  grande[1] = 0x4B;
  const g = await api.post('/tarefas', { titulo: 'Grande', idEstagiario: ctx.est1.id, prazo: '2030-03-01', arquivo: { nome: 'grande.zip', tipo: 'application/zip', dataUrl: 'data:application/zip;base64,' + grande.toString('base64') } }, ctx.tCoord);
  assert.equal(g.status, 201, 'arquivo grande aceito'); assert.equal(g.corpo.arquivo.tamanho, grande.length);
  assert.equal((await api.del(`/tarefas/${g.corpo.id}`, ctx.tCoord)).status, 200);
});

test('11. relatórios e ponto', async () => {
  assert.equal((await api.post('/relatorios', { texto: '' }, ctx.tEst1)).status, 400);
  assert.equal((await api.post('/relatorios', { texto: 'x' }, ctx.tCoord)).status, 403);
  const r = await api.post('/relatorios', { texto: 'Concluí a API.' }, ctx.tEst1);
  assert.equal(r.status, 201); assert.equal(r.corpo.texto, 'Concluí a API.'); assert.equal(r.corpo.idEstagiario, ctx.est1.id);
  assert.equal((await api.get('/relatorios', ctx.tCoord)).corpo.length, 1, 'coordenador vê relatório do estagiário da empresa');
  assert.equal((await api.get('/relatorios', ctx.tEst2)).corpo.length, 0);
  assert.equal((await api.get('/relatorios', ctx.tOutra)).corpo.length, 0);

  // O horário é do servidor: dia/hora enviados pelo cliente são ignorados.
  const p = await api.post('/pontos', { data: '2000-01-01', entrada: '03:00' }, ctx.tEst1);
  assert.equal(p.status, 201); assert.notEqual(p.corpo.entrada, '03:00', 'hora do cliente ignorada'); assert.equal(p.corpo.data, H.hoje()); assert.equal(p.corpo.saida, '');
  assert.equal((await api.post('/pontos', { entrada: '09:00' }, ctx.tEst1)).status, 409, 'um ponto por dia');
  assert.equal((await api.put(`/pontos/${p.corpo.id}`, { saida: '13:02' }, ctx.tEst2)).status, 404, 'ponto de outro');
  const s = await api.put(`/pontos/${p.corpo.id}`, { saida: '03:00' }, ctx.tEst1);
  assert.equal(s.status, 200); assert.notEqual(s.corpo.saida, '03:00', 'saída vem do servidor');
  assert.equal((await api.put(`/pontos/${p.corpo.id}`, {}, ctx.tEst1)).status, 409);
  assert.equal((await api.get('/pontos', ctx.tEst1)).corpo.length, 1, 'sem duplicar linhas');
});

test('12. avaliações, autoavaliações e mensagens', async () => {
  assert.equal((await api.post('/avaliacoes', { idEstagiario: ctx.est1.id, periodo: '2030-1', pontualidade: 6, postura: 4, desempenho: 4 }, ctx.tCoord)).status, 400);
  assert.equal((await api.post('/avaliacoes', { idEstagiario: ctx.est2.id, periodo: '2030-1', pontualidade: 5, postura: 4, desempenho: 4 }, ctx.tCoord)).status, 403, 'sem TCE com a empresa');
  assert.equal((await api.post('/avaliacoes', { idEstagiario: ctx.est1.id, periodo: '2030-1', pontualidade: 5, postura: 4, desempenho: 4 }, ctx.tEst1)).status, 403);
  const a = await api.post('/avaliacoes', { idEstagiario: ctx.est1.id, periodo: '2030-1', pontualidade: 5, postura: 4, desempenho: 3, observacao: 'Proativo' }, ctx.tCoord);
  assert.equal(a.status, 201); assert.equal(a.corpo.tceId, ctx.tce); assert.equal(a.corpo.observacao, 'Proativo');
  assert.equal((await api.get('/avaliacoes', ctx.tEst1)).corpo.length, 1);
  assert.equal((await api.get('/avaliacoes', ctx.tEst2)).corpo.length, 0);

  const body = { satisfacao: 4, clareza: 5, notaEmpresa: 3, notaCoordenador: 4, comentario: 'Bom' };
  assert.equal((await api.post('/autoavaliacoes', { ...body, clareza: 0 }, ctx.tEst1)).status, 400);
  assert.equal((await api.post('/autoavaliacoes', body, ctx.tCoord)).status, 403);
  const aa = await api.post('/autoavaliacoes', body, ctx.tEst1);
  assert.equal(aa.status, 201); assert.equal(aa.corpo.notaEmpresa, 3);
  assert.equal((await api.get('/autoavaliacoes', ctx.tCoord)).corpo.length, 0, 'coordenador não vê autoavaliação');
  assert.equal((await api.get('/autoavaliacoes', ctx.tInst)).corpo.length, 1);

  assert.equal((await api.post('/mensagens', { destinatarioId: ctx.est1.id, texto: '' }, ctx.tInst)).status, 400);
  assert.equal((await api.post('/mensagens', { destinatarioId: ctx.est1.id, texto: 'Oi' }, ctx.tEmpresa)).status, 403);
  const m = await api.post('/mensagens', { destinatarioId: ctx.est1.id, texto: 'Bem-vindo!' }, ctx.tInst);
  assert.equal(m.status, 201);
  assert.equal((await api.get('/mensagens', ctx.tInst)).corpo.length, 1);
  assert.equal((await api.get('/mensagens', ctx.tEst1)).corpo[0].texto, 'Bem-vindo!');
  assert.equal((await api.get('/mensagens', ctx.tEst2)).corpo.length, 0);
});

test('13. integridade referencial no banco', async () => {
  const { pool } = require('../config/database');
  const q = async (s) => (await pool.query(s))[0][0].n;
  assert.equal(await q('SELECT COUNT(*) n FROM tarefa t LEFT JOIN estagiario e ON e.estagiario_id=t.estagiario_id WHERE e.estagiario_id IS NULL'), 0);
  assert.equal(await q('SELECT COUNT(*) n FROM TCE t JOIN estagiario e ON e.estagiario_id=t.estagiario_id WHERE e.instituicao_id<>t.instituicao_id'), 0, 'TCE sempre na instituição do estagiário');
  assert.equal(await q('SELECT COUNT(*) n FROM usuarios WHERE (empresa_id IS NOT NULL)+(instituicao_id IS NOT NULL)+(coordenador_id IS NOT NULL)+(estagiario_id IS NOT NULL) <> 1'), 0, 'cada conta liga a exatamente uma entidade');
  assert.equal(await q("SELECT COUNT(*) n FROM usuarios WHERE senha_hash NOT LIKE '$2%'"), 0, 'todas as senhas em bcrypt');
  assert.equal(await q('SELECT COUNT(*) n FROM avaliacao a JOIN TCE t ON t.tce_id=a.tce_id WHERE t.estagiario_id<>a.estagiario_id'), 0);
  const [fk] = await pool.query("SELECT COUNT(*) n FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_TYPE='FOREIGN KEY'");
  assert.ok(fk[0].n >= 25);
  // excluir estagiário com vínculos é bloqueado (nada some em cascata)
  assert.equal((await api.del(`/estagiarios/${ctx.est1.id}`, ctx.tInst)).status, 409);
});

test('14. troca de senha e remoção de coordenador', async () => {
  assert.equal((await api.post('/senha/alterar', { codigo: ctx.coord.cpf, senhaAtual: 'errada', novaSenha: 'novaSenha1' })).status, 401);
  assert.equal((await api.post('/senha/alterar', { codigo: ctx.coord.cpf, senhaAtual: S, novaSenha: '12' })).status, 400);
  assert.equal((await api.post('/senha/alterar', { codigo: ctx.coord.cpf, senhaAtual: S, novaSenha: 'novaSenha1' })).status, 200);
  assert.equal((await api.post('/login', { codigo: ctx.coord.cpf, senha: S })).status, 401);
  assert.equal((await api.post('/login', { codigo: ctx.coord.cpf, senha: 'novaSenha1' })).status, 200);
  assert.equal((await api.del(`/coordenadores/${ctx.coord.id}`, ctx.tOutra)).status, 404, 'outra empresa não remove');
  assert.equal((await api.del(`/coordenadores/${ctx.coord.id}`, ctx.tEmpresa)).status, 200);
  assert.equal((await api.post('/login', { codigo: ctx.coord.cpf, senha: 'novaSenha1' })).status, 401, 'conta removida junto');
  assert.equal((await api.get('/tarefas', ctx.tCoord)).status, 401, 'token do usuário removido deixa de valer');
  assert.equal((await api.get('/avaliacoes', ctx.tEst1)).corpo.length, 1, 'avaliação preservada (coordenador_id = NULL)');
});

test('15. persistência após reiniciar o backend', async () => {
  await srv.parar();
  await require('../config/database').fechar();            // derruba o pool
  srv = await H.subirServidor(); api = H.cliente(srv.base); // novo servidor, novo pool
  const l = await api.post('/login', { codigo: ctx.est1.cpf, senha: S });
  assert.equal(l.status, 200);
  assert.equal((await api.get('/tarefas', l.corpo.token)).corpo.length, 1);
  assert.equal((await api.get('/relatorios', l.corpo.token)).corpo.length, 1);
  assert.equal((await api.get('/tces', l.corpo.token)).corpo[0].status, 'assinado');
});

test('16. erros: JSON inválido (400) e corpo grande demais (413)', async () => {
  const r = await fetch(srv.base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{quebrado' });
  assert.equal(r.status, 400);
  const g = await fetch(srv.base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: 'x'.repeat(2 * 1024 * 1024), senha: 'a' }) });
  assert.equal(g.status, 413);
});
