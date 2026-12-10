# Gestágio 2.7 — Relatório da integração definitiva com MySQL

## 1. Problemas encontrados (auditoria)

**Dados e persistência**
1. O LocalStorage era um banco paralelo (`app-state`, `usuarios`, `usuarioLogado`); a API era "opcional" e toda falha era engolida (`catch` que só dava `console.warn`) e depois salva localmente, dando mensagem de sucesso sem nada no MySQL.
2. `ESTADO_INICIAL` + `inicializarUsuariosPadrao()` criavam estagiários, coordenadores, tarefas, TCE etc. fictícios e contas "senha 123" a cada abertura; `MODO_DEMONSTRACAO` aceitava CPF/CNPJ com 5 dígitos.
3. `Sync.pullAll` tratava erro de rede como "nada a atualizar" e mesclava local + remoto por id.

**API / banco**
4. **`avaliacao` quebrada:** o SQL base cria `avaliacao(tce_id NOT NULL, nota, avaliacao)`; a API gravava `periodo, pontualidade, postura, desempenho` e não enviava `tce_id` → HTTP 500 em toda avaliação (que ficava só no navegador).
5. Relatório: o texto (`texto`) não tinha coluna (`conteudo` ficava NULL); só existia dentro do JSON `dados`.
6. Ponto: a saída era gravada com **novo POST** (linha duplicada) e a data usava `toISOString()` (UTC → vira o dia às 21h no Brasil).
7. Limite de JSON de 10 MB barrava arquivos de 8 MB (base64 ≈ 10,7 MB).
8. TCE: empresa e instituição eram criadas/encontradas **pelo nome digitado**; curso criado automaticamente; CEP preenchido com zeros (`padEnd`); UF cortada em 2 letras (`"Bahia"`→`"Ba"`); telefone truncado; e-mail de estagiário inventado (`nome@uni.edu`); defaults inventados (bolsa R$ 800, "Faculdade de Tecnologia", "Engenharia", 30h). `tipo_atividade` nunca era enviado.
9. `parseMoney`: `"800.50"` virava 80.050.
10. Duas configurações de conexão independentes (`server.js` e `config/database.js`); `.env` sem `.gitignore`; `CREATE/ALTER TABLE` automáticos no start; `/api/health` sem checar esquema.
11. `backend/sync.js` era cópia idêntica do `js/sync.js` (código de navegador dentro do backend) — removido.

**Segurança**
12. Nenhuma rota exigia autenticação nem checava perfil: qualquer pessoa lia/alterava tudo. O seletor de papel do TCE permitia "assinar como" qualquer parte.
13. `obterEstagiarioAtual()` caía em `lista[0]`: um estagiário sem correspondência via os dados de outro.
14. Senhas em texto puro no navegador; senha temporária de 4 dígitos; XSS em várias listas (nomes sem escape).
15. "Esqueci a senha" e "Vincular", "Contato" eram **simulados** (mensagem de sucesso sem efeito).

## 2. Arquivos modificados / criados

**Backend:** `server.js` (reescrito: valida config → conecta → verifica esquema → só então "operacional"), `app.js`, `routes.js`, `routes/{auth,cadastros,tce,modulos,migracao,health}.js`, `config/{database,esquema,seguranca}.js`, `lib/{auth,escopo,util,documentos,db,erros,limitador}.js`, `scripts/{criar-banco,migrar-banco,verificar-banco}.js`, `sql/gestagio_banco.sql` (completo), `package.json`, `.env.example`, `.gitignore` (raiz e backend), `tests/*`. Removido: `backend/sync.js`.

**Frontend:** `data.js` (estado só em memória, sem dados fictícios), `auth.js` (sessão por token; sem contas locais), `autenticacao.js` (stub), `api.js` (token, erros reais), `sync.js` (carga estrita), `login.js`, `cadastroEmpresa.js`, `cadastroInstituicao.js`, `empresa.js`, `instituicao.js`, `coordenador.js`, `estagiario.js`, `tce.js`, `navegacao.js`, `transicao.js`; HTML: `index`, `cadastroEmpresa`, `cadastroInstituicao`, `senha`, `instituicao` (campos telefone/nascimento + sugestão de cursos), `tce` (empresa = lista do banco, instituição derivada, "tipo de atividade", carga obrigatória), `estagiario` (link TCE); novos: `migracao.html`, `js/migracao.js`. Interface e CSS preservados.

## 3. APIs

Todas sob `/api`. GET de listas são **filtradas pelo perfil** (nunca 403 por escopo: devolvem só o que o usuário pode ver).

| Área | Rotas | Quem |
|---|---|---|
| Sessão | `POST /login`, `GET /me`, `POST /senha/alterar`, `GET /health` | público / autenticado |
| Cadastro | `POST /empresas`, `POST /instituicoes` | público (limitado por IP) |
| Listas | `GET /empresas`, `GET /instituicoes` (id+nome) | autenticado |
| Cursos | `GET/POST /cursos` | instituição |
| Estagiários | `GET /estagiarios[/:id]`, `POST`, `PUT /:id`, `DELETE /:id` | instituição (escrita); estagiário/empresa/coord (leitura restrita) |
| Coordenadores | `GET`, `POST`, `PUT /:id`, `DELETE /:id` | empresa (escrita) |
| TCE | `GET /tces[/:id]`, `POST`, `PUT /:id`, `DELETE /:id`, `PUT /tces/:id/assinaturas/:papel` | empresa/instituição criam; cada parte assina só por si |
| Tarefas | `GET`, `POST`, `PUT /:id`, `DELETE /:id`, `POST /:id/entregas`, `DELETE /:id/entregas/:arquivoId` | coordenador (CRUD); estagiário (status/entregas) |
| Relatórios | `GET`, `POST`, `PUT /:id`, `DELETE /:id` | estagiário |
| Pontos | `GET`, `POST` (entrada), `PUT /:id` (saída) | estagiário |
| Avaliações | `GET`, `POST` | coordenador |
| Autoavaliações | `GET`, `POST` | estagiário (leitura: + instituição) |
| Mensagens | `GET`, `POST` | instituição envia; estagiário recebe |
| Migração | `POST /migracao/local` (`confirmar:false` = só analisa) | qualquer perfil autenticado |

Códigos: 400 validação · 401 sem/expirada · 403 perfil · 404 fora do escopo/inexistente · 409 duplicidade/vínculo · 413 grande demais · 429 excesso de tentativas · 503 banco indisponível · 500 interno (sem vazar SQL).
**Todas as rotas acima têm teste automatizado**, exceto: `PUT/DELETE /coordenadores`(parcial: só DELETE), `PUT /relatorios/:id`, `DELETE /relatorios/:id`, `PUT/DELETE /tces/:id` (só o bloqueio 409 após assinatura é testado), `GET /instituicoes`, `POST /cursos` (só 403 testado). Ver pendências.

## 4. Banco de dados

`sql/gestagio_banco.sql` cria o esquema completo (20 tabelas) — validado em banco novo. Principais mudanças:
- **`usuarios`**: `ref_id` polimórfico (sem FK) → 4 FKs reais (`empresa_id`, `instituicao_id`, `coordenador_id`, `estagiario_id`, `ON DELETE CASCADE`); `UNIQUE(codigo)`, `UNIQUE(email)`.
- **`tarefa`** + nova **`tarefa_arquivo`** (anexos em LONGBLOB, `material`/`entrega`); `prioridade`, `progresso`, `coordenador_id`, `resposta_em` viraram colunas.
- **`avaliacao`**: `tce_id` + `estagiario_id` + `coordenador_id`, `periodo`, 3 notas, `observacao`.
- **`relatorio`** (`conteudo`), **`ponto`** (`UNIQUE(estagiario_id, dia)`), **`autoavaliacao`**, **`mensagem`** (FK destinatário + remetente), **`tce_assinatura`** (`assinado_em DATETIME`, `usuario_id` = trilha de auditoria).
- `UNIQUE`: CNPJ (empresa/instituição), CPF (estagiário/coordenador), `(instituicao,matricula)`, `(instituicao,curso)`, `(estagiario,empresa,inicio)` no TCE. `coordenador.empresa_id NOT NULL`.
- **Mantidos sem uso nas telas:** `estagio`, `supervisor`, `atividades`, `frequencia`, `coordenador.instituicao_id`, `TCE.jornada_diaria`, `TCE.valor_auxilio_transporte`. Não removi (instrução de não apagar relacionamentos); ver pendências.

**Banco existente:** `npm run db:migrar` (idempotente, não apaga nada): cria tabelas faltantes, adiciona colunas (sempre NULL-áveis), recupera do JSON `dados` prioridade/progresso/anexos/texto de relatório, converte datas de assinatura, liga `usuarios.ref_id` às FKs e só cria UNIQUE/FK quando os dados permitem — duplicados e órfãos são **listados**, não corrigidos. Em banco migrado, `NOT NULL` dos campos já existentes não é imposto (só em banco novo).

## 5. LocalStorage

- **Removido:** estado de negócio, contas/senhas, `usuarioLogado`, demonstração, fallback offline.
- **Migração controlada:** `migracao.html` (aviso após login se houver `app-state`/`usuarios`): analisa sem gravar → migra sem duplicar (chave natural) → relatório por registro (migrado / já existe / não migrado + motivo) → só apaga o local após confirmação. Dados de demonstração (ids `i1,c1,t1…`) são ignorados. Cada perfil migra só o que pode criar; **assinaturas antigas de TCE não migram**.
- **Permanece:** `localStorage.lembrarCodigo` (só o CPF/CNPJ digitado, se marcar "lembrar") e `sessionStorage` com o **token** + resumo do perfil (exibição). O resumo não autentica: o backend valida o token a cada requisição.

## 6. Conexão

`.env` (copie de `.env.example`): `DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, JWT_SECRET, JWT_EXPIRA_EM, PORT, NODE_ENV, CORS_ORIGENS`. Pool único em `config/database.js`. Fora de produção, ausência de `JWT_SECRET` gera segredo temporário **com aviso**; em produção qualquer obrigatória ausente aborta. `npm start` só sobe após conexão + esquema OK; `GET /api/health` → 200 `ok` / 503 `degradado` (sem credenciais). **Seu `.env` veio no zip com senha real:** não o incluí no pacote devolvido; se ele já foi versionado/compartilhado, troque a senha do MySQL (não consegui inspecionar o histórico do Git: rode `git log --all -- backend/.env`).

## 7. Testes (executados)

`npm test` → **30 testes, 30 passando**, contra MariaDB 10.11 real e banco descartável:
- **API (16):** health, 401/403/404/409/413/400, cadastros e duplicidades, login, estagiários, coordenadores, escopo por perfil (empresa só dados públicos, coordenador só quem tem TCE), TCE + assinatura tripartite (só a própria parte), tarefas com anexo (inclusive 7 MB), isolamento entre empresas/estagiários, relatórios, ponto, avaliações, autoavaliações, mensagens, integridade referencial, troca de senha, remoção de coordenador (token deixa de valer), **persistência após reiniciar o backend**.
- **Migração de banco antigo (3):** banco no formato antigo + dados sujos → migra sem perda, relata pendências, é idempotente, e a API opera sobre ele (senha bcrypt antiga continua válida).
- **Telas em jsdom (11):** cadastros, login (senha não fica no navegador), estagiário/coordenador/TCE/tarefa/avaliação/ponto/relatório criados pela UI e conferidos no MySQL, **API fora do ar** (aviso de erro, não lista vazia; nada aparece sem confirmação), migração do LocalStorage.
- **Manual no processo real:** banco vazio / senha errada / produção sem segredos recusam subir; CORS bloqueia origem não autorizada; 429 na 11ª tentativa de login; `/health` 503 com o MySQL desligado.

**Não executado:** MySQL 8 (só MariaDB); navegador real (jsdom não valida layout/CSS); BrasilAPI (autopreenchimento de CNPJ/CEP, precisa de internet); carga/concorrência.

## 8. Pendências e decisões que dependem de você

1. **`estagio`/`supervisor`/`atividades`/`frequencia`:** sem tela nem rota. "Estágio ligado a estagiário+empresa+supervisor" hoje é representado pelo **TCE** (supervisor/orientador como nome). Decidir: usar essas tabelas (ex.: criar `estagio` ao assinar o TCE, com seleção de `supervisor`) ou aposentá-las.
2. **Curso:** criado automaticamente **sob a instituição logada** quando o nome ainda não existe nela (nunca sob outra entidade). Se preferir cadastro prévio obrigatório de cursos, é uma tela nova.
3. **Regras de visibilidade que adotei:** empresa vê todos os estagiários só com dados públicos (nome/curso/instituição/status); coordenador só estagiários com TCE na sua empresa (logo, **precisa existir TCE antes de atribuir tarefa/avaliação**); autoavaliação não aparece para empresa/coordenador.
4. **Recuperação de senha por e-mail** não existe (sem SMTP): a tela agora é "Alterar senha" com senha atual. Não há revogação de token antes do vencimento (8 h).
5. **Assinatura do TCE** é eletrônica simples (nome + data/hora + usuário), não certificado ICP-Brasil.
6. Token em `sessionStorage` (não cookie httpOnly): portátil entre origens, porém exposto a XSS; mitiguei escapando as listas, mas há outros `innerHTML` a revisar.
7. Hora do ponto vem do relógio do navegador (aceita ±1 dia); para antifraude, o servidor deveria carimbar.
8. Anexos ficam no MySQL (LONGBLOB) e viajam em base64 na listagem de tarefas — adequado para uso acadêmico; para volume alto, mover para storage de arquivos.
9. Testes pendentes de cobertura: rotas listadas na seção 3; rodar a suíte também em MySQL 8.
10. `npm run db:migrar` em banco real: **faça backup** e leia as pendências impressas (duplicados de ponto, coordenadores sem empresa, contas órfãs).

## 9. Próximos passos

1. `cd backend && npm install && cp .env.example .env` (preencha). 2. `npm run db:criar` (novo) **ou** backup + `npm run db:migrar`. 3. `npm run db:verificar && npm start`. 4. Abra o frontend (Live Server). 5. Cadastre Empresa e Instituição → instituição cadastra estagiário → empresa cadastra coordenador e cria o TCE → cada parte assina → coordenador atribui tarefas. 6. Se aparecer o aviso de dados antigos, rode a migração. 7. `npm test` (veja README).
