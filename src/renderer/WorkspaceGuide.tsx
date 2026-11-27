export function WorkspaceGuide(){
 return <details className="workspace-guide"><summary>Guia rápido · uso, atualização e recuperação</summary>
  <h3>Trabalhar com os perfis</h3><p><kbd>Ctrl</kbd> + <kbd>K</kbd> localiza a busca. <kbd>Ctrl</kbd> + <kbd>N</kbd> abre Novo perfil. Use a estrela para guardar um favorito localmente; isso não altera o navegador do perfil.</p>
  <p>Abertura normal e Laboratório têm finalidades distintas. Algumas funções dependem do Laboratório; consulte os avisos da central antes de abrir. Um relatório antigo não prova que a configuração atual foi aplicada.</p>
  <h3>Atualizar com segurança</h3><p>Feche os perfis e faça uma cópia de segurança antes de mudar o programa ou o motor. Confira a versão instalada em Gerenciador de motores. Não use uma versão anterior com dados gravados por uma versão mais nova.</p><p>Preparar pacote de motor verifica o SHA-256 de um arquivo escolhido. Isso não autentica sua origem nem instala uma versão. Use somente fontes confiáveis e pacotes compatíveis.</p>
  <h3>Backup e recuperação</h3><p>Abra Configurações → Backup e recuperação. Siga a indicação para fechar a central e os perfis antes da cópia ou restauração. Guarde a cópia fora do catálogo. O formato atual é protegido para a mesma conta do Windows. Uma cópia deve ser verificada antes de ser considerada recuperável.</p>
  <p>Ao restaurar, confira qual catálogo está selecionado. A recuperação abrange o catálogo inteiro, não apenas um perfil. Preserve a cópia anterior. Favoritos e preferências da visualização são locais à central; não dependem das configurações do motor.</p>
  <h3>Suporte</h3><p>Use Diagnóstico da instalação para um resumo sem credenciais. O Banco de referências guarda resumos de medições; não garante privacidade absoluta, segurança ou pontuação de verificadores externos.</p>
 </details>;
}
