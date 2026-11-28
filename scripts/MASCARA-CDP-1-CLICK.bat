@echo off
chcp 65001 >nul
title Mascara CDP - 1 CLIQUE
:: Um clique: prepara pasta, procura Chromium/out, patch + ninja + copia DLL
set "HERE=%~dp0"
set "PS1=%HERE%MASCARA-CDP-1-CLICK.ps1"

:: Se o .ps1 nao estiver ao lado (zip incompleto), tenta baixar
if not exist "%PS1%" (
  echo Baixando o script 1-CLICK...
  mkdir "%USERPROFILE%\Desktop\COMPILATION" 2>nul
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73/scripts/MASCARA-CDP-1-CLICK.ps1' -OutFile (Join-Path $env:USERPROFILE 'Desktop\COMPILATION\MASCARA-CDP-1-CLICK.ps1')"
  set "PS1=%USERPROFILE%\Desktop\COMPILATION\MASCARA-CDP-1-CLICK.ps1"
)

if not exist "%PS1%" (
  echo [ERRO] Nao achei MASCARA-CDP-1-CLICK.ps1
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%"
echo.
echo Se a janela fechou rapido, abra:
echo   %USERPROFILE%\Desktop\COMPILATION\LOG-MASCARA-CDP.txt
pause
