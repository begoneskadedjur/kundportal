// src/components/admin/customers/record/kundkort3/avsnitt/Kunduppgifter.tsx
// Avsnittet Kunduppgifter (etapp 4: sektionen Kunden ur Inställningar flyttad
// hit). Kundnummer, org.nr och Er referens, och Redigera kunduppgifter som
// öppnar kunden i kundlistan. Byggs om i etapp 12.

import { useNavigate } from 'react-router-dom'
import { Icon } from '../../../../../icons/Icon'
import { Fakta, FaktaLista, Sektion } from '../../kundkort2/ui'
import { KNAPP_SEKUNDAR } from '../../kundkort2/styles'
import { KUND_HJALP } from '../../kundkort2/installningarHjalp'
import { useKundkort } from '../KundkortContext'

export default function Kunduppgifter() {
  const k = useKundkort()
  const navigate = useNavigate()
  const { root } = k
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik="Kunden" label="Kunden" hjalp={KUND_HJALP.kunden}>
        <FaktaLista>
          <Fakta etikett="Kundnummer" hjalp={KUND_HJALP.kundnummer}>
            <span className="tabular-nums">{root.customer_number ?? 'saknas'}</span>
          </Fakta>
          <Fakta etikett="Org.nr" hjalp={KUND_HJALP.orgnr}>
            <span className="tabular-nums">{root.organization_number ?? 'saknas'}</span>
          </Fakta>
          <Fakta etikett="Er referens" hjalp={KUND_HJALP.erReferens}>
            {root.billing_reference ?? 'saknas'}
          </Fakta>
        </FaktaLista>
      </Sektion>
      {k.canEdit && (
        <div>
          <button type="button" onClick={() => navigate(`${k.basePath}?edit=${root.id}`)} className={KNAPP_SEKUNDAR}>
            <Icon name="allman.anteckning" size={16} />
            Redigera kunduppgifter
          </button>
          <p className="text-xs text-slate-500 mt-2">Öppnar kunden i kundlistan, där namn, adress, kontakt och fakturauppgifter ändras.</p>
        </div>
      )}
    </div>
  )
}
