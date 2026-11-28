# Diagnóstico de sinais associados a Jungle e Diver (Modo Avançado)

A exportação **Modo Avançado → Perfis → Salvar relatório das fingerprints** inclui agora
`profiles[].automationDiagnostics` para cada perfil do catálogo:
- `control`: flags de inicialização (somente nomes/booleanos, sem portas ou URLs)
- `observed.webdriver`: leitura real da página, ou `null` quando indisponível
- `signals`: flags e propriedades com presença, ausência ou desconhecido
- `interpretation` e `limitations`: conclusões limitadas às evidências observadas

Esse registro não é um resultado de IPhey. **Jungle e Diver são rótulos externos**;
não existe correspondência validada entre cada rótulo e uma API/flag específica.
Uma leitura de webdriver=false não prova ausência de automação.

## Escopo e segurança
Não há alterações em argumentos de lançamento, CDP, Playwright, scripts de página,
proxies, WebGL, WebGPU, fingerprints, seletores de perfil ou políticas de privacidade.
Não são coletados endpoints CDP, portas, URLs nem credenciais.

## Validação
Em ambiente Windows isolado, com Chromium 160 aprovado:
`npm ci`, `npm run typecheck`, `npm run build`, `npm run test:modules`;
abrir um perfil experimental de catálogo, exportar o relatório e confirmar que
`automationDiagnostics.observed.webdriver` corresponde à leitura da página e
que `automationDiagnostics.control` corresponde às flags de spawn.
Confirmar que a abertura, Ao vivo, F5 e controle de abas não sofreram regressão.
Não instalar na versão principal nem declarar Jungle/Diver resolvidos só com este relatório.
