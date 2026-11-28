# Meu Navegador Studio — candidata semifinal (Chromium 160)

Base exata: Grok `2801fbe7be30755b0f96fb2421c802fb344e09e7`,
branch `cursor/sem-enable-automation-cdp-0e73`.

## Escopo aprovado
- Preservar o Chromium Privacy160 (160.0.8176.0).
- Preservar os modos Normal e Avançado e as funcionalidades existentes.
- **Manter os limites atuais** de lotes e seleção automática/manual do catálogo de fingerprints em ambos os modos, inclusive os limites experimentais de 1 Normal e 10 Avançados quando aplicáveis ao catálogo ampliado.
- O catálogo JSON original não deve ser modificado nesta candidata.
- Não incorporar as mudanças experimentais da branch
  `fix/grok160-catalogo-limites-normal-avancado` até aprovação posterior.
- Não modificar a instalação principal nem dados de perfis.

## Bloqueadores da versão final
- Investigar a compatibilidade e a aplicação dos fingerprints com o motor 160 sem presumir que testes externos garantam resultados.
- Validar em Windows real: sandbox, inicialização, 10 perfis, proxies,
  F5, Ao vivo, persistência de perfis e atualização com rollback.
- Somente após confirmação do proprietário: avaliar a retirada de limites
  artificiais de criação no Normal e no Avançado, respeitando a capacidade real do sistema.

**Estado:** candidata de código, **não homologada como release**, sem instalador publicado,
sem ativação do botão Atualizar.
