# Catálogo Dolphin ampliado — preparação segura para um perfil

Base: `242107077e55b5488e5940c3800df6173e8583f2`. Catálogo do Claude: **5.666 registros**, SHA-256 esperado de `dados/catalogo-studio.json`:
`8318f04252eb67d39f74f4f98cc3f4648e0c01999e1d53d5653f7f18e23946f0`.

**Importante:** esta branch contém **apenas o código de integração**, NÃO publica os 5.666 dados do catálogo no repositório público. Use o ZIP privado fornecido pelo usuário ao Codex.

## Procedimento de laboratório
1. Extraia `dados/catalogo-studio.json` e `dados/manifesto.json` do ZIP do Claude.
2. Prepare um diretório USERDATA **descartável** para o Studio (não a instalação pessoal).
3. No checkout do Studio, execute:

```powershell
node scripts/importar-catalogo-dolphin.mjs "C:\lab\dados\catalogo-studio.json" "C:\lab\dados\manifesto.json" "C:\lab\Studio-UserData-QA"
```

4. Inicie o Studio isolado usando exatamente essa USERDATA de QA. O código selecionará o catálogo novo via manifesto validado. Se nenhum catálogo novo existir, continua lendo o catálogo legado de 2.000.
5. Em **Normal → Novo perfil → Fingerprint manual**, selecione um registro que tenha limites de CPU/RAM aplicáveis à capacidade medida. **O banco de dados bloqueia uma segunda fingerprint ampliada enquanto existir o perfil Normal de teste.** Registre o User-Agent observado (do Chromium 160; os UA 130–142 são referências históricas).
6. Salve a identidade/predefinição e compare com um perfil Avançado. Registre as diferenças do comparador e as medições de IPhey separadamente.

O importador preserva a referência de 2.000 registros, não altera os registros históricos e não anuncia GPU/WebGPU históricos como efetivamente aplicados ao motor. A seleção manual inicialmente aplica os controles nativos existentes de CPU/RAM e janela; **a aplicação integral dos parâmetros WebGL/WebGPU do catálogo ainda exige testes e integração específicos**.

## Limites
- O código da versão atual não confronta diretamente o major do UA histórico com 160. O erro 'User-Agent' no `assessEntry` verifica principalmente o estado nativo do motor e os cabeçalhos. Não removemos essa segurança; registros ficam como históricos.
- Só marcar `homologado` após leitura real no Chromium. Não há promessa de nota IPhey.
- Atestar manualmente testes de `node --test tests/studio-catalog-extended.test.mjs`, TypeScript/build no Windows e só depois testar uma janela.
- Os registros do Claude com WebGL e WebGPU incompatíveis continuam sendo dados de referência, não dados de hardware comprovados.

## Gate rígido Normal → Avançado
- Apenas o Modo Normal lê o catálogo ampliado; o Avançado recebe exclusivamente o catálogo legado nesta candidata.
- Um `CatalogChoice` com `source:'expanded'` é rejeitado no Avançado, mesmo quando o ID existe também no catálogo legado.
- O primeiro perfil Normal com fingerprint ampliada ocupa uma vaga única no SQLite; a transação de criação rejeita perfis adicionais. Excluir o perfil de teste libera a vaga. Não existe liberação automática após passar no IPhey.
- Depois do primeiro teste, salvar as opções do Normal e comparar com um perfil Avançado **sem** selecionar o catálogo ampliado no Avançado; só habilitar a aplicação do catálogo ali quando a etapa do Normal for aprovada e uma mudança distinta for homologada.
