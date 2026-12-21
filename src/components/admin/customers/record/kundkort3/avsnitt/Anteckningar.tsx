// src/components/admin/customers/record/kundkort3/avsnitt/Anteckningar.tsx
// Avsnittet Anteckningar (etapp 12). Bara admin och koordinator. Följer
// urvalet i Du tittar på: en ny anteckning hamnar på det som är valt, och
// listan visar anteckningarna i urvalet. Funktionen är densamma som förut
// (kundkort2/Anteckningar), med kundkortets sektionsrubriker.

import AnteckningarLista from '../../kundkort2/Anteckningar'
import { noteTarget } from '../../kundkort2/notes'
import { serializeSelection } from '../../kundkort2/selection'
import { useKundkort } from '../KundkortContext'

export default function Anteckningar() {
  const k = useKundkort()
  if (!k.isOffice) return null
  return (
    <AnteckningarLista
      key={serializeSelection(k.selection)}
      notes={k.notesInSelection}
      target={noteTarget(k.selection, k.model, k.root.id)}
      targetLabel={k.selection.kind === 'kund' ? k.customerName : k.urvalsNamn}
      scopeText={k.scopeText}
      where={k.noteWhereFor(k.selection)}
      today={k.today}
      userId={k.user?.id ?? null}
      actorName={k.profile?.display_name || k.profile?.email || 'Okänd'}
      onChanged={k.bumpNotes}
    />
  )
}
