# Recompilar Chromium 160 — máscara CDP (`Runtime.enable` / `hasCDP`)

## Por que precisa mexer no motor (e não só no Studio)

O modo **Avançado** liga CDP (`--remote-debugging-port` + Playwright `connectOverCDP`) para Ao vivo, F5, abas e SOCKS.

Quando o cliente CDP manda `Runtime.enable`, o **próprio Chromium (V8 inspector em C++)** muda o comportamento de `console.*`: serializa mensagens e avalia getters de `Error.stack`. Scripts de fingerprint (CreepJS / IPhey / DataDome) usam isso e marcam `hasCDP: true`.

- **JS no Studio / inject / flag de linha de comando não desfaz isso.** O vazamento está dentro do binário do motor.
- **Modo Normal** não abre CDP → o leak não dispara → passa limpo.
- Anti-detect (Dolphin / Incogniton) resolvem **patchando o Chromium** (ou um cliente CDP que nunca deixa `Runtime.enable` ativo). Por isso recompilamos.

Butterfly / jungle ficam para depois; este pacote ataca só o vetor CDP/`Runtime.enable`.

## O que o patch faz

Arquivos:

- `v8/src/inspector/v8-runtime-agent-impl.cc`
- `v8/src/inspector/v8-runtime-agent-impl.h`

Efeito:

1. `enabled()` sempre `false` para quem consulta o estado do Runtime agent.
2. `messageAdded` **não** chama `reportMessage` → sem `Runtime.consoleAPICalled` com preview que avalia getters.
3. `addBindings` retorna cedo → menos superfície de binding CDP.

CDP continua existindo (portas, `Page.*`, `Target.*`, etc.). O que some é o comportamento que os sites usam para provar “tem CDP ligado”.

**Efeito colateral esperado:** eventos de console via CDP (`page.on('console')`) deixam de chegar. Ao vivo / F5 / abas / navigate / evaluate não dependem disso no Studio.

**Isto não é o script de `content.dll` (geo).** O geo patch só relinka `content.dll`. Aqui o objeto é V8 inspector → precisa rebuild do alvo que contém esses `.cc`.

## Jeito fácil (recomendado)

No Windows, dois cliques em:

`scripts/COMPILAR-MASCARA-CDP.bat`

Ele pergunta a pasta do Chromium (`SRC`) e a pasta `out`, aplica o patch e roda o ninja.  
Leia também: `entregas/LEIA-ME-MASCARA-CDP.txt`.

## Passo a passo manual (Windows, árvore Chromium 160 / Privacy160)

Pré-requisitos: mesma toolchain que você já usa para Privacy160 (`depot_tools`, GN out homologado, Ninja).

```bat
:: 1) Apontar para a raiz do source (pasta que contém v8\ e out\)
set SRC=D:\chromium\src
set OUT=%SRC%\out\Privacy160

:: 2) Aplicar o patch (modo seguro por marcadores de função)
cd /d C:\caminho\meu-navegador-studio
python scripts\aplicar-patch-cdp-runtime.py %SRC%

:: Opcional: só validar
python scripts\aplicar-patch-cdp-runtime.py %SRC% --dry-run

:: Se preferir o .patch literal (pode falhar se linhas divergirem):
python scripts\aplicar-patch-cdp-runtime.py %SRC% --force-git-apply
```

Arquivo de referência: `resources/native/chromium160-cdp-runtime-enable.patch`

```bat
:: 3) Rebuild incremental do que embute o inspector
:: Component build típico:
autoninja -C %OUT% v8

:: Se o Privacy160 for monólito / chrome.dll único, use o alvo do seu GN, por exemplo:
:: autoninja -C %OUT% chrome
:: ou o target oficial do pacote Privacy160 que gera chrome.exe / content shell.
```

Depois de compilar, **substitua no pacote do engine** os binários gerados (em component build costuma ser `v8.dll` + deps; em static, o `chrome.dll` / executável do Privacy160). Não misture com a `content.dll` só do patch de geo — são entregas diferentes.

## Como validar (Windows)

1. Troque o motor do Studio pelo build novo.
2. Abra um perfil **Avançado** (com CDP / Ao vivo).
3. No mesmo site que mostrava `hasCDP: true`, recarregue.
4. Esperado: `hasCDP: false` (ou equivalente), `hasWebdriver` continua false se `--enable-automation` já estiver fora.
5. Confirme Ao vivo, F5 e abas ainda respondem.

## O que isto NÃO resolve

- Alerta **jungle** / **butterfly** (outros sinais; tratamos depois).
- Fingerprint WebGL/WebGPU / UA inconsistente.
- Sites que usarem **novos** métodos CDP além do `Runtime.enable` (cat-and-mouse).

## Arquivos deste pacote

| Arquivo | Função |
|---------|--------|
| `resources/native/chromium160-cdp-runtime-enable.patch` | Diff de referência |
| `scripts/aplicar-patch-cdp-runtime.py` | Aplica no source (recomendado) |
| `docs/recompilar-cdp-runtime.md` | Este guia |
