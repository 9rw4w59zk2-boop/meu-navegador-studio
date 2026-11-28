# Diagnóstico de paridade entre Normal e Avançado

Branch de diagnóstico, sem modificar políticas aplicadas nem a instalação principal.

## Como usar

1. Mantenha salvo no Normal o perfil com **WebGL Metadata = Mask**, **WebGL Image = Off**, Canvas e Audio Noise, WebGPU Real e WebRTC UDP restrito.
2. Abra o Studio compilado da branch de diagnóstico.
3. Acesse **Modo Avançado → Perfis → Comparar Normal / Avançado**.
4. Salve o arquivo JSON e consulte `reference` e `advanced[].differences`.

A referência selecionada é o **primeiro** perfil Normal com identidade manual e WebGL Mask. Quando existir mais de um, o JSON apresenta `referenceCandidates`: confira qual corresponde à sessão que obteve resultado verde. Se não houver referência com Mask, o relatório não fabrica uma comparação.

O relatório é declarativo: lê as políticas armazenadas no banco, sem iniciar navegadores, alterar perfis ou consultar serviços externos. Não registra um valor como observado no Chromium sem uma medição efetiva. Os valores WebGL de rótulos declarados têm prioridade de lançamento sobre a política Mask, e essa diferença aparece como `webglMetadata: declared` versus `mask`. Para verificar valores efetivamente expostos no Avançado, use separadamente **Salvar relatório das fingerprints** com o perfil aberto.

## Próxima etapa

Precisamos de uma medição real da mesma política em ambos os modos, preservando a ausência de CDP no Normal. A leitura estática não prova nem descarta a origem dos sinais Jungle/Diver e não altera seus classificadores. Não lançar instalador com base apenas nos testes de unidade.
