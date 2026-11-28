@echo off
chcp 65001 >nul
title TESTE hasCDP sem Runtime.enable (ISOLADO)
color 0B
cls
echo.
echo  ========================================
echo   TESTE ISOLADO - NAO mexe no Studio
echo  ========================================
echo.
echo  Este folder usa playwright-core PROPRIO
echo  + patch Rebrowser (sem Runtime.enable).
echo.

cd /d "%~dp0"

if not exist "node_modules\playwright-core\package.json" (
  echo [1/3] npm run setup  (instala + aplica patch)...
  call npm run setup
  if errorlevel 1 (
    color 0C
    echo ERRO no setup
    pause
    exit /b 1
  )
) else (
  echo [1/3] node_modules ja existe.
)

set "CHROME="
if exist "%LOCALAPPDATA%\Meu Navegador Studio\managed-engines\" (
  for /d %%D in ("%LOCALAPPDATA%\Meu Navegador Studio\managed-engines\privacy160-*") do (
    if exist "%%D\chrome.exe" set "CHROME=%%D\chrome.exe"
  )
)

if "%CHROME%"=="" (
  echo Nao achei chrome.exe do Privacy160 sozinho.
  set /p CHROME=Cole o caminho completo do chrome.exe: 
)

if not exist "%CHROME%" (
  color 0C
  echo ERRO: chrome nao encontrado: %CHROME%
  pause
  exit /b 1
)

echo.
echo Chrome: %CHROME%
echo.
echo [2/3] Teste COM patch (sem Runtime.enable persistente)...
set REBROWSER_PATCHES_RUNTIME_FIX_MODE=
node teste.mjs --chrome "%CHROME%"
echo.
echo [3/3] Teste SEM patch (leak ligado) pra comparar...
set REBROWSER_PATCHES_RUNTIME_FIX_MODE=0
node teste.mjs --chrome "%CHROME%"

echo.
echo Compare os dois JSON (hasCDP true/false).
echo Arquivo: ultimo-resultado.json (fica o ultimo run)
echo.
pause
