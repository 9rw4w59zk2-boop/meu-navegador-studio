# Meu Navegador Studio 1.0.0 — atualização da instalação existente

Este branch prepara a **mesma identidade de aplicação** (appId
`MeuNavegador.Studio`) e versão `1.0.0`, para gerar no Windows um
instalador NSIS de substituição da instalação atual.

## Pré-requisitos para o kit de atualização local
- A instalação existente em
  `%LOCALAPPDATA%\Meu Navegador Studio` com motor Privacy160 aprovado.
- Os arquivos `chrome.exe`, `content.dll` e `v8.dll` precisam coincidir
  com os hashes do catálogo aprovado; caso contrário o kit não inicia a instalação.
- Node.js 22+, Git, npm, espaço para recompilação e backup.
- Arquivo JSON revisado com 5.441 registros e seu manifesto SHA-256.

## O que o build inclui
- Base Grok e interface com Privacidade e Fingerprint separados.
- A configuração `Privacidade reforçada` no Avançado corresponde à
  referência Normal aprovada.
- `resources/fingerprints/dolphin-fingerprints-extended.json` e manifesto
  no instalador; na ausência de catálogo importado pelo usuário, o Studio
  usa a cópia embutida. Não sobrescreve o catálogo existente no UserData.
- O Chromium 160 **não é recompilado nem substituído** na atualização local.
  O pacote é direcionado à máquina que já possui o motor aprovado.

## Fluxo do kit de atualização
1. Verifica motor e JSON por SHA-256.
2. Clona esta branch e copia o JSON e o manifesto para a fonte.
3. Executa `npm ci`, `typecheck`, `build` e testes específicos.
4. Gera NSIS x64 utilizando configuração de atualização `update-only`
   (não roda `afterPack` nem o instalador de motor, pois o motor já existe).
5. Antes de abrir o NSIS, copia os dados pessoais para uma pasta de backup
   separada, sem apagar originais.
6. Abre o instalador com appId e executável iguais à instalação anterior.

**Este é um caminho de atualização local, não uma Release pública
homologada.** Para publicação automática pelo botão Atualizar, ainda é
necessário publicar instalador oficial, metadados `latest.yml`, validar
assinaturas e comportamento do atualizador, e concluir QA de migração.
Nenhum script deve publicar release sem essas validações.
