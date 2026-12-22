// src/components/admin/customers/record/kundkort3/LaggTillEnhet.tsx
// Lägg till enhet i tre steg (kundkort 3, etapp 8): 1 Enheten, 2 Fakturering,
// 3 Avtalet, och rutan Det här händer när du sparar. Inget skrivs förrän
// Spara enheten trycks.
//
// Skrivningarna, i ordning:
//   1. Saknar huvudkunden organisation blir kunden multi-site först
//      (is_multisite, site_type huvudkontor, nytt organization_id), samma
//      förberedelse som enhetslistan alltid gjort.
//   2. Enhetsraden skapas av EnhetsradService.skapa, samma kod som SiteModal.
//      Ett eget kundnummer i Fortnox kräver org.nr, uppslag och kundgrupp och
//      görs därför i SiteModal.
//   3. Avtalet: täcker avtalet alla enheter ingår enheten direkt, annars läggs
//      den in i avtalets omfattning från i dag (ContractScopeService.addSite).
//   4. Del (valfri): enheten läggs i delen med samma väg som Flytta under
//      enhetens inställningar (premieUnderlag, planPartChange, PremieAndring,
//      ContractPartWizardService.moveUnit). Premiens ändring visas innan
//      något sparas.
// Varje steg körs bara en gång även när Försök igen trycks (stegen minns
// vad som redan är gjort), så en enhet skapas aldrig två gånger.

import { useMemo, useRef, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import AddressAutocomplete from '../../../../ui/AddressAutocomplete'
import type { GeocodeResult } from '../../../../../services/geocoding'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { ContractPartWizardService } from '../../../../../services/contractPartWizardService'
import { EnhetsradService } from '../../../../../services/enhetsradService'
import { contractDisplayName, customerRowName, formatKr, type RecordContract } from '../../../../../hooks/useCustomerRecord'
import { resolveSiteMarking, siteDisplayName } from '../../../../../shared/siteHierarchy'
import { planPartChange } from '../../../../../utils/contractPartPremium'
import { Icon } from '../../../../icons/Icon'
import { FALT_KOMPAKT, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT } from '../kundkort2/styles'
import { partLabel } from '../kundkort2/agreement'
import { PremieAndring } from '../kundkort2/PremieKonsekvens'
import { medFlytt, premieUnderlag, sparHinder, underlagHinder, useDelSparande } from '../kundkort2/premieUnderlag'
import { useKundkort } from './KundkortContext'

type Steg = 1 | 2 | 3

const STEG_TEXT: Record<Steg, string> = { 1: 'Enheten', 2: 'Fakturering', 3: 'Avtalet' }

const ETIKETT = 'text-xs font-medium text-slate-400'
const HJALP = 'text-xs text-slate-500 mt-1'

function Val({
  vald,
  onVal,
  rubrik,
  text,
  namn,
}: {
  vald: boolean
  onVal: () => void
  rubrik: string
  text: string
  namn: string
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
        vald ? 'border-[#20c58f]/60 bg-[#20c58f]/5' : 'border-slate-700 hover:bg-slate-800/40'
      }`}
    >
      <input type="radio" name={namn} checked={vald} onChange={onVal} className="mt-1 accent-[#20c58f] focus:ring-[#20c58f]" />
      <span className="min-w-0">
        <span className="block text-sm text-slate-100">{rubrik}</span>
        <span className="block text-xs text-slate-400 mt-0.5">{text}</span>
      </span>
    </label>
  )
}

/** Rutan Det här händer (används också av Lägg till region och Gör om till multi-site) */
export function DetHarHander({ rubrik = 'Det här händer när du sparar', punkter }: { rubrik?: string; punkter: string[] }) {
  if (punkter.length === 0) return null
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/40 px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-slate-400 mb-2">{rubrik}</p>
      <ul className="flex flex-col gap-1.5">
        {punkter.map((p) => (
          <li key={p} className="flex items-start gap-2 text-sm text-slate-200">
            <Icon name="allman.bock" size={16} className="text-[#20c58f] mt-0.5 flex-shrink-0" />
            <span>{p}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function LaggTillEnhet({
  onClose,
  onEgetBolag,
  regionId: forvaldRegion,
}: {
  onClose: () => void
  /** Eget kundnummer i Fortnox: fortsätt i enhetsformuläret (SiteModal) */
  onEgetBolag: () => void
  /** Förvald region (regionen som är vald i urvalet) */
  regionId?: string | null
}) {
  const k = useKundkort()
  const { root, units } = k
  const regionskund = !!root.is_regional
  const regioner = useMemo(() => (regionskund ? units.filter((u) => u.is_regional) : []), [regionskund, units])
  // Avtal att lägga enheten i: levande, riktiga och inte uppsagda
  const avtalsval: RecordContract[] = useMemo(
    () => k.model.contracts.map((t) => t.contract).filter((c) => !c.fromCustomerRow && !c.terminated_at),
    [k.model]
  )
  const forvaltAvtal = k.avsnittetsAvtal && avtalsval.some((c) => c.id === k.avsnittetsAvtal?.contract.id) ? k.avsnittetsAvtal.contract.id : avtalsval[0]?.id ?? ''

  const [steg, setSteg] = useState<Steg>(1)
  const [namn, setNamn] = useState('')
  const [regionId, setRegionId] = useState(forvaldRegion ?? regioner[0]?.id ?? '')
  const [adress, setAdress] = useState('')
  const [ort, setOrt] = useState('')
  const [kontakt, setKontakt] = useState('')
  const [epost, setEpost] = useState('')
  const [telefon, setTelefon] = useState('')
  const [kod, setKod] = useState('')
  const [fakturering, setFakturering] = useState<'huvudkund' | 'eget'>('huvudkund')
  const [avtalId, setAvtalId] = useState<string>(forvaltAvtal)
  /** Delen enheten läggs i, '' = ingen del */
  const [delId, setDelId] = useState('')

  const avtal = avtalsval.find((c) => c.id === avtalId) ?? null
  const tc = avtal ? k.model.contracts.find((t) => t.contract.id === avtal.id) ?? null : null
  const region = regioner.find((r) => r.id === regionId) ?? null
  const forstaEnheten = units.length === 0
  const epostOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(epost.trim())
  const steg1Ok = namn.trim().length > 0 && epostOk
  const huvudnummer = root.customer_number != null ? `kundnummer ${root.customer_number}` : 'kundnummer'
  const today = k.today

  // Del: bara när enheten får en egen omfattningsrad i ett avtal med delar
  const kanValjaDel = !!tc && !!avtal && !avtal.covers_all_sites && tc.parts.length > 0
  const valdDel = kanValjaDel && delId ? tc?.parts.find((p) => p.part.id === delId) ?? null : null
  const lines = useMemo(() => (tc && k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null), [tc, k.contractLines])
  // Premiens ändring: samma underlag och plan som Flytta i enhetens inställningar
  const premie = useMemo(() => {
    if (!tc || !valdDel) return null
    const underlag = premieUnderlag({
      tc,
      lines,
      premiumEvents: k.premiumByContract.get(tc.contract.id) ?? [],
      nextPeriodStart: k.nextPeriodStartFor(tc.contract.id),
    })
    const plan = planPartChange({
      premiumBefore: underlag.premiumBefore,
      rows: underlag.premiumRows,
      partsBefore: underlag.partsBefore,
      partsAfter: medFlytt(underlag.partsBefore, null, valdDel.part.id),
    })
    const hinder = [...underlagHinder(underlag, lines), ...sparHinder(plan, k.isAdmin, underlag.effectiveFrom)]
    return { underlag, plan, hinder }
  }, [tc, valdDel, lines, k])

  // Det som redan är gjort, så att Försök igen aldrig gör om ett steg
  const gjort = useRef<{ unitId: string | null; siteId: string | null; requestId: string | null }>({ unitId: null, siteId: null, requestId: null })

  const efterSparat = async () => {
    const unitId = gjort.current.unitId
    await k.handleChanged()
    if (unitId) k.select({ kind: 'enhet', contractId: avtal ? avtal.id : null, unitId })
    onClose()
  }
  const sparande = useDelSparande(() => void efterSparat())

  const stang = () => {
    // En enhet som hann skapas innan ett senare steg föll syns direkt
    if (gjort.current.unitId) void k.handleChanged()
    onClose()
  }

  const onAdress = (v: string | GeocodeResult) => {
    if (typeof v === 'string') {
      setAdress(v)
      return
    }
    setAdress(v.formatted_address)
    setOrt(v.city?.trim() ?? '')
  }

  // Det här händer: följer valen
  const punkter = useMemo(() => {
    const out: string[] = []
    if (forstaEnheten && !root.organization_id) {
      out.push('Kunden blir multi-site: huvudkontor med enheter. Kundnummer, fakturaväg och avtal ligger kvar på huvudkontoret.')
    }
    if (regionskund) {
      out.push(
        region
          ? `Enheten syns i regionen ${siteDisplayName(region)} och i kundportalen för regionens ansvariga.`
          : 'Enheten ligger utanför regionerna och syns under Utan region.'
      )
    } else {
      out.push('Enheten syns i listan och i kundportalen för verksamhetschefen. Platsansvariga ser den när de får den under Användarkonton kund.')
    }
    if (fakturering === 'huvudkund') {
      const ny = kod.trim()
      if (ny) out.push(`Koden ${ny} blir Er referens på enhetens fakturor.`)
      else {
        const arv = resolveSiteMarking({ billing_reference: null }, region, root)
        out.push(
          arv.marking
            ? `Enheten ärver referensen ${arv.marking} från ${arv.source === 'region' ? 'regionen' : 'huvudkunden'} tills den får en egen kod.`
            : 'Enheten får ingen kod. Den syns under filtret Saknar kod tills en kod läggs in.'
        )
      }
    }
    if (avtal) {
      if (avtal.covers_all_sites) out.push(`${contractDisplayName(avtal)} täcker hela verksamheten. Enheten ingår direkt med avtalets takt och prislista.`)
      else out.push(`Enheten läggs in i ${contractDisplayName(avtal)} från ${today} och får avtalets takt och prislista.`)
      if (valdDel && premie) {
        const { plan, underlag } = premie
        out.push(`Enheten läggs i ${partLabel(valdDel.part)} och får delens pris, takt och referens.`)
        out.push(
          plan.delta !== 0
            ? `Premien ${plan.delta > 0 ? 'höjs' : 'sänks'} med ${formatKr(Math.abs(plan.delta))} per år${underlag.effectiveFrom ? ` från ${underlag.effectiveFrom}` : ''}. Hela ändringen visas nedan innan du sparar.`
            : 'Premien ändras inte av delen.'
        )
      } else if (kanValjaDel) {
        out.push('Enheten hamnar utanför delarna och premien ändras inte. Del kan väljas senare under enhetens inställningar.')
      } else {
        out.push('Premien ändras inte.')
      }
    } else {
      out.push('Enheten skapas utan avtalstäckning och visas som Inte i något avtal tills den läggs i ett avtal.')
    }
    out.push('Enheten saknar stationer och schema och visas som Ej etablerad tills stationerna är utsatta.')
    out.push('Inget på befintliga enheter ändras.')
    return out
  }, [forstaEnheten, root, regionskund, region, fakturering, kod, avtal, today, valdDel, premie, kanValjaDel])

  /** Stegen i ordning. Det som redan är gjort hoppas över. */
  const utfor = async () => {
    if (!gjort.current.unitId) {
      // Kunden blir multi-site: samma förberedelse som enhetslistan
      if (!root.organization_id) {
        const { error } = await supabase
          .from('customers')
          .update({ is_multisite: true, site_type: 'huvudkontor', organization_id: crypto.randomUUID() })
          .eq('id', root.id)
        if (error) throw new Error(error.message)
      }
      const siteName = namn.trim()
      // Samma formulärfält som SiteModal skriver för en enhet som faktureras på huvudkontoret
      const formValues: Record<string, unknown> = {
        company_name: `${root.company_name} - ${siteName}`,
        site_name: siteName,
        region: regionskund ? (region?.region ?? region?.site_name ?? null) : ort || null,
        contact_person: kontakt.trim() || null,
        contact_email: epost.trim(),
        contact_phone: telefon.trim() || null,
        contact_address: adress.trim() || null,
        billing_reference: kod.trim() || null,
        ...(regionskund ? { region_customer_id: regionId || null } : {}),
      }
      gjort.current.unitId = await EnhetsradService.skapa(formValues, root.id, {
        is_regional: root.is_regional,
        assigned_account_manager: root.assigned_account_manager,
        account_manager_email: root.account_manager_email,
        sales_person: root.sales_person,
        sales_person_email: root.sales_person_email,
      })
    }
    const unitId = gjort.current.unitId as string
    if (avtal && !avtal.covers_all_sites && !gjort.current.siteId) {
      const row = await ContractScopeService.addSite(avtal.id, unitId, today)
      gjort.current.siteId = row.id
    }
    if (valdDel && premie && tc && gjort.current.siteId) {
      gjort.current.requestId ??= ContractPartWizardService.newRequestId()
      await ContractPartWizardService.moveUnit(gjort.current.requestId, {
        contractId: tc.contract.id,
        contractSiteId: gjort.current.siteId,
        toPartId: valdDel.part.id,
        unitName: namn.trim(),
        toLabel: partLabel(valdDel.part),
        plan: premie.plan,
        effectiveFrom: premie.underlag.effectiveFrom,
      })
    }
  }
  const spara = () => {
    if (!steg1Ok || sparande.busy) return
    void sparande.kor(utfor, `${namn.trim()} är tillagd`)
  }
  const busy = sparande.busy

  return (
    <section aria-label="Lägg till enhet" className="rounded-2xl border border-slate-700 bg-slate-900/40 p-4 sm:p-5 flex flex-col gap-4 min-w-0">
      <div>
        <h3 className="text-base font-semibold text-slate-100">Lägg till enhet</h3>
        <p className="text-sm text-slate-400 mt-1">Tre steg. Enheten skapas först när du sparar, och inget på befintliga enheter ändras.</p>
      </div>

      <ol className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Stegen">
        {([1, 2, 3] as Steg[]).map((s) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => (s === 1 || steg1Ok ? setSteg(s) : undefined)}
              aria-current={steg === s ? 'step' : undefined}
              disabled={busy}
              className={`text-xs font-semibold uppercase tracking-[.1em] min-h-[32px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded ${
                steg === s ? 'text-[#20c58f]' : s < steg ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {s}. {STEG_TEXT[s]}
            </button>
          </li>
        ))}
      </ol>

      {steg === 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="ny-enhet-namn" className={ETIKETT}>Enhetens namn</label>
            <input id="ny-enhet-namn" className={FALT_KOMPAKT} value={namn} onChange={(e) => setNamn(e.target.value)} placeholder="till exempel Norra skolan" />
          </div>
          {regionskund ? (
            <div>
              <label htmlFor="ny-enhet-region" className={ETIKETT}>Ligger i region</label>
              <select id="ny-enhet-region" className={FALT_KOMPAKT} value={regionId} onChange={(e) => setRegionId(e.target.value)}>
                {regioner.map((r) => (
                  <option key={r.id} value={r.id}>{customerRowName(r)}</option>
                ))}
                <option value="">Ingen region</option>
              </select>
              <p className={HJALP}>Regionen samlar enheter i ett område och syns för kundens regionchef.</p>
            </div>
          ) : (
            <div className="hidden sm:block" />
          )}
          <div className="sm:col-span-2">
            <label className={ETIKETT}>Adress</label>
            <AddressAutocomplete value={adress} onChange={onAdress} placeholder="Sök adress" />
          </div>
          <div>
            <label htmlFor="ny-enhet-kontakt" className={ETIKETT}>Kontaktperson</label>
            <input id="ny-enhet-kontakt" className={FALT_KOMPAKT} value={kontakt} onChange={(e) => setKontakt(e.target.value)} placeholder="Tomt ärver kundens kontakt" />
          </div>
          <div>
            <label htmlFor="ny-enhet-kod" className={ETIKETT}>Enhetskod, märkning på fakturan</label>
            <input id="ny-enhet-kod" className={FALT_KOMPAKT} value={kod} onChange={(e) => setKod(e.target.value)} placeholder="till exempel EX301 eller kostnadsställe" />
            <p className={HJALP}>Blir Er referens på enhetens ärenden och tilläggsfakturor.</p>
          </div>
          <div>
            <label htmlFor="ny-enhet-epost" className={ETIKETT}>E-post till kontakten</label>
            <input id="ny-enhet-epost" type="email" className={FALT_KOMPAKT} value={epost} onChange={(e) => setEpost(e.target.value)} placeholder="krävs" />
            {epost.trim() !== '' && !epostOk && <p className="text-xs text-amber-400 mt-1">Skriv en hel e-postadress.</p>}
          </div>
          <div>
            <label htmlFor="ny-enhet-telefon" className={ETIKETT}>Telefon</label>
            <input id="ny-enhet-telefon" className={FALT_KOMPAKT} value={telefon} onChange={(e) => setTelefon(e.target.value)} placeholder="valfritt" />
          </div>
        </div>
      )}

      {steg === 2 && (
        <div className="flex flex-col gap-2">
          <Val
            namn="ny-enhet-fakturering"
            vald={fakturering === 'huvudkund'}
            onVal={() => setFakturering('huvudkund')}
            rubrik={`Faktureras på huvudkundens ${huvudnummer}`}
            text="Det vanliga. Enhetens namn och kod står på fakturaraden."
          />
          <Val
            namn="ny-enhet-fakturering"
            vald={fakturering === 'eget'}
            onVal={() => setFakturering('eget')}
            rubrik="Eget kundnummer i Fortnox"
            text="Bara när enheten är ett eget bolag eller en förvaltning med eget org.nr. Då behövs org.nr, fakturamejl och kundgrupp."
          />
          {fakturering === 'eget' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 px-4 py-2.5">
              <p className="text-sm text-slate-400 min-w-0">Eget kundnummer slås upp eller skapas i Fortnox i enhetsformuläret. Avtalet väljs efteråt under Avtal och innehåll.</p>
              <button type="button" onClick={onEgetBolag} className={SEKUNDAR_KOMPAKT}>
                Fortsätt i enhetsformuläret
                <Icon name="allman.chevron" size={16} />
              </button>
            </div>
          )}
        </div>
      )}

      {steg === 3 && (
        <div className="flex flex-col gap-2">
          {avtalsval.map((c) => (
            <Val
              key={c.id}
              namn="ny-enhet-avtal"
              vald={avtalId === c.id}
              onVal={() => {
                setAvtalId(c.id)
                setDelId('')
              }}
              rubrik={c.covers_all_sites ? `Ingår i ${contractDisplayName(c)} direkt` : `Lägg till i ${contractDisplayName(c)} från i dag`}
              text={c.covers_all_sites ? 'Avtalet täcker hela verksamheten, även nya enheter.' : 'Enheten får avtalets prislista och takt.'}
            />
          ))}
          <Val
            namn="ny-enhet-avtal"
            vald={avtalId === ''}
            onVal={() => {
              setAvtalId('')
              setDelId('')
            }}
            rubrik="Inte i något avtal ännu"
            text="Enheten skapas utan avtalstäckning och syns som Inte i något avtal tills den läggs i ett avtal."
          />
          {kanValjaDel && tc && (
            <div className="pt-2 max-w-md">
              <label htmlFor="ny-enhet-del" className={ETIKETT}>Del i avtalet</label>
              <select id="ny-enhet-del" className={FALT_KOMPAKT} value={delId} disabled={busy} onChange={(e) => setDelId(e.target.value)}>
                <option value="">Ingen del</option>
                {tc.parts.map((p) => (
                  <option key={p.part.id} value={p.part.id}>{partLabel(p.part)}</option>
                ))}
              </select>
              <p className={HJALP}>Valfritt. Delen styr enhetens pris, takt och referens. Ändrar delen premien visas ändringen innan du sparar.</p>
            </div>
          )}
        </div>
      )}

      {!(steg === 2 && fakturering === 'eget') && <DetHarHander punkter={punkter} />}

      {steg === 3 && valdDel && premie ? (
        <div className="flex flex-col gap-2">
          {/* Samma bekräftelse som Flytta under enhetens inställningar */}
          <PremieAndring
            rubrik={`${namn.trim() || 'Enheten'} läggs i ${partLabel(valdDel.part)}`}
            plan={premie.plan}
            effectiveFrom={premie.underlag.effectiveFrom}
            hinder={premie.hinder}
            busy={busy}
            stegTvaFel={sparande.stegTva?.fel ?? null}
            onAvbryt={stang}
            onSpara={spara}
            onForsokIgen={() => void sparande.forsokIgen()}
          />
          {!busy && !sparande.stegTva && (
            <div>
              <button type="button" onClick={() => setSteg(2)} className={SEKUNDAR_KOMPAKT}>
                <Icon name="allman.chevron-vanster" size={16} />
                Tillbaka
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {steg > 1 && (
            <button type="button" onClick={() => setSteg((steg - 1) as Steg)} className={SEKUNDAR_KOMPAKT} disabled={busy}>
              <Icon name="allman.chevron-vanster" size={16} />
              Tillbaka
            </button>
          )}
          {steg < 3 && !(steg === 2 && fakturering === 'eget') && (
            <button type="button" onClick={() => setSteg((steg + 1) as Steg)} className={SPARA_KOMPAKT} disabled={steg === 1 && !steg1Ok}>
              Nästa
              <Icon name="allman.chevron" size={16} />
            </button>
          )}
          {steg === 3 && (
            <button type="button" onClick={spara} className={SPARA_KOMPAKT} disabled={busy || !steg1Ok}>
              {busy ? <Icon name="allman.laddar" size={16} className="animate-spin" /> : <Icon name="allman.bock" size={16} />}
              {busy ? 'Sparar' : sparande.stegTva ? 'Försök igen' : 'Spara enheten'}
            </button>
          )}
          <button type="button" onClick={stang} className={SEKUNDAR_KOMPAKT} disabled={busy}>
            Avbryt
          </button>
          {steg === 1 && !steg1Ok && <span className="text-xs text-slate-500">Namn och e-post krävs.</span>}
        </div>
      )}
    </section>
  )
}
