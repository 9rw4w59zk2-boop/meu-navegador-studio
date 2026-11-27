import assert from 'node:assert/strict';
import test from 'node:test';
import net from 'node:net';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
const result=await build({entryPoints:['src/main/profile-proxy-bridge.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const module={exports:{}};
new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const {directTunnel}=module.exports;
test('rota TCP direta conecta a destino autorizado, sem depender de proxy remoto',async()=>{
  const server=net.createServer(s=>s.pipe(s));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  try{
    const socket=await directTunnel({host:'127.0.0.1',port},s=>s);
    try {
      const response=once(socket,'data');
      socket.write('controle');
      const [data]=await response;
      assert.equal(data.toString(),'controle');
    } finally {socket.destroy();}
  }finally{server.close()}
});
test('rota TCP direta não abre conexão para destino indisponível',async()=>{
  const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;
  await new Promise(res=>server.close(res));
  await assert.rejects(directTunnel({host:'127.0.0.1',port},s=>s),/Falha de conexão/);
});
