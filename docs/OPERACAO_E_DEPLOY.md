# Gestágio — Operação, backup e deploy

## 1. Dois ambientes, duas configurações (não misture)

| | Local sem Docker (`npm start`) | Docker (`iniciar.bat`) |
|---|---|---|
| Arquivo | `backend/.env` | `.env` na **raiz** |
| `DB_HOST` | `127.0.0.1` (MySQL/XAMPP da máquina) | sempre `mysql` (definido no compose) |
| Usuário | `gestagio_app` (recomendado) ou `root` só local | `gestagio_app` |
| Dados | banco do MySQL local | volume `gestagio-mysql-data` |

São **bancos diferentes**. Os dados da equipe hoje estão no MySQL local da máquina principal.
Para levá-los ao Docker/servidor, faça backup local e restaure (seção 3).

## 2. Antes de tudo: identificar e fazer backup do banco atual

No MySQL local (PowerShell ou prompt, na máquina principal):

```sql
-- quais bancos existem e qual tem dados
SELECT table_schema, COUNT(*) tabelas, SUM(table_rows) linhas_aprox
  FROM information_schema.tables GROUP BY table_schema;
USE gestagio_banco;
SHOW TABLES;
SELECT tipo, COUNT(*) FROM usuarios GROUP BY tipo;
SELECT @@lower_case_table_names;   -- 1 no Windows, 0 no Linux/Docker
-- relacionamentos
SELECT table_name, column_name, referenced_table_name FROM information_schema.key_column_usage
 WHERE table_schema = 'gestagio_banco' AND referenced_table_name IS NOT NULL;
```

Backup (não altera nada):

```
mysqldump -u root -p --single-transaction --routines --triggers --databases gestagio_banco > backup_gestagio.sql
```
(no XAMPP: `C:\xampp\mysql\bin\mysqldump.exe ...`; ou `cd backend && npm run db:backup`, que grava em `backend/backups/`).
Guarde uma cópia fora da máquina. Confira que o arquivo tem `INSERT INTO \`usuarios\``.

Depois: `cd backend && npm run db:verificar`. Se acusar itens ausentes, rode `npm run db:migrar`
(somente adiciona/renomeia; nunca apaga; tudo fica em `schema_migracoes`).

## 3. Restaurar

- **Docker**: `restaurar.bat backups\arquivo.sql` (faz backup do estado atual antes, pede confirmação, roda `db:migrar` e reinicia a API).
- **Linux**: `gunzip -c arquivo.sql.gz | docker exec -i gestagio-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"'` e depois `docker compose exec api node scripts/migrar-banco.js`.
- **Local**: `mysql -u root -p < backup_gestagio.sql`.

O dump substitui as tabelas que contém (comportamento padrão do mysqldump); por isso sempre há backup prévio.
Um dump vindo do Windows terá `tce` minúsculo: o `db:migrar` corrige para `TCE` sem perder dados.

## 4. Docker

```
copy .env.example .env      # preencha senhas e JWT_SECRET
iniciar.bat                 # ou: docker compose up -d --build
status.bat / docker compose ps
logs.bat   / docker compose logs -f api
parar.bat  / docker compose down          # dados preservados
reiniciar.bat / docker compose up -d --build
```

- **Nunca** `docker compose down -v` nem `docker volume rm gestagio-mysql-data`: apaga os dados.
- O `01-schema.sql` só roda com o volume vazio; em volume com dados é ignorado.
- Os containers voltam sozinhos após reiniciar a máquina (`restart: unless-stopped`) se o Docker Desktop iniciar com o Windows.
- Backup: `backup.bat` (Windows) ou `scripts/backup-docker.sh` (Linux, agende no cron).

## 5. Execução local sem Docker

```
cd backend
copy .env.example .env        # DB_HOST=127.0.0.1 e suas credenciais
npm ci
npm run db:preparar           # cria banco e usuário gestagio_app (use DB_ADMIN_PASSWORD se o root tiver senha)
npm run db:verificar          # banco existente → se faltar algo: npm run db:migrar
npm start                     # banco novo: npm run db:criar antes
```

## 6. Diagnóstico

| Verificação | Comando |
|---|---|
| Processo vivo | `curl http://127.0.0.1:3000/api/health/live` |
| Pronto (banco + esquema) | `curl http://127.0.0.1:3000/api/health/ready` |
| Detalhe | `curl http://127.0.0.1:3000/api/health` |
| Logs | `docker compose logs -f api` / saída do `npm start` |

As linhas de log têm a origem entre colchetes: `[config]` (variáveis), `[db]` (MySQL), `[http]` (servidor), `[processo]`.
- `ER_ACCESS_DENIED_ERROR` → usuário/senha; `ER_BAD_DB_ERROR` → banco inexistente;
- `ECONNREFUSED`/`ETIMEDOUT` → MySQL desligado ou `DB_HOST` errado (no Docker deve ser `mysql`);
- "existe como \"tce\"" → rode `npm run db:migrar`.

## 7. Roteiro de validação na máquina da equipe (Docker)

1. `iniciar.bat` → `/api/health/ready` = 200; abrir `http://localhost`.
2. Entrar com um usuário de teste existente; cadastrar algo; consultar e editar.
3. `docker compose restart` → dados continuam.
4. `docker compose stop mysql` → `/ready` = 503 e a API segue viva; `docker compose start mysql` → volta a 200 sem reiniciar a API.
5. Reiniciar o computador → `docker compose ps` todos `healthy`, dados presentes.

## 8. Deploy externo

### Servidor com Docker (VPS)
1. Copie o projeto (sem `.env`, sem `node_modules`), crie `.env` com valores de produção e `CORS_ORIGENS=https://seu-dominio`.
2. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build` (Compose ≥ 2.24).
3. HTTPS: um proxy com certificado (Caddy é o mais simples: `seu-dominio { reverse_proxy 127.0.0.1:80 }`) e `GESTAGIO_PORT=8080` se necessário.
4. Restaure o backup (seção 3), rode `db:migrar`, valide com a seção 7.
5. Agende `scripts/backup-docker.sh` e copie `backups/` para fora do servidor.
6. Monitoramento: serviço externo (UptimeRobot, Better Stack) consultando `https://seu-dominio/api/health/ready`.

### Render / Railway
- **MySQL**: serviço MySQL gerenciado da plataforma (com volume/backup). Não exponha publicamente se a plataforma oferecer rede privada.
- **Backend**: raiz `backend`, build `npm ci --omit=dev`, start `node server.js`, health check `/api/health/ready`.
- **Frontend**: site estático com os `.html`, `css/`, `js/`; ajuste `js/config.js` para a URL da API ou use um proxy `/api`.
- Variáveis: `DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, JWT_SECRET, JWT_EXPIRA_EM, CORS_ORIGENS, NODE_ENV=production, TRUST_PROXY=1, LOG_FORMATO=json`, opcionais `DB_POOL_LIMIT, DB_TENTATIVAS`.
- Primeira vez: rode `node scripts/criar-banco.js` (banco vazio) ou restaure o backup e rode `node scripts/migrar-banco.js`.

Deploy só está concluído depois do roteiro da seção 7 passar no ambiente publicado.
