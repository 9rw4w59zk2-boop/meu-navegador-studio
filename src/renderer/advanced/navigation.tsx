import { Icone } from './componentes'
export const advancedNavigation = [
  {key:'perfis', label:'Perfis', group:'Navegação', icon:Icone.perfis},
  {key:'favoritos', label:'Favoritos', group:'Navegação', icon:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z"/></svg>},
  {key:'vivo', label:'Ao vivo', group:'Navegação', icon:Icone.vivo},
  {key:'janelas', label:'Janelas', group:'Navegação', icon:Icone.janelas},
  {key:'proxies', label:'Proxies', group:'Navegação', icon:Icone.proxies},
  {key:'imagens', label:'Criar imagens', group:'Criação', icon:Icone.imagem},
  {key:'animar', label:'Animar', group:'Criação', icon:Icone.animar},
  {key:'galeria', label:'Galeria', group:'Criação', icon:Icone.imagem},
  {key:'prompts', label:'Prompts', group:'Criação', icon:Icone.sugestoes},
  {key:'lives', label:'Lives · OBS', group:'Produção', icon:Icone.lives},
  {key:'lives-vps', label:'Lives VPS', group:'Produção', icon:Icone.lives},
  {key:'computadores', label:'Computadores', group:'Central', icon:Icone.monitor},
  {key:'hardware', label:'Hardware', group:'Central', icon:Icone.monitor},
  {key:'config', label:'Configurações', group:'Central', icon:Icone.config},
  {key:'atualizacoes', label:'Atualizações', group:'Central', icon:Icone.atualizar},
  {key:'sugestoes', label:'Sugestões', group:'Central', icon:Icone.sugestoes},
  {key:'logs', label:'Logs', group:'Central', icon:Icone.logs},
] as const
export type AdvancedSection = typeof advancedNavigation[number]['key']
export const isAdvancedSection = (value: unknown): value is AdvancedSection => advancedNavigation.some(item => item.key === value)
