# Gestágio — Relatório de auditoria e estabilização

Data: 07/12/2026. Escopo: infraestrutura (MySQL, Node.js, Docker, Nginx, variáveis de ambiente,
scripts de banco). Layout, CSS, páginas, regras de negócio e autenticação **não foram alterados**.

## 1. Estrutura encontrada

| Parte | Onde | Observação |
|---|---|---|
| Frontend | `*.html`, `css/`, `js/` na raiz | 11 páginas; todas as referenciadas pelo Nginx existem |
| Backend | `backend/` (Express 5, mysql2/promise) | `server.js` (porta), `app.js` (rotas), `index.js` (Vercel) |
| Banco | `backend/sql/gestagio_banco.sql`, `backend/config/esquema.js` | esquema criado só com `CREATE ... IF NOT EXISTS` |
| Scripts | `backend/scripts/*` | preparar, criar, migrar, verificar, backup, seed, índices |
| Docker | `docker-compose.yml`, `Dockerfile`, `nginx.conf`, `.dockerignore` | **presentes** no pacote (não estavam ausentes) |
| CI | `workflows/ci.yml` | fora de `.github/workflows/` → o GitHub **não executa** |

## 2. Problemas encontrados, causas e correções

| # | Problema | Causa | Correção |
|---|---|---|---|
| 1 | "Sistema não reconhece/acessa tabelas existentes" | A tabela `TCE` é maiúscula. No Windows (XAMPP) o MySQL grava `tce`; restaurando esse dump no Linux/Docker (`lower_case_table_names=0`) a tabela fica `tce` e todas as consultas a `TCE` falham. A verificação antiga comparava em minúsculas e dizia "esquema OK". | `verificarEsquema` passou a diferenciar maiúsculas quando o MySQL diferencia e indica o problema; `db:migrar` faz `RENAME TABLE tce TO TCE` (preserva dados e índices); `db:criar` se recusa a criar uma `TCE` vazia nesse caso. |
| 2 | MySQL do Docker não sobe/autentica | `MYSQL_ROOT_PASSWORD`/`DB_PASSWORD` vazios quando falta o `.env` da raiz (o pacote só tem `.env.example`); `iniciar.bat` não verificava. | Compose exige as variáveis (`${VAR:?}`) com mensagem clara; `iniciar.bat` confere `.env` e roda `docker compose config` antes. |
| 3 | Erros ocasionais do Node | Pool sem keep-alive/idle timeout (conexões ociosas cortadas pelo MySQL `wait_timeout`); reconexão fixa (20×3s) só na partida; erros `ER_CON_COUNT_ERROR`/`ER_ACCESS_DENIED_ERROR` caíam no ramo errado e viravam 500. | Pool com `enableKeepAlive`, `idleTimeout`, `connectTimeout`, limite configurável; `aguardarBanco` com intervalo progressivo (1s→30s, limitado); monitor que marca a API não pronta quando o banco cai e pronta quando volta; erros de banco → 503 sem detalhes. |
| 4 | API aceitava requisições antes do banco | Sem separação vivo/pronto. | `/api/health/live` (processo) e `/api/health/ready` (banco + esquema); rotas de negócio respondem 503 até ficar pronta. Porta abre antes, para diagnóstico. |
| 5 | `depends_on` não garantia prontidão | Nginx dependia da API só por ordem; API sem healthcheck no compose. | API com healthcheck em `/ready`; Nginx `condition: service_healthy`; API continua aguardando o banco por conta própria. |
| 6 | 502 após recriar a API | Nginx resolvia `api` uma vez só. | `resolver 127.0.0.11` + `proxy_pass` com variável. |
| 7 | Mistura de ambientes | `env_file: .env` jogava todas as variáveis (inclusive a senha root) no container da API. | API recebe só variáveis explícitas; `DB_HOST: mysql` fixo no Docker; `backend/.env` só para execução local com `127.0.0.1`. |
| 8 | `db:preparar` perigoso com `DB_USER=root` | Fazia `ALTER USER root@... IDENTIFIED BY DB_PASSWORD` a cada execução. | Recusa `root`; não altera senha de usuário existente sem `DB_REDEFINIR_SENHA=1`. |
| 9 | Migração não rastreável | Sem histórico. | Tabela `schema_migracoes` (início, fim, sucesso, alterações, pendências). |
| 10 | Credenciais em arquivo de exemplo | `backend/.env.example` tinha senha (`DB_PASSWORD`) e um `JWT_SECRET` idêntico ao do `backend/.env` real. | Exemplos só com valores fictícios. **Gire o `JWT_SECRET` e a senha** (ver seção 4). |
| 11 | API e MySQL expostos | Porta 3000 publicada em todas as interfaces. | Dev: `127.0.0.1:3000`; produção (`docker-compose.prod.yml`): sem porta; MySQL nunca publicado. |
| 12 | `iniciar.bat` travava se o Docker estivesse desligado | `goto` para rótulo dentro de bloco `( )` não funciona no cmd. | Fluxo reescrito sem rótulos dentro de blocos, com limite de 3 min. |
| 13 | Container da API rodava como root | — | `USER node` no Dockerfile. |
| 14 | CI nunca executava | Arquivo em `workflows/` | Movido para `.github/workflows/ci.yml`. |

## 3. Problemas que permaneceram (não corrigidos de propósito)

1. **`scripts/criar-contas-demo.js` não existe**, mas `npm run db:demo` e `tests/contas-demo.test.js` o usam. É uma funcionalidade (contas de demonstração); não foi recriada para não inventar dados/regras. Restaure o arquivo do histórico da equipe.
2. **Divergência de regra de negócio entre testes e código**: `lib/escopo.js` faz a empresa ver só estagiários com TCE com ela; o teste API nº 7 e os testes de tela 6–10 esperam que a empresa veja estagiários disponíveis (dados públicos) para cadastrar coordenador/TCE. Esses testes já falhavam **antes** das mudanças. A equipe precisa decidir qual regra vale; não alterei a regra.
3. `workflows/ci.yml` foi movido para `.github/workflows/ci.yml` (onde o GitHub o executa); ele continuará reprovando pelos itens 1 e 2 até a equipe resolvê-los.
4. Docker não pôde ser executado no ambiente da auditoria (sem daemon): os arquivos foram validados com `docker compose config` e `nginx -t`, mas reinício de containers e persistência do volume precisam ser conferidos na máquina da equipe (roteiro em `OPERACAO_E_DEPLOY.md`, seção 7).
5. O banco real da equipe não foi acessado: confirme os dados com o roteiro da seção 2 do guia **antes** de qualquer migração.

## 4. Segredos

O `backend/.env` do pacote contém um `JWT_SECRET` real (o mesmo que estava no exemplo) e o exemplo
continha uma senha de banco. Os valores não foram impressos. Como o pacote foi compartilhado:
- gere um novo `JWT_SECRET` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) — todos precisarão entrar de novo;
- troque a senha do MySQL que estava no exemplo, se ela for usada em algum lugar;
- não envie `.env` em .zip ou Git (`.gitignore` já cobre).

## 5. Resultado dos testes (MySQL 8.4.11, Node 22)

Executados com `npm test` (40 testes). Mesmo conjunto de falhas antes e depois das mudanças.

**Aprovados (33)**
- API 1–6, 8–16 (health, 401/404, cadastros, login, estagiários, coordenador, TCE, tarefas, relatórios/ponto, avaliações/mensagens, integridade referencial, troca de senha, persistência após reiniciar o backend, JSON inválido/413).
- Novos (estabilidade): intervalo progressivo com teto; repetição em falha transitória; erro definitivo não repete; limite de tentativas; erro de banco vira 503 sem detalhes; `server.js` vivo sem banco → pronto quando o MySQL volta → encerramento seguro com SIGTERM; `db:preparar` recusa root; `db:criar` idempotente sem apagar registros; migração renomeia `tce`→`TCE` sem perder dados, idempotente e registrada.
- Telas 1–5 (cadastro empresa/instituição, CNPJ inválido, login, estagiário pela tela, estagiário sem e-mail).
- Migração: controlada pela tela, legado preserva dados, idempotente, API sobre banco migrado com contas antigas.

**Reprovados (7, já reprovavam antes)**
- `tests/contas-demo.test.js` — arquivo `scripts/criar-contas-demo.js` ausente.
- API 7 e telas 6, 7, 8, 9, 10 — divergência de regra descrita no item 3.2.

**Não executados aqui** (exigem Docker/seu banco): conexão com o banco Docker, reinício de containers, persistência do volume, Nginx servindo o frontend, login com os usuários de teste reais.
