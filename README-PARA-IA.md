# Studio 0.4.2 — base para revisão
Fonte do commit ce604aeaf71498cce20e4f9e87d7a4d783357d92. Consulte README.md para arquitetura e uso, package.json para os comandos e o relatório TXT na raiz para o histórico por arquivo.

## Pendência do modo Avançado

No Chromium 160.0.8176.0, as medições existentes confirmaram dez pares individuais de CPU/RAM no Normal, em vinte aberturas. No teste de lote foram observados dez tamanhos de janela e uma configuração de hardware. O catálogo avalia os limites individuais separadamente, enquanto o cálculo da configuração efetiva do lote depende da compatibilidade da referência completa. A preferência explícita de 4 CPUs e 8 GiB foi observada em página e worker após reinício nos dois modos. A candidata não cumpriu o critério de publicação. Os 2.000 registros são referências importadas.

## Conteúdo

O pacote contém a árvore de arquivos versionados, inclusive testes, scripts de build e manifesto do motor. As dependências declaradas devem ser instaladas para compilar. O empacotamento do instalador completo e os testes com navegador real requerem o binário aprovado do Chromium, distribuído separadamente. A fixture ZIP mínima do instalador contém apenas um README de teste.
