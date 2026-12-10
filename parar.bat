@echo off
chcp 65001 >nul 2>&1
title Gestágio — Parando...

echo.
echo ╔══════════════════════════════════════════════╗
echo ║         Gestágio — Parando serviços          ║
echo ╚══════════════════════════════════════════════╝
echo.

docker compose down

if %ERRORLEVEL% equ 0 (
    echo.
    echo [✓] Todos os serviços foram encerrados.
    echo [i] Os dados do banco de dados foram preservados.
    echo [!] NUNCA use "docker compose down -v": isso APAGA todos os dados do banco.
) else (
    echo [X] Falha ao parar os serviços.
)

echo.
pause
