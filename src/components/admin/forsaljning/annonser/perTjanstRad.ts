// Raden under rubriken Per tjänst: kostnad mot fakturerat.

import type { AnnonsTjanst } from '../../../../services/forsaljningMarknadService'

/** En rad som säger det viktigaste: mest per annonskrona och största kostnaden. */
export function perTjanstRad(rader: AnnonsTjanst[]): string | undefined {
  // Varumärke är inte ny efterfrågan (den som söker på Begone har redan hittat oss) och Övrigt är rester
  const med = rader.filter((r) => r.kostnad > 0 && r.tjanst !== 'Övrigt' && r.tjanst !== 'Varumärke')
  if (!med.length) return undefined
  const total = rader.reduce((s, r) => s + r.kostnad, 0)
  const bast = [...med].sort((a, b) => b.fakturerat / b.kostnad - a.fakturerat / a.kostnad)[0]!
  const storst = [...med].sort((a, b) => b.kostnad - a.kostnad)[0]!
  const andel = total ? Math.round((storst.kostnad / total) * 100) : 0
  if (!bast.fakturerat) return `${storst.tjanst} står för ${andel} % av kostnaden. Inget spårat fakturerat än.`
  return bast.tjanst === storst.tjanst
    ? `${bast.tjanst} ger mest per annonskrona och står för ${andel} % av kostnaden.`
    : `${bast.tjanst} ger mest per annonskrona, ${storst.tjanst} står för ${andel} % av kostnaden.`
}
