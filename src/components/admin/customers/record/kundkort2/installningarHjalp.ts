// src/components/admin/customers/record/kundkort2/installningarHjalp.ts
// Förklaringarna bakom (i)-ikonerna i kundkortets flik Inställningar: avtalets
// grupper, fälten i grupperna, delens och enhetens inställningar och kundens
// sektioner. Allt på ett ställe så texterna är lätta att rätta.
//
// Regler för texterna: bara det som stämmer med koden, vardaglig svenska för
// kontoret, inga kolumnnamn och inga tankstreck. Säg vad inställningen är,
// vad den styr, vad som händer när den ändras och när man brukar ändra den.
// Ändras ett flöde ska texten här ändras i samma leverans.

import type { SettingsGroup } from '../contractCompleteness'

/** Grupperna i avtalets grupplista (och Puls sist) */
export const GRUPP_HJALP: Record<SettingsGroup | 'puls', string> = {
  avtalet:
    'Grundfakta om avtalet: namn, avtalstyp, ramavtal, signeringsdatum, säljare och kundansvarig. Namnet och typen syns i kundlistan, i rubriker och på fakturaraden. Kundansvarig får mejlet när avtalet närmar sig ett beslutsdatum. Varje ändring loggas i avtalets historik.',
  omfattning:
    'Vilka enheter avtalet gäller för och från vilket datum. Omfattningen styr vilka enheter som följer avtalets prislista och kundansvarig, vilka som räknas i uppföljningen och vilka tilläggsstationer som hör till avtalet. Här finns också avtalsobjektet, texten om vad som ingår. Avsluta täckning säger upp en enskild enhet medan avtalet löper vidare för de andra.',
  prislista:
    'Prislistan som gäller för avrop och tillägg per ärende på avtalets enheter. Utan egen prislista gäller kundens lista eller prisguiden. Ett byte gäller nya ärenden direkt och syns i avtalets historik. Tjänster är per styck om de inte är satta till per timme i prislistan, då anger teknikern timmar och fakturan visar timmar.',
  uppfoljning:
    'Hur ofta avtalet ska ge kontrollbesök. Förvalet gäller hela avtalet, och varje enhet kan ha en egen takt eller arbeta på avrop utan planerade besök. Takten är vad schemaläggningen föreslår och vad uppföljningen räknar utförda kontroller mot. En ändrad takt flyttar inga redan bokade besök. Saknar en enhet schema kan det skapas härifrån.',
  innehall:
    'Vad kunden får inom avtalet och vad som debiteras utöver det. Tjänsterna ingår i premien eller debiteras per styck och år, per styck och månad eller per kontrollrunda. Interna kostnader räknar avtalets marginal och står inte på kundens faktura. Här beslutas också tilläggsstationer som teknikerna satt ut, och här syns hur tilläggen faktureras.',
  fakturering:
    'Hur avtalets premie faktureras: årspremie, frekvens, ankarmånad, premietrappa och prisjustering, och om avtalsåret följer avtalsdagen och hur tilläggen faktureras. En prisändring räknar om avtalets orörda fakturautkast. Utkast som ändrats för hand och fakturor som redan gått till Fortnox rörs inte. Byte av rytm, avtalsår eller tilläggsregler flyttar utkasten först när du kontrollerar fakturorna.',
  referenser:
    'Referenserna som skrivs på fakturorna. Avtalets Er referens och diarienummer står på avtalets premiefaktura. Varje enhet kan ha en egen kod som förifylls som Er referens på enhetens ärenden och används på enhetens tilläggsfakturor. Saknas koden hämtas den högre upp, till exempel från huvudkunden.',
  loptid:
    'Avtalets start, slut och uppsägningstid och vad som ska hända när avtalet närmar sig sitt slut. Inget avtal stoppas automatiskt, förlängningsläget styr bara vilka påminnelser kundansvarig får. Uppsägningstiden används när beslutsdatum och sista dag vid uppsägning räknas fram. Här sägs avtalet också upp.',
  puls:
    'En läsvy över hur avtalet går: nästa faktura, besök, fakturerat, ärenden, marginal, tilläggsstationer och dagar kvar till beslut. Inget ändras här. Det som behöver åtgärdas leder till gruppen där det rättas.',
}

/** Fält och underrubriker inne i avtalets grupper */
export const AVTAL_HJALP = {
  // Avtalet
  namn: 'Avtalets eget namn, till exempel för att skilja flera avtal hos samma kund åt. Namnet visas i kundlistan, i rubriker och på premieraden på fakturan. Lämnar du fältet tomt visas avtalstypen. Fakturor som redan gått till Fortnox behåller det gamla namnet.',
  ramavtal:
    'Kopplar avtalet till ett ramavtal när flera avtal hör till samma upphandling. Avtalet ärver då ramavtalets prislista, löptid, option, referens och faktureringsrytm. Ett fält du ändrar på avtalet blir en avvikelse och ärvs inte längre. Länken under fältet skriver avtalets värden till ramavtalet, och då får alla avtal som ärver de nya värdena.',
  avtalstyp:
    'Avtalets kategori, till exempel Avropsavtal eller ett skadedjursavtal. Typen visas som avtalets namn när inget eget namn är satt, och den är raden som bär premien i avtalets innehåll. Byter du typ byts tjänsten på den raden. Avropsavtal har ingen sådan rad och får valet Ärenden faktureras under Fakturering.',
  signerat:
    'Datumet då kunden signerade avtalet. Oneflow sätter det vid signering, men för avtal som lagts upp i efterhand anges det här. Datumet visas i avtalets tidslinje, och utan det visas dagen avtalet skapades i portalen.',
  saljare:
    'Den som skrev under avtalet för BeGone. Väljs ur personalregistret, och tomt val gör att kundkortets säljare visas. När en säljare väljs på ett aktivt avtal skrivs namnet också till kundkortet.',
  kundansvarig:
    'Den som ansvarar för avtalet hos BeGone. Namnet skrivs också till enheterna avtalet omfattar, aldrig till hela kundfamiljen. Kundansvarig får mejlet när avtalet närmar sig ett beslutsdatum, till exempel en option eller ett slutdatum. Tomt val gör att kundkortets kundansvarig visas.',
  // Omfattning
  tackerAlla:
    'Avtalet täcker alla enheter under kunden, även enheter som läggs till senare. Välj Byt till valda enheter om avtalet bara ska gälla vissa enheter. Då gäller det bara enheterna i listan, och de läggs till med Lägg till enheter.',
  enheter:
    'Enheterna som avtalet gäller för och datumet de kom in i avtalet. Avsluta täckning öppnar uppsägningen av enheten: sista dagen räknas fram ur avtalets bindnings- och uppsägningstid, besök efter den tas bort och avetableringen bokas. Avtalet och övriga enheter löper vidare.',
  avtalsobjekt:
    'Fritext om vad avtalet omfattar, till exempel antal och typ av stationer per anläggning. Texten kommer från Oneflow-mallen vid signering och kan skrivas för hand på äldre avtal. Den förifyller avtalat antal stationer på avtalets delar. Texten ändrar ingenting i faktureringen.',
  // Uppföljning
  forval:
    'Avtalets besökstakt, som ett intervall eller ett antal besök per år. Den gäller alla enheter som inte har en egen takt. Takten är vad schemaläggningen föreslår och vad uppföljningen räknar utförda kontroller mot. Redan bokade besök och scheman ändras inte när du byter.',
  perEnhet:
    'Takten per enhet. Stationskontroll betyder att enheten ska ha planerade kontroller, och Avrop att den bara får besök när ett ärende bokas så inget schema förväntas. Utan egen takt följer enheten avtalets förval. Redan bokade besök ändras inte.',
  // Innehåll och utrustning
  tjanster:
    'Tjänsterna kunden får inom avtalet. Raden med avtalstypen bär premien. Övriga rader ingår i premien eller debiteras utöver den enligt kolumnen Läge. Tjänster och kostnader läggs till i redigeraren under listan.',
  pris:
    'För rader som ingår i premien anges andelen av premien i procent. Raden får den andelen av premien på fakturan och raden med avtalstypen får resten, så premiens storlek ändras inte. 0 eller tomt betyder att tjänsten ingår utan debitering och står som textrad med 0 kr. För rader utöver premien visas priset per styck.',
  lage:
    'Hur raden faktureras. Ingår i premien betyder ingen egen debitering. Per styck och år och per styck och månad debiteras utöver premien enligt tilläggsreglerna under Tilläggen faktureras. Per kontrollrunda debiteras när kontrollrundan avslutas. Bytet loggas i avtalets historik.',
  internKostnad:
    'Det avtalet kostar BeGone, till exempel arbetstid och material per år. Kostnaderna används för att räkna avtalets marginal och står inte på kundens faktura. Lägg in årets arbetstid så att marginalen blir rättvisande. Kostnaderna ändras i redigeraren för tjänster och kostnader.',
  tillaggBeslutas:
    'Vem som avgör vad som händer med tilläggsstationer som teknikern sätter ut. Av kontoret betyder att stationerna står under Att besluta tills någon lägger dem i avtalet eller fakturerar dem som tillägg. Direkt betyder att de blir tillägg utöver avtalet med prislistans pris när ärendet stängs, och fakturan väntar under Kräver godkännande. Förvalet är kontoret för avtal med premie och direkt för avtal utan premie. Bara den som får godkänna fakturor kan ändra.',
  tillaggenFaktureras:
    'Hur tilläggsstationer utöver avtalet faktureras, enligt tilläggsreglerna under Fakturering. Följer premien betyder premiens perioder, en faktura per enhetens referenskod och enhetens namn på raden, och utan premie årsvis på avtalsdagen. Som tidigare betyder en egen faktura i samband med årsfakturan. Tilläggen slutar när avtalet slutar.',
  betaldTill:
    'Hur långt varje tilläggsstation är betald och varifrån betalningen kommer. Registrera Fortnox-faktura används när tillägget redan fakturerats direkt i Fortnox, så att perioden räknas som betald. Efterskänk betyder att perioden inte ska faktureras. Bara den som får godkänna fakturor ser knapparna.',
  faktureringsgrupper:
    'Ger tilläggsraderna ett eget faktureringsintervall, till exempel varje månad fast premien faktureras årsvis. Varje grupp har namn, intervall, startdag och en egen märkning på fakturan. Gruppen fakturerar från första periodstart efter att den skapats. Tas en grupp bort går raderna tillbaka till de vanliga reglerna och skickade fakturor ligger kvar. Finns bara när tilläggen följer premien.',
  // Fakturering
  korrigeraPris:
    'Rättar avtalets årspremie från ett visst datum, till exempel när priset i premietrappan blivit fel. Innan något sparas visas vilka utkast som räknas om. Orörda utkast får det nya priset, medan låsta fakturor och utkast som ändrats för hand inte rörs. Bara administratörer kan korrigera priset.',
  prisjustering:
    'Hur avtalets pris justeras varje år. Justeras inte betyder fast pris, och Manuellt att nytt pris sätts för hand inför avtalsdagen. Följer AKI betyder att premien räknas upp en gång per år på avtalsdagen efter vald indexserie, inom gränserna. När läge, serie eller gränser sparas räknas avtalets orörda utkast om, och ändringen loggas i avtalets historik.',
  serie:
    'Vilken AKI-serie uppräkningen räknas på. Byter du serie räknas avtalets orörda utkast om.',
  jamforelsemanad:
    'Indexvärdet som används är det senast publicerade när fakturan skapas. Texten under fältet visar vilken månad det blir för nästa avtalsdag.',
  granser:
    'Lägsta och högsta procent som uppräkningen får bli per år. Tomt fält betyder ingen gräns. Ändrade gränser räknar om avtalets orörda utkast.',
  mejlaKunden:
    'Skickar ett mejl till kunden 60 dagar före avtalsdagen om den kommande prisjusteringen. Valet är av som förval. Indexeringen står alltid på fakturan oavsett valet.',
  arspremie:
    'Avtalets pris per år. Här sätts bara det första startpriset, och när avtalet har en premietrappa ändras priset med Korrigera pris eller nya steg. När priset sparas räknas avtalets orörda fakturautkast om.',
  frekvens:
    'Hur ofta premien faktureras: årsvis, halvårsvis, kvartalsvis eller månadsvis. Årspremien delas upp på perioderna. Efter ett byte kan utkast med den gamla rytmen behöva tas bort, så kontrollera fakturorna efteråt.',
  ankarmanad:
    'Månaden faktureringsåret börjar i när avtalsåret börjar den 1:a. Perioderna räknas från den 1:a i ankarmånaden, och Från avtalsstart utgår från avtalets startmånad. När avtalsåret följer avtalsdagen används inte ankarmånaden. Kontrollera fakturorna efter ett byte.',
  premietrappa:
    'Premiens historik och kommande ändringar, ett steg per datum. Det steg som gäller för en period bestämmer periodens pris, och framtida steg börjar gälla på sitt datum. Indexjusteringar och nya steg läggs till av administratörer, och avtalets orörda utkast räknas då om.',
  avtalsar:
    'Var avtalets faktureringsperioder börjar. Följer avtalsdagen betyder att perioderna börjar på dagen avtalet startade, till exempel den 15 mars varje år. Börjar den 1:a betyder att perioderna börjar den första i ankarmånaden. Bytet kräver att startdatumet kontrolleras mot Oneflow-avtalet, och utkasten flyttas först när du kontrollerar fakturorna. Bara den som får godkänna fakturor kan ändra.',
  tillaggsregler:
    'Hur tilläggsstationer utöver avtalet faktureras. Följer premien betyder premiens perioder, en faktura per enhetens referenskod och enhetens namn på raden, och utan premie årsvis på avtalsdagen. Som tidigare betyder en egen faktura i samband med årsfakturan. Slå på Följer premien först när betald till och med stämmer för tilläggsstationerna. Utkasten flyttas när du kontrollerar fakturorna.',
  arendenFaktureras:
    'Hur avslutade ärenden som debiteras utöver avtalet faktureras, till exempel avrop och tillägg. Per ärende ger en faktura per ärende. Samlat per månad lägger månadens ärenden på samma faktura, och en öppen månadsfaktura fylls på. Ändringen gäller ärenden som avslutas efteråt. En enhet som faktureras på huvudkundens kundnummer följer huvudkundens val.',
  // Referenser
  erReferens:
    'Kundens referens för avtalet, till exempel en beställarkod. Den skrivs som Er referens på avtalets premiefakturor. Tomt fält betyder att kundens egen referens används. Fakturor som redan gått till Fortnox ändras inte.',
  diarienummer:
    'Upphandlingens diarienummer, till exempel GNU 2026/60. Det står inom parentes på premieraden på fakturan, så att kunden kan koppla fakturan till rätt upphandling.',
  enheternasReferens:
    'Enhetens fasta kod, samma fält som Märkning faktura på enheten. Koden förifylls som Er referens på alla ärenden mot enheten, oavsett avtal, och används på enhetens tilläggsfakturor. Saknar enheten kod hämtas Er referens från ärendet, där beställaren anger sin kod, eller högre upp hos regionen eller huvudkunden. Redan skapade ärenden behåller sin märkning.',
  // Löptid
  startdatum:
    'Dagen avtalet börjar gälla. När avtalsåret följer avtalsdagen är det här avtalsdagen, och perioderna räknas därifrån. Datumet används också när bindningstid och sista dag vid uppsägning räknas fram. Kontrollera fakturorna efter en ändring.',
  slutdatum:
    'Sista dagen i avtalets bindningstid. Tomt fält betyder att avtalet löper tills vidare. Inget stoppas automatiskt på slutdatumet, förlängningsläget styr vilka påminnelser kundansvarig får.',
  uppsagningstid:
    'Antal månader avtalet måste sägas upp före slutet. Uppsägningstiden används när beslutsdatum och påminnelser räknas fram och när sista dagen räknas fram vid uppsägning av avtalet eller en enhet.',
  forlangning:
    'Vad som gäller när slutdatumet närmar sig. Rullar vidare betyder att avtalet löper tills det sägs upp, och har det ett slutdatum påminns kundansvarig 30 dagar innan uppsägningsfönstret stänger. Fast slutdatum ger en påminnelse ett valt antal dagar före slutet. Option ger en påminnelse före beslutsdatumet, och Nyttja option flyttar slutdatumet ett år, aldrig längre än Längst till. Inget avtal stoppas automatiskt.',
  paminnDagar:
    'Hur många dagar före slutdatumet eller beslutsdatumet kundansvarig får påminnelsen via mejl. Förvalet är 90 dagar. Påminnelsen skickas en gång per datum.',
  langstTill:
    'Det sista datum avtalet kan förlängas till med option. Nyttja option flyttar slutdatumet ett år i taget men aldrig förbi det här datumet.',
  beslutSenast:
    'Sista dag att besluta om optionen ska nyttjas. Kundansvarig påminns det valda antalet dagar före.',
  avsluta:
    'Säg upp avtalet registrerar uppsägningen, och avtalet bevaras som historik så att uppsägningen kan ångras. Radera avtalet finns bara för avtal som skapats i portalen och tar bort avtalet helt. Avtal med fakturarader, ärenden eller kontrollbesök går inte att radera, säg upp dem i stället.',
} as const

/** Kundens sektioner i fliken Inställningar */
export const KUND_HJALP = {
  kunden: 'Kundens uppgifter mot Fortnox och på fakturorna. De visas här och ändras inte i den här fliken.',
  kundnummer:
    'Kundens nummer i Fortnox, som fakturorna skickas mot. Utan kundnummer kan en faktura inte skickas till Fortnox. En region eller enhet hos en regionskund utan eget kundnummer faktureras på huvudkundens kundnummer.',
  orgnr: 'Kundens organisationsnummer. Det identifierar kunden mot Fortnox och används när fakturan går som e-faktura.',
  erReferens:
    'Kundens egen fakturamärkning, Märkning faktura på kundkortet. Den skrivs som Er referens på avtalsfakturor som saknar egen avtalsreferens, och den används sist när en enhet saknar egen kod.',
  avtalensFakturering:
    'Gäller alla kundens avtal. Här väljer du om årspremierna ska samlas på en faktura och hur ärenden faktureras. Kontrollera fakturorna visar fakturaplanen för kundens avtal. Indexera alla avtal lägger samma procentuella höjning på alla avtal och kan bara göras av administratörer.',
  avtal: 'Antalet levande avtal och summan av årspremierna som gäller i dag. Importerade och avslutade avtal räknas inte.',
  arspremierna:
    'Enskilda fakturor ger en faktura per avtal och period. Samlingsfaktura ger en faktura per period med en rad per avtal. Tilläggsfakturor är alltid per avtal. Befintliga utkast byts ut först när du kontrollerar fakturorna.',
  fakturavag:
    'Hur kunden får sina fakturor och vart de skickas: e-post, e-faktura eller brev. Vägen sätts automatiskt ur avtalets fakturauppgifter och kan ändras här. En ändring sparas på kunden och på kundkortet i Fortnox när det finns. Saknas vägen stoppas fakturan tills den är satt.',
  vag: 'Vägen fakturan går. E-post skickas till fakturamejlen, brev till fakturaadressen och e-faktura går på organisationsnumret. Raderna under visar varför vägen är satt.',
  betalningssparr:
    'Stoppar nya ärenden för en kund med förfallna obetalda fakturor. Spärren sätts automatiskt efter de gemensamma inställningarna eller för hand här, och stoppar Skapa ärende, bokningar och kundens förfrågningar i kundportalen. Följeärenden, återbesök och återkommande scheman varnar men stoppas inte. Spärren hävs bara här, och en spärr på huvudkontoret gäller alla enheter.',
  sparrLage:
    'Visar om kunden är spärrad och om spärren är automatisk eller manuell. Den automatiska kontrollen körs var 15:e minut och efter varje synk med Fortnox.',
  avetablering:
    'Avgiften kunden betalar när avtalets stationer tas ned efter en uppsägning. Står en summa i avtalet anges den här, annars 0 kr. Beloppet läggs som pris på avetableringsärendet när det skapas och kan ändras i ärendet. Ärenden som redan skapats ändras inte.',
} as const

/** Delens inställningar (avtal med delar) */
export const DEL_HJALP = {
  position: 'Delens position i avtalet, till exempel 9 för Pos. 9 i upphandlingen. Positionen visas före namnet i trädet och på delens premierad på fakturan.',
  namn: 'Delens namn, till exempel Avfallsanläggningar. Namnet visas i trädet, i listor och på delens premierad på fakturan.',
  prismodell:
    'Hur delen prissätts. Fast pris per år är ett belopp för hela delen, pris per enhet och år gånger antalet aktiva enheter i delen, och ingen egen premie betyder att delen inte har något eget pris. Avtalets premie är summan av delarna. Ändras modellen visas först hur premien ändras och från vilken period, och bara administratörer kan spara när premien ändras.',
  pris: 'Delens pris per år, eller per enhet och år. Priset påverkar avtalets premie från nästa period som inte gått till Fortnox. Innan något sparas visas hur premien ändras, och bara administratörer kan spara när premien ändras.',
  takt: 'Besökstakten för enheterna i delen. En enhet med egen takt följer sin egen, annars gäller delens och sist avtalets. Takten visas på kundens avtalsblad i kundportalen. Redan bokade besök och scheman ändras inte.',
  prislista:
    'Prislista för avrop och tillägg på enheterna i delen. Avtalets egen prislista går före delens, och delens går före enhetens och kundens. Tomt val betyder att delen följer avtalet. Bytet gäller nya ärenden.',
  erReferens:
    'Referens för enheterna i delen. Den förifylls som Er referens när ett ärende skapas på en enhet i delen som saknar egen kod. Lämnas fältet tomt används värdet högre upp.',
  kontakt:
    'Kontaktperson för enheterna i delen. Den förifylls när ett ärende skapas på en enhet i delen som saknar egen kontaktperson. Lämnas fältet tomt används kundens kontakt.',
  epost: 'Kontaktpersonens e-post för enheterna i delen. Den förifylls när ett ärende skapas på en enhet i delen som saknar egen e-post.',
  telefon: 'Kontaktpersonens telefon för enheterna i delen. Det förifylls när ett ärende skapas på en enhet i delen som saknar eget telefonnummer.',
  avtalatAntal:
    'Antal stationer per typ som avtalet omfattar. Siffrorna används bara för jämförelsen med stationerna på plats, och inget i fakturering, kontroller eller tillägg ändras av dem. Förifylls ur avtalstexten när den anger antal, kontrollera och spara.',
  motPaPlats:
    'Jämför avtalat antal med aktiva stationer på plats per stationstyp. Bara information, ingenting ändras automatiskt. En skillnad kan betyda att stationer behöver beslutas som tillägg eller att avtalat antal behöver rättas.',
} as const

/** Enhetens inställningar */
export const ENHET_HJALP = {
  del: 'Vilken del av avtalet enheten tillhör, eller Avrop om den inte ingår i någon del. Delen styr vilken takt, prislista och referens enheten ärver. Flyttar du enheten visas först hur premien och delarnas andelar ändras, och bara administratörer kan spara när premien ändras.',
  takt: 'Om enheten ska ha planerade kontroller eller bara besök vid behov, och hur ofta. Vid behov betyder att inget schema förväntas. Ärvs betyder att delens eller avtalets takt gäller. Redan bokade besök ändras inte.',
  erReferens:
    'Enhetens fasta kod, samma fält som Märkning faktura på enheten. Koden förifylls som Er referens på alla ärenden mot enheten, oavsett avtal, och används på enhetens tilläggsfakturor. Tomt fält betyder att koden hämtas högre upp, och värdet som gäller då visas i fältet. Redan skapade ärenden behåller sin märkning.',
  kontakt: 'Enhetens kontaktuppgifter. Saknar enheten egna uppgifter visas delens eller kundens. Kontakten ändras inte här.',
  prislista:
    'Enhetens egen prislista för avrop och tillägg. Avtalets och delens prislista går före enhetens, så enhetens lista gäller bara när de saknas. Ärvs betyder att ingen egen lista är vald.',
  avtalatAntal:
    'Antal stationer per typ som avtalet omfattar på enheten. Siffrorna används bara för jämförelsen med stationerna på plats, och inget i fakturering, kontroller eller tillägg ändras av dem. Utan eget värde ärvs delens antal eller förifylls ur avtalstexten.',
  uppsagning:
    'Säger upp enheten medan avtalet och övriga enheter löper vidare. Sista dagen räknas fram ur avtalets bindnings- och uppsägningstid, besök efter den tas bort och avetableringen bokas. Knappen är gråad när enheten ingår i en fast premie med flera enheter. Uppsägningen kan ångras här.',
} as const
