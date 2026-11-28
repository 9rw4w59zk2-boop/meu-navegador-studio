# Catálogo Claude Chromium 160 — 5.441 registros após poda

Fonte: `fingerprints-chromium160.zip` enviado pelo usuário, com 5.666 registros revisados.
A pedido do usuário, remover apenas 225 registros incompatíveis com os controles de CPU/resolução.
**Não editar os 5.441 registros preservados.**

## Resultado
- 5.666 originais
- 221 descartados com CPU fora das opções do Studio (1–12 ou 16)
- 4 descartados com resolução abaixo de 640×480
- 5.441 restantes, com IDs originais `studioId` preservados
- Nenhum homologado no Chromium real ainda

Arquivo de importação local: `dolphin-fingerprints-extended.json`.
Manifesto correspondente: `dolphin-fingerprints-extended.manifest.json`:

```json
{"schema":1,"sha256":"7c445009a4586a0950adc5c77f74f2a406a86ae416dc83316cf966ab179a1c84","count":5441}
```

## Compatibilidade com a versão do Grok

A rotina `assessPool` originalmente gerava identificadores pela posição no arquivo.
**Após remover registros, isso faria perfis existentes referenciarem dados errados.**
Agora, a versão semifinal usa `studioId` (quando válido), preservando os IDs
originais, inclusive gaps entre dolphin-0001 e dolphin-5666.
O catálogo interno de 2.000 mantém fallback para o formato antigo, com IDs por índice.

O `src/main/catalog-session.ts` reconhece o catálogo ampliado local por manifesto
com `count` e SHA-256 específicos, sem depender do hash fixo do catálogo interno.
Os limites originais de criação dos modos Normal e Avançado permanecem.
O cache das medições invalida mudanças em v8.dll/content.dll/JSON.

## Teste em Windows
1. Usar **apenas** uma cópia experimental do Studio compilada desta branch semifinal
   após o commit da correção dos IDs estáveis, **não a cópia antiga do Grok**.
2. Extrair o ZIP de teste enviado ao usuário.
3. Copiar `dolphin-fingerprints-extended.json` e
   `dolphin-fingerprints-extended.manifest.json` para
   `<UserData do laboratório>/fingerprint-catalogs`.
4. Abrir catálogo no Normal e no Avançado; confirmar `total=5441`, `versão=160.0.8176.0`.
5. Selecionar uma referência permitida; verificar identidade salva, observada e
   persistência após reiniciar. Verificar também que seleção automática respeita
   os limites de lote da semifinal.
6. Em erro, fechar laboratório e remover apenas os dois arquivos adicionados
   na sua pasta experimental `fingerprint-catalogs`.

**Não mover arquivos para o UserData principal; não alterar DLLs nem motor.**
Não há garantia de equivalência WebGL/WebGPU do hardware real.
