# Experimento controlado da declaração de automação

Base: branch `fix/avancado-portas-cdp-individuais-160` e motor Privacy160 no Windows.

## Propósito
Separar a presença do argumento `--enable-automation` dos mecanismos necessários à
seleção de porta individual, isolamento de perfil, ownership do PID e conexão
`chromium.connectOverCDP`. **Não** altera as fingerprints e não tenta modificar
`navigator.webdriver` via JavaScript.

## Modos
- **Padrão (inalterado):** sem variável, a inicialização mantém `--enable-automation`.
- **Experimento explícito em laboratório:** iniciar somente uma instância isolada do Studio
  com `STUDIO_CDP_QA_OMIT_AUTOMATION=1`. Isso omite somente o argumento de declaração
  na estratégia de portas individuais do Avançado no Windows. Não altera o caminho de
  recuperação `STUDIO_CDP_RECOVERY=1`. Não habilitar essa variável na instalação
  principal ou publicar essa branch como atualização.

Comparar em diretórios temporários e mesma versão do Chromium, com as mesmas
configurações e página local. Verificar argumentos reais, valor observado do webdriver,
janela aberta/fechada, controle de abas, F5, Ao vivo, dez portas simultâneas,
colisões/recuperação e regressões. Anotar que um único valor JS não certifica
ausência de automação nem aprovação em sites terceiros.

## QA
`npm run typecheck`, `npm run build`, `npm run test:modules` e
`node --test tests/studio-automation-flag-comparison.test.mjs`.

A branch não foi homologada no Windows nem instalada por esta alteração.
Se o modo experimental falhar, voltar ao modo padrão removendo a variável.
