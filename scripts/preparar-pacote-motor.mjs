import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {preparePackage} from '../src/main/engine-download.mjs';
export {preparePackage,validateSource,maxBytes} from '../src/main/engine-download.mjs';
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [, , url, hash, output, ...rest]=process.argv;
  if(!url||!hash||!output||rest.length){console.error('Uso: node scripts/preparar-pacote-motor.mjs URL_HTTPS SHA256 CAMINHO_NOVO');process.exitCode=2;}
  else try{const result=await preparePackage(url,hash,output);console.log(`Arquivo baixado e verificado (${result.bytes} bytes). Não instalado.`);}
  catch{console.error('Download/verificação não concluído. Confira URL, SHA-256, rede, destino e espaço livre. Nenhum motor foi instalado.');process.exitCode=1;}
}
