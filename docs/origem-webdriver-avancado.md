# Origem observável de navigator.webdriver no Avançado

No Chromium, `--remote-debugging-port=0` ativa `navigator.webdriver`. Isso é documentado no MDN (https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver) e no Chrome Launcher (https://github.com/GoogleChrome/chrome-launcher/blob/main/docs/chrome-flags-for-tools.md).

O caminho de navegação do Studio Avançado usa `--remote-debugging-port=0` para publicar um endpoint efêmero em DevToolsActivePort e depois conecta `chromium.connectOverCDP(endpoint)`. Esse mecanismo explica por que nos ensaios de 28/11/2026 `observed.webdriver` foi `true` em Teste 1 e Teste 2.

Esta branch adiciona somente evidências sanitizadas ao relatório existente **Salvar relatório das fingerprints**: `profiles[].launch.control` contém `remoteDebuggingAutoPort`, `remoteDebuggingPipe`, `headless`, `enableAutomation`, `cdPConnection` e `expectedWebdriverFromChromiumFlags`. O valor realmente lido fica em `profiles[].observed.webdriver`. O campo `expectedWebdriverFromChromiumFlags` é uma previsão técnica e **não substitui a observação real**. Nenhuma porta, token ou URL de depuração é exportada.

Nenhum mecanismo de inicialização, Playwright/CDP, controle de abas ou fingerprint foi alterado.

Critério de QA: Windows/Chromium 160 aprovado; typecheck/build/testes; perfil do Avançado aberto em laboratório; JSON com `launch.control.remoteDebuggingAutoPort=true` e `observed.webdriver=true`. Esse resultado diagnostica uma origem de automação; não determina isoladamente os classificadores Jungle ou Diver, nem justifica ignorá-los. O Normal continua como modo de navegação sem controlador.

Não modificar a instalação principal ou os perfis existentes para coletar a evidência.
