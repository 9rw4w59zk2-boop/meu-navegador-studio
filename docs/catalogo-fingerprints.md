# Catálogo de configurações do Studio 0.4.2

Os 2.000 registros originais ficam em `resources/fingerprints/dolphin-fingerprints-pool.json`. O importador verifica o SHA-256 `05b3937fc090e9f774aafdbc68c25865305cc9db4f135102d677b9505badd06b`. O catálogo mede o executável aprovado do Chromium 160.0.8176.0. O relatório detalhado contém a medição do motor, o índice e o resultado por registro.

## Seleção e persistência

No Normal, escolha **Novo perfil**. No Avançado, abra **Perfis → Criar em massa → Privacidade do perfil**. A seleção manual permite escolher uma referência. No Chromium 160 com limites individuais, a automática do Avançado agrupa por **pares CPU/RAM** já validados pelo motor (os mesmos 10 pares do editor Normal). Diferença só de janela não conta como identidade distinta. WebGL/WebGPU incompatíveis não inventam adaptador: ficam os do motor. Sem suporte a limites individuais, a deduplicação antiga (UA, WebGL, CPU, RAM e tela) permanece. Uma solicitação maior que as combinações distintas é recusada antes de gravar perfis.

Cada perfil novo guarda o ID da referência, o hash, a versão medida e o tamanho escolhido. A reabertura usa a escolha salva. As preferências explícitas do usuário continuam independentes. Uma preferência de abertura incompatível com o tamanho de janela é sinalizada na criação. A grade do Avançado pode reorganizar janelas quando o usuário a ativa.

## Adaptação

- O Studio mede os Client Hints e o User-Agent no JavaScript e no HTTP do motor selecionado. Registros incompatíveis com a plataforma ou a arquitetura são recusados. O arquivo fornecido traz Chrome 130–142 e não fornece Client Hints.
- O relatório compara WebGL 1 e 2, 38 limites do WebGL 2, os campos do adaptador WebGPU, o formato de apresentação e 31 limites WebGPU do original. As versões adaptadas usam o que o motor expõe. Informações protegidas permanecem indisponíveis. Um limite ausente não é anunciado.
- Na adaptação gráfica, CPU, RAM e monitor seguem o motor e as políticas explícitas do perfil. As dimensões da origem definem uma janela real que cabe na área de trabalho. Fontes, outros mecanismos gráficos, rede, permissões e seleção de idioma permanecem sob as políticas do usuário. O caminho existente para referências integralmente compatíveis continua aceitando os limites de hardware suportados pelo Chromium 160.
- Sob SOCKS5, **Região do perfil** permite consultar a região pelo proxy ou informar o idioma e o fuso manualmente. A consulta de região que exige um proxy impede a abertura sem a rota.

## Resultado local

| Chromium | Registros adaptáveis | Correspondências originais integrais | Tamanhos distintos de janela | Combinações nativas distintas nos campos do JSON |
|---|---:|---:|---:|---:|
| 160.0.8176.0 | 2.000 | 0 | 102 | 1 |

No Chromium 160, 766 registros excediam o `maxStorageBufferBindingSize` medido de 2.147.483.644 bytes. Todos pediam `maxInterStageShaderComponents`, ausente nas leituras. Em 123 registros a janela foi ajustada à área útil. Os resultados dependem da máquina e do motor. O critério de publicação pede dez combinações distintas nos campos de deduplicação observados ao abrir e reabrir os navegadores.

## Seleção individual no editor Normal

Em **Novo perfil → Fingerprint do catálogo → Fingerprint manual**, o editor compara os limites de CPU e memória pedidos pelo registro com a medição do motor local. Mostra a razão de uma recusa e impede a gravação se houver conflito com valores escolhidos em Hardware. A referência e os limites ficam associados ao UUID. Os perfis já cadastrados conservam suas preferências.

O Chromium 160 deste computador aceitou dez pares de limites (CPU/GiB): 2/4, 2/8, 4/4, 4/8, 6/8, 8/4, 8/8, 12/4, 12/8 e 16/8. Esses pares cobrem os campos de CPU e RAM de 1.903 registros. Outros 97 pedem contagens de CPU fora das opções do motor; 58 deles também ultrapassam a medição local. Os limites controlam a informação lida pela página, sem reservar CPU ou memória física.

O ensaio no Windows criou um perfil para cada par pelo editor. Em vinte aberturas, antes e depois de reiniciar o Studio, conferiu o UUID e os valores salvos, CPU e RAM no primeiro script e num worker, User-Agent HTTP e JavaScript, monitor, textura e renderizador WebGL 2 e limite de armazenamento WebGPU. Os dez pares persistiram. As capacidades gráficas continuam sendo medidas no motor. Na criação automática do Avançado, o motor informou uma combinação elegível e recusou o lote de dez. O teste de controle abriu dez referências explícitas com dez tamanhos de janela e observou uma única combinação de User-Agent, identificadores WebGL, CPU, RAM e monitor, em duas rodadas. O critério de publicação exigia dez e reprovou a candidata.

## Criação no Avançado

O editor Normal valida os limites de CPU e RAM escolhidos para um perfil. O lote automático, no Chromium 160, usa os pares CPU/RAM individuais suportados (até 10 nesta máquina). A contagem exibida é a de identidades de hardware distintas aplicáveis, sem contar só a janela. Quando o número pedido excede a capacidade, o Studio informa os dois números e recusa a criação antes de gravar os perfis. Cada perfil do lote grava o hardware escolhido antes de abrir o navegador.

No teste de controle do Chromium 160, um perfil Normal e um Avançado conservaram a mesma preferência explícita após reiniciar o Studio. O primeiro script da página e um worker dedicado observaram 4 CPUs e 8 GiB nos dois modos. Esse resultado verifica a aplicação de uma preferência já salva. O teste da criação automática conserva seu critério separado de dez configurações.

## Reprodução

- `npm run build` e `npm run test:modules`.
- `node scripts/conferir-catalogo-motores.mjs --saida relatorio.json` confere o executável aprovado. Informe um caminho de saída livre.
- `node tests/release-checks/catalog-manual-windows.mjs --source` verifica a criação individual e o reinício com o Chromium 160.
- `node tests/release-checks/catalog-windows.mjs --source --exigir-lote` mede as configurações em perfis isolados. O teste distingue abrir dez janelas e obter dez fingerprints diferentes. A seleção manual também é exercitada no Chromium 160.
- `node tests/release-checks/socks5-windows.mjs --source` e `node tests/release-checks/f5-presets-windows.mjs --source` verificam as rotas, o HTTPS, a recarga e as predefinições.
