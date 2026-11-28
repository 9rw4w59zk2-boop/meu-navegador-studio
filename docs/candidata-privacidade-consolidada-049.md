# Meu Navegador Studio — candidata consolidada de privacidade

Base original: c1ab833b0f46c20987148e08ea8faec01ca0e03c (release v0.4.9). **Candidata local; resultados de homologação abaixo.**

Implementado nesta branch: Client Rects com fase por perfil armazenada em `.studio-rects-seed`; rótulos de mídia padronizados depois da permissão em MediaDeviceInfo e MediaStreamTrack; cópia via identidade manual Normal -> Avançado; Pixelscan no Inspector. Preservados TURN/TLS e outras funções da 0.4.9.

Limitações físicas: MAC e hostname Windows não são alterados por perfil, pois navegadores comuns não expõem MAC à página e não possuem hostname Windows por processo. IP ICE arbitrário só pode ser usado quando realmente alocado e roteado por um relay TURN. Pixelscan/IPhey: testes de diagnóstico, sem garantia de aprovação.

## Homologação local da candidata no Windows

Base recebida em `e8a213f`. Ensaios com catálogos descartáveis, a central executada a partir do build da branch e Chromium 160.0.8176.0. A instalação pessoal e a release 0.4.9 foram preservadas.

| Área | Resultado observado |
| --- | --- |
| Build e módulos | TypeScript e build passaram. 123 testes de módulos aprovados. |
| Client Rects | Element e Range estáveis ao reabrir e ao mover a pasta. Geometria oculta e seleção preservadas. A desativação restaurou as leituras nativas. |
| Mídia | Rótulos vazios antes do consentimento. Após a permissão, enumeração, serialização e tracks corresponderam. Áudio e vídeo abriram com dispositivos de teste do Chromium e mantiveram seus IDs por origem. Nos perfis protegidos dos dois modos, as seis entradas autorizadas apresentaram o prefixo também na serialização. |
| Normal → Avançado | Identidade e políticas de mídia copiadas, persistidas e comparadas. A página confirmou CPU/RAM, idioma, fuso, geometria e políticas de rede e cookies. |
| Rede | Chamada de vídeo entre os dois modos com quadros decodificados em ambos, candidatos relay e transporte TLS. Três rotas SOCKS5 independentes, DNS remoto, erro de autenticação e bloqueio de porta confirmados em infraestrutura de teste. |
| Demais regressões | Canvas, áudio, WebGL 1/2 e WebGPU com leituras na página. Recarga fixa e aleatória, Ao vivo e controle de abas exercitados. O Inspector gravou dez novas visitas e os dez perfis fecharam em cada um de dois ciclos. |
| Lotes de dez | No Normal, dez páginas executaram o script de confirmação e os dez perfis fecharam. No Avançado, o Windows confirmou dez janelas, que permaneceram abertas durante a observação e a abertura de um perfil Normal adicional. Após encerrar o lote, a central indicou zero e a consulta de processos encontrou zero processos principais do lote. |
| Inicialização | O auxiliar de janela podia encerrar a espera enquanto o Chromium ainda fazia progresso. A nova verificação aceita uma única repetição e exige o handle da janela para confirmar abertura. Na reprodução controlada de janela tardia, o auxiliar anterior devolveu 5; o novo devolveu 8 (em progresso) e depois 0 (janela presente). Quatro ciclos de primeira abertura e o ensaio de dez janelas Normais passaram após a alteração. A causa de cada atraso anterior continua indeterminada. |
| Diagnósticos públicos | No Normal, sem proxy, Pixelscan mostrou “inconsistent”, “Masking detected” e “No proxy detected”. No IPhey não se confirmou nota final. Em ensaio complementar instrumentado o Chromium 160 manteve valores temporários e registrou `RuntimeError: unreachable`; o Chrome 158 de controle também manteve valores temporários durante a observação. A causa do erro do IPhey permanece indeterminada. |

Ajustes incorporados: preservação da tela explícita ao aplicar uma referência apenas de CPU/RAM, coerência do rótulo de mídia serializado, confirmação de janela durante inicialização lenta e atualização do seletor usado no teste de cópia de predefinições. A homologação cobre a fonte compilada. O instalador da candidata e a atualização pelo Studio permanecem sem homologação nesta etapa.
