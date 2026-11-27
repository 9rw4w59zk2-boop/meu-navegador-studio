# Controles de rede do Studio 0.4.9

Para a integração posterior, consulte o [resultado do filtro TCP direto e de Client Rects](integracao-controles-049-final.md).

Integração sobre `3100f94`, validada com catálogos sintéticos e páginas controladas no Windows. Os dois modos usam o Chromium 160.0.8176.0.

| Controle | Implementação e evidência | Alcance |
| --- | --- | --- |
| WebRTC Alterado | A política do Chromium restringe UDP fora do proxy. Nos dois modos a página criou uma conexão e concluiu a coleta ICE sem candidato UDP na rota de teste. | A rota de controle com proxy também produziu zero candidatos. O resultado isolado não identifica a política nem comprova chamadas públicas. O modo não fornece IP anunciado à escolha do usuário. |
| WebRTC Desativado | A página tentou construir uma RTCPeerConnection e confirmou o bloqueio nos dois modos. | Real e as escolhas manuais de interface continuam sujeitos às restrições da rota. Somente proxy exige uma rota ao abrir. |
| Portas protegidas | O intermediário recusa destinos TCP da lista antes de consultar DNS ou contatar o proxy de saída. A página alcançou a porta de controle, perdeu acesso após ativar a regra e o servidor não recebeu nova tentativa. O ensaio abrangeu SOCKS5 com e sem autenticação. | Por perfil, até 64 portas. Aplica-se às conexões encaminhadas pelo proxy. A abertura com a regra ativa exige proxy. Cobertura de sockets diretos ou de UDP exigiria implementação adicional na pilha de rede. |
| Cópia Normal → Avançado | A predefinição guarda a identidade manual inteira e as políticas de câmera e microfone. A cópia conservou a regra de porta e o modo WebRTC após reiniciar a central. A página confirmou a regra. | Cada perfil conserva seu próprio proxy, cookies e permissões por origem. O destino precisa ter uma rota compatível. |
| Controles restantes | Range preservou a seleção e retornou geometria legível. As opções de referência gráfica não emulam hardware. | Noise geral em Client Rects exigiria trabalho no Blink e validação de seleção e edição. Não há controle de MAC ou nome da máquina para páginas comuns. Medições anteriores por API estão em [Integração de privacidade](integracao-privacidade-unificada-049.md). |

Os ensaios de rede usam destinos e saídas locais distintos para verificar o encaminhamento. Conectividade pública STUN/TURN, IPv6 de ponta a ponta e chamadas entre máquinas continuam sem medição nesta rodada.

## Resultado da integração no Windows

TypeScript, build, 107 testes de módulos e o teste da interface passaram. Em uma execução com o caminho temporário padrão do Windows em formato curto, o ensaio de migração recusou o diretório antes de verificar a versão dos dados. Os 107 passaram com um diretório sintético de caminho canônico em C:.

No lançamento Normal direto, o processo principal recebeu a política UDP solicitada. Sem proxy e com portas protegidas, a abertura foi recusada. O teste identificou e confirmou a correção da mensagem que antes atribuía a recusa à janela do Windows. Três perfis por modo usaram saídas SOCKS5 de teste distintas. A credencial inválida gerou erro visível sem saída direta observada.

F5 fixo e aleatório, Ao vivo e controle de abas passaram. O Avançado manteve dez processos com janela e permaneceu funcionando ao abrir e fechar um perfil Normal. No ensaio de carga do Inspector Normal, a central contou um perfil aberto após dez solicitações, antes das visitas ao Inspector. A falha se repetiu isoladamente e também em uma cópia limpa do commit anterior 3100f94, na mesma asserção. A causa da contagem permanece indeterminada. Esse cenário continua reprovado.
