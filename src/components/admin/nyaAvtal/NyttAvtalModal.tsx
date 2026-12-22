// src/components/admin/nyaAvtal/NyttAvtalModal.tsx
// Det signerade avtalet till vänster, uppgifterna att stämma av till höger.
// Under lg blir halvorna två flikar. PDF:en ligger kvar i sidan (hidden) så att
// den inte hämtas om vid flikbyte.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import Modal from '../../ui/Modal'
import OneflowPdfFrame from '../../shared/OneflowPdfFrame'
import KorOmSignering from '../../coordinator/bokaIn/KorOmSignering'
import { Icon } from '../../icons/Icon'
import { useAuth } from '../../../contexts/AuthContext'
import { idagIso, NyaAvtalService, rakna, type NyttAvtal } from '../../../services/nyaAvtalService'
import { felIUppgifter, forslag, type AvtalsUppgifter, type EjSkal } from '../../../shared/nyaAvtal'
import UppgifterForm from './UppgifterForm'
import { KNAPP_PRIMAR, KNAPP_SEKUNDAR, KNAPP_TEXT } from './delar'

interface Props {
  rad: NyttAvtal
  betalningsvillkor: number
  bas: string
  onClose: () => void
  /** Listan ska läsas om */
  onAndrad: () => Promise<void>
}

type Fot = 'vanlig' | 'ej' | 'osparat'

export default function NyttAvtalModal({ rad, betalningsvillkor, bas, onClose, onAndrad }: Props) {
  const { profile } = useAuth()
  const idag = idagIso()
  const borjan = useMemo(() => rad.sparade ?? forslag(rad.avtal, rad.startpris, rad.namn), [rad])
  const [u, setU] = useState<AvtalsUppgifter>(borjan)
  const [flik, setFlik] = useState<'pdf' | 'uppgifter'>('uppgifter')
  const [fot, setFot] = useState<Fot>('vanlig')
  const [arbetar, setArbetar] = useState<string | null>(null)
  const [felText, setFelText] = useState<string | null>(null)

  const farGodkanna = !!profile?.can_approve_invoices
  const arAdmin = profile?.role === 'admin' || profile?.is_admin === true
  const av = profile?.display_name || profile?.email || null
  const fel = felIUppgifter(u, idag)
  const fakturor = useMemo(() => rakna(rad, u, betalningsvillkor), [rad, u, betalningsvillkor])
  const antal = fakturor.filter((f) => f.med).length
  const andrat = JSON.stringify(u) !== JSON.stringify(borjan)

  const stang = () => {
    if (arbetar) return
    if (andrat && fot !== 'osparat') setFot('osparat')
    else onClose()
  }

  const kor = async (vad: string, jobb: () => Promise<string>) => {
    setArbetar(vad)
    setFelText(null)
    try {
      const text = await jobb()
      await onAndrad()
      toast.success(text)
      onClose()
    } catch (e) {
      setFelText(e instanceof Error ? e.message : 'Något gick fel, försök igen.')
      setFot('vanlig')
      setArbetar(null)
    }
  }

  const godkann = () => kor('godkann', async () => {
    const r = await NyaAvtalService.godkann(rad, u, fakturor, { profilId: profile?.id ?? null, namn: av, arAdmin })
    if (r.antal === 0) return `${u.kundnamn} är godkänt. Fakturorna skapas automatiskt.`
    return `${r.antal} ${r.antal === 1 ? 'faktura skapad' : 'fakturor skapade'} för ${u.kundnamn}. De ligger under Fakturering.`
  })
  const spara = () => kor('spara', async () => {
    await NyaAvtalService.spara(rad, u, av)
    return 'Uppgifterna är sparade. Avtalet ligger kvar i listan.'
  })
  const ej = (skal: EjSkal) => kor('ej', async () => {
    await NyaAvtalService.faktureraInte(rad, skal, av)
    return skal === 'per_jobb' ? 'Avtalet faktureras per jobb.' : 'Avtalet faktureras inte.'
  })

  const saknarKund = !rad.kund
  const harPremie = !!rad.startpris
  const flikKlass = (vald: boolean) =>
    `h-12 text-sm font-semibold border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f] ${vald ? 'text-white border-[#20c58f]' : 'text-slate-400 border-transparent'}`

  return (
    <Modal
      isOpen
      onClose={stang}
      title={rad.namn}
      subtitle={`${rad.typ}${rad.avtal.signed_at ? `, signerat ${rad.oneflowId ? 'i Oneflow ' : ''}${rad.avtal.signed_at.slice(0, 10)}` : ''}`}
      size="bred"
      fastHojd
      mobilHelskarm
      footer={
        <div className="px-4 sm:px-5 py-3 flex flex-col gap-2">
          {felText && (
            <p role="alert" className="flex gap-2 text-sm text-orange-400"><Icon name="kund.info" size={20} className="flex-shrink-0" />{felText}</p>
          )}
          {fot === 'ej' ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-slate-300">
                Hur ska avtalet hanteras?{harPremie && <span className="text-slate-400"> Per jobb går bara att välja när avtalet saknar årspremie.</span>}
              </p>
              <button type="button" className={KNAPP_TEXT} onClick={() => setFot('vanlig')} disabled={!!arbetar}>Avbryt</button>
              <button type="button" className={KNAPP_SEKUNDAR} onClick={() => ej('inte_alls')} disabled={!!arbetar}>Faktureras inte alls</button>
              <button type="button" className={KNAPP_SEKUNDAR} onClick={() => ej('per_jobb')} disabled={!!arbetar || harPremie}>Faktureras per jobb</button>
            </div>
          ) : fot === 'osparat' ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-slate-300">Du har ändrat uppgifter som inte är sparade.</p>
              <button type="button" className={KNAPP_TEXT} onClick={() => setFot('vanlig')}>Fortsätt redigera</button>
              <button type="button" className={KNAPP_SEKUNDAR} onClick={onClose}>Stäng utan att spara</button>
              <button type="button" className={KNAPP_PRIMAR} onClick={spara} disabled={!!arbetar || !farGodkanna}>Spara</button>
            </div>
          ) : !farGodkanna ? (
            <p className="text-sm text-slate-400">Du kan läsa avtalet. Det godkänns av den som får godkänna fakturor.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={`${KNAPP_TEXT} mr-auto`} onClick={() => setFot('ej')} disabled={!!arbetar}>Ska inte faktureras</button>
              <button type="button" className={KNAPP_SEKUNDAR} onClick={spara} disabled={!!arbetar || saknarKund}>
                {arbetar === 'spara' ? 'Sparar...' : 'Spara utan att godkänna'}
              </button>
              <button type="button" className={`${KNAPP_PRIMAR} max-sm:w-full`} onClick={godkann} disabled={!!arbetar || !!fel || saknarKund || (fakturor.length > 0 && antal === 0)}>
                <Icon name={arbetar === 'godkann' ? 'allman.laddar' : 'allman.bock'} size={20} className={arbetar === 'godkann' ? 'animate-spin' : ''} />
                {arbetar === 'godkann' ? 'Skapar fakturorna...' : antal === 0 ? 'Godkänn' : `Godkänn och skapa ${antal} ${antal === 1 ? 'faktura' : 'fakturor'}`}
              </button>
            </div>
          )}
        </div>
      }
    >
      <div className="h-full min-h-0 flex flex-col">
        <div role="tablist" className="lg:hidden flex-none grid grid-cols-2 border-b border-slate-700/50">
          <button type="button" role="tab" aria-selected={flik === 'pdf'} onClick={() => setFlik('pdf')} className={flikKlass(flik === 'pdf')}>Signerat avtal</button>
          <button type="button" role="tab" aria-selected={flik === 'uppgifter'} onClick={() => setFlik('uppgifter')} className={flikKlass(flik === 'uppgifter')}>Uppgifter</button>
        </div>
        <div className="flex-1 min-h-0 lg:grid lg:grid-cols-2">
          <div className={`h-full min-h-0 overflow-y-auto lg:block lg:border-r border-slate-700 ${flik === 'pdf' ? '' : 'hidden'}`}>
            {rad.oneflowId ? (
              <OneflowPdfFrame oneflowContractId={rad.oneflowId} title={`${rad.namn}, signerat avtal`} className="h-full !rounded-none !border-0" />
            ) : (
              <div className="h-full flex items-center justify-center p-6 text-center">
                <div className="max-w-sm space-y-3">
                  <Icon name="dok.avtal" size={32} className="mx-auto text-slate-500" />
                  <p className="text-sm text-slate-300">Avtalet är upplagt för hand och har inget dokument i Oneflow. Stäm av uppgifterna mot det signerade avtalet.</p>
                </div>
              </div>
            )}
          </div>
          <div className={`h-full min-h-0 overflow-y-auto lg:block ${flik === 'uppgifter' ? '' : 'hidden'}`}>
            {saknarKund ? (
              <div className="px-4 sm:px-6 py-5 flex flex-col gap-3">
                <h3 className="text-[15px] font-semibold text-white">Kunden är inte upplagd</h3>
                <p className="text-sm text-slate-300">Något saknades när avtalet signerades. Rätta uppgifterna och kör signeringen igen, sedan går avtalet att godkänna.</p>
                <KorOmSignering contractId={rad.avtal.id} onKlar={() => { void onAndrad() }} />
              </div>
            ) : (
              <>
                <UppgifterForm
                  rad={rad}
                  u={u}
                  onChange={(d) => setU((f) => ({ ...f, ...d }))}
                  fakturor={fakturor}
                  fel={fel}
                  idag={idag}
                  last={!farGodkanna || !!arbetar}
                  arAdmin={arAdmin}
                />
                {rad.kundkortId && (
                  <div className="px-4 sm:px-6 pb-5">
                    <Link to={`${bas}/befintliga-kunder/${rad.kundkortId}`} className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold text-[#20c58f] hover:underline">
                      Öppna kundkortet<Icon name="allman.chevron" size={16} />
                    </Link>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
