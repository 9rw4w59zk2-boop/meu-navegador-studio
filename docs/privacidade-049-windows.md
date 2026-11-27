# Controles de privacidade do Studio 0.4.9 no Windows

## Origem e recuperação

A base utilizada foi a árvore de trabalho Grock 5, identificada pelo package.json como meu-navegador-studio 0.4.9. A pasta recebida não tinha histórico Git. O checkpoint local da fonte é 32ad07a e a integração está na branch integracao/privacidade-049. O SHA-256 do ZIP de origem que acompanha a pasta é 5A138C873083174C25A9A1E96E7A78CA9F582A3020D5C65622EB89A39FD02939. A cópia de desenvolvimento e o bundle de recuperação ficam ao lado da fonte original. Os ensaios usaram catálogos sintéticos separados da instalação pessoal.

## Controles e cobertura

| Recurso | Situação nesta candidata |
|---|---|
| Predefinições | A criação Normal passou a usar a biblioteca de predefinições do Avançado. Os dois editores reutilizam o mesmo formulário de manutenção. O padrão automático governa novas criações do Avançado. No Normal, a seleção é explícita. O teste Windows criou a predefinição no Normal e recuperou a política do perfil após reiniciar. |
| WebRTC | Real, restrição de UDP fora do proxy, Desativado, Somente proxy e herança da rota usam as políticas existentes. Retirar uma rota obrigatória agora preserva a política e informa o conflito. A página controlada confirmou que o construtor RTCPeerConnection foi bloqueado nos dois modos. A configuração do proxy tem precedência sobre Real. A restrição de UDP não bloqueia todo o UDP do computador. Os modos Altered e IP manual não foram implementados. A chamada STUN/TURN ponta a ponta não foi homologada. |
| Canvas | Off mantém o comportamento nativo. Noise e Block já existiam. A página de teste confirmou o bloqueio de leitura nos dois modos de trabalho. |
| WebGL Image e WebGL Info | Já havia seleção Noise/Off e controles de divulgação no editor Normal. Os modos de leitura e a identificação gráfica declarada não provam emulação de outra GPU. Os quatro rótulos manuais e os formatos gráficos não foram homologados individualmente nos dois modos. |
| WebGPU | O formulário compartilhado passou a expor Real, Reduzido e Bloquear. Reduzido usa a política gráfica compartilhada do motor. Com bloqueio solicitado, a página ficou sem adaptador nos dois modos. A comparação completa entre adaptadores com Real e Reduzido permanece pendente. |
| Client Rects | A geometria necessária para edição continua nativa. Sem modo geral de Noise comprovado. |
| CPU, RAM, resolução | Os limites de divulgação e o editor de resolução já existiam. A abertura rápida deixou de copiar a dimensão solicitada para o campo de medição. A versão informada pelo controle passa a vir do processo conectado. A compatibilidade de cada valor manual no Avançado continua sem homologação. |
| Idioma e fuso | As configurações regionais manuais e por rota já existiam. Não foi feita uma comparação de todos os idiomas, fusos e provedores em ambos os modos. |
| Geolocalização | O formulário compartilhado oferece preservar as permissões, perguntar e bloquear. A abertura rápida aplica o bloqueio nas preferências antes da navegação. O teste confirmou denied na página nos dois modos. Coordenadas manuais por perfil e localização física não foram comprovadas. |
| Fontes | A base contém redução das fontes expostas e opções de famílias no Normal. O formulário compartilhado usa a opção de redução existente. A lista arbitrária de fontes por perfil não foi homologada. |
| Áudio | Real/Off, Noise e Block já existiam. Não houve medição de cada caminho de áudio nesta execução. |
| Mídia | O Avançado agora interrompe a abertura quando não consegue aplicar um bloqueio obrigatório de câmera ou microfone. O teste de falha cobre essa decisão. O Normal já oferecia quantidades de dispositivos sintéticos e controle de permissões. Não foi validada a paridade com a configuração manual do Avançado. |
| MAC e nome de dispositivo | Sem controle adicionado. O editor explica o alcance das APIs de páginas comuns e o efeito de permissões sobre rótulos de mídia. |
| Acesso à rede local | A nova política controla três permissões do Chromium por perfil. Na página local, local-network, loopback-network e local-network-access retornaram denied nos dois modos. O serviço restaura os valores anteriores; exceções por origem incompatíveis impedem a aplicação. O ensaio mediu permissões, sem varrer portas nem medir todos os protocolos. |
| Instrumentação | Removidos a sobrescrita JavaScript de webdriver e o argumento para esconder AutomationControlled. O diagnóstico não exige um valor específico. O processo de depuração usado pelo Avançado solicita loopback e dispensa a autorização global de origens. |

## Verificações

TypeScript, build e 92 testes de módulos passaram. O teste React do Studio utilizou Chromium 160 e serviços sintéticos. O ensaio real de SOCKS5 confirmou três saídas distintas no Avançado, DNS pelo gateway, persistência, três saídas simultâneas no Normal e erro de autenticação sem saída direta. O mesmo ensaio verificou a normalização HTTPS. O teste do Inspector confirmou duas rodadas de dez janelas. O ensaio de F5 verificou a abertura do painel Ao vivo, recarga fixa e aleatória e a medição de Canvas, WebGPU e localização depois do reinício. O lote Avançado usou páginas locais.

Houve timeouts de abertura e de navegação em execuções concorrentes. As verificações direcionadas passaram nas repetições. A causa de todos os timeouts não foi demonstrada. Um erro de primeira abertura, reproduzido com a política de localização, foi corrigido criando o diretório pai antes de gravar o registro de restauração. Uma falha no teste de migração com o caminho temporário abreviado do Windows passou ao usar um caminho canônico, mantendo a validação de diretórios do programa.

Não há aprovação para publicação integral. O histórico de testes desta execução está em D:\MeuNavegadorLab\qa160\studio049-privacy.

## Arquivos da integração

- docs/privacidade-049-windows.md
- scripts/deliver-fonte.mjs
- src/main/advanced/index.ts
- src/main/advanced/native-profiles.ts
- src/main/external-engine.ts
- src/main/index.ts
- src/main/media-permissions.ts
- src/main/normal-inspector-page.ts
- src/main/normal-preferences.ts
- src/renderer/IdentityEditor.tsx
- src/renderer/advanced/telas/PredefinicoesPrivacidade.tsx
- src/shared/advanced/contract.ts
- src/shared/advanced/privacidade.ts
- src/shared/identity.ts
- src/shared/startup-failure.ts
- tests/release-checks/f5-presets-windows.mjs
- tests/release-checks/local-network-windows.mjs
- tests/studio-advanced-privacy-presets.test.mjs
- tests/studio-startup-failure.test.mjs
