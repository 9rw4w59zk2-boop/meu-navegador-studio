# Meu Navegador Studio — candidata consolidada de privacidade

Base exata: c1ab833b0f46c20987148e08ea8faec01ca0e03c (release v0.4.9). **Não publicada como release nem homologada no Windows.**

Implementado nesta branch: Client Rects com fase por perfil armazenada em `.studio-rects-seed`; rótulos de mídia padronizados depois da permissão em MediaDeviceInfo e MediaStreamTrack; cópia via identidade manual Normal -> Avançado; Pixelscan no Inspector. Preservados TURN/TLS e outras funções da 0.4.9.

Limitações físicas: MAC e hostname Windows não são alterados por perfil, pois navegadores comuns não expõem MAC à página e não possuem hostname Windows por processo. IP ICE arbitrário só pode ser usado quando realmente alocado e roteado por um relay TURN. Pixelscan/IPhey: testes de diagnóstico, sem garantia de aprovação.

Codex: instalar dependências da fonte; executar typecheck/build e testes direcionados; abrir ambos os modos no Chromium 160 Windows; testar mudança/retorno de Client Rects, Range oculto/colapsado, MediaDeviceInfo + MediaStreamTrack após consentimento, cópia de predefinições, SOCKS5, TURN/TLS, Inspector, F5 e Ao vivo. Preservar v0.4.9; só publicar uma nova versão após homologação.
