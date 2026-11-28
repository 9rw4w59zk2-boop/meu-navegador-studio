# Teste isolado: hasCDP sem `Runtime.enable` (Playwright)

**Isto NÃO altera o Meu Navegador Studio.**  
É uma pasta separada, com `playwright-core` próprio + patch [Rebrowser](https://github.com/rebrowser/rebrowser-patches).

## Ideia

No modo Avançado o Studio usa Playwright via CDP. O Playwright manda `Runtime.enable`, e alguns sites marcam `hasCDP`.

Este experimento aplica o patch Rebrowser **só aqui** e mede probes locais de hasCDP:

1. Com patch (padrão) — evita `Runtime.enable` persistente  
2. Sem patch (`REBROWSER_PATCHES_RUNTIME_FIX_MODE=0`) — comportamento antigo  

Se no (1) `hasCDP` cair e no (2) subir, vale integrar depois no Studio.

## Windows (simples)

1. Clone/baixe esta branch do GitHub  
2. Abra Prompt na pasta:

```bat
cd experimentos\teste-hascdp-sem-runtime-enable
FAZER-TESTE.bat
```

Ou:

```bat
npm run setup
node teste.mjs --chrome "%LOCALAPPDATA%\Meu Navegador Studio\managed-engines\privacy160-XXXX\chrome.exe"
```

Comparar com leak:

```bat
set REBROWSER_PATCHES_RUNTIME_FIX_MODE=0
node teste.mjs --chrome "CAMINHO\chrome.exe"
```

## Resultado

Gera `ultimo-resultado.json` com:

- `result.hasCDP`
- `result.classicStack` / `proxyOwnKeys` / `errorName`
- `verdict`

## Importante

- Versão do Playwright neste teste: **1.64.1** (suportada pelo Rebrowser). O Studio continua em 1.65.1.  
- Passar no probe local **não** garante o site IPhey/outro; é o primeiro filtro.  
- Jungle / butterfly ficam fora deste experimento.
