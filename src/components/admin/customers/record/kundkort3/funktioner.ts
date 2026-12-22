// src/components/admin/customers/record/kundkort3/funktioner.ts
// Kundkortets funktioner och var de finns (kundkort 3, etapp 5). Listan
// bär Hitta i kundkortet: sök på vad du vill göra, välj en rad så öppnas
// rätt avsnitt. Samma 58 funktioner som Fables skiss (FUNKTIONER) och
// BYGGPLAN avsnitt 2. "forut" är var funktionen låg i kundkortet före 4.0.0,
// för den som letar på gamla stället. Ren modul utan React.

import type { AvsnittId, FaktureringUnder, Installningsgrupp } from '../../../../../shared/kundkortUrl'

/** Fönsterhändelse som öppnar Hitta i kundkortet (Översiktens länk) */
export const HITTA_HANDELSE = 'kundkort:hitta'

export function oppnaHitta(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(HITTA_HANDELSE))
}

export interface Funktion {
  /** Vad man kan göra, som en rad i träfflistan */
  text: string
  avsnitt: AvsnittId
  /** Var i avsnittet */
  var: string
  /** Underflik i Fakturering och intäkter */
  under?: FaktureringUnder
  /** Avtalets inställningsgrupp som öppnas (när kunden har ett avtal) */
  grupp?: Installningsgrupp
  /** Andra ord man kan söka på */
  ord: string
  /** Var funktionen låg i kundkortet före 4.0.0 */
  forut: string
}

export const FUNKTIONER: Funktion[] = [
  { text: 'Se läget: årspremie, nästa besök, nästa faktura, öppna ärenden', avsnitt: 'oversikt', var: 'Läget', forut: 'Översikt, Läget', ord: 'nyckeltal puls årsvärde' },
  { text: 'Att göra: uppgifter som väntar på kontoret', avsnitt: 'oversikt', var: 'Att göra, och siffrorna i menyn', forut: 'Översikt, Att göra, samt Kräver handling under Ärenden och Läge under Inställningar', ord: 'arbetslista uppgifter kräver handling åtgärda' },
  { text: 'Välja kund, del, region eller enhet och söka enhet', avsnitt: 'oversikt', var: 'raden Du tittar på', forut: 'Vänsterträdet Välj vad du tittar på', ord: 'träd urval filter brödsmulor välj' },
  { text: 'Enhetens eller regionens översikt med kontakt, takt och referens', avsnitt: 'oversikt', var: 'när en enhet eller region är vald', forut: 'Översikt med enhet eller region vald i trädet', ord: 'enhetskort region' },
  { text: 'Regionens karta med gränser och stationer', avsnitt: 'oversikt', var: 'när en region är vald', forut: 'Översikt med region vald', ord: 'karta gräns polygon' },
  { text: 'Tidslinje över avtalshändelser och kommande fakturor', avsnitt: 'avtal', var: 'Tidslinjen', forut: 'Översikt, Tidslinje', ord: 'händelser historik' },
  { text: 'Avtalets grundfakta: namn, typ, ramavtal, signerat, säljare, kundansvarig', avsnitt: 'avtal', var: 'gruppen Avtalet', grupp: 'avtalet', forut: 'Inställningar, gruppen Avtalet', ord: 'oneflow avtalstyp säljare kundansvarig' },
  { text: 'Omfattning: vilka enheter avtalet gäller, lägg till enheter i avtalet', avsnitt: 'avtal', var: 'gruppen Omfattning', grupp: 'omfattning', forut: 'Inställningar, gruppen Omfattning', ord: 'täcker hela verksamheten valda enheter avtalsobjekt' },
  { text: 'Vad som ingår: tjänster, läge, andel av premien, interna kostnader', avsnitt: 'avtal', var: 'gruppen Innehåll och utrustning', grupp: 'innehall', forut: 'Inställningar, gruppen Innehåll och utrustning', ord: 'innehåll tjänster kostnader redigeraren marginal' },
  { text: 'Besökstakt för avtalet och per enhet', avsnitt: 'avtal', var: 'gruppen Uppföljning', grupp: 'uppfoljning', forut: 'Inställningar, gruppen Uppföljning', ord: 'uppföljning frekvens kontroller per år takt' },
  { text: 'Så går avtalet: marginal, täckningsbidrag, fakturerat, dagar till beslut', avsnitt: 'avtal', var: 'Puls', forut: 'Inställningar, Puls', ord: 'puls lönsamhet' },
  { text: 'Avtalets historik och markera avtalet som kontrollerat', avsnitt: 'priser', var: 'gruppen Fakturering', grupp: 'fakturering', forut: 'Inställningar, gruppen Fakturering (Kontrollerat) och avtalets historik', ord: 'logg kontrollerat' },
  { text: 'Nytt avtal: tomt, av kundkortets avtalsfält eller av en importrest', avsnitt: 'avtal', var: 'Nytt avtal', forut: 'Översikt, knappen Nytt avtal längst ned', ord: 'skapa avtal' },
  { text: 'Avslutade avtal, förnya avtal, importrester, nolla avtalsfält', avsnitt: 'avtal', var: 'längst ned', forut: 'Översikt, utfällbara rader under avtalet, och Inställningar', ord: 'förnya import ersatta avslutade' },
  { text: 'Lägg till enhet, redigera enhet, avaktivera enhet', avsnitt: 'enheter', var: 'Lägg till enhet och enhetens inställningar', forut: 'Inställningar med kunden vald, längst ned under Regioner och enheter', ord: 'ny enhet site plats lägga till skapa adress' },
  { text: 'Lägg till region och hantera regioner med gränser på kartan', avsnitt: 'enheter', var: 'Hantera regioner', forut: 'Inställningar med kunden vald, länken Hantera regioner', ord: 'region gräns karta' },
  { text: 'Ny del och Dela upp i delar', avsnitt: 'enheter', var: 'Ny del', forut: 'Översikt, § 1, länkarna Ny del och Dela upp i delar', ord: 'position pos del prismodell' },
  { text: 'Enhetens inställningar: del, takt, Er referens, kontakt, prislista', avsnitt: 'enheter', var: 'när en enhet är vald', forut: 'Inställningar med enhet vald', ord: 'arv ärvs kod' },
  { text: 'Delens eller regionens inställningar: namn, position, takt, referens, kontakt', avsnitt: 'enheter', var: 'när en del eller region är vald', forut: 'Inställningar med del eller region vald', ord: 'del region' },
  { text: 'Enhetens kod, märkning på fakturan', avsnitt: 'enheter', var: 'kolumnen Kod och enhetens inställningar', forut: 'Inställningar, gruppen Referenser, och Inställningar med enhet vald', ord: 'er referens kod billing reference kostnadsställe märkning' },
  { text: 'Årspremie och premietrappa, nytt steg och indexjustering', avsnitt: 'priser', var: 'Premien', grupp: 'fakturering', forut: 'Inställningar, gruppen Fakturering', ord: 'pris premie trappa steg' },
  { text: 'Korrigera pris', avsnitt: 'priser', var: 'Premien, knappen Korrigera pris', grupp: 'fakturering', forut: 'Inställningar, gruppen Fakturering, överst', ord: 'rätta pris' },
  { text: 'Prisjustering: justeras inte, manuellt eller följer AKI, gränser, mejla kunden', avsnitt: 'priser', var: 'Prisjustering', grupp: 'fakturering', forut: 'Inställningar, gruppen Fakturering', ord: 'index aki höjning prisjustering' },
  { text: 'Indexera alla avtal', avsnitt: 'priser', var: 'Prisjustering, Indexera alla kundens avtal', forut: 'Inställningar med kunden vald, Avtalens fakturering', ord: 'index alla' },
  { text: 'Prislista för avrop och tillägg, per styck och per timme, byt prislista', avsnitt: 'priser', var: 'Prislistan för avrop och tillägg', grupp: 'prislista', forut: 'Inställningar, gruppen Prislista', ord: 'timpris styck timme avrop separat offert prisguiden priser kostar' },
  { text: 'Delens prismodell och pris', avsnitt: 'priser', var: 'Premien per del', forut: 'Inställningar med del vald', ord: 'fast pris per enhet prismodell' },
  { text: 'Enhetens eller delens egen prislista', avsnitt: 'priser', var: 'Prislistan, Vilken prislista gäller', forut: 'Inställningar med enhet eller del vald', ord: 'ärvs prislista' },
  { text: 'Löptid: start, slut, uppsägningstid, förlängning, option, påminnelser', avsnitt: 'loptid', var: 'gruppen Löptid', grupp: 'loptid', forut: 'Inställningar, gruppen Löptid, och Översikt', ord: 'bindningstid option nyttja förlängning' },
  { text: 'Säg upp avtalet och ångra uppsägningen', avsnitt: 'loptid', var: 'Säg upp avtalet', forut: 'Röda knappen Säg upp avtalet ovanför flikarna, och gruppen Löptid', ord: 'uppsägning avsluta säga upp sluta lämnar' },
  { text: 'Säg upp en enhet medan avtalet löper vidare', avsnitt: 'loptid', var: 'Säg upp en enhet', forut: 'Inställningar med enhet vald, längst ned, eller gruppen Omfattning, Avsluta täckning', ord: 'avsluta täckning enhet uppsägning säga upp ta bort enhet' },
  { text: 'Avetableringsavgift', avsnitt: 'loptid', var: 'Avetablering', forut: 'Inställningar, under grupplistan', ord: 'avetablering avgift' },
  { text: 'Radera avtalet', avsnitt: 'loptid', var: 'Radera avtalet', forut: 'Inställningar, gruppen Löptid', ord: 'ta bort' },
  { text: 'Ärendetyper, ärendeflöde och ärendets läsvy', avsnitt: 'arenden', var: 'Ärenden', forut: 'Ärenden', ord: 'case ärende lista' },
  { text: 'Kontroller mot avtalet: bokat, utfört, försenat, att boka', avsnitt: 'arenden', var: 'Ronden', forut: 'Ärenden, Kräver handling och Ronden', ord: 'ronden leverans kontrollbesök försenat' },
  { text: 'Skapa schema ur avtalet för enheter som saknar schema', avsnitt: 'arenden', var: 'Enheter utan schema', forut: 'Inställningar, gruppen Uppföljning', ord: 'schema återkommande' },
  { text: 'Rumsanalys', avsnitt: 'arenden', var: 'Rumsanalys', forut: 'Ärenden', ord: 'rum' },
  { text: 'Besluta tilläggsstationer', avsnitt: 'stationer', var: 'Besluta tillägg', forut: 'Översikt (Att göra), Utrustning (Tillägg och utfall) och Inställningar (Innehåll och utrustning)', ord: 'tillägg beslut brickor besluta tilläggsstation' },
  { text: 'Tilläggsstationer beslutas: av kontoret eller direkt', avsnitt: 'avtal', var: 'gruppen Innehåll och utrustning', grupp: 'innehall', forut: 'Inställningar, gruppen Innehåll och utrustning', ord: 'automatiskt beslut' },
  { text: 'Stationer per enhet, karta och planritning', avsnitt: 'stationer', var: 'Stationerna', forut: 'Utrustning', ord: 'utrustning karta planritning' },
  { text: 'Tillägg och utfall, betald till och med, registrera Fortnox-faktura, efterskänk', avsnitt: 'stationer', var: 'Tillägg och utfall', forut: 'Utrustning och Inställningar, gruppen Innehåll och utrustning', ord: 'täckning efterskänk utfall' },
  { text: 'Avtalat antal stationer mot på plats', avsnitt: 'enheter', var: 'när en del eller enhet är vald', forut: 'Inställningar med del eller enhet vald', ord: 'avtalat antal' },
  { text: 'Så faktureras kunden: frekvens, ankarmånad, avtalsår', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden', forut: 'Inställningar, gruppen Fakturering', ord: 'kvartalsvis årsvis period avtalsdag ankarmånad' },
  { text: 'Samlingsfaktura eller en faktura per avtal', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden', forut: 'Inställningar med kunden vald, Avtalens fakturering', ord: 'samlingsfaktura' },
  { text: 'Ärenden faktureras per ärende eller samlat per månad', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden, regeln Ärenden utöver avtalet', forut: 'Inställningar på två ställen: kundens och avtalets Fakturering', ord: 'adhoc månadsfaktura' },
  { text: 'Tilläggsregler och faktureringsgrupper', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden', forut: 'Inställningar, grupperna Fakturering och Innehåll och utrustning', ord: 'följer premien grupp' },
  { text: 'Fakturaväg: e-post, e-faktura eller brev', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden', forut: 'Inställningar med kunden vald, Fakturaväg', ord: 'e-faktura gln fakturamejl' },
  { text: 'Referenser på fakturan: Er referens och diarienummer', avsnitt: 'fakturering', under: 'sa', var: 'Så faktureras kunden', grupp: 'referenser', forut: 'Inställningar, gruppen Referenser', ord: 'märkning diarienummer' },
  { text: 'Kontrollera fakturorna (fakturaplanen)', avsnitt: 'fakturering', under: 'sa', var: 'Kontrollera fakturorna', forut: 'Inställningar, länk i Avtalens fakturering, och Att göra', ord: 'planera fakturor fakturaplan' },
  { text: 'Kommande fakturor med förhandsvisning och varför', avsnitt: 'fakturering', under: 'kommande', var: 'Kommande', forut: 'Fakturering och Översikt (tidslinjen)', ord: 'utkast planerad' },
  { text: 'Fakturor, importerad historik, koppla Fortnox-faktura till period', avsnitt: 'fakturering', under: 'fakturor', var: 'Fakturor', forut: 'Fakturering', ord: 'skickad betald fortnox' },
  { text: 'Makulerad faktura, dubbel täckning, station utan ärende, avtalsdag att kontrollera', avsnitt: 'oversikt', var: 'Att göra', forut: 'Översikt, Att göra, öppnas som rutor', ord: 'arbetslista täckning' },
  { text: 'Intäkter: total, avtal och merförsäljning, per år, per enhet', avsnitt: 'fakturering', under: 'intakter', var: 'Intäkter', forut: 'Intäkter', ord: 'omsättning marginal merförsäljning' },
  { text: 'Betalningsspärr: sätt, häv, pausa automatiken, undanta faktura', avsnitt: 'fakturering', under: 'sparr', var: 'Betalningsspärr', forut: 'Inställningar med kunden vald, Betalningsspärr', ord: 'spärr skuld förfallen betalningsspärr' },
  { text: 'Kundnummer, org.nr, Fortnox-status och kundens Er referens', avsnitt: 'kund', var: 'Kunduppgifter', forut: 'Sidhuvudet och Inställningar med kunden vald', ord: 'fortnox verifierad kundnummer organisationsnummer' },
  { text: 'Redigera kund: namn, adress, kontaktperson, kundgrupp', avsnitt: 'kund', var: 'Redigera kund', forut: 'Länken Redigera kund, öppnas i kundlistan', ord: 'kontakt adress kontaktuppgifter' },
  { text: 'Kundens inloggningar: personer, roller, inloggningar, täckning, kontohistorik', avsnitt: 'inloggning', var: 'hela avsnittet', forut: 'Åtkomst', ord: 'åtkomst konto användare bjud in lösenord inloggning' },
  { text: 'Gör om kunden till en kund med flera enheter', avsnitt: 'enheter', var: 'Plats och adress', forut: 'Inställningar med kunden vald, för huvudkontor utan enheter', ord: 'multisite' },
  { text: 'Anteckningar: ny, viktigt, uppföljning med datum, markera klar', avsnitt: 'anteckningar', var: 'hela avsnittet', forut: 'Anteckningar', ord: 'notering uppföljning anteckning' },
]

/** Gemener utan å, ä, ö och accenter, så att "sparr" hittar "spärr" */
export function normalisera(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

/**
 * Funktionerna som matchar sökningen. Varje ord ska finnas i funktionens
 * text, ord, förra plats eller avsnittets namn. Ord längre än fyra tecken
 * matchar även utan sista bokstaven ("uppsägningen" hittar "uppsägning").
 * Tom sökning ger alla, i listans ordning.
 */
export function sokFunktioner(fraga: string, avsnittsNamn: (id: AvsnittId) => string, lista: Funktion[] = FUNKTIONER): Funktion[] {
  const ord = normalisera(fraga).split(/\s+/).filter(Boolean)
  if (ord.length === 0) return lista
  const finns = (hay: string, o: string) => hay.includes(o) || (o.length > 4 && hay.includes(o.slice(0, -1))) || (o.length > 6 && hay.includes(o.slice(0, -2)))
  // Träffar i funktionens egen text först, sedan i sökorden, sist bara i förra platsen.
  // Ett ord som också finns i avsnittets namn väger lite extra.
  const traffar: { f: Funktion; poang: number; i: number }[] = []
  lista.forEach((f, i) => {
    const hay = normalisera(`${f.text} ${f.ord} ${f.forut} ${f.var} ${avsnittsNamn(f.avsnitt)}`)
    if (!ord.every((o) => finns(hay, o))) return
    const text = normalisera(f.text)
    const sokord = normalisera(f.ord)
    const avsnitt = normalisera(avsnittsNamn(f.avsnitt))
    const poang = ord.reduce((s, o) => s + (finns(text, o) ? 2 : finns(sokord, o) ? 1 : 0) + (finns(avsnitt, o) ? 1 : 0), 0)
    traffar.push({ f, poang, i })
  })
  return traffar.sort((a, b) => b.poang - a.poang || a.i - b.i).map((t) => t.f)
}
