import {randomUUID} from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import net from 'node:net';
import {WebSocket,WebSocketServer} from 'ws';
import type {ConfigRede,PcEncontrado,StatusRede} from '../../shared/advanced/types';
import {advancedActionSet,advancedEventSet} from '../../shared/advanced/contract';
import {redact} from './redact';
import {SecureChannel,newPairingCode,newChallenge,normalizePairingCode,PROTOCOL} from './secure-channel';
export const PORTA=47920;
const SEARCH_PORT=47921;
const DISCOVERY='MEU-NAVEGADOR-STUDIO/1?';
const MAX_MESSAGE=128*1024*1024,PART_BYTES=256*1024;
type Message={t:'hello';nome:string;versao:string}|{t:'welcome';nome:string;versao:string}|{t:'call';id:number;nome:string;args:unknown[]}|{t:'reply';id:number;ok:boolean;valor?:unknown;erro?:string}|{t:'event';canal:string;dado:unknown};
interface Connection {activeCalls?:number;lastCall?:number;serverChallenge?:string;channel?:SecureChannel;ready:boolean;name?:string;parts?:{id:string;total:number;next:number;size:number;pieces:Buffer[];started:number}}
export const novoCodigo=newPairingCode;
export function meusIps():string[]{try{return Object.values(os.networkInterfaces()).flatMap(list=>(list??[]).filter(i=>i.family==='IPv4'&&!i.internal).map(i=>i.address));}catch{return [];}}
export function validHost(value:unknown):string {
  if(typeof value!=='string'||value.length>253||!value.trim())throw Error('Informe o IP ou nome do computador.');
  const host=value.trim();
  if(!net.isIP(host)&&!/^(?!-)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host))throw Error('Endereço do computador inválido.');
  return host;
}
export interface Opcoes {port?:number;bindAddress?:string;discovery?:boolean;versao:string;edicao:'completa'|'padrao';executar:(nome:string,args:unknown[])=>Promise<unknown>;aoMudarStatus:(s:StatusRede)=>void;aoEvento:(canal:string,dado:unknown)=>void;log:(nivel:'info'|'ok'|'aviso'|'erro',texto:string)=>void}

export class Rede {
  private cfg:ConfigRede={papel:'unico',endereco:'',codigo:'',meuCodigo:''};
  private server?:WebSocketServer;private discovery?:dgram.Socket;private client?:WebSocket;
  private connections=new Map<WebSocket,Connection>();private pending=new Map<number,{resolve:(v:unknown)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout}>();
  private nextId=1;private stopped=true;private reconnect?:NodeJS.Timeout;
  private st:StatusRede;
  constructor(private o:Opcoes){this.st={edicao:o.edicao,papel:'unico',conectado:false,conectando:false,meusIps:meusIps(),meuNome:os.hostname()};}
  get listeningPort(){const addr=this.server?.address();return typeof addr==='object'&&addr?addr.port:undefined;}
  get status(){return {...this.st,meusIps:meusIps()};}get papel(){return this.cfg.papel;}get repassando(){return this.papel==='principal';}get conectado(){return this.st.conectado;}
  private change(p:Partial<StatusRede>){this.st={...this.st,...p};this.o.aoMudarStatus(this.status);}
  aplicar(input:ConfigRede){
    if(!['unico','principal','secundario'].includes(input.papel))throw Error('Papel do computador inválido.');
    const cfg={...input};if(cfg.papel==='principal'&&cfg.endereco){cfg.endereco=validHost(cfg.endereco);cfg.codigo=normalizePairingCode(cfg.codigo);}
    if(cfg.papel==='secundario')cfg.meuCodigo=normalizePairingCode(cfg.meuCodigo);
    this.parar();this.stopped=false;this.cfg=cfg;
    this.change({papel:cfg.papel,conectado:false,conectando:false,erro:undefined,nomeOutroPc:undefined,versaoOutroPc:undefined,meuCodigo:cfg.papel==='secundario'?cfg.meuCodigo:undefined,endereco:cfg.papel==='principal'?cfg.endereco:undefined});
    if(cfg.papel==='secundario')this.startServer();else if(cfg.papel==='principal'&&cfg.endereco)this.connect();
  }
  novoCodigo(){const code=novoCodigo();this.aplicar({...this.cfg,meuCodigo:code});return code;}
  private send(ws:WebSocket,msg:Message){
    const state=this.connections.get(ws);if(!state?.channel||ws.readyState!==WebSocket.OPEN)throw Error('PC não autenticado.');
    if(ws.bufferedAmount>160*1024*1024)throw Error('A conexão está congestionada. Aguarde a transferência atual.');
    const data=Buffer.from(JSON.stringify(msg));if(data.length>MAX_MESSAGE)throw Error('Conteúdo maior que 128 MiB; reduza o tamanho do arquivo.');
    // Ordenação no socket evita intercalar sequências de partes de duas respostas.
    if(data.length<PART_BYTES){ws.send(state.channel.seal({kind:'message',body:msg}));return;}
    const id=randomUUID(),total=Math.ceil(data.length/PART_BYTES);
    for(let i=0;i<total;i++)ws.send(state.channel.seal({kind:'part',id,index:i,total,data:data.subarray(i*PART_BYTES,(i+1)*PART_BYTES).toString('base64')}));
  }
  private receive(ws:WebSocket,raw:string):Message|undefined {
    const state=this.connections.get(ws);if(!state?.channel)throw Error('PC não autenticado.');
    const p=state.channel.open(raw) as any;
    if(p?.kind==='message')return p.body as Message;
    if(p?.kind!=='part'||typeof p.id!=='string'||!Number.isInteger(p.total)||p.total<1||p.total>MAX_MESSAGE/PART_BYTES||!Number.isInteger(p.index)||typeof p.data!=='string')throw Error('Transferência de rede inválida.');
    if(p.index===0){if(state.parts)throw Error('Transferência duplicada.');state.parts={id:p.id,total:p.total,next:0,size:0,pieces:[],started:Date.now()};}
    const parts=state.parts;if(!parts||parts.id!==p.id||parts.total!==p.total||parts.next!==p.index||Date.now()-parts.started>120000)throw Error('Transferência fora de ordem.');
    const bytes=Buffer.from(p.data,'base64');parts.size+=bytes.length;if(parts.size>MAX_MESSAGE||bytes.length>PART_BYTES)throw Error('Transferência excedeu o limite.');
    parts.pieces.push(bytes);parts.next++;
    if(parts.next<parts.total)return;
    state.parts=undefined;return JSON.parse(Buffer.concat(parts.pieces).toString('utf8')) as Message;
  }
  private startServer(){
    const server=new WebSocketServer({port:this.o.port??PORTA,host:this.o.bindAddress,maxPayload:2*1024*1024,perMessageDeflate:false});this.server=server;
    server.on('listening',()=>this.o.log('ok',`Computador secundário aguardando pareamento autenticado na porta ${PORTA}.`));
    server.on('error',e=>this.change({erro:`Não foi possível abrir a conexão do Studio: ${(e as NodeJS.ErrnoException).code??'rede indisponível'}`}));
    server.on('connection',(ws,req)=>{
      if(this.connections.size>=4||req.headers.origin){ws.close(1008);return;}
      const challenge=newChallenge();const state:Connection={serverChallenge:challenge,ready:false};this.connections.set(ws,state);
      ws.send(JSON.stringify({protocol:PROTOCOL,challenge}));
      const deadline=setTimeout(()=>{if(!state.ready)ws.terminate();},8000);
      ws.on('error',()=>undefined);
      ws.on('message',async(raw,binary)=>{
        try {
          if(binary)throw Error('Protocolo inválido.');let text=String(raw);
          if(!state.channel){
            if(text.length>8192)throw Error('Pareamento inválido.');const initial=JSON.parse(text);
            if(initial.protocol!==PROTOCOL||typeof initial.clientChallenge!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(initial.clientChallenge)||typeof initial.hello!=='string')throw Error('Pareamento inválido.');
            state.channel=new SecureChannel(this.cfg.meuCodigo,state.serverChallenge+'.'+initial.clientChallenge,'server');text=initial.hello;
          }
          const m=this.receive(ws,text);if(!m)return;
          if(!state.ready){
            if(m.t!=='hello'||typeof m.nome!=='string'||m.nome.length>128||typeof m.versao!=='string'||m.versao.length>48)throw Error('Pareamento recusado.');
            state.ready=true;state.name=m.nome;clearTimeout(deadline);this.send(ws,{t:'welcome',nome:os.hostname(),versao:this.o.versao});
            this.change({conectado:true,nomeOutroPc:m.nome,versaoOutroPc:m.versao});this.o.log('ok',`Computador ${m.nome} pareado com criptografia.`);return;
          }
          if(m.t!=='call'||!Number.isSafeInteger(m.id)||m.id<1||typeof m.nome!=='string'||!Array.isArray(m.args)||m.args.length>12)throw Error('Comando inválido.');
          if(!advancedActionSet.has(m.nome)||m.id<=(state.lastCall??0)||(state.activeCalls??0)>=16)throw Error('Comando remoto inválido ou excesso de operações.');
          state.lastCall=m.id;state.activeCalls=(state.activeCalls??0)+1;
          try {const valor=await this.o.executar(m.nome,m.args);this.send(ws,{t:'reply',id:m.id,ok:true,valor});}
          catch(e){this.send(ws,{t:'reply',id:m.id,ok:false,erro:redact(e instanceof Error?e.message:'Falha no comando remoto.')});}
          finally{state.activeCalls=(state.activeCalls??1)-1;}
        }catch{ws.close(1008,'Pareamento ou mensagem inválidos.');}
      });
      ws.once('close',()=>{clearTimeout(deadline);this.connections.delete(ws);const other=[...this.connections.values()].find(v=>v.ready);this.change({conectado:!!other,nomeOutroPc:other?.name});});
    });
    if(this.o.discovery===false)return;
    const d=dgram.createSocket({type:'udp4',reuseAddr:true});this.discovery=d;
    d.on('message',(m,r)=>{if(m.toString()===DISCOVERY)d.send(JSON.stringify({protocol:PROTOCOL,nome:os.hostname(),versao:this.o.versao}),r.port,r.address);});
    d.on('error',()=>undefined);d.bind(SEARCH_PORT);
  }
  private connect(){
    if(this.stopped)return;const host=validHost(this.cfg.endereco);const authority=net.isIP(host)===6?`[${host}]`:host;
    this.change({conectando:true,erro:undefined});const ws=new WebSocket(`ws://${authority}:${this.o.port??PORTA}`,{handshakeTimeout:6000,maxPayload:2*1024*1024,perMessageDeflate:false});this.client=ws;
    const state:Connection={ready:false};this.connections.set(ws,state);
    const deadline=setTimeout(()=>{if(!state.ready)ws.terminate();},10000);
    ws.on('error',()=>{if(this.client===ws)this.change({conectando:false,erro:'Não foi possível conectar ao computador. Confira endereço e pareamento.'});});
    ws.on('message',(raw,binary)=>{
      try {
        if(binary)throw Error('Protocolo inválido.');
        if(!state.channel){const hello=JSON.parse(String(raw));if(hello.protocol!==PROTOCOL||typeof hello.challenge!=='string')throw Error('Versão de protocolo incompatível.');const clientChallenge=newChallenge();state.channel=new SecureChannel(this.cfg.codigo,hello.challenge+'.'+clientChallenge,'client');
          const encrypted=state.channel.seal({kind:'message',body:{t:'hello',nome:os.hostname(),versao:this.o.versao}});
          ws.send(JSON.stringify({protocol:PROTOCOL,clientChallenge,hello:encrypted}));return;}
        const m=this.receive(ws,String(raw));if(!m)return;
        if(!state.ready){if(m.t!=='welcome'||typeof m.nome!=='string'||m.nome.length>128||typeof m.versao!=='string'||m.versao.length>48)throw Error('Pareamento recusado.');state.ready=true;clearTimeout(deadline);this.change({conectado:true,conectando:false,nomeOutroPc:m.nome,versaoOutroPc:m.versao,erro:undefined});return;}
        if(m.t==='reply'){const p=this.pending.get(m.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(m.id);m.ok?p.resolve(m.valor):p.reject(Error(m.erro??'Ação remota recusada.'));}
        else if(m.t==='event'&&typeof m.canal==='string'&&advancedEventSet.has(m.canal))this.o.aoEvento(m.canal,m.dado);
        else throw Error('Mensagem de rede inválida.');
      }catch{ws.close(1008);this.change({erro:'O pareamento não foi autenticado. Confira o código e as versões do Studio.'});}
    });
    ws.once('close',(code)=>{clearTimeout(deadline);this.connections.delete(ws);if(this.client!==ws)return;this.client=undefined;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error('Computador desconectado. O comando não será repetido automaticamente.'));}this.pending.clear();this.change({conectado:false,conectando:false,...(!state.ready?{erro:code===1008?'O pareamento foi recusado. Confira o código e a versão do outro PC.':'A conexão terminou antes de autenticar o computador.'}:{})});if(!this.stopped)this.reconnect=setTimeout(()=>this.connect(),5000);});
  }
  chamar(nome:string,args:unknown[],tempoMaximo=60000):Promise<unknown>{
    if(!this.client||!this.connections.get(this.client)?.ready)return Promise.reject(Error('PC secundário não conectado.'));
    const id=this.nextId++;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('O computador não respondeu no prazo. Consulte o estado antes de repetir.'));},Math.max(1000,Math.min(2*60*60_000,tempoMaximo)));
      this.pending.set(id,{resolve,reject,timer});try{this.send(this.client!,{t:'call',id,nome,args});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});
  }
  transmitir(canal:string,dado:unknown){if(!advancedEventSet.has(canal))return;for(const [ws,c] of this.connections){if(this.papel==='secundario'&&c.ready){try{this.send(ws,{t:'event',canal,dado});}catch{ws.close(1009);}}}}
  parar(){this.stopped=true;clearTimeout(this.reconnect);for(const [ws] of this.connections){ws.removeAllListeners();ws.on('error',()=>undefined);ws.terminate();}this.connections.clear();this.server?.close();this.server=undefined;this.client=undefined;try{this.discovery?.close();}catch{}this.discovery=undefined;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error('Conexão encerrada.'));}this.pending.clear();}
}
export function procurarNaRede():Promise<PcEncontrado[]> {
  return new Promise(resolve=>{const socket=dgram.createSocket('udp4'),found=new Map<string,PcEncontrado>();let done=false;
    const end=()=>{if(done)return;done=true;try{socket.close();}catch{}resolve([...found.values()]);};
    const timer=setTimeout(end,1800);socket.on('error',()=>{clearTimeout(timer);end();});
    socket.on('message',(raw,r)=>{try{const m=JSON.parse(raw.toString());if(m.protocol===PROTOCOL&&typeof m.nome==='string'&&m.nome.length<=128&&typeof m.versao==='string')found.set(r.address,{endereco:r.address,nome:m.nome,versao:m.versao});}catch{}});
    socket.bind(0,()=>{socket.setBroadcast(true);socket.send(DISCOVERY,SEARCH_PORT,'255.255.255.255');});
  });
}
