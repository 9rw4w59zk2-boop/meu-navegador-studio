# Ajuste de localização automática — fonte de raio documentada

Branch de desenvolvimento sobre `242107077e55b5488e5940c3800df6173e8583f2`. **A release pública e as configurações reais não foram modificadas.**

## Corrigido no código
- O parser continua preservando a localização estimada de `ipwho.is`, mas não finge que essa fonte informa um raio.
- O mesmo parser agora reconhece a resposta GeoIP2 City (IP em `traits.ip_address`, país em `country.iso_code`, fuso em `location.time_zone` e raio em `location.accuracy_radius` **quilômetros**).
- Converte o raio em quilômetros para metros antes de entregar a `GeolocationPosition` web, obedecendo limites de valores numéricos.
- Rejeita IPs contraditórios na mesma resposta; nunca combina dados de endereços de saída diferentes.
- Tratar HTTP 429 explicitamente, sem redirecionar a consulta para fora do proxy.
- Mantém a política já homologada: precisão ausente → posição web indisponível; fuso/região permanecem utilizáveis.

## Para obter localização web realmente funcional sem precisão fictícia
O serviço regional configurado no perfil **precisa informar um raio**. Um observador HTTPS próprio pode devolver o formato GeoIP2 City com o raio baseado em dados licenciados GeoIP2/GeoLite2 City ou um JSON no formato do Studio com `accuracy` em metros. Os serviços públicos `ipwho.is` e `ipinfo.io` não trazem normalmente esse dado, portanto continuam mostrando localização aproximada apenas no Inspector.

GeoIP2/MaxMind documenta `accuracy_radius` em quilômetros como o círculo aproximado associado ao endereço IP: https://dev.maxmind.com/geoip/docs/web-services/responses/#location . Esses dados não são GPS e não identificam residência.

## Testes
`node --test tests/studio-ip-region-radius.test.mjs`, `npm run typecheck`, `npm run build`, e homologação no Windows do par Normal/Avançado com observador HTTPS controlado e proxy, além de um observador regional que forneça raio real. Não publique sem confirmar os testes.
