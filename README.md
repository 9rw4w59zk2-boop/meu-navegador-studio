# Meu Navegador Studio

Aplicativo Windows com perfis de navegação, monitoramento de hardware, criação de mídia pelo ComfyUI e monitoramento de transmissões próprias pelo OBS e por painel VPS.

O Studio usa um catálogo separado da versão pessoal do Meu Navegador. O instalador NSIS e os arquivos de atualização são distribuídos no [GitHub Releases](https://github.com/9rw4w59zk2-boop/meu-navegador-studio/releases). O aplicativo consulta esse canal e pede confirmação antes de instalar uma atualização.

## Motores Chromium próprios

O gerenciador aceita os ZIPs aprovados de Chromium 159 e 160 por importação local ou por URL HTTPS autorizada. O catálogo em `resources/engine-packages/distribution.json` fixa o nome, tamanho e SHA-256 de cada ZIP. O aplicativo também verifica os arquivos extraídos.

Para habilitar a distribuição direta, hospede os ZIPs aprovados com os nomes do catálogo em um diretório HTTPS acessível e configure `httpsBase` com esse endereço terminado em `/`. Deixe o valor como `null` enquanto a hospedagem estiver pendente. Os ZIPs dos motores são distribuídos separadamente do instalador do Studio.
