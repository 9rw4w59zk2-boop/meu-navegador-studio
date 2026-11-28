# Importar perfis Incogniton (CSV) no Modo Normal

## Escopo da primeira versão
Em **Normal → Perfis**, clique em **Importar Incogniton (CSV)**.
Selecione um arquivo CSV exportado ou preparado no formato de colunas do
Incogniton. Confira a prévia e confirme antes de criar os perfis.
O arquivo original **não é modificado** e os perfis anteriores nunca são
substituídos. Nomes repetidos (ignorando maiúsculas/minúsculas) são ignorados.

Campos transferidos:
- `profile_name` → nome
- `profile_group` / `group` (quando presente) → grupo, senão `Incogniton`
- `Timezone_timezone_name` → fuso IANA, quando preenchido
- `WebRTC_behavior`: `real` → herdar, `altered` → alterado, `disabled` → bloqueado
- `simulated_operating_system`: somente Windows; outras plataformas são recusadas
  porque o motor atual executa Windows

Campos **não transferidos automaticamente**: proxy e suas credenciais,
cookies, sessões conectadas, armazenamento local, histórico, senhas, extensões,
fingerprints proprietárias, região automática por proxy, User-Agent e
geometria da janela. Reconfigure-os no Studio antes de abrir os perfis.
A sessão recém-criada está vazia, não é uma cópia da sessão Incogniton.

Segurança: arquivo local somente, até 3 MB/500 perfis; sem acesso ao
Incogniton, sem execução de comandos externos ou leitura de caminhos internos
dele. A importação dos metadados é transacional no SQLite: erro ao gravar
não deixa criação parcial. O usuário pode cancelar antes da gravação.
Não importe CSV de terceiros que contenha dados privados sem confiança.

## Verificação
`npm run typecheck`, `npm run build`, `node --test tests/studio-incogniton-import.test.mjs`,
`npm run test:modules`. Testar o botão com um CSV sem dados sensíveis em
cópia isolada dos dados do laboratório Windows. Repetir a importação e
confirmar que não duplica nomes. Não tocar na instalação principal.

**Distribuição:** esta branch não habilita a atualização automática. O botão
**Atualizar** depende de um instalador NSIS, metadados do canal e QA de
instalação/atualização. Não criar releases sem essa homologação.
