@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title Meu Navegador Studio - Mascarar CDP (hasCDP)

:: Aceita DUAS disposicoes de arquivos:
::  A) Repo completo: este .bat em ...\scripts\  (+ ..\resources\native\patch)
::  B) Pasta flat (Desktop\COMPILATION): .bat + .py + .patch na MESMA pasta

set "HERE=%~dp0"
set "HERE=%HERE:~0,-1%"

set "APLICAR="
set "PATCH="
set "DOC="

:: Flat: tudo ao lado do .bat
if exist "%HERE%\aplicar-patch-cdp-runtime.py" if exist "%HERE%\chromium160-cdp-runtime-enable.patch" (
  set "APLICAR=%HERE%\aplicar-patch-cdp-runtime.py"
  set "PATCH=%HERE%\chromium160-cdp-runtime-enable.patch"
  if exist "%HERE%\recompilar-cdp-runtime.md" set "DOC=%HERE%\recompilar-cdp-runtime.md"
  if exist "%HERE%\LEIA-ME-MASCARA-CDP.txt" set "DOC=%HERE%\LEIA-ME-MASCARA-CDP.txt"
  set "MODO_PACK=flat"
)

:: Repo: scripts\ + resources\native\
if not defined APLICAR (
  if exist "%HERE%\aplicar-patch-cdp-runtime.py" if exist "%HERE%\..\resources\native\chromium160-cdp-runtime-enable.patch" (
    set "APLICAR=%HERE%\aplicar-patch-cdp-runtime.py"
    set "PATCH=%HERE%\..\resources\native\chromium160-cdp-runtime-enable.patch"
    if exist "%HERE%\..\docs\recompilar-cdp-runtime.md" set "DOC=%HERE%\..\docs\recompilar-cdp-runtime.md"
    set "MODO_PACK=repo"
  )
)

:: Repo rodando da raiz do projeto
if not defined APLICAR (
  if exist "%HERE%\scripts\aplicar-patch-cdp-runtime.py" if exist "%HERE%\resources\native\chromium160-cdp-runtime-enable.patch" (
    set "APLICAR=%HERE%\scripts\aplicar-patch-cdp-runtime.py"
    set "PATCH=%HERE%\resources\native\chromium160-cdp-runtime-enable.patch"
    if exist "%HERE%\docs\recompilar-cdp-runtime.md" set "DOC=%HERE%\docs\recompilar-cdp-runtime.md"
    set "MODO_PACK=repo-root"
  )
)

echo.
echo ============================================================
echo   MASCARA CDP / hasCDP - Meu Navegador Studio
echo ============================================================
echo.
echo Este script ALTERA o Chromium (V8 inspector) e recompila.
echo Objetivo: em sessao Avancada com CDP, sites tendem a ver
echo hasCDP=false. NAO e compilacao "original/limpa" do Chromium.
echo.

if not defined APLICAR (
  echo [ERRO] Nao achei aplicar-patch-cdp-runtime.py + chromium160-cdp-runtime-enable.patch
  echo.
  echo Coloque na MESMA pasta que este .bat:
  echo   - COMPILAR-MASCARA-CDP.bat
  echo   - aplicar-patch-cdp-runtime.py
  echo   - chromium160-cdp-runtime-enable.patch
  echo.
  echo Ou rode a partir do repo completo (pasta scripts\).
  goto :fim_erro
)

echo Pacote encontrado (%MODO_PACK%):
echo   py    = %APLICAR%
echo   patch = %PATCH%
echo.

:: ---- Python (verifica JA, sem pause previo) ----
set "PY="
where py >nul 2>&1 && set "PY=py -3"
if not defined PY where python >nul 2>&1 && set "PY=python"
if not defined PY (
  echo [ERRO] Python nao encontrado no PATH.
  echo Instale Python 3 marcando "Add python.exe to PATH",
  echo ou abra o terminal onde o Python ja funciona e rode este .bat la.
  goto :fim_erro
)
echo Python OK: %PY%

:: ---- Ninja / depot_tools (aviso cedo) ----
set "NINJA="
where autoninja >nul 2>&1 && set "NINJA=autoninja"
if not defined NINJA where ninja >nul 2>&1 && set "NINJA=ninja"
if defined NINJA (
  echo Ninja OK: %NINJA%
) else (
  echo [AVISO] autoninja/ninja ainda nao estao no PATH.
  echo Se for compilar, use o mesmo terminal do Privacy160 / depot_tools.
)

echo.
echo VOCE PRECISA ter a arvore Chromium 160 (pasta com "v8" e "out").
echo Sem isso este .bat nao tem o que patchar/compilar.
echo.

:: ---- Caminhos ----
echo Digite o caminho SRC do Chromium (pasta que contem "v8"):
echo Exemplo: D:\chromium\src
set /p "SRC=SRC> "
if "%SRC%"=="" goto :fim_erro
if not exist "%SRC%\v8\src\inspector\v8-runtime-agent-impl.cc" (
  echo [ERRO] Nao achei v8\src\inspector\v8-runtime-agent-impl.cc em:
  echo        %SRC%
  goto :fim_erro
)

echo.
echo Digite a pasta de BUILD (GN out). Enter = %SRC%\out\Privacy160
set /p "OUT=OUT> "
if "%OUT%"=="" set "OUT=%SRC%\out\Privacy160"
if not exist "%OUT%" (
  echo [ERRO] Pasta de build nao existe: %OUT%
  goto :fim_erro
)

echo.
echo Qual alvo recompilar?
echo   1 = v8          (component build - v8.dll)   [padrao]
echo   2 = chrome      (monolitico - chrome.dll)
echo   3 = so aplicar patch, SEM compilar
set /p "ALVO=Escolha 1/2/3> "
if "%ALVO%"=="" set "ALVO=1"
if "%ALVO%"=="1" set "NINJA_TARGET=v8"
if "%ALVO%"=="2" set "NINJA_TARGET=chrome"
if "%ALVO%"=="3" set "NINJA_TARGET="
if not "%ALVO%"=="1" if not "%ALVO%"=="2" if not "%ALVO%"=="3" (
  echo [ERRO] Opcao invalida.
  goto :fim_erro
)

if not "%NINJA_TARGET%"=="" if not defined NINJA (
  if exist "%SRC%\third_party\ninja\ninja.exe" set "NINJA=%SRC%\third_party\ninja\ninja.exe"
)
if not "%NINJA_TARGET%"=="" if not defined NINJA (
  echo [ERRO] Precisa de autoninja/ninja no PATH para compilar.
  echo Abra o terminal do depot_tools e rode este .bat de novo,
  echo ou escolha opcao 3 (so patch).
  goto :fim_erro
)

echo.
echo ------------------------------------------------------------
echo ISTO VAI PATCHAR O V8 (mascara CDP / hasCDP), nao e build limpo.
echo SRC    = %SRC%
echo OUT    = %OUT%
echo ALVO   = %NINJA_TARGET%
echo ------------------------------------------------------------
set /p "OK=Confirma patch (+ compile se escolheu 1/2)? (S/N)> "
if /I not "%OK%"=="S" (
  echo Cancelado.
  goto :fim_ok
)

echo.
echo [1/2] Aplicando patch no source...
%PY% "%APLICAR%" "%SRC%"
if errorlevel 1 (
  echo [ERRO] Falha ao aplicar o patch.
  goto :fim_erro
)
echo Patch OK.

if "%NINJA_TARGET%"=="" (
  echo.
  echo Patch aplicado. Compilacao pulada (opcao 3).
  echo Depois: autoninja -C "%OUT%" v8
  goto :depois
)

echo.
echo [2/2] Compilando %NINJA_TARGET% ...
echo Comando: %NINJA% -C "%OUT%" %NINJA_TARGET%
%NINJA% -C "%OUT%" %NINJA_TARGET%
if errorlevel 1 (
  echo.
  echo [ERRO] Compilacao falhou.
  echo Tente de novo com opcao 2 (chrome) se "v8" nao existir no seu GN.
  goto :fim_erro
)

:depois
echo.
echo ============================================================
echo   CONCLUIDO
echo ============================================================
echo.
echo 1. Feche o Meu Navegador Studio.
echo 2. Copie o binario novo do OUT para a pasta do motor Privacy160.
if exist "%OUT%\v8.dll" echo      ACHEI: %OUT%\v8.dll
if exist "%OUT%\chrome.dll" echo      ACHEI: %OUT%\chrome.dll
if exist "%OUT%\chrome.exe" echo      ACHEI: %OUT%\chrome.exe
echo 3. Abra perfil AVANCADO e teste hasCDP.
echo.
if defined DOC echo Guia: %DOC%
echo.
goto :fim_ok

:fim_erro
echo.
echo Deu erro. Leia a mensagem acima.
pause
exit /b 1

:fim_ok
pause
exit /b 0
