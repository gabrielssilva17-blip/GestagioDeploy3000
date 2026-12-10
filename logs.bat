@echo off
chcp 65001 >nul 2>&1
title Gestágio — Logs

echo.
echo ╔══════════════════════════════════════════════╗
echo ║            Gestágio — Logs ao vivo           ║
echo ║          (Ctrl+C para sair dos logs)         ║
echo ╚══════════════════════════════════════════════╝
echo.

docker compose logs -f --tail=50
