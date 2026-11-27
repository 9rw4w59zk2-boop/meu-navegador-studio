import { useEffect, useState } from 'react'
import { Modal } from './componentes'
interface Pedido {texto:string;titulo:string;soOk:boolean;perigo:boolean;responder:(value:boolean)=>void}
const pending: Pedido[] = []
let update: (() => void) | null = null
const request = (pedido: Pedido) => {pending.push(pedido);update?.()}
export function confirmar(texto: string, opcoes: {titulo?:string;perigo?:boolean} = {}): Promise<boolean> {
  return new Promise(responder => request({texto,titulo:opcoes.titulo ?? 'Confirmar',soOk:false,perigo:!!opcoes.perigo,responder}))
}
export function avisar(texto: string, titulo = 'Aviso'): Promise<void> {
  return new Promise(resolve => request({texto,titulo,soOk:true,perigo:false,responder:() => resolve()}))
}
export function JanelaConfirmacao() {
  const [, refresh] = useState(0)
  useEffect(() => {update = () => refresh(value => value + 1);update();return () => {update=null;pending.splice(0).forEach(item=>item.responder(false))}}, [])
  const current = pending[0]
  if (!current) return null
  const answer = (yes: boolean) => {pending.shift();current.responder(yes);refresh(value => value+1)}
  return <Modal titulo={current.titulo} aoFechar={() => answer(false)}>
    <p style={{margin:0,whiteSpace:'pre-line',lineHeight:1.6}}>{current.texto}</p>
    <div className="linha" style={{justifyContent:'flex-end'}}>
      {!current.soOk && <button className="btn" onClick={() => answer(false)}>Cancelar</button>}
      <button className={`btn ${current.perigo?'perigo':'primario'}`} onClick={() => answer(true)}>{current.soOk?'Entendi':'Confirmar'}</button>
    </div>
  </Modal>
}
