# Experimento Puppeteer Core + Chromium 160

Este protótipo é **isolado** do Meu Navegador Studio. Ele não substitui o
Playwright, não lê bancos de perfil, não importa fingerprints e não atualiza
qualquer instalação. A biblioteca é `puppeteer-core@25.19.0`, que não baixa
outro Chrome automaticamente.

## Execução no Windows

Abra um PowerShell em `experiments/puppeteer-lab`.

```powershell
npm.cmd install --ignore-scripts --no-audit --no-fund
npm.cmd test
$env:STUDIO_QA_CHROME_EXE = 'C:\\CAMINHO\\DO\\CHROMIUM160\\chrome.exe'
$env:STUDIO_QA_REPORT_PATH = Join-Path $PWD 'resultado-puppeteer.json'
npm.cmd run smoke
```

Substitua o caminho pelo **chrome.exe real do motor de laboratório já aprovado**,
sem adivinhar nem copiar a instalação principal. Use uma pasta de trabalho
separada e preserve as ACLs do sandbox no Windows. O script exige a versão
`160.0.8176.0` e grava o SHA-256 de seu executável.

O teste cria um perfil temporário fora do Studio, hospeda uma página
**apenas em 127.0.0.1**, abre um Chromium visível, navega em duas abas,
alterna para a primeira, recarrega uma vez, fecha a segunda e encerra tudo.
Gera um JSON com `status`, versão, hash, eventos, recarregamentos e limpeza.
O navegador pode exibir automação porque Puppeteer usa mecanismos de controle
de navegador. Não se tenta alterar os sinais de automação.

`npm test` verifica somente a sintaxe. **Não** comprova execução de Chromium.

## Critérios de aceitação

- `status: pass`, `reloads: 1`, duas abas com `ok: true`
- `cleanup: temporary-data-removed`
- sem instâncias temporárias remanescentes
- o Studio normal e a instalação principal permanecem intactos

Nenhuma implementação de **Ao vivo**, F5 da UI, proxies, catálogo de
fingerprints, múltiplos perfis ou inspeção foi feita aqui. A prova de conceito
apenas valida as primitivas de controle de abas e recarregamento; paridade
de funcionalidades exigiria uma etapa separada. Puppeteer não garante
resultados de IPhey/Pixelscan e este experimento não mede nem altera
mecanismos de detecção.
