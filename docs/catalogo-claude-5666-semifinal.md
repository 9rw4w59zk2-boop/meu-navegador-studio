# Catálogo Claude 5.666 — pacote externo Chromium 160

Recebido e conferido em 2026-11-28. O ZIP fornecido pelo usuário contém
`fingerprints-chromium160.json` (5.666 entradas), backup byte-a-byte,
relatório e script de revisão.

## Manifesto para importação pelo Studio
O código existente `src/main/catalog-session.ts` reconhece **exatamente** os
seguintes arquivos na pasta `<UserData>/fingerprint-catalogs`:
- `dolphin-fingerprints-extended.json` — o conteúdo do arquivo revisado do Claude;
- `dolphin-fingerprints-extended.manifest.json` — manifesto abaixo.

```json
{"schema":1,"sha256":"9c46e738010758f13e67fa9b910956d2f23f8cfd33383ec1ea260d4393be62b1","count":5666}
```

SHA-256 do JSON revisado: `9c46e738010758f13e67fa9b910956d2f23f8cfd33383ec1ea260d4393be62b1`.
Tamanho exato: **48.036.396 bytes**.
SHA-256 do backup: `8318f04252eb67d39f74f4f98cc3f4648e0c01999e1d53d5653f7f18e23946f0`.
O arquivo externo não é armazenado nesta branch para evitar republicar
dados pesados de terceiros sem solicitação. A importação é local e opcional.

## Auditoria do arquivo recebido
- 5.666 registros nos dois JSONs.
- Diferenças estritamente nos campos: `useragent`, `browser.uaFullVersion.active`,
  `navigator.appVersion`, remoção do limite `webgpu.value.limits.maxInterStageShaderComponents`,
  e novos metadados de histórico/revisão/verificação.
- Original do User-Agent preservado em `historical.useragent`.
- Relatório Claude: 221 CPU fora dos controles e 4 telas menores que 640×480,
  **225 ainda incompatíveis** com as restrições atuais.
- A regra atual do Studio admite UAs reduzidos compatíveis com o motor;
  isto não prova correspondência dos demais campos com o hardware medido.

## Regras da semifinal
Manter os limites de criação atuais (Normal e Avançado).
Não modificar o motor Chromium 160, o JSON interno de 2.000 nem dados de perfis.
A aplicação do JSON externo exige medição real no Windows.
**Não declarar homologação nem que verificadores externos aprovaram a configuração.**

## QA obrigatório
1. Em instalação experimental separada, conferir o SHA-256 do JSON externo.
2. Copiar somente o JSON externo e o manifesto para `fingerprint-catalogs` do UserData **do laboratório**.
3. Conferir que `checkCatalog` lista 5.666 referências e registra motivos de incompatibilidade.
4. Selecionar um registro compatível em cada modo, verificar configuração salva,
   leitura real do perfil e persistência após reinício.
5. Confirmar os limites experimentais atuais e que o Studio principal permanece intacto.
