# Gestágio — Sistema de Gestão de Estágio

Frontend em HTML/CSS/JS puro + API Node.js (Express) + **MySQL como única fonte de dados**.
Não existe banco no navegador nem modo de demonstração no aplicativo; contas locais de teste podem ser criadas explicitamente.

## Como rodar

**Requisitos:** Node.js 20+ e MySQL 8+ (ou MariaDB 10.5+).

```bash
cd backend
npm install
cp .env.example .env        # preencha DB_USER, DB_PASSWORD, DB_NAME e JWT_SECRET (veja abaixo)
npm run db:criar            # banco NOVO: cria todas as tabelas a partir de sql/gestagio_banco.sql
#   ou, se já tem banco:   npm run db:migrar   (atualiza sem apagar dados — faça backup antes!)
npm run db:verificar        # confere conexão + esquema
npm start                   # sobe a API em http://localhost:3000/api  (health: /api/health)
```

Depois abra o frontend (`index.html`) por um servidor estático — ex.: extensão *Live Server* do VS Code
(porta 5500, já liberada no CORS). A URL da API acompanha `localhost` ou `127.0.0.1` usado para abrir a página.
Se usar outra origem, inclua-a em `CORS_ORIGENS` no `.env`.

Para verificar a disponibilidade da API, abra `http://localhost:3000/api/health`. Se não responder, inicie o backend e confira
as configurações do MySQL em `backend/.env`; abra o frontend por `http://localhost:5500` (Live Server), não por `file://`.
Uma resposta `503` indica que a API está acessível, mas há um problema de conexão ou esquema do MySQL.

**JWT_SECRET:** `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
Em produção (`NODE_ENV=production`) variáveis obrigatórias ausentes impedem a inicialização.

## Deploy na Vercel

O repositório é publicado como **um projeto com dois serviços** (veja `vercel.json`):

| Serviço | Pasta | Caminho público |
|---|---|---|
| `app` (frontend estático) | raiz (`*.html`, `css/`, `js/`; copiados para `public/` no build) | `/` |
| `backend` (Express) | `backend/` (entrada `backend/index.js`) | `/api` |

Os serviços não se chamam entre si (o navegador chama `/api` na mesma origem), então não há *bindings*.
Na tela de importação, deixe a predefinição **Services** e **não** use "Importar projeto único".

O MySQL precisa estar em um serviço externo acessível pela Vercel. Configure nas variáveis de ambiente
do projeto `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET` (mínimo de 32 caracteres) e
`TRUST_PROXY=1`; `DB_PORT` é opcional (padrão `3306`). `NODE_ENV=production` é definido pela Vercel.
Crie ou migre o esquema no banco externo antes do primeiro uso (`npm run db:criar` ou `npm run db:migrar`,
a partir de `backend/`). Não reutilize credenciais locais nem publique arquivos `.env`.
`CORS_ORIGENS` só é necessário se a API for chamada de outra origem.

Teste local com todos os serviços: `vercel dev`.

As funções da Vercel têm limite de tamanho de requisição menor que o limite de 24 MB configurado na
API local; envios grandes de anexos/migração podem precisar de armazenamento externo ou ser reduzidos.

## Contas de demonstração locais

Para testar os quatro perfis, configure `NODE_ENV=development` e o MySQL local em `backend/.env`, depois execute `npm run db:demo`
na pasta `backend`. O comando cria dados fictícios e gera CNPJs para empresa/instituição e CPFs para coordenador/estagiário.
Esses documentos são os identificadores de login (não e-mail); os e-mails fictícios são apenas dados de contato exigidos pelo cadastro.
Todos os perfis usam a senha `12345678`.
ele não roda automaticamente e recusa produção ou um MySQL remoto. Use somente em banco local de desenvolvimento/teste; nunca publique
essas credenciais. A senha das contas locais é `12345678`.

**O primeiro acesso:** sem as contas de demonstração, não há usuários prontos. Cadastre uma *Empresa* e uma *Instituição* em "Cadastre-se";
a instituição cadastra estagiários; a empresa cadastra coordenadores e cria os TCEs (cada parte assina por si).

## Testes

```bash
# usa um banco descartável (nome precisa conter "teste"); NUNCA toca no banco real
export DB_HOST=127.0.0.1 DB_USER=<usuario com permissão de criar bancos> DB_PASSWORD=<senha>
npm test        # API, migração de banco antigo e telas (jsdom) — 30 testes
```

## Dados antigos do navegador (LocalStorage)

Se este navegador tem dados da versão anterior, após o login aparece o aviso **"Revisar e migrar para o banco"**
(`migracao.html`): analisa sem gravar, migra só o que for válido, sem duplicar, e só apaga o local depois da sua confirmação.

## Entidades do sistema

| Entidade | O que é |
|---|---|
| **Estagiário** | Estudante vinculado a uma instituição de ensino que realiza atividades práticas em uma empresa. Acompanha tarefas, envia relatórios e consulta o status do seu TCE. |
| **Coordenador** | Responsável, dentro da empresa, por orientar e avaliar os estagiários. Cria/acompanha tarefas e recebe relatórios de atividades. |
| **Empresa** | Organização que oferece a vaga. Cadastra coordenadores e vincula estagiários disponíveis. |
| **Instituição de Ensino** | Escola/faculdade/universidade responsável pelo estagiário. Cadastra e aprova estagiários. |
| **TCE** | Termo de Compromisso de Estágio — documento que formaliza o estágio entre estagiário, empresa e instituição. |
| **Tarefa** | Atividade atribuída pelo coordenador a um estagiário, com prazo e prioridade. |
| **Relatório de Atividades** | Resumo periódico enviado pelo estagiário sobre o que foi feito. |

Essas definições aparecem diretamente nas telas do sistema (caixa "O que é
X?"), centralizadas em `js/data.js` (objeto `ENTIDADES`) para manter o texto
consistente em todo o projeto.

## Estrutura de páginas

```
index.html              Login
cadastroEscolha.html     Escolha entre cadastrar Empresa ou Instituição
cadastroEmpresa.html     Cadastro de Empresa
cadastroInstituicao.html Cadastro de Instituição
senha.html               Alterar senha (exige a senha atual)
migracao.html            Migração controlada dos dados antigos do navegador

empresa.html      Painel da Empresa — coordenadores e estagiários disponíveis
instituicao.html  Painel da Instituição — estagiários cadastrados
coordenador.html   Painel do Coordenador — tarefas e relatórios recebidos
estagiario.html    Painel do Estagiário — tarefas, relatórios e resumo do TCE
tce.html           Termos de Compromisso de Estágio (assinatura eletrônica por parte)
```

## Principais correções feitas nesta revisão

- **Coordenador**: a tela era apenas um menu com links mortos (`href="#"`),
  totalmente desconectada do `coordenador.js` já existente. Foi reconstruída
  como um painel funcional (tarefas, relatórios, estatísticas).
- **Empresa / Instituição**: os modais de cadastro não carregavam o CSS
  correspondente e apareciam sem estilo. Corrigido.
- Selos de status (`.badge`, `.prioridade-badge`) usados em todo o sistema
  nunca tinham sido estilizados — adicionados de forma centralizada.
- Bug que travava a lista de estagiários na tela da Empresa (função
  inexistente sendo chamada) — corrigido.
- Cadastro de Instituição sempre falhava (chamava uma API inexistente) —
  corrigido para salvar localmente, como o cadastro de Empresa.
- Contas novas nunca recebiam um código de acesso e por isso nunca
  conseguiam logar — agora um código é gerado e exibido ao usuário.
- Relatórios enviados pelo Estagiário agora são realmente salvos e
  aparecem tanto na tela do Estagiário quanto na do Coordenador.
- Removidos arquivos mortos/órfãos (scripts de back-end que nunca rodam no
  navegador, uma página substituída por um modal, GIFs não referenciados,
  configurações locais de IDE com credenciais).
- Diversos ajustes de acentuação, `type="button"` ausente em botões de
  modal (podiam disparar envio de formulário sem querer), `lang="en"` →
  `lang="pt-BR"`, títulos de aba genéricos, etc.

## Alinhamento com a especificação "Gestão Digital de Estágios" (SENAI)

A partir do documento de requisitos do projeto, os seguintes pontos foram
incorporados ao protótipo:

| Requisito | O que foi feito |
|---|---|
| RF1 — Login com CPF/CNPJ | Login trocado de "código numérico" para CPF (pessoa física) / CNPJ (pessoa jurídica), com máscara automática e validação de dígito verificador. |
| RF2 — Cadastro com verificação de CNPJ | Mantida a consulta real à BrasilAPI já existente no cadastro; adicionada validação de dígito verificador antes de salvar. |
| RF3 — Cadastro de Estagiário pela Instituição | Adicionados campos de CPF e matrícula; um login (CPF + senha temporária) é criado automaticamente. |
| RF4 — Cadastro de Coordenador pela Empresa | Adicionado campo de CPF; login criado automaticamente do mesmo modo. |
| RF5 — Registro de Ponto | Nova seção na tela do Estagiário: registrar entrada/saída, com cálculo de horas e histórico dos últimos registros. |
| RF6/RF7 — Tarefas e progresso | Tarefas ganharam um controle de progresso (0–100%) visível tanto para o Estagiário quanto para o Coordenador. |
| RF8 — Avaliação pelo Coordenador | Nova seção "Avaliações de Desempenho" no painel do Coordenador (pontualidade, postura, desempenho + observação, por período). |
| RF9 — Autoavaliação do Estagiário | Novo "Questionário Periódico" na tela do Estagiário. |
| RF10 — Avaliação de Estágio (satisfação) | Incorporado ao mesmo questionário (nota para Empresa e para o Coordenador). |
| RF13 — Assinatura digital do TCE pelas 3 partes | O TCE agora exige assinatura de Empresa, Instituição **e** Estagiário (antes só as duas primeiras). |
| "Efetividade" / Conclusão do Estágio | Novo indicador de % de competência (tarefas + pontualidade + avaliações), com o corte de 70% citado na especificação. |

**Fora do escopo de um protótipo front-end estático** (exigiriam um
back-end real): criptografia de dados em repouso (RNF1), fluxos completos
de LGPD como exclusão/anonimização (RNF2/RN3), suporte a 500 usuários
simultâneos e SLA de resposta (RNF3/RNF4), geração de PDF exportável
(RF11) e o fluxo formal de penalidades/desligamento. Esses pontos ficam
registrados aqui para uma eventual implementação com back-end.

## Alterações da auditoria (P0 aplicadas)
- **XSS de anexos (S01):** `criarLinkArquivo` e `instituicao.js` escapam os valores; o servidor só aceita nomes com letras, números, espaço e `. _ - ( )`, e o MIME é definido pela extensão (`.doc`, `.xls`, `.ppt` e `.rar` deixaram de ser aceitos).
- **Dependências (S02):** `npm audit fix` aplicado; `npm audit --omit=dev` retorna 0 vulnerabilidades.
- **Produção (S03):** `helmet` ativo; `TRUST_PROXY` (ex.: `1`) para uso atrás de proxy; `/api/health` não expõe mais nome/versão do banco; `js/config.js` define `API_URL` por ambiente.
- **Ponto (S08):** dia e hora vêm do servidor (America/Sao_Paulo); valores do navegador são ignorados.
- **TCE (S10, parcial):** `SELECT ... FOR UPDATE` no TCE ao assinar, eliminando a corrida entre assinaturas simultâneas.

Pendentes (exigem decisões/infra): e-mail, verificação de contas, storage de arquivos, LGPD, auditoria, deploy, CI.


## Estabilização (dez/2026)

- Relatório da auditoria: [docs/RELATORIO_AUDITORIA.md](docs/RELATORIO_AUDITORIA.md)
- Operação, backup, restauração e deploy: [docs/OPERACAO_E_DEPLOY.md](docs/OPERACAO_E_DEPLOY.md)
- Saúde da API: `/api/health/live` (processo) e `/api/health/ready` (banco + esquema).
- Nunca use `docker compose down -v` (apaga o volume com os dados).
