# Localização por IP na candidata 0.4.10

A política regional salva continua pertencendo ao perfil. Em cada abertura, o Studio consulta o observador HTTPS pela rota selecionada, com autenticação no túnel quando configurada. Um perfil que exige proxy falha se a rota estiver indisponível. HTTP 429 é exibido com orientação para tentar mais tarde. A consulta não é repetida pela conexão direta.

O raio aceito pelo parser é o campo numérico positivo `accuracy`, em metros, conforme o contrato do observador configurado para o Studio. Sem esse campo válido, latitude e longitude permanecem como estimativa de diagnóstico com `accuracy: null`. A quantidade de casas decimais e a concordância de pontos entre observadores não estabelecem o raio de erro. IP, fuso e idioma ainda podem ser aproveitados. Coordenadas inválidas deixam a estimativa vazia. Os resultados da consulta não alteram a identidade salva.

## Avançado

A posição com raio válido é aplicada ao contexto antes da primeira navegação, incluindo a abertura normal do Laboratório. A permissão global, por origem ou decidida por site continua sendo aplicada separadamente. Sem uma posição utilizável, o Studio mostra o motivo na lista de perfis e bloqueia a geolocalização naquela sessão para evitar que abas novas consultem a localização do dispositivo. Nesse estado, a página recebe `PERMISSION_DENIED` (1). A permissão salva permanece disponível para a próxima abertura.

A API `BrowserContext.setGeolocation(null)` do Playwright não instala um override nas abas futuras. Para responder `POSITION_UNAVAILABLE` (2) também em abas futuras sem fallback ao dispositivo, é necessário um override nativo por contexto ou suporte equivalente no protocolo/controlador antes da criação de qualquer página.

## Normal no Chromium 160 para Windows

O executável gerenciado é `managed-engines/privacy160-160.0.8176.0-a5532b662e20d86e/chrome.exe`, relativo a `app.getPath('userData')`. A alteração pertence ao processo do navegador, em `chrome.dll` na distribuição Windows, com os arquivos correspondentes do mesmo build. O repositório Studio não contém a árvore-fonte dessa compilação.

1. Na fonte do Chromium, em `content/browser/web_contents/web_contents_impl.cc`, configure a substituição em `WebContentsImpl::GetGeolocationContext`, antes de devolver o contexto ao serviço de geolocalização. A configuração deve pertencer ao perfil e ser aplicada a cada `WebContents`, incluindo o caminho do contexto fornecido pelo delegado para web apps. Use `GeolocationContext::SetOverride` em `services/device/geolocation/geolocation_context.cc`. Registre e leia no processo do navegador uma configuração de lançamento por perfil com três estados: nativo, posição válida (latitude, longitude e raio em metros) ou indisponível.
2. Para o estado indisponível, envie um `GeopositionResult` com `GeopositionErrorCode::kPositionUnavailable`. Para posição válida, envie o resultado com as coordenadas, o raio e um timestamp da aquisição. Valide os valores antes de usá-los. Uma configuração explícita inválida deve produzir indisponibilidade, sem iniciar o provedor do sistema ou da rede. Confirme esse comportamento também na criação de novas instâncias de `GeolocationImpl`. A verificação nativa de permissões e origens segue em `content/browser/geolocation/geolocation_service_impl.cc`.
3. No Studio, em `src/main/external-engine.ts` (`startNormal`), passe o resultado de `normalRegion` à nova interface nativa antes de iniciar qualquer URL. Confirme a capacidade do executável selecionado, incluindo a variante usada por perfis com layout regional, antes de retirar a restrição em `src/shared/launch-readiness.ts`. O processo Normal deve seguir sem CDP permanente.

Validação no Windows ainda necessária: página autorizada com e sem raio, página bloqueada e página com permissão solicitada, abas novas e popups, diretórios de perfil distintos e reinício do Studio. Confirme que o estado indisponível retorna código 2 sem consultar a localização do dispositivo e que o estado nativo dos perfis sem esta política permanece intacto.
