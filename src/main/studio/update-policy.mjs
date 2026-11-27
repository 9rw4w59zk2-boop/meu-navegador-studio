// Proteção de arquivos locais: o instalador nunca deve substituir motores avulsos.
export function installationBlock({packaged,platform,configured,runtimeEntries}) {
  if(!packaged||platform!=='win32'||!configured)return 'Atualização disponível somente no Studio instalado pelo instalador NSIS.';
  if(runtimeEntries>0)return 'Há motores na pasta de instalação. Preserve-os fora dela antes de atualizar; nenhum arquivo será movido automaticamente.';
  return null;
}
export function downloadMetrics(p){
  const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:0;
  return {percent:Math.min(100,finite(p.percent)),bytes:finite(p.transferred),total:finite(p.total),speed:finite(p.bytesPerSecond)};
}
