// Färgerna för utfallet av offerter och avtal. Står i farger.ts (dokument) så att samma sak har samma
// färg i alla flikar och i rapporten: signerad som vunnen, väntar som pågår, avböjd som förlorad och
// förfallen dämpad.

import { useSerieFarger } from '../farger'
import type { Utfall } from './dokumentVisning'

export type UtfallFarg = Record<Utfall | 'ovrigt', string>

export function useUtfallFarger(): UtfallFarg {
  return useSerieFarger().dokument
}
