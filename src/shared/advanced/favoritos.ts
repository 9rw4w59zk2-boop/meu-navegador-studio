import type { ConfiguracaoFavorito } from './types'
import { normalizeSite } from './site-url'

export function configuracaoFavorito(o: ConfiguracaoFavorito): ConfiguracaoFavorito {
  return {
    quantidade: o.quantidade, nomeBase: o.nomeBase, comecarDe: o.comecarDe,
    etiqueta: o.etiqueta, sistema: o.sistema, porcentagens: o.porcentagens,
    site2: o.site2 === undefined ? undefined : normalizeSite(o.site2, true), cookies: o.cookies, privacidade: o.privacidade,
    ajustesPrivacidade: o.privacidade === 'personalizada' ? o.ajustesPrivacidade : undefined,
    abrirAoCriar: o.abrirAoCriar, tempoAberto: o.tempoAberto, aoAcabar: o.aoAcabar,
    tempoFechadoMinutos: o.tempoFechadoMinutos, tempoFechado: o.tempoFechado,
    recarregar: o.recarregar, manterAtivas: o.manterAtivas, encerrarCiclo: o.encerrarCiclo
  }
}

export function siteFavorito(texto: string): string {
  return normalizeSite(texto)
}

export const MAX_HORAS_CICLO = 168

export function horasCicloValidas(horas: number) {
  return Number.isFinite(horas) && horas >= 1 / 60 && horas <= MAX_HORAS_CICLO
}
