@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title Meu Navegador Studio - Mascarar CDP (hasCDP)

:: Pasta deste .bat = ...\meu-navegador-studio\scripts
set "SCRIPT_DIR=%~dp0"
set "REPO_DIR=%SCRIPT_DIR%.."
set "APLICAR=%REPO_DIR%\scripts\aplicar-patch-cdp-runtime.py"
set "PATCH=%REPO_DIR%\resources\native\chromium160-cdp-runtime-enable.patch"

echo.
echo ============================================================
echo   MASCARA CDP - Meu Navegador Studio (Chromium 160)
echo ============================================================
echo.
echo Este .bat faz 2 coisas automaticas:
echo   1) Aplica o patch no codigo-fonte do Chromium
echo   2) Recompila o V8 / chrome (ninja)
echo.
echo VOCE PRECISA TER NO PC (igual quando compilou o Privacy160):
echo   - Pasta do source Chromium 160  (tem a pasta "v8" dentro)
echo   - Pasta de build (ex: out\Privacy160)
echo   - depot_tools no PATH (autoninja / ninja)
echo   - Python instalado
echo.
echo Se voce NAO tem essa arvore do Chromium, pare aqui:
echo este passo so funciona na maquina de compilacao do motor.
echo.
pause

if not exist "%APLICAR%" (
  echo [ERRO] Nao achei: %APLICAR%
  echo Coloque este .bat dentro da pasta scripts do projeto Studio
  echo ou rode a partir do zip descompactado completo.
  goto :fim_erro
)
if not exist "%PATCH%" (
  echo [ERRO] Nao achei o patch: %PATCH%
  goto :fim_erro
)

:: ---- Python ----
set "PY="
where py >nul 2>&1 && set "PY=py -3"
if not defined PY where python >nul 2>&1 && set "PY=python"
if not defined PY (
  echo [ERRO] Python nao encontrado. Instale Python 3 e marque "Add to PATH".
  goto :fim_erro
)

:: ---- Caminhos ----
echo.
echo Digite o caminho da pasta SRC do Chromium
echo (a pasta que contem as pastas "v8" e "out"):
echo Exemplo: D:\chromium\src
set /p "SRC=SRC> "
if "%SRC%"=="" goto :fim_erro
if not exist "%SRC%\v8\src\inspector\v8-runtime-agent-impl.cc" (
  echo [ERRO] Nao achei v8\src\inspector\v8-runtime-agent-impl.cc em:
  echo        %SRC%
  echo Confira se e a pasta "src" do Chromium 160.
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
echo   1 = v8          (component build - gera v8.dll)   [padrao]
echo   2 = chrome      (build monolitico / chrome.dll)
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

echo.
echo ------------------------------------------------------------
echo SRC    = %SRC%
echo OUT    = %OUT%
echo ALVO   = %NINJA_TARGET%
echo ------------------------------------------------------------
echo.
set /p "OK=Confirma? (S/N)> "
if /I not "%OK%"=="S" (
  echo Cancelado.
  goto :fim_ok
)

echo.
echo [1/2] Aplicando patch...
%PY% "%APLICAR%" "%SRC%"
if errorlevel 1 (
  echo [ERRO] Falha ao aplicar o patch.
  goto :fim_erro
)
echo Patch OK.

if "%NINJA_TARGET%"=="" (
  echo.
  echo Patch aplicado. Voce escolheu NAO compilar agora.
  echo Depois rode: autoninja -C "%OUT%" v8
  goto :depois
)

:: ---- Ninja ----
set "NINJA="
where autoninja >nul 2>&1 && set "NINJA=autoninja"
if not defined NINJA where ninja >nul 2>&1 && set "NINJA=ninja"
if not defined NINJA if exist "%SRC%\third_party\ninja\ninja.exe" set "NINJA=%SRC%\third_party\ninja\ninja.exe"
if not defined NINJA (
  echo [ERRO] autoninja/ninja nao esta no PATH.
  echo Abra o "Developer Command Prompt" / terminal com depot_tools
  echo que voce usa para compilar o Privacy160 e rode este .bat de novo.
  goto :fim_erro
)

echo.
echo [2/2] Compilando %NINJA_TARGET% (pode demorar)...
echo Comando: %NINJA% -C "%OUT%" %NINJA_TARGET%
%NINJA% -C "%OUT%" %NINJA_TARGET%
if errorlevel 1 (
  echo.
  echo [ERRO] Compilacao falhou.
  echo Se o alvo "v8" nao existir no seu GN, rode de novo e escolha 2 (chrome).
  goto :fim_erro
)

:depois
echo.
echo ============================================================
echo   PRONTO - patch aplicado
echo ============================================================
echo.
echo PROXIMO PASSO MANUAL (obrigatorio):
echo   1. Feche o Meu Navegador Studio.
echo   2. Copie os binarios novos do OUT para a pasta do motor Privacy160
echo      que o Studio usa (onde esta o chrome.exe do Chromium 160).
echo.
echo   Procurando arquivos gerados...
if exist "%OUT%\v8.dll" echo      ACHEI: %OUT%\v8.dll
if exist "%OUT%\chrome.dll" echo      ACHEI: %OUT%\chrome.dll
if exist "%OUT%\chrome.exe" echo      ACHEI: %OUT%\chrome.exe
echo.
echo   Em build component: costuma ser v8.dll (+ deps se o ninja pedir).
echo   Em build monolitico: costuma ser chrome.dll / chrome.exe.
echo.
echo   3. Abra um perfil AVANCADO e teste o site do hasCDP.
echo      Esperado: hasCDP false. Ao vivo / F5 / abas devem continuar.
echo.
echo Guia completo: %REPO_DIR%\docs\recompilar-cdp-runtime.md
echo.
goto :fim_ok

:fim_erro
echo.
echo Deu erro. Leia a mensagem acima.
echo Se precisar, abra docs\recompilar-cdp-runtime.md
pause
exit /b 1

:fim_ok
pause
exit /b 0
