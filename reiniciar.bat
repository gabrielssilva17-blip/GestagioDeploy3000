@echo off
chcp 65001 >nul 2>&1
title Gestágio — Reiniciando...

echo.
echo ╔══════════════════════════════════════════════╗
echo ║       Gestágio — Reiniciando serviços        ║
echo ╚══════════════════════════════════════════════╝
echo.

echo [i] Reconstruindo e reiniciando (volume de dados preservado)...
docker compose up -d --build --remove-orphans

if %ERRORLEVEL% equ 0 (
    echo.
    echo [✓] Serviços reiniciados.
    echo [i] Aguardando ficarem prontos...
    timeout /t 10 /nobreak >nul
    docker compose ps
    echo.
    echo     Acesse: http://localhost
) else (
    echo [X] Falha ao reiniciar. Verifique os logs:
    echo     docker compose logs
)

echo.
pause
