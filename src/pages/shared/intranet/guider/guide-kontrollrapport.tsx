// src/pages/shared/intranet/guider/guide-kontrollrapport.tsx
// Guidemodul: Skicka kontrollrapporten till kunden (tekniker, nya arbetsvyn, telefon och dator).
// Två vägar, båda i EditContractCaseModal i stegflödet för service_type inspection:
//  1. Steget Klart när kontrollen är klarmarkerad: rutan Rapporten är klar (KlartRapport med
//     useKontrollRapport, 3.132.0): Skicka till kund med kundens adress, frågan Skicka till kund?
//     (SkickaTillKundArk med mottagarlistan, 3.157.0: Lägg till, Tidigare mottagare hos kunden,
//     Avbryt, Skicka), toasten Kontrollrapporten skickad till a, b, och rutan
//     Kontrollrapporten är skickad / Skickad till a och b. Skärmdelarna ligger i _rapporter.tsx.
//  2. Steget Rapport, kortet Kontrollrapport (InspectionReportSection: Kontrollrunda avslutad,
//     PDF, Excel, Skicka till kund, Mottagare (", ett mejl till N adresser"), samma mottagarfält
//     i kompakt storlek, Skicka, Skicka kontrollrapporten som PDF till a, b?, Avbryt,
//     Bekräfta och skicka, Rapporten skickas från noreply@begone.se med svar till
//     info@begone.se. Bilagor över 8 MB skickas inte.).
// Förvaltaren läggs sedan 3.157.0 till direkt i arket i Klart, i samma mejl som kunden.
// Kunden: CustomerPortalLayout Rapporter, SanitationReports fliken Kontrollrapporter.
// Kontrollerat 2026-10-24, Klart-rutan 2026-11-13, mottagarna 2026-12-17. Påhittad kund.

import { useState } from 'react'
import { Icon } from '../../../../components/icons/Icon'
import { Markor, OvningRam, type OvningSvar } from '../skarmkit'
import { NyArende, NyGrupp, NyRad, NySkarm, useGuideEnhet } from '../skarmkit/nyvy'
import type { StegId } from '../../../../components/technician/ny/steg/stegKonfig'
import type { GuideModul } from './registry'
import { Hjalp, KlartAvslutat, Toast, mk } from './_nyvy_stationer'
import { MottagarLista, RapportKlarRuta, SkickaKundArk, mottagarText, slutligLista, type RutaLage } from './_rapporter'

const KUND_EPOST = 'info@exempelgarden.se'
const FORVALTARE = 'forvaltning@exempelgarden.se'
const MIN_EPOST = 'anna@exempel.se'
const NR = 'BE-0004620'
const BADA = [KUND_EPOST, FORVALTARE]

interface Lage {
  steg: StegId
  /** Rutan i Klart */
  ruta: RutaLage
  /** Frågan Skicka till kund? från rutan i Klart */
  ark: boolean
  /** Mottagarna och fältet i frågan */
  arkLista: string[]
  arkUtkast: string
  /** Kortet Kontrollrapport: mottagarfältet är öppet */
  skicka: boolean
  kortLista: string[]
  kortUtkast: string
  bekrafta: boolean
  /** Rutan i Klart efter utskicket */
  skickadTill?: string
  toast: string | null
}

function Rapport({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const enhet = useGuideEnhet()
  const lista = slutligLista(l.kortLista, l.kortUtkast)
  const knapp = (id: string, text: string, ikon: 'rapport.ladda' | 'allman.lista' | 'kontakt.mejl', prim?: boolean) => (
    <Markor markor={mk(markera, id, nr)}>
      <button type="button" onClick={() => tryck(id)}
        className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10.5px] font-semibold ${prim ? 'bg-[#20c58f] text-[#04281c]' : 'border border-slate-600 text-slate-200'}`}>
        <Icon name={ikon} size={16} className="h-3.5 w-3.5" />{text}
      </button>
    </Markor>
  )
  return (
    <div className="grid gap-1.5">
      <Hjalp rubrik="Rapport">{enhet === 'dator' ? 'Kontrollrapporten visas här när kontrollrundan är avslutad. Där laddar du ned den som PDF eller Excel och skickar den till kunden.' : undefined}</Hjalp>
      <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-2">
        <p className="text-[11px] font-semibold text-white">Arbetsrapport</p>
        <p className="mt-0.5 rounded border border-slate-700 bg-slate-800/50 px-1.5 py-1 text-[10.5px] text-slate-200">Kontrollerat 6/6 stationer.</p>
      </div>
      <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-white"><Icon name="station.klar" size={16} className="h-3.5 w-3.5 text-[#20c58f]" />Kontrollrapport</p>
        <p className="mt-1 flex items-center gap-1.5 text-[10.5px] text-slate-300"><span className="h-1.5 w-1.5 rounded-full bg-[#20c58f]" />Kontrollrunda avslutad 2026-10-26 <span className="text-slate-500">· Anna Exempel</span></p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {knapp('pdf', 'PDF', 'rapport.ladda')}
          {knapp('excel', 'Excel', 'allman.lista')}
          {knapp('skicka-kund', 'Skicka till kund', 'kontakt.mejl', true)}
        </div>
        {l.skicka && (
          <div className="mt-1.5 grid gap-1 rounded-lg border border-slate-700/50 bg-slate-800/20 p-1.5">
            <p className="text-[10px] font-medium text-slate-400">Mottagare{lista.length > 1 ? `, ett mejl till ${lista.length} adresser` : ''}</p>
            <MottagarLista prefix="kort" mottagare={l.kortLista} utkast={l.kortUtkast} mk={id => mk(markera, id, nr)} tryck={tryck} />
            {!l.bekrafta && (
              <Markor markor={mk(markera, 'skicka', nr)}>
                <button type="button" onClick={() => tryck('skicka')} className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#20c58f] px-2 text-[10.5px] font-semibold text-[#04281c]">
                  <Icon name="rapport.skicka" size={16} className="h-3.5 w-3.5" />Skicka
                </button>
              </Markor>
            )}
            {l.bekrafta && (
              <div className="grid gap-1 border-t border-slate-700/50 pt-1">
                <p className="text-[10.5px] text-slate-300">Skicka kontrollrapporten som PDF till <span className="break-all font-medium text-white">{lista.join(', ')}</span>?</p>
                <div className="flex justify-end gap-1">
                  <button type="button" onClick={() => tryck('avbryt')} className="h-7 rounded-lg px-2 text-[10.5px] text-slate-300">Avbryt</button>
                  <Markor markor={mk(markera, 'bekrafta', nr)}>
                    <button type="button" onClick={() => tryck('bekrafta')} className="h-7 rounded-lg bg-[#20c58f] px-2 text-[10.5px] font-semibold text-[#04281c]">Bekräfta och skicka</button>
                  </Markor>
                </div>
              </div>
            )}
            <p className="text-[9px] text-slate-500">Rapporten skickas från noreply@begone.se med svar till info@begone.se. Bilagor över 8 MB skickas inte.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function Skarm({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const ramMal = markera && (markera.startsWith('steg:') || markera === 'nasta') ? { pa: true, nr, mal: markera } : undefined
  const m = (id: string) => mk(markera, id, nr)
  return (
    <NySkarm sida="arenden" titel="Mina ärenden" under="3 att ta hand om nu" onRam={tryck}
      over={<>
        <NyArende typ="inspection" aktivt={l.steg} nr={NR} status="Avslutat" statusFarg="bg-[#20c58f]"
          kund="Brf Exempelgården, Exempelvägen 3, Gävle" onNasta={() => tryck('nasta')} onTillbaka={() => tryck('tillbaka')}
          onSteg={id => tryck(`steg:${id}`)} onIkon={tryck} markor={ramMal}>
          {l.steg === 'klart' && (
            <KlartAvslutat>
              <RapportKlarRuta lage={l.ruta} rapportNamn="Kontrollrapport" kundEpost={KUND_EPOST} skickadTill={l.skickadTill} minEpost={MIN_EPOST} excel mk={m} tryck={tryck} />
            </KlartAvslutat>
          )}
          {l.steg === 'rapport' && <Rapport l={l} tryck={tryck} markera={markera} nr={nr} />}
          {l.steg !== 'klart' && l.steg !== 'rapport' && <p className="text-[11px] text-slate-400">Gå till steget Rapport eller Klart.</p>}
        </NyArende>
        {l.ark && <SkickaKundArk rapportNamn="Kontrollrapport" arendeNr={NR} mottagare={l.arkLista} utkast={l.arkUtkast} mk={m} tryck={tryck} />}
        {l.toast && <Toast text={l.toast} />}
      </>}>
      <NyGrupp titel="Den här veckan" antal={2}>
        <NyRad titel="Brf Exempelgården" tid="Idag 08:00" under="Kontrollbesök" status="Avslutat" statusFarg="bg-[#20c58f]" />
        <NyRad titel="Exempel AB" tid="Idag 10:30" under="Kontrollbesök" status="Bokad" />
      </NyGrupp>
    </NySkarm>
  )
}

// ─── Visning ───

const BAS: Lage = {
  steg: 'klart', ruta: 'val', ark: false, arkLista: [KUND_EPOST], arkUtkast: '',
  skicka: false, kortLista: [KUND_EPOST], kortUtkast: '', bekrafta: false, toast: null,
}
const ARK: Lage = { ...BAS, ark: true }
const VISNING: { lage: Lage; markera: string }[] = [
  { lage: BAS, markera: 'rk-kund' },
  { lage: ARK, markera: 'ark-falt' },
  { lage: { ...ARK, arkUtkast: FORVALTARE }, markera: 'ark-lagg' },
  { lage: { ...ARK, arkLista: BADA }, markera: 'ark-skicka' },
  { lage: { ...BAS, ruta: 'skickad', skickadTill: mottagarText(BADA), toast: `Kontrollrapporten skickad till ${BADA.join(', ')}` }, markera: 'steg:rapport' },
  { lage: { ...BAS, steg: 'rapport' }, markera: 'skicka-kund' },
  { lage: { ...BAS, steg: 'rapport', skicka: true, kortLista: BADA, bekrafta: true }, markera: 'bekrafta' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]
  return <Skarm l={v.lage} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning: skicka till kunden och förvaltaren i samma mejl ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: `Kontrollen hos Brf Exempelgården är klarmarkerad och du står i steget Klart. Både kunden och förvaltaren, ${FORVALTARE}, ska få kontrollrapporten i samma mejl.` }

const KLART_TIPS: Record<string, string> = {
  'rk-mig': 'Skicka till mig går till din egen e-post. Kunden och förvaltaren ska ha rapporten.',
  'rk-pdf': 'Bra att ha, men uppdraget var att mejla rapporten till kunden och förvaltaren.',
  'rk-excel': 'Bra att ha, men uppdraget var att mejla rapporten till kunden och förvaltaren.',
  'rk-intenu': 'Skicka inte nu fäller bara ihop rutan. Rapporten ska skickas nu.',
  'rk-ga': 'Under Rapporter kan du skicka senare, men nu står du redan i ärendet. Tryck Skicka till kund.',
}

/** Båda adresserna kommer med: i listan, eller förvaltaren kvar i fältet (räknas med som i portalen) */
const harBada = (lista: string[], utkast: string) => {
  const slutlig = slutligLista(lista, utkast)
  return slutlig.length === 2 && BADA.every(a => slutlig.includes(a))
}

function Ovning() {
  const enhet = useGuideEnhet()
  const [l, setL] = useState<Lage>(BAS)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const [klar, setKlar] = useState(false)

  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tips = (titel: string, text: string) => setSvar({ typ: 'tips', titel, text })
  const klartText = (vag: string) => `Kunden och förvaltaren fick rapporten som PDF i samma mejl från noreply@begone.se. ${vag} Kunden ser samma rapport i sin portal under Rapporter, Kontrollrapporter.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'}, det gör inget.` : ''}`

  // Mottagarfältet, samma i arket (ark-) och i kortet (kort-)
  const mottagarTryck = (id: string, prefix: 'ark' | 'kort'): boolean => {
    const listaNyckel = prefix === 'ark' ? 'arkLista' : 'kortLista'
    const utkastNyckel = prefix === 'ark' ? 'arkUtkast' : 'kortUtkast'
    const lista = l[listaNyckel]
    const utkast = l[utkastNyckel]
    if (id === `${prefix}-falt`) {
      setL({ ...l, [utkastNyckel]: FORVALTARE, bekrafta: false })
      tips('Adressen skriven', `Du skrev ${FORVALTARE}. Tryck Lägg till.`)
      return true
    }
    if (id === `${prefix}-lagg`) {
      if (!utkast) miss('Fältet är tomt. Tryck i fältet och skriv förvaltarens adress först.')
      else { setL({ ...l, [listaNyckel]: slutligLista(lista, utkast), [utkastNyckel]: '' }); tips('Två mottagare', prefix === 'ark' ? 'Det står nu skickas i ett mejl till 2 mottagare:. Tryck Skicka.' : 'Det står nu Mottagare, ett mejl till 2 adresser. Tryck Skicka.') }
      return true
    }
    if (id.startsWith(`${prefix}-ta-bort:`)) {
      const adress = id.slice(`${prefix}-ta-bort:`.length)
      setL({ ...l, [listaNyckel]: lista.filter(a => a !== adress) })
      miss(adress === KUND_EPOST
        ? `Kunden ska också ha rapporten. Skriv ${KUND_EPOST} i fältet och tryck Lägg till igen.`
        : 'Förvaltaren ska ha rapporten. Tryck i fältet och lägg till adressen igen.')
      return true
    }
    return false
  }

  const tryck = (id: string) => {
    if (klar) return
    if (l.ark) {
      if (mottagarTryck(id, 'ark')) return
      if (id === 'ark-avbryt') { setL({ ...l, ark: false, arkLista: [KUND_EPOST], arkUtkast: '' }); tips('Avbrutet', 'Inget skickades. Tryck Skicka till kund igen.'); return }
      if (id === 'ark-skicka') {
        if (!harBada(l.arkLista, l.arkUtkast)) {
          miss(l.arkLista.includes(KUND_EPOST)
            ? `Då hade bara kunden fått rapporten. Tryck i fältet under adressen och skriv ${FORVALTARE} först.`
            : `Kunden saknas i listan. Lägg till ${KUND_EPOST} igen.`)
          return
        }
        const bada = slutligLista(l.arkLista, l.arkUtkast)
        setL({ ...l, ark: false, ruta: 'skickad', skickadTill: mottagarText(bada), toast: `Kontrollrapporten skickad till ${bada.join(', ')}` })
        setKlar(true)
        setSvar({ typ: 'ok', titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart', text: klartText('Rutan visar Skickad till båda adresserna.') })
      }
      return
    }
    if (l.steg !== 'rapport') {
      if (id === 'rk-kund') { setL({ ...l, ark: true, toast: null }); tips('Skicka till kund?', `Kundens adress ${KUND_EPOST} står i listan. Lägg till förvaltaren under den.`) }
      else if (id === 'steg:rapport') { setL({ ...l, steg: 'rapport', toast: null }); tips('Steget Rapport', 'Här går det också. Tryck Skicka till kund i kortet Kontrollrapport. Det går lika bra att skicka från rutan i Klart.') }
      else if (id === 'rk-visaval') setL({ ...l, ruta: 'val' })
      else if (id === 'rk-intenu') { setL({ ...l, ruta: 'inte-nu' }); miss(KLART_TIPS['rk-intenu']) }
      else miss(KLART_TIPS[id] ?? 'Tryck Skicka till kund i rutan Rapporten är klar.')
      return
    }
    if (id === 'steg:klart') { setL({ ...l, steg: 'klart', skicka: false, bekrafta: false }); tips('Steget Klart', 'Tryck Skicka till kund i rutan Rapporten är klar.'); return }
    if (id === 'pdf' || id === 'excel') { setL({ ...l, toast: id === 'pdf' ? 'PDF nedladdad' : 'Excel nedladdad' }); tips('Nedladdad', 'Bra att ha, men uppdraget var att mejla rapporten. Tryck Skicka till kund.'); return }
    if (id === 'skicka-kund') { setL({ ...l, skicka: !l.skicka, bekrafta: false, toast: null }); tips('Mottagare', `Kundens adress ${KUND_EPOST} står i listan. Lägg till förvaltaren under den.`); return }
    if (mottagarTryck(id, 'kort')) return
    if (id === 'skicka') {
      if (!harBada(l.kortLista, l.kortUtkast)) miss(l.kortLista.includes(KUND_EPOST) ? `Då hade bara kunden fått rapporten. Tryck i fältet och skriv ${FORVALTARE} först.` : `Kunden saknas i listan. Lägg till ${KUND_EPOST} igen.`)
      else { setL({ ...l, kortLista: slutligLista(l.kortLista, l.kortUtkast), kortUtkast: '', bekrafta: true }); tips('Kontrollera', 'Portalen frågar en gång till. Står båda adresserna där?') }
      return
    }
    if (id === 'avbryt') { setL({ ...l, bekrafta: false }); tips('Avbrutet', 'Inget skickades.'); return }
    if (id === 'bekrafta') {
      setL({ ...l, toast: `Kontrollrapporten skickad till ${l.kortLista.join(', ')}`, bekrafta: false, skicka: false })
      setKlar(true)
      setSvar({ typ: 'ok', titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart', text: klartText('Du skickade från kortet i steget Rapport. Rutan i Klart hade gått lika bra.') })
      return
    }
    miss('Allt du behöver finns i kortet Kontrollrapport, eller i rutan Rapporten är klar i steget Klart.')
  }

  const iArket = l.ark || l.skicka
  const lista = l.ark ? l.arkLista : l.kortLista
  const utkast = l.ark ? l.arkUtkast : l.kortUtkast
  const framsteg = klar ? 5 : !iArket ? 0 : l.bekrafta ? 4 : harBada(lista, '') ? 3 : utkast ? 2 : 1
  return (
    <OvningRam framsteg={framsteg} totalt={5} svar={svar} onBorjaOm={() => { setL(BAS); setSvar(BORJA); setFel(0); setKlar(false) }} bred={enhet === 'dator'}>
      <Skarm l={l} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning, enheter: ['mobil', 'dator'] } satisfies GuideModul
