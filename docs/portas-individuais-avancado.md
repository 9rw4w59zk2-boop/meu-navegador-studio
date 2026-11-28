# Portas individuais do Avançado no Windows

O Studio solicita uma porta livre em 127.0.0.1 e a reserva entre as aberturas pendentes da central. Como o Chromium precisa fazer seu próprio bind, há uma janela entre o fechamento do socket de seleção e a abertura do socket do navegador. O gerenciador consulta a tabela TCP do Windows, exige loopback e o PID retornado pelo spawn do perfil, valida o endereço de descoberta e confere o proprietário novamente após a conexão. Uma colisão detectada permite até três tentativas no total. O encerramento de cada processo libera sua reserva. O controle usa `--remote-debugging-port` em loopback **sem** `--enable-automation`, para o CDP funcionar sem o Chromium marcar `navigator.webdriver` por essa flag.

Para usar o caminho anterior em uma inicialização de recuperação no laboratório, defina STUDIO_CDP_RECOVERY=1 no ambiente apenas do processo Studio. Esse caminho usa porta 0 e o arquivo DevToolsActivePort. A escolha é feita na abertura; uma falha da estratégia experimental não inicia silenciosamente outra estratégia.

## Verificação

Os testes de módulo estão em tests/studio-individual-control.test.mjs. No Windows, advanced-batch.mjs --source --control-one e --control-ten verificam janelas reais, abas, leituras da página, PIDs e quantidade de portas locais distintas em diretórios isolados. individual-control-faults.mjs recebe o caminho do chrome.exe aprovado e exercita colisão, queda do processo, erro de conexão e nova abertura.
