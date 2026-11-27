# Meu Navegador Studio

Aplicativo com dois espaços de trabalho: **Normal** para os perfis pessoais e **Avançado** para as rotinas, a criação de mídia e o controle dos computadores pareados.

## Linux + padrão de entrega

Runtime no Linux (além do Windows). Detalhes em [`LINUX.md`](LINUX.md).

**Padrão obrigatório:** antes de qualquer zip/update, `build` + E2E open-alive no Linux (`ok: true`, ≥8s). Sem PASS, não entregar.

```bash
npm ci && npm run build && npm start
DISPLAY=:1 npm run test:e2e-linux
# ou: DISPLAY=:1 npm run deliver:fonte   → build + E2E + zip
```

No Linux o Avançado usa o Chrome/Chromium do host (`STUDIO_CHROME` ou `/usr/bin/google-chrome-stable`). O empacotamento Windows com Privacy160 managed-engines permanece.

## Candidata 0.4.2

O [guia do catálogo de fingerprints](docs/catalogo-fingerprints.md) descreve a importação, os campos comparados e as condições de publicação.

## Correção 0.4.1

Os campos de site completam HTTPS quando o endereço não informa um protocolo. A criação em lote distingue erro de entrada de falha individual. O controle de sessões descarta operações de aberturas anteriores, verifica a conexão antes de criar abas e limita as tentativas de recuperação. Consulte `CORRECOES-0.4.1.md` e siga `APLICAR-CORRECAO-0.4.1.txt` para empacotar e repetir o ensaio de dez perfis no Windows.

## Versão 0.4.0 — Normal e Avançado

O seletor fica no alto da barra lateral. Trocar de modo muda a tela e preserva as rotinas que estão em andamento. Cada modo tem seu próprio catálogo, diretórios de sessão, biblioteca de proxies e configurações. É possível criar, editar, abrir e fechar um perfil Normal enquanto o Avançado trabalha.

Os cadastros existentes da versão 0.3.2 continuam no modo **Normal**, nos mesmos caminhos. O Avançado começa com seu catálogo separado. Não há transferência automática dos cookies ou das credenciais de um modo para o outro.

| Modo | Ferramentas |
|---|---|
| Normal | Perfis, grupos, proxies, extensões e as configurações de identidade já existentes. |
| Avançado · Navegação | Perfis e favoritos, criação em massa, filas, cronômetros, monitoramento Ao vivo, controle de abas, organização das janelas e distribuição de proxies. |
| Avançado · Criação | Criação e edição de imagens, animação, importação de workflows ComfyUI, acompanhamento dos trabalhos, galeria e geração de prompts. |
| Avançado · Produção | OBS, Multi-RTMP e acompanhamento dos painéis VPS configurados. |
| Avançado · Central | Computadores pareados, hardware local/remoto, configurações, atualizações, sugestões e logs. |

As opções do arquivo de referência `Gerenciador de Perfis GPT 1.1.14` foram adaptadas ao gerenciador de perfis do próprio Studio. Não é necessário instalar ou fornecer uma chave do Dolphin. Suno não faz parte desta integração. Os motores disponíveis executam Windows; o editor não apresenta macOS ou Linux como sistemas executados por esses binários.

O Avançado usa Chromium 160 para as rotinas controladas. Os motores de compatibilidade continuam disponíveis no gerenciamento de motores. O acesso aos motores, ao instalador e aos recursos físicos do PC é compartilhado; os dados das sessões e os comandos de cada catálogo são separados. Uma atualização do aplicativo encerra os dois modos após confirmação. Reparo ou remoção de um motor em uso é bloqueado.

### Dados e migração

| Conteúdo | Local relativo a `%LOCALAPPDATA%\Meu Navegador Studio` |
|---|---|
| Catálogo Normal existente | `perfis.sqlite` e seus diretórios atuais |
| Catálogo Avançado | `workspaces\advanced\perfis.sqlite` |
| Configurações avançadas protegidas pelo Windows | `workspaces\advanced\advanced-config.private` |
| Nova galeria avançada | `workspaces\advanced\gallery` |
| Motores verificados, usados pelos dois modos | `managed-engines` |
| Galeria da versão anterior | `studio-gallery`, preservada; acesso pela nova galeria em modo de leitura |

As bibliotecas, credenciais, bloqueios de perfil e contextos de execução do Avançado usam seu próprio escopo. Um erro ao carregar esse catálogo não redireciona comandos para o Normal. O instalador mantém a identidade do Studio e o Meu Navegador original continua independente.

### Conectar as integrações

- **ComfyUI:** em Avançado → Configurações → ComfyUI, informe o servidor local ou HTTPS remoto e, quando necessário, o token. Escolha um workflow compatível com os modelos e nós instalados nesse servidor. A interface distingue o cancelamento de um trabalho na fila da interrupção do acompanhamento de um trabalho já em execução. Ela não apaga a fila global de outro cliente.
- **Computadores:** instale a mesma versão do Studio no destino, selecione o papel Secundário e use no Principal o endereço e o código de pareamento mostrado. O protocolo usa a porta TCP 47920; a descoberta local usa UDP 47921. A ligação autentica os dois lados e cifra as mensagens. O Studio não altera o firewall nem abre portas no roteador. As ações remotas ficam no espaço Avançado do destino. Atualizações de um secundário exigem confirmação na janela daquele computador.
- **OBS/Multi-RTMP:** configure o endereço, porta e credencial do OBS WebSocket do seu OBS. As cenas e os canais exibidos vêm da conexão efetiva e das capacidades do plugin instalado.
- **Lives VPS:** informe o painel autorizado e sua autenticação. Uma resposta de teste ou ausência de conexão não é apresentada como transmissão em funcionamento.

Fechar a central é diferente de trocar de modo. Por padrão, o encerramento para as rotinas e aguarda os processos dos dois modos. Se você desligar **Encerrar o Studio ao fechar a central**, o botão X recolhe a central à bandeja do Windows e mantém os serviços e os perfis em segundo plano. Use o ícone da bandeja ou o atalho para reabrir; **Sair e fechar os perfis dos dois modos** encerra o aplicativo de fato. A exclusão automática ao sair do Avançado é opcional, desligada inicialmente e exige a etiqueta dos perfis a apagar. A regra também é considerada quando uma atualização encerra o aplicativo.

### Compilação e testes

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run test:modules
```

O teste de interface usa o renderer real com respostas sintéticas para os serviços. Ele percorre as 17 seções, o formulário de criação em massa, ComfyUI e a troca de modo durante operações do Normal. Forneça um Chromium de teste instalado através de `STUDIO_UI_CHROMIUM` e execute `npm.cmd run test:ui`. Esse teste não é uma homologação dos motores Windows nem das contas externas.

Os ensaios nativos estão em `tests/release-checks/engines.mjs` e `tests/release-checks/windows.mjs`. Eles criam catálogos próprios, conferem o motor incluído, a abertura do Inspector, a persistência e a execução de um perfil Avançado durante operações no Normal. A limpeza é restrita à pasta criada pelo próprio ensaio. Consulte `ENTREGA-0.4.0.md` para separar a validação executada nesta entrega da validação ainda necessária no Windows.

O Studio usa um catálogo separado da versão pessoal do Meu Navegador. O instalador NSIS e os arquivos de atualização são distribuídos no [GitHub Releases](https://github.com/9rw4w59zk2-boop/meu-navegador-studio/releases). O aplicativo consulta esse canal e pede confirmação antes de instalar uma atualização.

## Motor de navegação da candidata 0.4.2

O instalador contém o pacote aprovado do Chromium 160.0.8176.0. A central usa Electron para exibir sua interface. Todos os novos navegadores usam o Chromium 160.

O NSIS instala o motor da conta em `%LOCALAPPDATA%\Meu Navegador Studio\managed-engines`. Nas instalações para todos os usuários, o Studio prepara o motor no primeiro acesso de cada conta. A instalação verifica o SHA-256 do pacote e de cada arquivo e funciona offline. Para empacotar, defina `STUDIO_ENGINE_PACKAGES` com a pasta do ZIP de `resources/engine-packages/bundled.json` e execute `npm run package:studio`. No GitHub Actions, `STUDIO_ENGINE_BASE_URL` identifica a distribuição HTTPS autorizada. O ensaio de migração usa um pacote histórico separado.

Os perfis de compatibilidade antigos aparecem em Configurações, na seção do motor. A primeira abertura prepara uma cópia independente sob o UUID original e confere os arquivos com SHA-256. A versão anterior dos dados e o vínculo no banco ficam intactos. As próximas aberturas usam a cópia. O Studio interrompe a migração se a origem estiver em uso, se faltar o estado necessário, se a versão for incompatível ou se a chave do Windows estiver vinculada ao executável antigo. Para o modo de bloqueio de WebRTC, a verificação local precede a navegação. Perfis históricos do Electron permanecem arquivados.

No ensaio de migração no Windows, o 160 recuperou a aba, o cookie HTTP persistente, o `localStorage` e o `sessionStorage`. O servidor local emitiu cada cookie apenas na sessão de origem. Fechar a última janela do 159 removeu o cookie temporário, inclusive com a preferência de continuar a sessão. Em outro perfil sintético, o encerramento do aplicativo pelo comando de teste `Browser.close` conservou esse cookie no banco. O 160 o enviou ao servidor na primeira abertura da cópia migrada. Depois de fechar a última janela, o cookie expirou também no controle que continuou usando o 159. A verificação compara o mesmo tipo de encerramento em cada rodada. O motor antigo é usado apenas como referência de migração no laboratório.

O Inspector confirma a abertura quando o documento termina de carregar e envia a confirmação a partir do processo do perfil. O ensaio de estabilidade abre, inspeciona e fecha dez navegadores e repete o ciclo após reiniciar a central. O teste confere o título da página final no histórico local de cada perfil sintético.

Para recuperar os dados anteriores, feche o Studio e todos os navegadores antes de usar o backup. Guarde a cópia completa em pasta privada e utilize a mesma conta Windows. Ao voltar ao programa antigo, o trabalho feito depois da migração fica na pasta separada do Chromium 160.
