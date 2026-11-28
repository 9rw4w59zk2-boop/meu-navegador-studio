# WebRTC Manual via TURN no Windows

Integração incremental sobre `fff297c`. O endpoint escolhido integra a identidade Normal, as predefinições do Avançado e a cópia entre os modos. A extensão MV3 existente utiliza o mesmo arquivo de inicialização para Client Rects e TURN, inclusive nos caminhos compactos.

## Segurança

O patch recebido incluía usuário e senha na identidade serializável, nas predefinições e no script gravado no disco. Isso disponibilizaria a credencial compartilhada às páginas por meio de `RTCPeerConnection.getConfiguration()`. O esquema integrado aceita exclusivamente `{endpoint}` e rejeita campos extras e URLs com credenciais. O endereço fica visível no perfil. O Studio não recebe nem distribui um segredo TURN de uso geral.

A aplicação web fornece as credenciais de sua própria chamada. O construtor e `setConfiguration` retêm somente as entradas para o endereço TURN escolhido e impõem `iceTransportPolicy: relay`. Sem correspondência, a lista de servidores fica vazia. Um site que fornece apenas STUN ou outro TURN pode perder a comunicação. A política requer um modo nativo que restrinja UDP fora do proxy. Editar o endereço preserva a escolha existente de WebRTC.

O recurso atua nos documentos HTTP(S) cobertos pela extensão. Ele não impõe uma política global da libwebrtc. Uma credencial universal para sites que não cooperam exigiria outra arquitetura com autenticação e isolamento fora do contexto das páginas. Esse uso permanece indisponível.

## Verificações

Foram usados Chromium 160.0.8176.0, perfis sintéticos, TURN/TCP local com senha aleatória em memória, servidor HTTP sem cache e gateway SOCKS5 de destinos limitados. O teste comparou o tipo ICE informado à página com as alocações registradas pelo TURN. Na rota SOCKS5 o destino de teste usou um nome reservado .invalid, e o TURN confirmou a conexão pelo endereço da saída sintética do gateway.

| Modo | TURN direto | TURN via SOCKS5 | Após desativar e reiniciar |
|---|---|---|---|
| Normal | 1 candidato relay | 2 candidatos relay | Política nativa all nas duas rotas |
| Avançado | 1 candidato relay | 2 candidatos relay | Política nativa all nas duas rotas |

No ensaio inicial, o roteiro avançado tentou abrir um ID antes de recarregar a lista da central após o reinício. O IPC de abertura consulta a lista carregada em memória. O roteiro corrigido recarrega a lista como a tela de perfis e confere o ID antes de abrir. Os quatro cenários afetados passaram com o mesmo código do aplicativo.

O teste confirma coleta de candidatos e alocação TCP. Negociação de mídia entre máquinas e TURN/TLS público ficam fora da cobertura. Os nove casos de unidade incluem rejeição de credenciais no perfil e na predefinição, cópia de configuração, alteração por setConfiguration, desativação e regressão de Client Rects.

Para reproduzir, execute `npm run build` e aponte `STUDIO_QA_RTC_LAB` para o executável da fixture de `tests/rtc-lab`. O comando `node tests/release-checks/manual-turn-windows.mjs --source` usa os motores instalados em um catálogo sintético separado.
