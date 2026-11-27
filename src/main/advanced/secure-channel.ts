import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
export const PROTOCOL='studio-advanced/1';
export const MAX_PACKET_BYTES=1024*1024;
export const newPairingCode=()=>randomBytes(16).toString('hex').toUpperCase();
export function normalizePairingCode(value:unknown) {
  if(typeof value!=='string')throw Error('Código de pareamento inválido.');
  const code=value.replace(/[ -]/g,'').toUpperCase();
  if(!/^[A-F0-9]{32}$/.test(code))throw Error('Copie o código de pareamento de 32 caracteres do outro PC.');
  return code;
}
export const newChallenge=()=>randomBytes(32).toString('base64url');

/** Autenticação mútua por segredo de 128 bits; cifragem direcional e ordem estrita por conexão. */
export class SecureChannel {
  private sent=0;
  private received=0;
  private tx:Buffer;
  private rx:Buffer;
  private txDirection:string;
  private rxDirection:string;
  constructor(code:string,readonly challenge:string,role:'client'|'server') {
    if(!/^[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}$/.test(challenge))throw Error('Desafio de pareamento inválido.');
    const secret=Buffer.from(normalizePairingCode(code),'hex');
    const keys=Buffer.from(hkdfSync('sha256',secret,Buffer.from(challenge,'utf8'),Buffer.from(PROTOCOL),64));
    this.tx=keys.subarray(role==='client'?0:32,role==='client'?32:64);
    this.rx=keys.subarray(role==='client'?32:0,role==='client'?64:32);
    this.txDirection=role==='client'?'client':'server';this.rxDirection=role==='client'?'server':'client';
  }
  seal(value:unknown):string {
    const bytes=Buffer.from(JSON.stringify(value));
    if(bytes.length>MAX_PACKET_BYTES)throw Error('Pacote de rede excedeu o limite.');
    const n=++this.sent;if(!Number.isSafeInteger(n))throw Error('Reconecte o computador.');
    const iv=Buffer.alloc(12);iv.writeBigUInt64BE(BigInt(n),4);
    const cipher=createCipheriv('aes-256-gcm',this.tx,iv);
    cipher.setAAD(Buffer.from(`${PROTOCOL}:${this.txDirection}:${this.challenge}:${n}`));
    const data=Buffer.concat([cipher.update(bytes),cipher.final()]);
    return JSON.stringify({protocol:PROTOCOL,n,data:data.toString('base64'),tag:cipher.getAuthTag().toString('base64')});
  }
  open(text:string):unknown {
    if(text.length>MAX_PACKET_BYTES*1.5)throw Error('Pacote de rede excedeu o limite.');
    const packet=JSON.parse(text);
    if(packet?.protocol!==PROTOCOL||packet.n!==this.received+1||typeof packet.data!=='string'||typeof packet.tag!=='string')throw Error('Protocolo, ordem ou autenticação de rede inválidos.');
    const n=packet.n,tag=Buffer.from(packet.tag,'base64');if(tag.length!==16)throw Error('Autenticação de rede inválida.');
    const iv=Buffer.alloc(12);iv.writeBigUInt64BE(BigInt(n),4);
    const decipher=createDecipheriv('aes-256-gcm',this.rx,iv);
    decipher.setAAD(Buffer.from(`${PROTOCOL}:${this.rxDirection}:${this.challenge}:${n}`));decipher.setAuthTag(tag);
    const bytes=Buffer.concat([decipher.update(Buffer.from(packet.data,'base64')),decipher.final()]);
    const value=JSON.parse(bytes.toString('utf8'));this.received=n;return value;
  }
}
