@echo off
chcp 65001 >nul 2>&1
title Gestágio — Iniciando...

echo.
echo ╔══════════════════════════════════════════════╗
echo ║        Gestágio — Iniciando serviços         ║
echo ╚══════════════════════════════════════════════╝
echo.

:: Verifica se o Docker está rodando
docker info >nul 2>&1
if %ERRORLEVEL% equ 0 goto docker_ok
echo [!] Docker Desktop não está rodando. Tentando iniciar...
if exist "C:\Program Files\Docker\Docker\Docker Desktop.exe" start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe" start "" "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
echo [i] Aguardando o Docker iniciar (pode levar 30-60 segundos)...
set /a TD=0
:espera_docker
set /a TD+=1
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if %ERRORLEVEL% equ 0 goto docker_ok
if %TD% geq 36 (
    echo [X] Docker não respondeu em 3 minutos. Abra o Docker Desktop pelo menu Iniciar.
    pause
    exit /b 1
)
goto espera_docker
:docker_ok
echo [✓] Docker disponível.
echo.

:: Confere o .env da raiz (senhas do MySQL e JWT)
if not exist ".env" (
    echo [X] Arquivo .env não encontrado na pasta do projeto.
    echo     Copie o modelo e preencha as senhas:  copy .env.example .env
    echo.
    pause
    exit /b 1
)
docker compose config -q
if %ERRORLEVEL% neq 0 (
    echo [X] docker-compose.yml ou .env inválido. Corrija as mensagens acima.
    pause
    exit /b 1
)

:: Sobe os serviços (o volume gestagio-mysql-data é reutilizado: dados preservados)
echo [i] Construindo e iniciando containers...
docker compose up -d --build
if %ERRORLEVEL% neq 0 goto falhou

echo [i] Aguardando a API ficar pronta (banco conectado e esquema verificado)...
set /a TENT=0
:espera_api
set /a TENT+=1
curl -fs http://127.0.0.1:3000/api/health/ready >nul 2>&1
if %ERRORLEVEL% equ 0 goto api_pronta
if %TENT% geq 40 goto api_demorou
timeout /t 3 /nobreak >nul
goto espera_api

:api_demorou
echo [!] A API ainda não está pronta. Veja o motivo com: docker compose logs api
docker compose ps
goto fim

:api_pronta
echo.
echo ╔══════════════════════════════════════════════╗
echo ║           Gestágio iniciado com sucesso!     ║
echo ║   Acesse: http://localhost                   ║
echo ║   Para parar: execute parar.bat              ║
echo ╚══════════════════════════════════════════════╝
docker compose ps
goto fim

:falhou
echo.
echo [X] Falha ao iniciar. Verifique os logs:
echo     docker compose logs

:fim
echo.
pause
