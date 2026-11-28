# Região, metadados gráficos, mídia e versão

Base do Studio `5db7632d`. Motor Windows x64 `160.0.8176.0`. A suíte usa catálogos temporários, um observador HTTPS controlado e permissões de origens sintéticas.

| Verificação | Resultado observado |
| --- | --- |
| Editor Normal | Clicar em Mask gravou `maskWebgl: true` e manteve WebGPU sem redução. |
| Normal e Avançado | 14 navegações com retorno da página. Em cada modo foram testados três acessos com rótulos personalizados, reinício do Studio, Mask estrito, Real e Off. |
| Geolocalização | Com permissão, ambos receberam latitude 42,44 e longitude 19,26. Sem raio informado pelo observador, receberam 20.050.000 m, limite global conservador. Na origem sem consentimento a permissão permaneceu em prompt. O Inspector mantém o raio do observador desconhecido. |
| Rota | O observador registrou apenas a saída sintética do proxy. Em ensaio separado com SOCKS5 autenticado, a precisão fornecida de 5.000 m foi preservada. Credencial recusada e ausência de proxy obrigatório interromperam a consulta. |
| WebGL 1/2 | As quatro strings personalizadas corresponderam nos dois contextos. Real disponibilizou a extensão e os identificadores. Mask estrito e Off não divulgaram os dois campos detalhados no motor testado. O pixel renderizado permaneceu RGBA [255,0,0,255] em todos os casos. |
| Mídia | Zero câmeras, duas entradas e uma saída; depois uma câmera, duas entradas e zero saídas. Rótulos vazios antes do consentimento, tracks de captura ativas após consentimento, IDs diferentes por origem e estáveis após reiniciar. |
| UA e Client Hints | O cabeçalho HTTP correspondeu ao JS nos dois modos. UA reduzido 160.0.0.0 ou completo 160.0.8176.0. A lista de versões completas no JS e após Accept-CH informou 160.0.8176.0. |
| Empacotamento | SHA-256 por arquivo conferido nos 1.030 membros do ZIP. O único componente alterado foi content.dll. O motor anterior permanece identificado pelo próprio hash. |

## Reprodução

O patch em `resources/native/chromium160-ip-position.patch` aplica-se à fonte 160. A compilação incremental usa `scripts/compilar-posicao-regional.py` com a fonte, o diretório GN de saída e o estágio de link do content.dll homologado. O script `scripts/preparar-motor-regional.py` recebe o ZIP anterior, a DLL reconstruída e um diretório de saída, e atualiza os manifestos. O empacotamento do Studio usa `STUDIO_ENGINE_PACKAGES` para localizar o novo ZIP.

Execute `npm run build`. Para a verificação de página, indique em `STUDIO_QA_ENGINES` uma pasta de QA contendo o pacote extraído em um subdiretório com o ID de `bundled.json`, e execute `node tests/release-checks/regional-media-graphics.mjs`. O teste copia o motor para o catálogo temporário. Os testes de módulo adicionais estão em `regional-socks.test.mjs`, `regional-engine-catalog.test.mjs` e `studio-privacy-normal-advanced-bridge.test.mjs`.

A consulta por IP descreve aproximadamente a saída da rede. A qualidade da localização pública de um provedor, a captura com periféricos físicos específicos e a atualização de uma instalação existente para este novo pacote não foram homologadas nesta rodada.

## Auditoria pública posterior a 9afff82

No Windows, com Chromium 160.0.8176.0 e uma rota HTTP autenticada de QA no Reino Unido, ipify, ipwho.is, ipinfo.io e as páginas abertas nos dois modos observaram o mesmo IP de saída. O ipwho.is informou London (51.5085327, -0.1257364) e o ipinfo.io, Edmonton (51.6256, -0.0580). Ambos informaram GB e Europe/London. Nenhum forneceu incerteza em metros. O ipapi.co respondeu HTTP 429.

A medição de 20.050.000 m registrada acima descreve a versão anterior. O Studio agora conserva as coordenadas como estimativa e só transmite uma posição à API web quando recebe também a precisão. Com permissão concedida, a página recebeu POSITION_UNAVAILABLE (2) nos dois modos na rota pública. O processo Normal abriu sem argumento de depuração remota. O Avançado manteve seu canal de controle.

Para verificar só a posição e a rota no observador HTTPS controlado, execute `node tests/release-checks/regional-media-graphics.mjs --region-only`. Nos dois modos, o observador com raio explícito entregou à página [42.44, 19.26, 45000]. Após reabrir o mesmo perfil usando o observador sem raio, ambos retornaram código 2. Para o ensaio público opcional, `public-region-windows.mjs` requer as variáveis STUDIO_QA_PROXY_LAB e STUDIO_QA_PROXY_NAME apontando para um cadastro sintético autorizado, além de STUDIO_QA_ENGINES. As cidades são estimativas dos serviços.
