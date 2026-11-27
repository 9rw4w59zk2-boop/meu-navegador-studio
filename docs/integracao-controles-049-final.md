# Integração do pacote único sobre 850ab5b

A integração preserva o lançamento existente. Foram aproveitados o túnel direto e a regra TCP do pacote. A resolução DNS personalizada continua valendo também no intermediário direto. O modo Somente proxy ainda exige uma rota externa. Falhas do proxy configurado não ativam o túnel direto.

| Recurso | Resultado em Chromium 160.0.8176.0 no Windows |
|---|---|
| Portas de destino TCP | Normal e Avançado recusaram a porta com e sem SOCKS5 externo. O observador na porta permitida continuou acessível. No controle direto sem a regra, a página alcançou a segunda porta. Com o proxy externo, o servidor de saída não recebeu tentativas na porta bloqueada. O alcance se limita ao TCP encaminhado pelo intermediário do perfil. |
| Normal → Avançado | A cópia conservou a identidade manual e as políticas de mídia após reiniciar a central. A página observou CPU 4, RAM 4, francês, Europe/Paris, janela 1024 × 680, WebRTC bloqueado e DNT em HTTP e JS. O cookie primário foi entregue e o de terceiro foi bloqueado. A lista de portas copiada também funcionou no destino. A cobertura demonstra os valores exercitados; os cookies de sessão, a rota e as decisões por origem continuam específicos de cada perfil. |
| Client Rects | Num documento de teste, sem a extensão, Element e Range sobre conteúdo oculto devolveram (0, 0, 0, 0) e zero fragmentos. Com o script original do ZIP devolveram (0, 0.0146484375, 0.0185546875, 0) e ainda zero fragmentos. A extensão candidata não foi incorporada. Foi adicionado um teste de regressão para ambos os modos, que também verifica seleção de texto internacional. Noise continua indisponível. |
| Regressões | Três rotas SOCKS5 locais independentes, recusa de autenticação, HTTPS, predefinições, F5 fixo e aleatório e Ao vivo passaram. O Avançado manteve dez janelas. O teste do Inspector Normal completou dois ciclos de dez aberturas, verificações e fechamentos. A falha de carga da rodada anterior não reapareceu nesta execução. |

WebRTC oferece as políticas nativas de interface e transporte. Não foi demonstrado suporte a IP ICE manual arbitrário. MAC e nome do computador não têm um controle por perfil comprovado para páginas comuns. Audio Noise e o efeito adicional de WebGL Metadata Mask permanecem com as limitações de medição registradas na integração anterior. Não foram testados STUN/TURN públicos, UDP global nem todos os serviços externos.

TypeScript, build e interface passaram. Os testes usaram a fonte e catálogos sintéticos. A release e o instalador de distribuição ficaram pendentes pelo requisito de Client Rects.
