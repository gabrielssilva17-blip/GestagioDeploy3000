@echo off
chcp 65001 >nul 2>&1
title Gestágio — Restaurar backup (Docker)
:: Uso: restaurar.bat backups\gestagio_AAAAMMDD_HHMMSS.sql
:: ATENÇÃO: o arquivo de backup substitui as tabelas que ele contém. Faça um backup
:: do estado atual antes (backup.bat) — este script faz isso automaticamente.
if "%~1"=="" (
    echo Uso: restaurar.bat caminho\do\backup.sql
    exit /b 1
)
if not exist "%~1" (
    echo [X] Arquivo não encontrado: %~1
    exit /b 1
)
echo [i] Fazendo backup de segurança do estado atual antes de restaurar...
call backup.bat
echo.
set /p OK=Confirma restaurar "%~1" no banco do Docker? Digite SIM: 
if /i not "%OK%"=="SIM" ( echo Cancelado. & exit /b 1 )
docker exec -i gestagio-mysql sh -c "exec mysql -uroot -p\"$MYSQL_ROOT_PASSWORD\"" < "%~1"
if %ERRORLEVEL% neq 0 ( echo [X] Falha na restauração. & pause & exit /b 1 )
echo [i] Atualizando estrutura sem apagar dados (db:migrar)...
docker compose exec api node scripts/migrar-banco.js
docker compose restart api
echo [✓] Restauração concluída. Confira: http://127.0.0.1:3000/api/health
pause
