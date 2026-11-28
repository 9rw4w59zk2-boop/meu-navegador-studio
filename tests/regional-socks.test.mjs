import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import selfsigned from 'selfsigned';
import {socksFixture} from './release-checks/socks5-fixture.mjs';

test('observador HTTPS usa a saída SOCKS5 autenticada do perfil e falha fechado', async()=>{
  const name='turn-qa.invalid'; // Test fixture only resolves this name inside its tunnel.
  const pem=await selfsigned.generate([{name:'commonName',value:name}],{extensions:[
    {name:'basicConstraints',cA:true},{name:'subjectAltName',altNames:[{type:2,value:name}]}]});
  const exits=[];
  const server=https.createServer({key:pem.private,cert:pem.cert},(req,res)=>{
    exits.push(req.socket.remoteAddress);
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ip:'192.0.2.11',latitude:1,longitude:2,accuracy:5000}));
  });
  const dir=await mkdtemp(join(tmpdir(),'studio-region-'));
  let socks;
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const port=server.address().port;
    socks=await socksFixture({turnPort:port});
    const ca=join(dir,'qa.crt');await writeFile(ca,pem.cert);
    await build({entryPoints:['src/main/normal-region.ts'],bundle:true,platform:'node',format:'cjs',outfile:join(dir,'route.cjs')});
    const child=`
      const assert=require('node:assert/strict'), {normalRegion}=require('./route.cjs');
      const {policy,endpoint,credentials}=JSON.parse(process.env.QA_REGION);
      (async()=>{
        const result=await normalRegion(policy,undefined,endpoint,credentials);
        assert.deepEqual(result.position,{latitude:1,longitude:2,accuracy:5000});
        await assert.rejects(normalRegion(policy),/proxy obrigatório/);
        await assert.rejects(normalRegion(policy,undefined,endpoint,{...credentials,password:'invalid'}));
      })().catch(()=>process.exitCode=1);
    `;
    await promisify(execFile)(process.execPath,['-e',child],{cwd:dir,windowsHide:true,env:{...process.env,NODE_EXTRA_CA_CERTS:ca,
      QA_REGION:JSON.stringify({policy:{endpoint:'https://'+name+':'+port+'/',location:true,zone:false,requireProxy:true},
        endpoint:{scheme:'socks5',host:'127.0.0.1',port:socks.authPort},credentials:{username:socks.user,password:socks.passwords[0]}})}});
    assert.deepEqual(exits,['127.0.0.2']);
  }finally{
    await socks?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
    await rm(dir,{recursive:true,force:true});
  }
});
