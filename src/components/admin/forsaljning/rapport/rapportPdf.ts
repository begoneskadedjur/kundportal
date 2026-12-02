// Ritar rapporten för perioden (rapportInnehall.ts) som PDF med jsPDF i webbläsaren. Följer BeGones
// standard för interna dokument: försättssida med logga uppe till vänster, dokumenttyp uppe till höger,
// grön kicker, stor titel, grönt streck och metadatablock; avsnitt med grönt nummer och grå linje under;
// tabeller med ljusgrön rubrikrad och zebrarader; rutor med grön vänsterkant för nyckeltalen.
// Alla tal och texter kommer färdiga ur innehållet, här räknas ingenting.

import type { jsPDF as JsPdf } from 'jspdf'
import { tal } from '../../marknad/marknadFormat'
import type { Avsnitt, Block, Kolumn, Rapport } from './rapportInnehall'

type Rgb = [number, number, number]

const FARG = {
  brand: [32, 197, 143] as Rgb,
  text: [31, 41, 55] as Rgb,
  rubrik: [15, 23, 42] as Rgb,
  gra: [107, 114, 128] as Rgb,
  linje: [229, 231, 235] as Rgb,
  rubrikrad: [240, 253, 249] as Rgb,
  zebra: [250, 250, 250] as Rgb,
  vit: [255, 255, 255] as Rgb,
}

const W = 210
const H = 297
const VANSTER = 18
const HOGER = 18
const TOPP = 22
const BOTTEN = 20
const BREDD = W - VANSTER - HOGER

const hex = (h: string): Rgb => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h)
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : FARG.gra
}

// Tecken som standardtypsnittet (WinAnsi) kan rita; allt annat byts eller tas bort
const TILLATNA_UTOVER_LATIN1 = new Set(['–', '—', '‘', '’', '“', '”', '•', '…', '€'])

/** Gör en text ritbar med standardtypsnittet: smala mellanslag blir hårda, minus blir bindestreck. */
export function rensa(text: string): string {
  let ut = ''
  for (const c of text.replace(/[\u202f\u2009\u2007]/g, '\u00a0').replace(/\u2212/g, '-')) {
    const k = c.codePointAt(0) ?? 0
    if (k <= 0xff || TILLATNA_UTOVER_LATIN1.has(c)) ut += c
  }
  return ut
}

/** Snygga steg för y-axeln: 0, steg, 2 steg ... som täcker max. */
export function axelSteg(max: number, antal = 4): number[] {
  if (!(max > 0)) return [0, 1]
  const grov = max / antal
  const pot = 10 ** Math.floor(Math.log10(grov))
  const steg = [1, 2, 2.5, 5, 10].map((x) => x * pot).find((s) => s >= grov) ?? 10 * pot
  const ut: number[] = []
  for (let v = 0; v <= max + steg * 0.001; v += steg) ut.push(v)
  if (ut[ut.length - 1]! < max) ut.push(ut[ut.length - 1]! + steg)
  return ut
}

const axelText = (v: number) => (Math.abs(v) >= 1000 ? `${tal(v / 1000)}\u00a0tkr` : tal(v))

export function ritaRapport(Pdf: typeof JsPdf, r: Rapport, logga: string | null): JsPdf {
  const doc = new Pdf({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = TOPP

  const font = (storlek: number, stil: 'normal' | 'bold' = 'normal', farg: Rgb = FARG.text) => {
    doc.setFont('helvetica', stil)
    doc.setFontSize(storlek)
    doc.setTextColor(...farg)
  }
  // Hårt mellanslag hindrar radbrytning inne i belopp när texten delas, men ritas som vanligt mellanslag
  // (standardtypsnittet mäter det fel, så högerställda belopp hamnar snett annars)
  const MJUK = /\u00ad/g
  const text = (t: string, x: number, yy: number, opt?: Parameters<JsPdf['text']>[3]) =>
    doc.text(rensa(t).replace(/\u00a0/g, ' ').replace(MJUK, ''), x, yy, opt)
  const dela = (t: string, bredd: number): string[] => doc.splitTextToSize(rensa(t).replace(MJUK, ''), bredd) as string[]
  /** Kolumnrubriker bryts bara mellan ord eller vid mjukt bindestreck (\u00ad), aldrig mitt i ett ord. */
  const delaRubrik = (t: string, bredd: number): string[] => {
    const rader: string[] = []
    const passar = (x: string) => doc.getTextWidth(x.replace(MJUK, '')) <= bredd
    let nu = ''
    for (const ord of rensa(t).split(' ')) {
      const prov = nu ? nu + ' ' + ord : ord
      if (passar(prov)) {
        nu = prov
        continue
      }
      if (nu) rader.push(nu.replace(MJUK, ''))
      let rest = ord
      while (!passar(rest) && rest.includes('\u00ad')) {
        const delar = rest.split('\u00ad')
        let i = delar.length - 1
        while (i > 1 && !passar(delar.slice(0, i).join('') + '-')) i--
        rader.push(delar.slice(0, i).join('') + '-')
        rest = delar.slice(i).join('\u00ad')
      }
      nu = rest
    }
    if (nu) rader.push(nu.replace(MJUK, ''))
    return rader
  }
  const rad = (storlek: number) => storlek * 0.3528 * 1.45

  const nySida = () => {
    doc.addPage()
    y = TOPP
  }
  const plats = (h: number) => {
    if (y + h > H - BOTTEN) nySida()
  }

  // ---------- Försättssidan ----------
  if (logga) {
    try {
      doc.addImage(logga, 'JPEG', VANSTER, 16, 40, 26.8)
    } catch {
      font(20, 'bold', FARG.rubrik)
      text('BeGone', VANSTER, 28)
    }
  } else {
    font(20, 'bold', FARG.rubrik)
    text('BeGone', VANSTER, 28)
  }
  font(8, 'normal', FARG.gra)
  doc.setCharSpace(0.6)
  text('INTERNT UNDERLAG', W - HOGER, 22, { align: 'right' })
  doc.setCharSpace(0)

  y = 108
  font(9, 'bold', FARG.brand)
  doc.setCharSpace(0.8)
  text('UPPFÖLJNING', VANSTER, y)
  doc.setCharSpace(0)
  y += 13
  font(30, 'bold', FARG.rubrik)
  text(r.titel, VANSTER, y)
  y += 10
  font(13, 'normal', FARG.gra)
  text(r.undertitel, VANSTER, y)
  y += 7
  doc.setFillColor(...FARG.brand)
  doc.rect(VANSTER, y, 24, 1.1, 'F')
  y += 14
  for (const [k, v] of r.metadata) {
    font(9, 'normal', FARG.gra)
    text(k, VANSTER, y)
    font(9, 'normal', FARG.text)
    text(v, VANSTER + 38, y)
    y += 6
  }
  y += 6
  font(9, 'normal', FARG.gra)
  const inneh = r.avsnitt.map((a, i) => `${i + 1}. ${a.rubrik}`)
  font(9, 'bold', FARG.rubrik)
  text('Innehåll', VANSTER, y)
  y += 5.5
  font(9, 'normal', FARG.text)
  for (const t of inneh) {
    text(t, VANSTER, y)
    y += 5
  }

  // ---------- Avsnitten ----------
  const rubrik = (nr: number, t: string) => {
    plats(24)
    font(15, 'bold', FARG.brand)
    const nrText = `${nr}.`
    text(nrText, VANSTER, y)
    const nrBredd = doc.getTextWidth(nrText) + 2.5
    font(15, 'bold', FARG.rubrik)
    text(t, VANSTER + nrBredd, y)
    y += 2.8
    doc.setDrawColor(...FARG.linje)
    doc.setLineWidth(0.3)
    doc.line(VANSTER, y, W - HOGER, y)
    y += 7
  }

  const underrubrik = (t: string) => {
    plats(14)
    font(10, 'bold', FARG.rubrik)
    text(t, VANSTER, y)
    y += 5.5
  }

  const ritaText = (b: Extract<Block, { typ: 'text' }>) => {
    const storlek = b.dampad ? 8.5 : 9.8
    font(storlek, 'normal', b.dampad ? FARG.gra : FARG.text)
    for (const l of dela(b.text, BREDD)) {
      plats(rad(storlek))
      text(l, VANSTER, y)
      y += rad(storlek)
    }
    y += 3
  }

  const ritaRuta = (b: Extract<Block, { typ: 'ruta' }>) => {
    const h = 10 + b.rader.length * 6.4
    plats(h + 4)
    doc.setFillColor(...FARG.rubrikrad)
    doc.rect(VANSTER, y, BREDD, h, 'F')
    doc.setFillColor(...FARG.brand)
    doc.rect(VANSTER, y, 1.4, h, 'F')
    font(10, 'bold', FARG.rubrik)
    text(b.titel, VANSTER + 6, y + 7)
    let yy = y + 13.5
    for (const [k, v] of b.rader) {
      font(9.8, 'normal', FARG.gra)
      text(k, VANSTER + 6, yy)
      font(11, 'bold', FARG.rubrik)
      text(v, VANSTER + 58, yy)
      yy += 6.4
    }
    y += h + 5
  }

  const ritaTabell = (b: Extract<Block, { typ: 'tabell' }>) => {
    if (b.titel) underrubrik(b.titel)
    const summa = b.kolumner.reduce((s, k) => s + (k.bredd ?? 1), 0)
    const bredder = b.kolumner.map((k) => (BREDD * (k.bredd ?? 1)) / summa)
    const x0 = bredder.map((_, i) => VANSTER + bredder.slice(0, i).reduce((s, w) => s + w, 0))
    const storlek = b.kolumner.length > 8 ? 6.6 : b.kolumner.length > 6 ? 7 : 7.8
    const lh = rad(storlek)
    const pad = b.kolumner.length > 8 ? 1.1 : 1.4
    const celler = (varden: string[], fet: boolean, rubrikrad = false) => {
      font(storlek, fet ? 'bold' : 'normal')
      // Högerställda tal bryts aldrig: ett belopp som är lite för brett får gå ut i cellens marginal
      return varden.map((v, i) => (rubrikrad ? delaRubrik(v, bredder[i]! - pad * 2) : b.kolumner[i]?.hoger ? [v] : dela(v, bredder[i]! - pad * 2)))
    }
    const ritaRad = (rader: string[][], kolumner: Kolumn[], h: number, fyll: Rgb | null, fet: boolean, farg: Rgb) => {
      if (fyll) {
        doc.setFillColor(...fyll)
        doc.rect(VANSTER, y, BREDD, h, 'F')
      }
      font(storlek, fet ? 'bold' : 'normal', farg)
      rader.forEach((linjer, i) => {
        const k = kolumner[i]!
        linjer.forEach((l, j) => {
          const yy = y + pad + lh * (j + 1) - 0.9
          if (k.hoger) text(l, x0[i]! + bredder[i]! - pad, yy, { align: 'right' })
          else text(l, x0[i]! + pad, yy)
        })
      })
      y += h
    }
    const huvud = celler(
      b.kolumner.map((k) => k.rubrik),
      true,
      true,
    )
    const huvudH = Math.max(...huvud.map((l) => l.length)) * lh + pad * 2
    const ritaHuvud = () => {
      ritaRad(huvud, b.kolumner, huvudH, FARG.rubrikrad, true, FARG.rubrik)
      doc.setDrawColor(...FARG.linje)
      doc.setLineWidth(0.3)
      doc.line(VANSTER, y, W - HOGER, y)
    }
    plats(huvudH + lh * 2 + pad * 2)
    ritaHuvud()
    b.rader.forEach((radV, i) => {
      const fet = !!b.fet?.includes(i)
      const c = celler(radV, fet)
      const h = Math.max(1, ...c.map((l) => l.length)) * lh + pad * 2
      if (y + h > H - BOTTEN) {
        nySida()
        ritaHuvud()
      }
      if (fet) {
        doc.setDrawColor(...FARG.gra)
        doc.setLineWidth(0.3)
        doc.line(VANSTER, y, W - HOGER, y)
      }
      ritaRad(c, b.kolumner, h, !fet && i % 2 === 1 ? FARG.zebra : null, fet, fet ? FARG.rubrik : FARG.text)
    })
    doc.setDrawColor(...FARG.linje)
    doc.setLineWidth(0.3)
    doc.line(VANSTER, y, W - HOGER, y)
    y += 5
  }

  const teckenforklaring = (poster: Array<{ namn: string; farg: string; linje?: boolean }>) => {
    font(7.5, 'normal', FARG.text)
    let x = VANSTER
    for (const p of poster) {
      const bredd = doc.getTextWidth(rensa(p.namn)) + 9
      if (x + bredd > W - HOGER) {
        x = VANSTER
        y += 4.6
      }
      doc.setFillColor(...hex(p.farg))
      doc.setDrawColor(...hex(p.farg))
      if (p.linje) {
        doc.setLineWidth(0.6)
        doc.line(x, y - 1.2, x + 4, y - 1.2)
      } else {
        doc.rect(x, y - 2.6, 3, 3, 'F')
      }
      text(p.namn, x + 5, y)
      x += bredd
    }
    y += 6
  }

  const ritaStaplar = (b: Extract<Block, { typ: 'staplar' }>) => {
    const hojd = 62
    plats(hojd + 26)
    underrubrik(b.titel)
    const n = b.etiketter.length
    const summor = b.etiketter.map((_, i) => (b.staplat ? b.serier.reduce((s, se) => s + Math.max(0, se.varden[i] ?? 0), 0) : Math.max(0, ...b.serier.map((se) => se.varden[i] ?? 0))))
    const linjeMax = Math.max(0, ...(b.linje?.varden ?? []).map((v) => v ?? 0))
    const steg = axelSteg(Math.max(...summor, linjeMax))
    const max = steg[steg.length - 1]!
    const axelBredd = 16
    const x0 = VANSTER + axelBredd
    const bredd = BREDD - axelBredd
    const top = y + 2
    const bas = top + hojd
    const yFor = (v: number) => bas - (Math.max(0, v) / max) * hojd
    font(6.8, 'normal', FARG.gra)
    doc.setLineWidth(0.2)
    for (const s of steg) {
      doc.setDrawColor(...FARG.linje)
      doc.line(x0, yFor(s), x0 + bredd, yFor(s))
      text(axelText(s), x0 - 1.5, yFor(s) + 1, { align: 'right' })
    }
    const fack = bredd / Math.max(1, n)
    const stapelB = Math.min(14, fack * (b.staplat ? 0.62 : 0.8))
    b.etiketter.forEach((etikett, i) => {
      const mitt = x0 + fack * (i + 0.5)
      if (b.staplat) {
        let botten = bas
        for (const se of b.serier) {
          const v = Math.max(0, se.varden[i] ?? 0)
          if (!v) continue
          const h = (v / max) * hojd
          doc.setFillColor(...hex(se.farg))
          doc.rect(mitt - stapelB / 2, botten - h, stapelB, h, 'F')
          botten -= h
        }
      } else {
        const del = stapelB / Math.max(1, b.serier.length)
        b.serier.forEach((se, j) => {
          const v = Math.max(0, se.varden[i] ?? 0)
          const h = (v / max) * hojd
          doc.setFillColor(...hex(se.farg))
          if (h > 0) doc.rect(mitt - stapelB / 2 + j * del, bas - h, del * 0.92, h, 'F')
        })
      }
      font(6.8, b.markerade?.[i] ? 'bold' : 'normal', b.markerade?.[i] ? FARG.rubrik : FARG.gra)
      const linjer = dela(etikett, fack - 1).slice(0, 2)
      linjer.forEach((l, j) => text(l, mitt, bas + 3.6 + j * 3, { align: 'center' }))
    })
    if (b.linje) {
      doc.setDrawColor(...hex(b.linje.farg))
      doc.setFillColor(...hex(b.linje.farg))
      doc.setLineWidth(0.6)
      let forra: [number, number] | null = null
      b.linje.varden.forEach((v, i) => {
        if (v == null) {
          forra = null
          return
        }
        const p: [number, number] = [x0 + fack * (i + 0.5), yFor(v)]
        if (forra) doc.line(forra[0], forra[1], p[0], p[1])
        doc.circle(p[0], p[1], 0.7, 'F')
        forra = p
      })
    }
    y = bas + 10
    teckenforklaring([...b.serier.map((s) => ({ namn: s.namn, farg: s.farg })), ...(b.linje ? [{ namn: b.linje.namn, farg: b.linje.farg, linje: true }] : [])])
  }

  const ritaLiggande = (b: Extract<Block, { typ: 'liggande' }>) => {
    plats(8 + b.rader.length * 7.5)
    underrubrik(b.titel)
    const namnB = 30
    const textB = 30
    const max = Math.max(1, ...b.rader.map((r) => r.varde))
    for (const r of b.rader) {
      font(8.8, 'normal', FARG.text)
      text(r.namn, VANSTER, y + 3.4)
      const w = ((BREDD - namnB - textB) * Math.max(0, r.varde)) / max
      doc.setFillColor(...hex(b.farg))
      if (w > 0) doc.rect(VANSTER + namnB, y, w, 4.6, 'F')
      font(8.8, 'bold', FARG.rubrik)
      text(r.text, VANSTER + namnB + w + 2, y + 3.4)
      y += 7
    }
    y += 3
  }

  const ritaAvsnitt = (a: Avsnitt, nr: number) => {
    nySida()
    rubrik(nr, a.rubrik)
    for (const b of a.block) {
      if (b.typ === 'text') ritaText(b)
      else if (b.typ === 'ruta') ritaRuta(b)
      else if (b.typ === 'tabell') ritaTabell(b)
      else if (b.typ === 'staplar') ritaStaplar(b)
      else ritaLiggande(b)
    }
  }

  r.avsnitt.forEach((a, i) => ritaAvsnitt(a, i + 1))

  // ---------- Sidhuvud och sidfot ----------
  const sidor = doc.getNumberOfPages()
  for (let s = 1; s <= sidor; s++) {
    doc.setPage(s)
    font(7.5, 'normal', FARG.gra)
    doc.setDrawColor(...FARG.linje)
    doc.setLineWidth(0.2)
    doc.line(VANSTER, H - 13, W - HOGER, H - 13)
    text('Begone Skadedjur', VANSTER, H - 9)
    text(`${r.titel}, ${r.fran} till ${r.till}`, W / 2, H - 9, { align: 'center' })
    text(`Sida ${s} av ${sidor}`, W - HOGER, H - 9, { align: 'right' })
  }
  return doc
}

/** Läser loggan till en data-url. Utan logga byggs rapporten ändå (med namnet i text). */
export async function lasLogga(url = '/images/begone-logo-dokument.jpeg'): Promise<string | null> {
  try {
    const svar = await fetch(url)
    if (!svar.ok) return null
    const blob = await svar.blob()
    return await new Promise<string | null>((resolve) => {
      const l = new FileReader()
      l.onload = () => resolve(typeof l.result === 'string' ? l.result : null)
      l.onerror = () => resolve(null)
      l.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/** Bygger och laddar ned rapporten. jsPDF laddas först när någon trycker på knappen. */
export async function laddaNerRapport(r: Rapport): Promise<void> {
  const [{ jsPDF }, logga] = await Promise.all([import('jspdf'), lasLogga()])
  const doc = ritaRapport(jsPDF, r, logga)
  doc.save(r.filnamn)
}
