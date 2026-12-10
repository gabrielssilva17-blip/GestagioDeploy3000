@echo off
chcp 65001 >nul 2>&1
title Gestágio — Backup do banco (Docker)
:: Gera backups\gestagio_AAAAMMDD_HHMMSS.sql a partir do container gestagio-mysql.
:: Não para o sistema (--single-transaction) e não altera nada no banco.
if not exist backups mkdir backups
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set STAMP=%%i
set ARQ=backups\gestagio_%STAMP%.sql
docker exec gestagio-mysql sh -c "exec mysqldump -uroot -p\"$MYSQL_ROOT_PASSWORD\" --single-transaction --routines --triggers --events --set-gtid-purged=OFF --databases \"$MYSQL_DATABASE\"" > "%ARQ%"
if %ERRORLEVEL% neq 0 (
    echo [X] Falha no backup. O container gestagio-mysql está rodando?  docker compose ps
    del "%ARQ%" >nul 2>&1
    pause
    exit /b 1
)
echo [✓] Backup criado: %ARQ%
echo     Guarde uma cópia FORA desta máquina (nuvem, outro computador).
pause
