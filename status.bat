@echo off
chcp 65001 >nul 2>&1
title Gestágio — Status

echo.
echo ╔══════════════════════════════════════════════╗
echo ║          Gestágio — Estado atual             ║
echo ╚══════════════════════════════════════════════╝
echo.

docker info >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [X] Docker Desktop não está rodando.
    echo     Inicie o Docker Desktop e tente novamente.
    echo.
    pause
    exit /b 1
)

echo [Containers]
echo ────────────────────────────────────────────────
docker compose ps
echo.

echo [Uso de recursos]
echo ────────────────────────────────────────────────
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}" 2>nul

echo.
echo [Últimas 10 linhas de log da API]
echo ────────────────────────────────────────────────
docker compose logs --tail=10 api

echo.
echo [Últimas 5 linhas de log do MySQL]
echo ────────────────────────────────────────────────
docker compose logs --tail=5 mysql

echo.
pause
