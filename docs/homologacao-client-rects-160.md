# Homologação dos controles sobre 4da12eb

A integração usou o patch incremental do ZIP na branch integracao/privacidade-049. O instalador de QA e o aplicativo desempacotado foram gerados em uma cópia isolada da fonte com as dependências do lockfile. Todos os perfis de ensaio eram sintéticos.

| Recurso | Evidência no Chromium 160.0.8176.0 para Windows | Limite |
|---|---|---|
| Client Rects | No Normal e no Avançado a caixa de 170,046875 px retornou 170 px com a proteção ativa. A largura CSS continuou em 170,047 px. Element e Range sem caixas preservaram os zeros e a seleção internacional funcionou. O teste de reinício com uma segunda extensão alternou Off → proteção → Off e recuperou a largura inicial. | O modo “Precisão reduzida (⅛ px)” arredonda bordas em uma grade comum aos perfis. É uma extensão para leitura de geometria em documentos HTTP(S). A geometria interna do Blink permanece nativa. A variação individual da proposta do ZIP foi substituída pela grade comum. |
| Cópia Normal → Avançado | O editor passou a transferir Client Rects, MAC e nome ao aplicar uma predefinição ao formulário Normal. A identidade e as políticas de mídia foram copiadas, salvas e reabertas; a página confirmou o efeito de Client Rects no destino. | MAC e nome são metadados locais normalizados. O Studio não modifica interfaces de rede, hostname ou APIs de sites para expor esses valores. |
| WebRTC Manual | O bloqueio foi observado pela página nos dois modos. O usuário pode selecionar políticas de interface e transporte compatíveis com a rota. | O motor integrado não oferece anúncio de um IP ICE arbitrário por perfil. Chamadas públicas por STUN/TURN não foram homologadas aqui. |
| Audio Noise | Na comparação com o modo nativo, a rampa offline apresentou diferenças em 2.012 de 2.048 amostras no perfil protegido de cada modo. getChannelData e copyFromChannel mostraram a alteração. O sinal constante deu zero diferenças. Block devolveu NotAllowedError. | Cobertura de OfflineAudioContext nas amostras medidas. Reprodução em tempo real e outros processamentos ficam fora dessa conclusão. |
| WebGL Metadata | Em WebGL 1 e 2 os parâmetros públicos passaram de WebKit / WebKit WebGL para strings vazias com o conjunto de proteções ativo. Houve renderização e leitura de pixels. | A extensão de identificação detalhada já estava ausente no controle nativo. O ensaio não isola um efeito adicional de Mask nessa extensão ou em todos os drivers. |

## Regressões e decisão

- TypeScript, build, 113 testes de módulos e a interface passaram. As verificações locais do instalador NSIS, blockmap e latest.yml passaram. O empacotamento exigiu uma instalação limpa das dependências na pasta de QA porque o diretório compartilhado de dependências não forneceu ao empacotador o caminho de uma dependência transitiva.
- SOCKS5 e bloqueio de portas, F5 fixo e aleatório, Ao vivo, cookies e DNT passaram. O Avançado manteve dez janelas e o Inspector Normal completou dois ciclos de dez aberturas e fechamentos. O catálogo automático e as seleções individuais foram exercitados após reinício.
- Em algumas execuções do teste de superfícies, o Windows não confirmou a primeira janela Normal no prazo. A comparação também foi executada com sucesso no aplicativo empacotado. O teste de carga aprovado não elimina a intermitência.
- Na migração sintética, o processo de origem Chromium 159 encerrou com 0x80000003 antes de ser possível avaliar os cookies no destino. A falha se repetiu com a fonte e o pacote. O ensaio não comprova a migração das sessões antigas.
- Publicação bloqueada. Nenhum instalador foi executado e não houve alteração da instalação de uso habitual.
