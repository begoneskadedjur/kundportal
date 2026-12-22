// src/constants/changelog.ts
// Uppdateringslogg som visas för personalen via "Uppdateringar" i sidomenyn.
//
// Skriv för en kollega som inte följt utvecklingen: vad kan man göra nu som man
// inte kunde igår? Konkret nytta, inte teknik. Två till fyra punkter per release,
// en rad var. Nyast överst - listan renderas i den ordning den står här.
//
// Vid ny release: lägg till högst upp och höj versionen. Alla som inte sett den
// versionen får en prick i sidomenyn.
//
// Versionsnummer: generation.release.rättning, utan koppling till datum.
//   - Ny generation (första siffran) när en central del byggs om i grunden,
//     som Fakturering 2.0 (2.0.0) eller Avtalskartans motor (3.0.0).
//   - Ny release (andra siffran) för varje leverans med ny funktion.
//   - Rättning (tredje siffran) för en leverans som bara rättar fel.
//
// Varje punkt får en kategori: nyhet (kan göra något nytt), andring (något
// bekant fungerar annorlunda) eller buggfix (något som var fel är rättat).
// Skriv { kind, text }. Punkter från tiden före kategorierna är rena
// strängar och visas utan etikett.
//
// VARJE leverans till main ska in här, samma dag: ny post om dagen saknar en,
// annars en punkt till i dagens post. Loggen är det personalen läser.

export type ChangelogKind = 'nyhet' | 'andring' | 'buggfix'

export type ChangelogItem = string | { kind: ChangelogKind; text: string }

export const CHANGELOG_KIND_LABEL: Record<ChangelogKind, string> = {
  nyhet: 'Nyhet',
  andring: 'Ändring',
  buggfix: 'Buggfix',
}

export interface ChangelogEntry {
  /** Visas som mono-etikett, t.ex. "3.10.0" */
  version: string
  /** ÅÅÅÅ-MM-DD */
  date: string
  /** Kort rubrik för vad releasen handlar om */
  title: string
  /** En rad per punkt, skriven som nytta för användaren */
  items: ChangelogItem[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '4.7.2',
    date: '2026-12-22',
    title: 'Rätt pris när ärendet skapas på en avtalskund',
    items: [
      { kind: 'buggfix', text: 'Skapa ärende på en avtalskund räknar priset exklusive moms, precis som för företag. Tidigare drogs momsen bort från priset, så att 2 490 kr sparades som 1 992 kr' },
    ],
  },
  {
    version: '4.7.1',
    date: '2026-12-22',
    title: 'Avstämning: moms och ROT',
    items: [
      { kind: 'buggfix', text: 'Avstämning visar inte längre ROT- och RUT-fakturor som avvikelser när skillnaden mot Fortnox bara är skatteavdraget' },
      { kind: 'andring', text: 'När samma pris är räknat inklusive moms på ena stället och exklusive moms på det andra står det i klartext' },
    ],
  },
  {
    version: '4.7.0',
    date: '2026-12-22',
    title: 'Avstämning av avtalsfaktureringen',
    items: [
      { kind: 'nyhet', text: 'Avstämning, under Fakturering, jämför varje avtal med portalens fakturor och med Fortnox och visar det som inte stämmer: perioder utan faktura, avtal utan kund, fakturor som blivit liggande och belopp som skiljer sig' },
      { kind: 'nyhet', text: 'Det som är utrett markeras som klart med en kommentar och går att öppna igen' },
      { kind: 'nyhet', text: 'Varje morgon går ett mejl med det som är nytt sedan dagen före, även om något av nattens jobb inte gick klart' },
      { kind: 'andring', text: 'En signering från Oneflow som inte går klart körs om automatiskt varje timme, högst fem gånger. Går det ändå inte syns avtalet i avstämningen' },
    ],
  },
  {
    version: '4.6.1',
    date: '2026-12-22',
    title: 'Avropsavtal under Nya avtal',
    items: [
      { kind: 'nyhet', text: 'När du godkänner ett nytt avtal väljer du överst hur kunden betalar: Årspremie eller Avropsavtal. Är avtalet redan upplagt som avropsavtal är det förvalt' },
      { kind: 'nyhet', text: 'Avropsavtal behöver ingen årspremie. Du väljer prislista och om jobben faktureras per ärende eller samlat per månad. Avtalet fungerar sedan som övriga avropsavtal, även vid bokning och för tilläggsstationer' },
      { kind: 'andring', text: 'Faktureras per jobb är ersatt av valet Avropsavtal' },
    ],
  },
  {
    version: '4.6.0',
    date: '2026-12-22',
    title: 'Nya avtal att godkänna',
    items: [
      { kind: 'nyhet', text: 'Nya avtal, under Kunder & Avtal, listar signerade avtal där fakturorna inte är skapade än: avtal gjorda direkt i Oneflow och avtal som läggs upp för hand. Siffran i menyn visar hur många som väntar' },
      { kind: 'nyhet', text: 'Öppna ett avtal och se det signerade dokumentet bredvid uppgifterna. Rätta det som behövs och godkänn, så skapas fakturorna för hela bindningstiden. Därefter förnyas avtalet ett år i taget tills det sägs upp' },
      { kind: 'nyhet', text: 'Har avtalets pristabell två olika summor, till exempel per enhet och totalt, säger portalen till och du väljer vilken som gäller' },
      { kind: 'nyhet', text: 'Avtal som inte ska ha årsfaktura markeras med Faktureras per jobb eller Faktureras inte alls' },
      { kind: 'andring', text: 'Notisen om ett avtal som signerats direkt i Oneflow öppnar avtalet under Nya avtal. En ny kund får sitt kundnummer från Fortnox när första fakturan skickas' },
    ],
  },
  {
    version: '4.5.3',
    date: '2026-12-22',
    title: 'Fakturaplanen följer det senaste priset',
    items: [
      { kind: 'buggfix', text: 'När avtalets startpris och en indexering gäller från samma dag räknar kommande fakturor på det indexerade priset, samma pris som kundkortet visar' },
    ],
  },
  {
    version: '4.5.2',
    date: '2026-12-22',
    title: 'Tillägg att besluta laddar snabbare',
    items: [
      { kind: 'andring', text: 'Kön för tillägg att besluta, klockan och notiserna räknar bara ut det de visar. Samma rader som förut, på en bråkdel av tiden' },
    ],
  },
  {
    version: '4.5.1',
    date: '2026-12-22',
    title: 'Kundkortet: rättningar efter klicktestet',
    items: [
      { kind: 'buggfix', text: 'Knappen Markera som kontrollerat och premiens texter syns i ljust tema' },
      { kind: 'buggfix', text: 'Priser ber inte längre en liten kund välja i Du tittar på, som inte finns för den kunden' },
      { kind: 'buggfix', text: 'Ett avtal i delar visar alltid raden Du tittar på, så att en del går att välja' },
      { kind: 'andring', text: 'Arbetslistan och sidomenyns siffra läses om en gång per skur av stationsändringar och inte i dolda flikar, vilket avlastar databasen' },
    ],
  },
  {
    version: '4.5.0',
    date: '2026-12-22',
    title: 'Kundkortet: Fakturering och intäkter, mobil och små kunder',
    items: [
      { kind: 'nyhet', text: 'Fakturering och intäkter börjar med en mening om hur kunden faktureras, och varje regel har ett Varför' },
      { kind: 'nyhet', text: 'Kommande fakturor förklarar sig själva: Varför den här fakturan? på varje rad' },
      { kind: 'nyhet', text: 'Fakturorna visar var de kommer från: portalen, skapad ur Fortnox eller importerad. Att rätta står överst' },
      { kind: 'andring', text: 'Fakturering ställs in på ett ställe. Översikt, Priser och Avtal och innehåll länkar dit' },
      { kind: 'andring', text: 'Kundkortet fungerar i mobilen med menyknapp, och små kunder ser kortet utan väljare' },
      { kind: 'buggfix', text: 'Länkarna i Avtal, Löptid och Priser syns i ljust tema' },
    ],
  },
  {
    version: '4.4.0',
    date: '2026-12-22',
    title: 'Kundkortet: Löptid och uppsägning, Priser och prislista',
    items: [
      { kind: 'andring', text: 'Löptid och uppsägning: säg upp hela avtalet eller en enhet sida vid sida, med vad som händer. Avetableringsavgiften och Radera avtalet finns här' },
      { kind: 'andring', text: 'Priser och prislista: premien, prisjusteringen och prislistan på ett ställe. Premietrappan visas som tabell med det som gäller nu' },
      { kind: 'andring', text: 'Delens prismodell och enhetens prislista ställs in under Priser, och vilken prislista som gäller visas steg för steg' },
      { kind: 'andring', text: 'Indexera alla kundens avtal ligger under Prisjustering' },
      { kind: 'buggfix', text: 'Avetableringsavgiften tog bort bokstaven s i stället för mellanslag när beloppet skrevs in' },
    ],
  },
  {
    version: '4.3.0',
    date: '2026-12-22',
    title: 'Kundkortet: Avtal och innehåll, Ärenden och Stationer',
    items: [
      { kind: 'andring', text: 'Avtal och innehåll visar vad som saknas, hur avtalet går, grundfakta, vilka enheter det gäller, vad som ingår, besök och takt, tidslinjen och kundens andra avtal' },
      { kind: 'andring', text: 'Markera avtalet som kontrollerat frågar nu först innan det sparas' },
      { kind: 'andring', text: 'Ärenden och kontroller är grupperade: öppna, kontroller mot avtalet och avslutade ärenden per månad. Enheter utan schema med Skapa schema står överst' },
      { kind: 'andring', text: 'Tilläggsstationer beslutas på ett ställe: Att besluta överst i Stationer och tillägg, med beståndet per enhet' },
      { kind: 'buggfix', text: 'Stationer och tillägg laddar snabbare hos stora kunder. Kartan och kontrolläget hämtas först när en enhet väljs' },
    ],
  },
  {
    version: '4.2.0',
    date: '2026-12-22',
    title: 'Kundkortet: Enheter och regioner',
    items: [
      { kind: 'nyhet', text: 'Enheter och regioner har sök, filter (Saknar schema, Saknar kod, Uppsagda, Tillägg att besluta) och gruppering per del eller region' },
      { kind: 'nyhet', text: 'Lägg till enhet i tre steg med Det här händer. Du kan välja del i avtalet direkt, och ändrar delen premien visas ändringen innan du sparar' },
      { kind: 'nyhet', text: 'Vald enhet eller region visar var värdena kommer ifrån: enheten, regionen eller delen, avtalet eller kunden' },
      { kind: 'nyhet', text: 'Lägg till region och Gör om till multi-site direkt under Enheter och regioner' },
    ],
  },
  {
    version: '4.1.0',
    date: '2026-12-22',
    title: 'Kundkortet: en Att göra, Hitta i kundkortet och kunduppgifter',
    items: [
      { kind: 'nyhet', text: 'En enda Att göra-lista i kundkortet. Arbetslistan, det som saknas i avtalet, försenade kontrollbesök och uppföljningar står på ett ställe, och samma sak står bara en gång' },
      { kind: 'nyhet', text: 'Menyn visar med gul punkt hur många saker som väntar i varje avsnitt' },
      { kind: 'nyhet', text: 'Hitta i kundkortet: sök efter en funktion, till exempel uppsägning eller prislista, så öppnas rätt avsnitt' },
      { kind: 'andring', text: 'Översikt visar läget, avtalet i korthet, hur kunden är uppbyggd och vanliga uppgifter. Avtalspappret och tidslinjen finns under Avtal och innehåll' },
      { kind: 'andring', text: 'Kunduppgifter redigeras direkt i kundkortet och jämförs med Fortnox. Kundens inloggning visar personer, vad de ser, läge och kontohistorik' },
    ],
  },
  {
    version: '4.0.0',
    date: '2026-12-22',
    title: 'Kundkort 3: nytt kundkort med meny efter ansvar',
    items: [
      { kind: 'nyhet', text: 'Kundkortet har en meny till vänster ordnad efter vad du ska göra: översikt, avtal, priser, löptid, fakturering, stationer med mera' },
      { kind: 'nyhet', text: 'Raden Du tittar på visar vilken enhet eller vilket avtal du har valt, och du byter direkt där' },
      { kind: 'andring', text: 'Länkar från notiser och arbetslistan öppnar rätt avsnitt i kundkortet. Bakåtknappen går tillbaka ett avsnitt i taget' },
      { kind: 'buggfix', text: 'Stora kunder som WBAB och Stockholms kommun laddar utan felrutor. Kundkortet hämtar varje sak en gång i stället för många' },
    ],
  },
  {
    version: '3.170.0',
    date: '2026-12-21',
    title: 'Fakturor skickade direkt i Fortnox finns i portalen',
    items: [
      { kind: 'nyhet', text: 'Fakturor som skickats direkt i Fortnox finns nu som vanliga fakturor i portalen, med status från Fortnox' },
      { kind: 'andring', text: 'Varje natt läggs nya sådana fakturor in automatiskt. Fakturor där kunden eller perioden är osäker hoppas över' },
      { kind: 'buggfix', text: 'Kundkortets fakturerade belopp tar nu med fakturor som bara fanns i Fortnox' },
    ],
  },
  {
    version: '3.169.0',
    date: '2026-12-21',
    title: 'Kundkortets siffror stämmer och laddar snabbare',
    items: [
      { kind: 'buggfix', text: 'Kundkortet visar samma sista uppsägningsdag överallt. Avtal med option visar i stället sista dag för beslut om option' },
      { kind: 'buggfix', text: 'Fakturering och Intäkter visar samma belopp. Tilläggsstationer räknas som merförsäljning, avtalsintäkt är bara årspremien' },
      { kind: 'andring', text: 'En faktura räknas som fakturerad först när den är skickad. Fakturor som väntar på godkännande står på en egen rad. Därför kan totalerna bli lägre än förut' },
      { kind: 'buggfix', text: 'Underlag som redan har en faktura räknas inte två gånger, och regioner räknas inte som enheter' },
      { kind: 'andring', text: 'Kundkortet visar huvudet direkt och laddar resten i bakgrunden. Flikarna laddas först när de öppnas' },
      { kind: 'nyhet', text: 'Går något inte att hämta står det vad, med knappen Försök igen, i stället för en tom lista' },
    ],
  },
  {
    version: '3.168.1',
    date: '2026-12-21',
    title: 'Förklaring bakom varje inställning',
    items: [
      { kind: 'nyhet', text: 'Varje grupp och inställning i fliken Inställningar har en liten (i). Den förklarar vad inställningen styr, vad som händer när du ändrar den och när man brukar ändra den' },
    ],
  },
  {
    version: '3.168.0',
    date: '2026-12-21',
    title: 'Inställningar i kundkortets nya stil',
    items: [
      { kind: 'andring', text: 'Fliken Inställningar har samma stil som Översikt: sektioner med rubrik och linje i stället för stora kort, och knapparna som länkar i rubrikraden' },
      { kind: 'andring', text: 'Avtalets grupper, regioner och enheter, obetalda fakturor och spärrhistorik visas som tabeller. Fälten är lägre och etiketterna står bredvid fälten' },
      { kind: 'andring', text: 'Avetablering ligger efter avtalets grupper i stället för först' },
    ],
  },
  {
    version: '3.167.1',
    date: '2026-12-21',
    title: 'Fortnox-kopplingen läser enheter',
    items: [
      { kind: 'andring', text: 'Fortnox-kopplingen ber om behörighet till inställningar, så portalen kan kontrollera att enheten för timmar finns. Anslut Fortnox på nytt för att godkänna den' },
      { kind: 'nyhet', text: 'Inställningar Fortnox har knappen Anslut igen när kopplingen redan finns, för att godkänna nya behörigheter' },
      { kind: 'buggfix', text: 'Platsvalet i Skapa ärende hos en regionskund visar enheterna under sin region och enheter utan region sist, i stället för alla enheter under Övriga' },
    ],
  },
  {
    version: '3.167.0',
    date: '2026-12-21',
    title: 'Timpris per tjänst i kundens prislista',
    items: [
      { kind: 'nyhet', text: 'En tjänst i kundens prislista kan sättas till Per timme. Allt annat är styck som förut' },
      { kind: 'nyhet', text: 'En timtjänst visar kr/timme i ärendet och teknikern anger timmarna, även med decimaler som 1,75' },
      { kind: 'nyhet', text: 'Timmarna följer med till fakturautkastet, fakturan, rapporterna och Fortnox, till exempel Sanering Geting 1,75 h à 557 kr' },
    ],
  },
  {
    version: '3.166.0',
    date: '2026-12-21',
    title: 'Ny översikt i kundkortet',
    items: [
      { kind: 'andring', text: 'Översikten i kundkortet har samma stil som flikarna Ärenden och Utrustning: sektioner med rubrik och linje, stora siffror för läget och tabeller i stället för stora kort' },
      { kind: 'andring', text: 'Avtalets paragraf 1 är en tabell med regionerna som grupprader, och paragraf 2 till 5 står två och två bredvid varandra på bred skärm' },
      { kind: 'andring', text: 'En vald region eller enhet visar läget, kontakt och fakturering bredvid varandra, enheterna i regionen som tabell och kartan med samma filterknappar som i Utrustning' },
    ],
  },
  {
    version: '3.165.0',
    date: '2026-12-21',
    title: 'Regionkarta och tydligare enhetskort',
    items: [
      { kind: 'nyhet', text: 'När en region är vald visar Översikt en karta med regionens gräns och stationerna hos regionen och dess enheter. Välj en enhet i listan bredvid för att se bara dess stationer, och klicka på en station för att öppna den' },
      { kind: 'andring', text: 'Kortet för en region eller enhet har nyckeltalen i ett rutnät och kontakten i ett eget block med klickbar e-post och telefon. Er referens visar om den kommer från enheten, regionen eller huvudkunden' },
      { kind: 'andring', text: 'Paragraf 1 Omfattning och pris visar regionerna som tydliga rubriker med färg och summering. Enheternas namn klipps inte längre och stationerna syns alltid' },
    ],
  },
  {
    version: '3.164.0',
    date: '2026-12-21',
    title: 'Kortare enhetslista i kundkortet',
    items: [
      { kind: 'nyhet', text: 'Hos en regionskund visar kundkortet regionerna med antal enheter och stationer. Pilen fäller ut regionens enheter, och enheter utan region ligger sist under Utan region' },
      { kind: 'nyhet', text: 'Kunder med fler än fem enheter visar de tre med flest stationer först och Visa alla för resten. Hela listan går att fälla ihop med pilen på avtalet, och kundkortet kommer ihåg valet' },
      { kind: 'andring', text: 'Paragraf 1 Omfattning och pris grupperar enheterna på samma sätt, under sina regioner' },
    ],
  },
  {
    version: '3.163.1',
    date: '2026-12-21',
    title: 'Ändra befintliga regiongränser',
    items: [
      { kind: 'nyhet', text: 'Kartan i Hantera regioner visar stationerna med sina riktiga ikoner och typfärger. Kanten har färgen på regionen stationen hamnar i, och en streckad ring visar stationer som byter region när du ändrar en gräns' },
      { kind: 'buggfix', text: 'Hantera regioner visar de sparade gränserna på kartan direkt och zoomar in på dem, i stället för att börja om från en tom karta' },
      { kind: 'nyhet', text: 'Välj en region i listan eller klicka på den på kartan för att ändra den: dra ytan för att flytta den, dra i punkterna för att ändra formen och högerklicka på en punkt för att ta bort den' },
    ],
  },
  {
    version: '3.163.0',
    date: '2026-12-21',
    title: 'Regioner: säker borttagning, tillägg följer stationen, åtkomst via region',
    items: [
      { kind: 'buggfix', text: 'Hantera regioner stoppar borttagning av en region med historik, som ärenden, fakturerade rader eller enheter i regionen, och säger varför. Inget ändras förrän alla regioner kan tas bort' },
      { kind: 'buggfix', text: 'Ej fakturerade pro rata-rader för tilläggsstationer följer stationen när den byter region eller enhet, och faktureras med den nya enhetens märkning' },
      { kind: 'nyhet', text: 'En kundanvändare med en region ser även de vanliga enheterna i regionen. Användarfönstret visar vilka enheter regionen ger tillgång till' },
    ],
  },
  {
    version: '3.162.0',
    date: '2026-12-21',
    title: 'Regionskunder med enheter i regionerna',
    items: [
      { kind: 'nyhet', text: 'En regionskund kan ha både regioner och vanliga enheter, som skolor och boenden, och en enhet kan ligga i en region' },
      { kind: 'nyhet', text: 'Kundkortet visar Region och Enhet, vilken region en enhet ligger i, och har knappen Hantera regioner' },
      { kind: 'nyhet', text: 'Nya stationer hos en regionskund hamnar automatiskt i den region där de placeras på kartan' },
      { kind: 'andring', text: 'Fakturamärkning: enhetens märkning gäller, annars regionens, annars huvudkundens. Saknar ärendet märkning används samma ordning' },
      { kind: 'andring', text: 'Merförsäljning på en region eller enhet faktureras på huvudkunden, visas under huvudkunden i Fakturering och skickas aldrig till en intern regionadress' },
      { kind: 'nyhet', text: 'Kundens regionportal visar enheternas stationer med planritningar, stationer utanför regionerna som Övriga platser och skiljer på regioner och enheter' },
      { kind: 'buggfix', text: 'När en station byter region eller enhet räknas tilläggen om direkt, så samma station räknas aldrig två gånger' },
    ],
  },
  {
    version: '3.161.1',
    date: '2026-12-21',
    title: 'Hantera regioner rör inte vanliga enheter',
    items: [
      { kind: 'buggfix', text: 'Hantera regioner visar bara regionerna. Vanliga enheter hos en regionskund, som en förvaltning eller skola, behåller sina stationer när regionerna sparas' },
      { kind: 'buggfix', text: 'Kundanvändare tappar inte längre åtkomsten till sina enheter när regionerna sparas, och en platsansvarig får inte nya regioner automatiskt' },
    ],
  },
  {
    version: '3.161.0',
    date: '2026-12-17',
    title: 'Tillägg att besluta går inte att missa',
    items: [
      { kind: 'nyhet', text: 'Fakturering visar Tillägg att besluta överst i Avtalskunder och Merförsäljning Avtal, med beloppet fakturan blir och knappen Besluta direkt i raden' },
      { kind: 'nyhet', text: 'Flikarna Avtalskunder och Merförsäljning Avtal får en gul siffra när tillägg väntar på beslut, oavsett vilken flik du står på' },
      { kind: 'andring', text: 'Klockan visar tillägg att besluta i en egen del överst och pricken är gul tills tilläggen är beslutade - att öppna notisen eller markera alla som lästa tar inte bort den' },
      { kind: 'nyhet', text: 'Faktureringsansvariga får ett mejl när ett tillägg har väntat två arbetsdagar, med knappen Besluta som öppnar beslutsrutan' },
      { kind: 'nyhet', text: 'Koordinatorns startsida visar en ruta när tillägg har väntat fem arbetsdagar eller mer, med vägen till faktureringen' },
      { kind: 'nyhet', text: 'Ny inställning på avtalet under Innehåll och utrustning: Tilläggsstationer beslutas av kontoret eller direkt när ärendet stängs' },
      { kind: 'nyhet', text: 'Avropsavtal och andra avtal utan premie beslutar tilläggsstationer direkt som tillägg utöver avtalet när ärendet stängs, och fakturan väntar under Kräver godkännande' },
      { kind: 'buggfix', text: 'När tillägg beslutas skapas kommande tilläggsfakturor direkt, även årsfakturan för en enhet med egen referenskod' },
    ],
  },
  {
    version: '3.160.0',
    date: '2026-12-17',
    title: 'Avtalets inställningar i kundkortets stil',
    items: [
      { kind: 'andring', text: 'Avtalets inställningar ser ut som resten av kundkortet: grupperna står i en lista och en grupp öppnas i taget' },
      { kind: 'andring', text: 'Det som saknas i en grupp står direkt i gruppens rubrikrad, det separata kortet Nästa steg är borta' },
      { kind: 'andring', text: 'Puls ligger sist i listan i stället för som egen flik, med samma innehåll som förut' },
      { kind: 'andring', text: 'Ändra i Översikt och Avtalsdag att kontrollera i Att göra öppnar rätt grupp och visar den direkt' },
    ],
  },
  {
    version: '3.159.1',
    date: '2026-12-17',
    title: 'Kundlistan räknar avtalen rätt',
    items: [
      { kind: 'buggfix', text: 'En enhet utan egna avtalsdatum flaggar inte längre hela kunden som "löper ut" eller hög risk i kundlistan' },
      { kind: 'buggfix', text: 'Enheter som ingår i kundens avtal räknas inte längre som egna avtal i kundlistan och under avtal som löper ut' },
    ],
  },
  {
    version: '3.159.0',
    date: '2026-12-17',
    title: 'Hela avtalet i kundkortet',
    items: [
      { kind: 'nyhet', text: 'Avtalets inställningar öppnas under fliken Inställningar i kundkortet, grupp för grupp, och lägger sig aldrig över trädet. Gamla avtalskartan öppnas inte längre.' },
      { kind: 'nyhet', text: 'Skapa avtal direkt i kundkortet: ett nytt tomt avtal med enheterna i § 1, eller ett riktigt avtal av kundkortets avtalsfält eller en importrest.' },
      { kind: 'nyhet', text: 'Lägg till enheter i ett avtal med knappen Lägg till enheter under Omfattning, i stället för att dra in dem. Enheter kan också flyttas från ett annat avtal.' },
      { kind: 'andring', text: 'Alla rader under Att göra öppnas i kundkortet: Makulerad faktura, Dubbel täckning och Station utan ärende som en ruta, Faktura att skapa som Kontrollera fakturorna och Avtalsdag att kontrollera under Fakturering.' },
      { kind: 'andring', text: 'Samlingsfaktura, Kontrollera fakturorna och Indexera alla avtal finns under Inställningar när kunden är vald. Markera som kontrollerat finns under Fakturering i avtalets inställningar.' },
      { kind: 'andring', text: 'Länkarna från notiser, kundlistan och fakturorna leder till rätt ställe i kundkortet.' },
    ],
  },
  {
    version: '3.158.0',
    date: '2026-12-17',
    title: 'Besluta tillägg direkt i kundkortet',
    items: [
      { kind: 'nyhet', text: 'Besluta tillägg öppnas som en ruta mitt i kundkortet. Gamla avtalskartan öppnas inte längre och lägger sig inte över trädet.' },
      { kind: 'nyhet', text: 'När du har godkänt visar rutan vad som faktureras från utsättningsdagen, vad det blir per år och fakturans nummer. Tryck Öppna utkastet för att se fakturan.' },
      { kind: 'andring', text: 'Notisen om tilläggsstationer, raden Tillägg att besluta under Att göra, Besluta tillägg i avtalet och Kräver åtgärd i kundlistan öppnar alla samma ruta i kundkortet.' },
      { kind: 'buggfix', text: 'En enhet som redan ingår i ett avtal visas inte längre en gång till som ett eget avtal i kundkortet. Nya enheter får inte längre huvudkontorets avtalsdatum.' },
    ],
  },
  {
    version: '3.157.0',
    date: '2026-12-17',
    title: 'Rapporter till flera mottagare',
    items: [
      { kind: 'nyhet', text: 'Saneringsrapporten, ärenderapporten och kontrollrapporten kan skickas till flera adresser i samma mejl. Kontaktpersonen står förifylld som förut. Lägg till fler under Lägg till, eller ta bort en adress med krysset.' },
      { kind: 'nyhet', text: 'Under fältet visas Tidigare mottagare hos kunden: adresser som rapporter skickats till hos samma kund förut. Tryck på en adress för att lägga till den.' },
      { kind: 'nyhet', text: 'Varje rapport som skickas till kunden sparas i ärendets Kommunikation med alla mottagare.' },
      { kind: 'andring', text: 'Skicka till kontaktperson i ärendena visar först vem rapporten går till, så att du kan lägga till eller ändra mottagare innan den skickas. Saknar ärendet e-post kan du lägga till mottagare direkt där.' },
    ],
  },
  {
    version: '3.156.0',
    date: '2026-12-14',
    title: 'Preparat vid avslut, sorterbar ärendelista och ny statistik över borttagna ärenden',
    items: [
      { kind: 'nyhet', text: 'Privat-, företags- och extrabesöksärenden går inte att avsluta förrän ett använt preparat är registrerat eller Inget preparat använt är ikryssat i steget Foton och preparat. Gäller alla tjänster, även tätning och inspektion. Kontroller, etableringar och avetableringar påverkas inte, där anges preparatet på stationerna.' },
      { kind: 'nyhet', text: 'Ärendelistan för koordinatorer: sortera på valfri kolumn genom att klicka på rubriken, välj om listan ska grupperas per status, och se de nya kolumnerna Senast ändrad, Fakturerat (exkl. moms) och Betalstatus.' },
      { kind: 'buggfix', text: 'Ärendelistan för koordinatorer visar alla avtalsärenden. Tidigare syntes bara de första 1 000.' },
      { kind: 'andring', text: 'Avslutade ärenden är omgjord: den räknar ärenden som en person tagit bort, även avtalsärenden, och visar tappat värde, trend per orsak, hur långt före den bokade tiden ärendet togs bort, vem som tog bort det, Övrigt med anteckningar och en ny flik Förlorade affärer. Testkunden Demo AB räknas inte.' },
    ],
  },
  {
    version: '3.155.0',
    date: '2026-12-11',
    title: 'Etablering från teknikern och SMS vid återbesök och ombokning',
    items: [
      { kind: 'nyhet', text: 'Tekniker kan skapa en etablering själva under Skapa, till exempel när en kontroll visar att kunden behöver fler stationer. Du står alltid som ansvarig och kan lägga till kollegor. Ärendet blir Bokad direkt och koordinatorn får en notis.' },
      { kind: 'nyhet', text: 'När du bokar ett återbesök kan du skicka ett SMS till kunden med tiden, som första klockslaget eller som tidsspann. Du ser meddelandet innan det skickas.' },
      { kind: 'nyhet', text: 'Ändrar du Starttid och Sluttid i ett ärende kan du direkt under fälten välja att skicka ett SMS om den nya tiden. Det skickas när du trycker Spara ändringar.' },
      { kind: 'nyhet', text: 'Varje ombokning och varje skickat SMS sparas i ärendets Kommunikation, med vem som flyttade, från vilken tid till vilken och hela SMS-texten.' },
      { kind: 'andring', text: 'Bokningsbekräftelsen på SMS har ny text med veckodag, ärendenummer och telefonnummer till oss, och utan adress.' },
    ],
  },
  {
    version: '3.154.0',
    date: '2026-12-11',
    title: 'Notiser: välj själv vad du vill ha som e-post',
    items: [
      { kind: 'nyhet', text: 'Under Mitt konto finns Notiser och e-post: där ser du vilka notiser du får i klockan och väljer vilka du också vill få som e-post.' },
      { kind: 'nyhet', text: 'Admin styr under Användarkonton personal, fliken Notiser, vilka notiser som är på för varje roll, och kan göra undantag för enskilda personer.' },
      { kind: 'nyhet', text: 'Du får en notis när kunden signerar en offert eller ett avtal som du skapat eller är ansvarig för, och koordinatorn får en notis när kunden skriver en kommentar i Oneflow.' },
      { kind: 'andring', text: 'Klockan uppe till höger visar nu dina notiser, till exempel signerade avtal, webbförfrågningar och betalningsspärr, i stället för att leda till Tickets. Tickets har kvar sin siffra i menyn, och på telefonen visas en Tickets-ikon när något väntar på dig.' },
      { kind: 'buggfix', text: 'Nya notiser syns i klockan direkt, utan att du behöver ladda om sidan.' },
      { kind: 'nyhet', text: 'Tekniker ser nya bokningar, ombokningar och borttagna besök i klockan. Många besök hos samma kund på en gång, till exempel ett nytt återkommande schema, blir en notis.' },
      { kind: 'andring', text: 'Mejlen om bokningar väljer du nu själv under Mitt konto. Dina tidigare val är överförda, och admin kan fortfarande ändra dem med knappen Mailnotiser på teknikerkortet.' },
      { kind: 'andring', text: 'Alla notiser i klockan går att få som e-post: omnämnanden, webbförfrågningar, rabatter, avtalskartan, betalningsspärr, leads och påminnelser om dokument.' },
    ],
  },
  {
    version: '3.153.1',
    date: '2026-12-11',
    title: 'Foton på stationer sparas igen',
    items: [
      { kind: 'buggfix', text: 'Foton tagna med mobilen när du sätter ut eller redigerar en station nekas inte längre för att de är över 5 MB. Bilden görs mindre innan den sparas, så en vanlig kamerabild går igenom.' },
      { kind: 'buggfix', text: 'Foton från iPhone sparas som små bilder i stället för filer på 4–5 MB, vilket också gör att kontrollfoton laddas snabbare.' },
      { kind: 'andring', text: 'Du kan välja ett foto ur galleriet på Android, inte bara ta ett nytt med kameran.' },
      { kind: 'buggfix', text: 'Kan fotot inte sparas får du ett meddelande om det. Tidigare sparades stationen utan foto utan att något syntes.' },
    ],
  },
  {
    version: '3.153.0',
    date: '2026-12-10',
    title: 'Rapporttexten försvinner inte när ärendet stängs',
    items: [
      { kind: 'nyhet', text: 'Det du skriver i saneringsrapporten, arbetsrapporten eller egenkontrollens notering sparas i webbläsaren medan du skriver. Stängs ärendet, fliken eller telefonen innan du sparat ligger texten kvar nästa gång du öppnar ärendet på samma enhet, med en rad om att den är osparad och ett val att slänga den.' },
      { kind: 'andring', text: 'Stänger du ett ärende med osparade ändringar, med Stäng, Avbryt eller ett klick utanför rutan, frågar portalen först om du vill spara, stänga utan att spara eller gå tillbaka.' },
    ],
  },
  {
    version: '3.152.1',
    date: '2026-12-09',
    title: 'Rättningar efter andra klicktestet av avetableringen',
    items: [
      { kind: 'buggfix', text: 'Avtalets tidslinje, faktaraden, § 5 Löptid och uppsägningsrutan visar samma sista dag och samma sista uppsägningsdag för samma avtal, och tiden kvar räknas till den sista dagen. Förlängningsåret heter efter året det gäller.' },
      { kind: 'buggfix', text: 'Kommande fakturor i kundkortet räknas fram snabbare och visar en laddningsmarkering medan de räknas, i tidslinjen, under § 4 och i Fakturering.' },
      { kind: 'andring', text: 'Säg upp avtalet och Ångra uppsägningen ligger nu till höger om sökvägen ovanför flikarna, så att alla flikar syns både på datorn och mobilen.' },
      { kind: 'buggfix', text: 'Stoppar kontrollen Stäng hela ärendet visas vad som saknas direkt, och sidan scrollar upp till rutan med det som saknas.' },
      { kind: 'andring', text: 'Avetableringen har en rosa röd färg i schemat som inte går att förväxla med avtalens lila, och knappen Hämta upp radbryts inte längre på mobilen.' },
    ],
  },
  {
    version: '3.152.0',
    date: '2026-12-09',
    title: 'Avtalets tidslinje och rättningar efter avetableringen',
    items: [
      { kind: 'nyhet', text: 'Kundkortets översikt visar avtalets löptid som en tidslinje: signerat, start, bindningstid, sista uppsägningsdag, när bindningen löper ut och förlängningsåren. Under linjen står hur mycket som är kvar och nästa avtalsår. Ett uppsagt avtal visar sista dagen, avetableringen och knappen Ångra uppsägningen.' },
      { kind: 'buggfix', text: 'Uppsägningsrutan visar sista dagen och avetableringen mycket snabbare, även för avtal med många enheter.' },
      { kind: 'buggfix', text: 'En station som inte finns på plats heter Saknas överallt, och kunden ser den inte längre i antalet stationer.' },
      { kind: 'buggfix', text: 'Avetableringen visar tjänst 133 Avetablering avtal i ärendet, och priset ändras inte när ärendet sparas utan ändringar.' },
      { kind: 'buggfix', text: 'Ett pausat schema räknas inte som saknat under Att göra, och avetableringen har en egen färg i schemat som står i färgförklaringen.' },
      { kind: 'andring', text: 'Stäng hela ärendet kontrollerar först och sparar ingenting om något saknas. Jag är framme stoppar på en felaktig tid innan något sparas.' },
    ],
  },
  {
    version: '3.151.0',
    date: '2026-12-09',
    title: 'Säg upp avtalet direkt i kundkortet',
    items: [
      { kind: 'nyhet', text: 'Nya kundkortet har en egen knapp Säg upp avtalet till höger om flikarna, för admin och koordinator. Den öppnar samma uppsägningsruta som förut med sista dagen och avetableringen. Har kunden flera avtal gäller avtalet som är valt i trädet, annars väljer du avtalet i rutan. När avtalet är uppsagt blir knappen Ångra uppsägningen.' },
      { kind: 'andring', text: 'Ångra uppsägningen frågar nu först, både i kundkortet och i gamla avtalskartan. Har avetableringen redan börjat varnar rutan att upphämtade stationer inte läggs tillbaka av sig själva.' },
      { kind: 'buggfix', text: 'Teknikerns avetableringslista räknar nu ned direkt när en station hämtas upp från kontrollarket med Spara och hämta upp, och stationens status ändras på en gång.' },
      { kind: 'buggfix', text: 'Avetableringslistan går att läsa på mobilen: stationens namn och plats radbryts, tillägg står utskrivet och knapparna ligger på en egen rad.' },
    ],
  },
  {
    version: '3.150.1',
    date: '2026-12-09',
    title: 'Avetablering: tilläggens kontroller och statistiken',
    items: [
      { kind: 'andring', text: 'Tilläggsstationer som är betalda längre än avtalet kontrolleras nu med schemats vanliga frekvens ända fram till sin egen avetablering. Kontrollerna läggs ut vid uppsägningen och gäller bara tilläggen. Har tilläggen olika betalda datum kontrolleras varje grupp fram till sin avetablering. Rutan före uppsägningen visar kontrollerna, och Ångra tar bort dem.' },
      { kind: 'andring', text: 'Avetableringens sista kontroll räknas som en kontroll: i Månadens kontroller, i kundportalens och organisationens nyckeltal, i kundens ärende med kontrollresultatet och i kundkortet. Antalet stationer i kontrollen står kvar när stationerna hämtas upp.' },
      { kind: 'buggfix', text: 'Avetableringens rapporttext räknar nu rätt antal upphämtade stationer.' },
      { kind: 'andring', text: 'Kunden får ingen bokningsbekräftelse för avetableringen, inte heller när ärendet flyttas.' },
    ],
  },
  {
    version: '3.150.0',
    date: '2026-12-09',
    title: 'Avetablering när ett avtal sägs upp',
    items: [
      { kind: 'nyhet', text: 'När ett avtal eller en enhet sägs upp bokas en avetablering automatiskt första vardagen efter sista dagen, hos teknikern som äger kundens schema och på en tid utan krock. Ärendet syns i schemat som Avetablering och kan flyttas som vanligt.' },
      { kind: 'nyhet', text: 'Teknikern gör en sista kontroll med åtgång och hämtar sedan upp stationerna, en och en eller med Hämta upp alla. Stationer som inte finns på plats markeras Saknas. Avtalsstationer kan bara hämtas upp i en avetablering.' },
      { kind: 'nyhet', text: 'En enskild enhet kan sägas upp i nya avtalskartan, under enhetens inställningar. Rutan visar sista dag, besöken som tas bort, avetableringen och hur premien ändras innan du bekräftar.' },
      { kind: 'andring', text: 'Sista dagen vid uppsägning räknas alltid fram ur bindningstid och uppsägningstid och kan inte längre ändras. Alla bokade besök efter sista dagen tas bort, även extrabesök och besök utan avtalskoppling. Tilläggsstationer som är betalda längre hämtas när den betalda perioden är slut.' },
      { kind: 'nyhet', text: 'Avtalet har fått fältet Avetableringsavgift (0 kr som standard). Beloppet läggs på avetableringen. Kunden ser de upphämtade stationerna som borttagna med datum, och välkomstrutan visar när avtalet upphör.' },
    ],
  },
  {
    version: '3.149.0',
    date: '2026-12-09',
    title: 'Tilläggsfakturor per märkning för äldre utkast',
    items: [
      { kind: 'buggfix', text: 'Tilläggsfakturor som skapades före uppdelningen per märkning (bland annat FEV, WBAB, Falu kommun, Lugnet och MaserFrakt) räknas nu om av nattjobbet som alla andra utkast. Utkastet behåller de stationer som hör till dess märkning och får märkningen på fakturan. Övriga märkningar får egna tilläggsfakturor på sitt fakturadatum, utan att något faktureras två gånger.' },
      { kind: 'andring', text: 'Ett utkast som ändrats för hand lämnas som det är och visas med texten "Ändrat för hand, kontrollera". Texterna hänvisar inte längre till Planera fakturor.' },
    ],
  },
  {
    version: '3.148.0',
    date: '2026-12-09',
    title: 'Anteckningar på kundkortet',
    items: [
      { kind: 'nyhet', text: 'Anteckningar under Att göra i kundkortets Översikt, för admin och koordinator. Välj Viktigt, Uppföljning eller Övrigt och skriv det som andra behöver veta, till exempel varför en faktura avviker. Tekniker och kunder ser inte anteckningarna.' },
      { kind: 'nyhet', text: 'Anteckningarna följer urvalet i trädet: på kunden syns allt, även enheternas med enhetens namn, och på ett avtal, en del eller en enhet syns det som hör dit. Viktiga ligger överst och ger en orange punkt i trädet.' },
      { kind: 'nyhet', text: 'Ange ett datum att följa upp. När dagen kommer blir anteckningen en rad i Att göra. Markera klar när saken är löst, klara anteckningar finns kvar under Visa klara.' },
      { kind: 'andring', text: 'Anteckningar är nu en egen flik i kundkortet, efter Översikt, med antalet öppna i fliknamnet. Tryck Ny anteckning för att skriva. Listan är bred och ordnad under Viktigt, Uppföljning (närmaste datum först, förfallna i rött) och Övrigt, med vem som skrev och när och enhetens namn när kunden är vald.' },
      { kind: 'andring', text: 'Datumet att följa upp skrivs ÅÅÅÅ-MM-DD i en svensk kalender med måndag först, eller väljs med Om en vecka, Om två veckor och Om en månad. Knapparna Viktigt, Uppföljning och Övrigt rymmer hela sin text.' },
      { kind: 'andring', text: 'I Översikt står bara en kort ruta med de viktiga anteckningarna och länken Visa alla. Förfallna uppföljningar står kvar i Att göra och öppnar fliken på rätt anteckning.' },
    ],
  },
  {
    version: '3.147.0',
    date: '2026-12-05',
    title: 'FEV och WBAB har ett avtal var, takten följer delen',
    items: [
      { kind: 'andring', text: 'Falu Energi & Vatten (FEV) och WessmanBarken Vatten & Återvinning (WBAB) har nu ett avtal var, "Skadedjursavtal GNU 2026/60", med de gamla avtalen som delar (FEV Pos. 6 till 9, WBAB Pos. 1 till 3). Ärenden, stationer, kontrollrundor, scheman och tilläggsrader ligger på det avtalet. Premien är densamma som förut.' },
      { kind: 'andring', text: 'Nästa årspremiefaktura för de två kunderna får en rad per del, och 2027 års tilläggsfaktura är en faktura per kund. De fem tidigare tilläggsutkasten för de gamla avtalen är makulerade.' },
      { kind: 'andring', text: 'Besökstakten för en enhet hämtas nu från enheten, sedan från delen den ligger i och sist från avtalet. Det gäller kundens avtalsblad i kundportalen, ronden under Ärenden, uppföljningen i gamla avtalskartan och förvalet när du lägger upp ett schema.' },
    ],
  },
  {
    version: '3.146.0',
    date: '2026-12-05',
    title: 'Ny del, tillägg och utfall, avtalat antal',
    items: [
      { kind: 'nyhet', text: 'Ny del i tre steg från § 1 i avtalet: namn och pris, takt och vilka enheter som hör dit. Innan du sparar syns den nya premien och vilka rader nästa årsfaktura får. Ett avtal utan delar kan delas upp, del 1 får dagens premie oförändrad.' },
      { kind: 'nyhet', text: 'Tillägg och utfall under Utrustning (och från § 3): tilläggsstationerna per del, enhet och typ med pris per år, intäkt, fakturerat, inköp och när de är återbetalda, och hur många som är utsatta, att besluta, glappfakturerade och med i årsfakturan.' },
      { kind: 'nyhet', text: 'Under Inställningar för en del eller enhet jämförs avtalat antal stationer med stationerna på plats per typ. Det är bara information, inget ändras automatiskt.' },
      { kind: 'andring', text: 'Ändrat pris på en del eller en enhet som flyttas till en annan del under Inställningar visar först samma sak som Ny del: premien före och efter, delar som ändras och nästa årsfakturas rader. Ny del, uppdelning och dessa ändringar sparas nu i ett svep, så att inget blir halvsparat. Om bara omräkningen av premien misslyckas står det tydligt, och Försök igen gör om just den.' },
      { kind: 'nyhet', text: 'Nya guider i handboken: Hitta rätt i kundkortet och avtalet, Besluta tilläggsstationer och skapa fakturan, och Lägg upp ett avtal i delar.' },
      { kind: 'buggfix', text: 'Notisen och den röda raden om betalningsspärr öppnar nu Inställningar, där spärren ligger i nya kundkortet.' },
    ],
  },
  {
    version: '3.145.0',
    date: '2026-12-05',
    title: 'Nya kundkortet med avtalsträd',
    items: [
      { kind: 'nyhet', text: 'Kundkortet har ett träd till vänster med kunden, avtalen, delarna, enheterna och avropet. Orange punkt visar var något ska göras. Välj en nivå så visar alla flikar bara det som hör dit.' },
      { kind: 'nyhet', text: 'Översikten läser som avtalet: omfattning och pris, vad som ingår i premien, tillägg, fakturering och löptid, med Att göra bredvid. En enhet visar sitt eget kort med del, takt, nästa kontroll, referens och stationer.' },
      { kind: 'nyhet', text: 'Inställningar per nivå med varifrån varje värde kommer, till exempel "ärvd från Pos. 9" eller "eget värde". Delar och enheter går att ändra direkt, även avtalat antal stationer.' },
      { kind: 'andring', text: 'Flikarna Avtal, Avtalskarta och Enheter finns inte längre som egna flikar. Gamla avtalskartan öppnas från länken längst ner i avtalet, och länkar från notiser och kundlistan fungerar som förut.' },
      { kind: 'nyhet', text: 'Årspremiefakturan får en rad per avtalsdel, till exempel "Årspremie Pos. 6 Avfallsanläggning", i delarnas ordning. Avtal utan delar faktureras som förut.' },
    ],
  },
  {
    version: '3.144.0',
    date: '2026-12-05',
    title: 'Grunden för avtalsdelar',
    items: [
      { kind: 'nyhet', text: 'Grunden för avtalsdelar: ett avtal kan delas upp i delar med eget pris, egen takt, egen prislista och egen referens och kontakt. Enheter utan del ligger på avrop. Ingenting ändras för befintliga avtal.' },
      { kind: 'andring', text: 'Ärenden får avtalets del från enheten, oavsett hur ärendet skapas.' },
      { kind: 'andring', text: 'Skapa ärende visar delen och vad som ingår i avtalet under avtalsvalet när enheten ligger i en del, och referens och kontakt ärvs från delen före huvudkontoret.' },
    ],
  },
  {
    version: '3.143.0',
    date: '2026-12-04',
    title: 'Nya tilläggsstationer: tydlig notis och faktura direkt',
    items: [
      { kind: 'nyhet', text: 'Notisen säger vad som hänt: till exempel "6 tilläggsstationer att besluta · Falu kommun" med enhet, typer, vem som satte ut dem, ärendet och vad de kostar per år.' },
      { kind: 'nyhet', text: 'Besluta tillägg visar Så faktureras det: från utsättningsdagen till dagen före nästa avtalsår, därefter beloppet per år enligt avtalet.' },
      { kind: 'nyhet', text: 'Godkänn och skapa faktura skapar fakturan från utsättningsdagen direkt, i stället för vid nattens planering. Är etableringsärendet fortfarande öppet läggs beloppet på ärendet som förut.' },
    ],
  },
  {
    version: '3.142.1',
    date: '2026-12-04',
    title: 'Ärenden och tillägg hittar rätt avtal',
    items: [
      { kind: 'buggfix', text: 'Tilläggsstationer som väntar på beslut syns i Kräver åtgärd, notisklockan och arbetslistan även när de redan fått avtalet från ärendet.' },
      { kind: 'buggfix', text: 'Nya ärenden får enhetens avtal automatiskt när enheten bara har ett avtal. Gäller alla vägar: Skapa ärende, scheman, nattjobbet, rondering och egenkontroll.' },
      { kind: 'buggfix', text: 'När ett ärende saknar avtal gissar teknikerns utsättning inte längre på kundens första avtal. Har enheten bara ett avtal används det, annars beslutas tillägget i avtalskartan.' },
      { kind: 'buggfix', text: 'Glappfakturan för tillägg per år och per månad från samma dag blir en faktura. Raden per månad har sin egen period, så att månadsfaktureringen fortsätter som den ska.' },
    ],
  },
  {
    version: '3.142.0',
    date: '2026-12-04',
    title: 'Månadens kontroller',
    items: [
      { kind: 'nyhet', text: 'Ny sida Månadens kontroller i menyn, direkt under Rondering & Schema. Den visar per tekniker hur många stationskontroller som är utförda, kvar och försenade i månaden, dag för dag. Bläddra bakåt för att se utfallet för en avslutad månad.' },
      { kind: 'nyhet', text: 'Tryck på en tekniker för att se kunderna. Öppna öppnar ärendet, där du flyttar tiden eller byter tekniker. Schemaikonen öppnar kundens schema. Att reda ut samlar kontroller utan tekniker, utan ärende eller som inte följer sitt ärende, och kunder som saknar schema.' },
      { kind: 'buggfix', text: 'En stationskontroll som bokas från Skapa ärende får nu samma sluttid som ärendet.' },
    ],
  },
  {
    version: '3.141.2',
    date: '2026-12-04',
    title: 'Slagfälla och rätt pris på tilläggsstationer',
    items: [
      { kind: 'nyhet', text: 'Ny stationstyp Slagfälla med egen ikon i kartor, listor, kundportalen och rapporterna. Fox, Gorilla, Snap-E och Silvalure finns som produkter.' },
      { kind: 'andring', text: 'Mekanisk fälla, betesstation, plåtstation och slagfälla har egna tjänster för tillägg utöver avtal (44, 48, 49 och 260), med samma artikelnummer i Fortnox. Priserna sätts per prislista.' },
      { kind: 'buggfix', text: 'Placera station visar priset för den stationstyp som är vald. Tidigare kunde priset för föregående typ, eller den automatiska prislistan, visas.' },
      { kind: 'buggfix', text: 'En enhet utan egen prislista får huvudkontorets priser för tilläggsstationer, även per kontroll.' },
    ],
  },
  {
    version: '3.141.1',
    date: '2026-12-03',
    title: 'Adressen går att rätta när rapporten skickas',
    items: [
      { kind: 'buggfix', text: 'Nya teknikervyn: i frågan Skicka till kund? gick adressen inte att ändra. Nu är den ett fält, så en felstavad adress rättas direkt innan du trycker Skicka. Ändringen gäller bara det utskicket, ärendets kunduppgifter ändras inte.' },
    ],
  },
  {
    version: '3.141.0',
    date: '2026-12-03',
    title: 'Formulären på begone.se i Försäljning och marknad',
    items: [
      { kind: 'nyhet', text: 'Under Förfrågningar i Försäljning och marknad ser du nu per landningssida hur många som såg formuläret, började fylla i, nådde varje steg och skickade, för mobil och dator var för sig. Välj en sida för att se var besökarna ger upp, vilka fält som ger felmeddelanden och var på sidan de ringer.' },
    ],
  },
  {
    version: '3.140.0',
    date: '2026-12-03',
    title: 'Formulären på begone.se räknas steg för steg',
    items: [
      { kind: 'nyhet', text: 'Formulären på begone.se räknas nu steg för steg: hur många som börjar fylla i, hur långt de kommer och var de ger upp. Räkningen är anonym, utan cookies och utan uppgifter om besökaren, och visas ännu inte i portalen.' },
      { kind: 'nyhet', text: 'En förfrågan sparar var på sidan formuläret stod, högst upp eller längst ned.' },
    ],
  },
  {
    version: '3.139.1',
    date: '2026-12-03',
    title: 'Försäljning och marknad för admin och koordinator',
    items: [
      { kind: 'andring', text: 'Försäljning och marknad finns i menyn för admin och koordinator.' },
      { kind: 'buggfix', text: 'En flik i Försäljning och marknad som inte går att öppna efter en ny version laddar nu om sidan själv. Förut visades ett felmeddelande.' },
    ],
  },
  {
    version: '3.139.0',
    date: '2026-12-03',
    title: 'Ny sida: Försäljning och marknad',
    items: [
      { kind: 'nyhet', text: 'Försäljning och marknad ligger i menyn Försäljning, under Leads (Webb). Perioden och jämförelsen väljs en gång och gäller alla flikar. Översikt, Annonser, Åtgärder och alla belopp kräver behörigheten Marknadsansvarig.' },
      { kind: 'andring', text: 'Statistik i Leads (Webb) och sidan Marknad har flyttat hit, till flikarna Förfrågningar och Annonser. Gamla länkar leder rätt.' },
      { kind: 'nyhet', text: 'Fliken Översikt visar intäkterna mot annonskostnaden per månad, kronor per annonskrona och hur mycket som faktureras från portalen mot för hand i Fortnox.' },
      { kind: 'nyhet', text: 'Fliken Offerter och avtal visar alla offerter och avtalsförslag, per ansvarig och stämt av mot Dokumentsignering.' },
      { kind: 'nyhet', text: 'Fliken Åtgärder samlar förslagen mot Google Ads med beslut och uppföljning. En dyr sökterm kan föreslås som uteslutande sökord direkt i Annonser.' },
      { kind: 'nyhet', text: 'Ladda ned rapport (PDF) ger en sammanställning av perioden att visa på våra genomgångar.' },
      { kind: 'buggfix', text: 'En förlorad förfrågan blir bokad igen när kunden signerar eller bokas om. Arkiverade förfrågningar och dubbletter räknas inte.' },
      { kind: 'buggfix', text: 'Värdet på genomförda uppdrag räknar nu alla fakturor som hör till förfrågan, inte bara det första ärendet.' },
    ],
  },
  {
    version: '3.138.1',
    date: '2026-12-02',
    title: 'Rätt värde på äldre ROT-offerter i statistiken för Leads (Webb)',
    items: [
      { kind: 'buggfix', text: 'ROT- och RUT-offerter från före den 10 november, och de som gjorts direkt i Oneflow, visas med fakturans belopp när jobbet är fakturerat. En signerad offert stod tidigare med 0 kr.' },
      { kind: 'buggfix', text: 'Offerter till avtalskunder känns igen på person- eller organisationsnummer, inte bara på om kunden valdes i guiden.' },
    ],
  },
  {
    version: '3.138.0',
    date: '2026-12-02',
    title: 'Offerter och avtal i statistiken för Leads (Webb)',
    items: [
      { kind: 'nyhet', text: 'Fliken Statistik i Leads (Webb) visar offerter och avtal till webbkunder: hur många som skickats, signerats, väntar svar och förfallit, och vad de är värda. Kryssa i vad som ska räknas med högst upp, och välj om avtal räknas med första året eller hela avtalstiden.' },
      { kind: 'nyhet', text: 'Nya rutor visar hur det fakturerade fördelar sig på engångsärenden och avtal, och hur det gått per ansvarig, för webbförfrågningarna eller för alla offerter och avtal.' },
      { kind: 'nyhet', text: 'Tabellen "Från förfrågan till affär" får kolumner för signerat, väntande och förfallet värde och en summa enligt urvalet, på alla flikar och i CSV-exporten. Kryssa ur "Visa offerter och avtal" för att se fliken som förut.' },
    ],
  },
  {
    version: '3.137.0',
    date: '2026-12-02',
    title: 'Ansvarig från BeGone väljs ur en lista',
    items: [
      { kind: 'andring', text: 'I "Skapa avtal" och offertguiden väljer kontoret "Ansvarig från BeGone" ur en lista med all personal i stället för att skriva namnet. E-posten fylls i av sig själv och följer valet.' },
      { kind: 'andring', text: 'Tekniker och säljare står alltid som ansvarig själva för dokument de skapar. Namnet visas låst i steget "BeGone".' },
      { kind: 'buggfix', text: 'Ansvarigs namn skrivs nu likadant överallt, som "Förnamn Efternamn" ur personalregistret, även när ett dokument kommer tillbaka från Oneflow. Statistik per ansvarig räknar då samma person som en.' },
    ],
  },
  {
    version: '3.136.0',
    date: '2026-12-02',
    title: 'Webbförfrågningar räknar hela kundens intäkt',
    items: [
      { kind: 'nyhet', text: 'Förfrågans fönster i Leads (Webb) har en ny del, "Ärenden och intäkter", som visar alla ärenden, offerter och avtal som räknas till förfrågan, deras fakturor och vad som fakturerats exklusive moms. En felaktig koppling tas bort med papperskorgen, och ett ärende som saknas läggs till med ärendenumret under "Lägg till ärende".' },
      { kind: 'andring', text: 'Statistiken i Leads (Webb) räknar nu alla kundens ärenden och avtal inom 90 dagar från förfrågan, med återbesök och ärenden bokade från en offert, inte bara det första ärendet. En förfrågan är vunnen när något av dem fakturerats, och värdet är summan av fakturorna exklusive moms.' },
      { kind: 'andring', text: 'Förlorade förfrågningar prövas om varje natt. Faktureras kunden senare inom regeln blir förfrågan vunnen.' },
    ],
  },
  {
    version: '3.135.1',
    date: '2026-12-02',
    title: 'Krediterade fakturor visas som makulerade',
    items: [
      { kind: 'buggfix', text: 'En faktura som krediteras i sin helhet i Fortnox visas nu som makulerad i portalen i stället för betald. En faktura som bara krediterats delvis visas som förut.' },
    ],
  },
  {
    version: '3.135.0',
    date: '2026-12-02',
    title: 'Indexering kräver administratör, nya avtal följer AKI',
    items: [
      { kind: 'andring', text: '"+ lägg till steg", "+ indexjustering" och "indexera alla" i avtalskartan kan nu bara göras av en administratör, och ändringen bekräftas innan den sparas. Övriga ser raden "Bara administratörer kan indexera och lägga steg i premietrappan."' },
      { kind: 'andring', text: 'Nya avtal får "Följer AKI" som förval under Prisjustering. Befintliga avtal ändras inte och står kvar som "Ej bestämt" tills någon väljer.' },
      { kind: 'andring', text: 'Avtalskartan räknar inte längre om utkast när den öppnas. Ett orört utkast som inte stämmer med avtalet visas som "räknas om automatiskt i natt", och ett godkänt utkast går inte tillbaka till "kräver godkännande" bara för att någon tittar på kundkortet.' },
    ],
  },
  {
    version: '3.134.0',
    date: '2026-12-02',
    title: 'Fakturorna följer avtalet av sig själva',
    items: [
      { kind: 'andring', text: 'Avtalskartan visar nu "Fakturorna följer avtalet" eller "N utkast väntar på ditt val" i stället för knappen "Planera fakturor". Utkasten räknas om direkt när premien, ett steg i trappan, prisjusteringen eller ett tillägg ändras, och nattjobbet rättar det som inte stämmer. Länken "kontrollera" öppnar samma ruta som förut och behövs när något kräver ett val: koppling mot en Fortnox-faktura, en passerad period utan faktura eller utkast som ska tas bort efter ändrad frekvens, avtalsdag eller samlad faktura.' },
      { kind: 'nyhet', text: 'Utkast som någon har ändrat för hand räknas inte om automatiskt. De märks "Ändrat för hand" i avtalskartan, i faktureringslistan och i fakturan. Ett godkänt utkast som får nytt belopp går tillbaka till "kräver godkännande".' },
      { kind: 'nyhet', text: 'Tilläggsstationer som faktureras vid sidan av premien följer nu avtalets index. När indexsteget läggs in räknas tilläggsraderna upp med samma procent, och tilläggsfakturan får samma textrad som premiefakturan. Dagar före avtalsdagen faktureras på det gamla priset.' },
      { kind: 'nyhet', text: 'Utkast som väntar på ett indexvärde från SCB märks "Väntar på index". Portalen frågar innan en sådan faktura skickas till Fortnox, och när listan skickar flera fakturor hoppas den över och redovisas för sig.' },
      { kind: 'andring', text: 'Årspremien på ett avtal som redan har en premietrappa ändras bara av en administratör, med "Korrigera pris". Kundkonton och tekniker kan inte längre läsa eller ändra premietrappan direkt i databasen.' },
      { kind: 'buggfix', text: 'Nattjobbet kunde byta tilläggsrader på en faktura som redan låg som utkast i Fortnox, så att portalen och Fortnox inte längre stämde. Fakturor med Fortnox-nummer rörs inte längre.' },
    ],
  },
  {
    version: '3.133.0',
    date: '2026-12-01',
    title: 'Prisjustering och index för avtal',
    items: [
      { kind: 'nyhet', text: 'Varje avtal kan nu få en inställning för prisjustering i avtalskartan, under Inställningar och Fakturering: "Justeras inte", "Manuellt" eller "Följer AKI". Avtal som följer AKI räknas upp en gång per år på avtalsdagen, när fakturan för det nya avtalsåret skapas. Det går att sätta lägsta och högsta procent per år. Alla befintliga avtal står som "Ej bestämt" tills någon väljer.' },
      { kind: 'nyhet', text: 'Portalen hämtar Arbetskostnadsindex (AKI) från SCB varje dag, för arbetare och tjänstemän inom fastighetsservice och andra stödtjänster. Den nya sidan "Följ index" under Ekonomi & Fakturering visar indexet, vad indexeringen ger i kronor per år och vilka avtal som justeras de närmaste 90 dagarna.' },
      { kind: 'nyhet', text: 'Prisjusteringen står alltid på fakturan, som en textrad under premien. Fakturan visar också en ruta "Prisjustering" med förra årets pris, index och nytt pris. I faktureringslistan syns varje avtals läge och procenten under beloppet.' },
      { kind: 'nyhet', text: '"Korrigera pris" i avtalskartan: en administratör sätter rätt årspremie från ett datum och bekräftar ändringen. Utkast som inte har gått till Fortnox räknas om, och nästa indexering räknas på det nya priset. Årspremien ändras inte längre direkt i fältet för avtal som har en premietrappa.' },
      { kind: 'nyhet', text: 'Priset kan ändras direkt på en faktura som inte har gått till Fortnox. På en avtalsfaktura ändrar en administratör premien med motivering och bekräftelse, och årspremien i avtalskartan följer med. På ett engångsärende går ändringen igenom till ärendets prisrader, fakturan, provisionsunderlaget och ekonomiöversikten.' },
      { kind: 'nyhet', text: 'Mejl till kunden före prisjusteringen finns som val per avtal och är av som förval. Slås det på går mejlet 60 dagar före avtalsdagen.' },
      { kind: 'andring', text: '"+ indexjustering" och "indexera alla" varnar när procenten hamnar utanför avtalets gränser.' },
    ],
  },
  {
    version: '3.132.28',
    date: '2026-11-25',
    title: 'Öppnad av kund och mejl som inte kom fram',
    items: [
      { kind: 'buggfix', text: 'Dokumentsignering får nu veta när kunden har öppnat ett dokument, när mejlet inte kom fram och när kunden har skrivit en kommentar. Oneflow skickade aldrig de händelserna till portalen. Gäller dokument som skickas från och med nu.' },
    ],
  },
  {
    version: '3.132.27',
    date: '2026-11-25',
    title: 'Kundens frågor syns direkt i Dokumentsignering',
    items: [
      { kind: 'buggfix', text: 'Dokumentsignering hämtar kundernas kommentarer från Oneflow när sidan laddas och när du trycker Uppdatera. En kundfråga hamnar under Kunden har skrivit utan att någon först måste öppna dokumentet.' },
    ],
  },
  {
    version: '3.132.26',
    date: '2026-11-25',
    title: 'Teknikern svarar kunden i Oneflow',
    items: [
      { kind: 'andring', text: 'Tekniker kan svara kunden i Oneflow från Dokumentsignering, på sina egna offerter och avtal. Välj Till kunden i Oneflow under Konversation. Intern anteckning finns kvar.' },
    ],
  },
  {
    version: '3.132.25',
    date: '2026-11-25',
    title: 'Äldre kontroller visar bara stationer som fanns då',
    items: [
      { kind: 'buggfix', text: 'En äldre kontroll i Genomförda kontroller listar inte längre stationer som placerades efter kontrollen. Tidigare stod de som Ej kontrollerad.' },
      { kind: 'buggfix', text: 'Kontrollrapporten visar klockslagen i svensk tid. Tidigare låg de en eller två timmar fel.' },
    ],
  },
  {
    version: '3.132.24',
    date: '2026-11-25',
    title: 'Samma statusord överallt och upphämtade stationer',
    items: [
      { kind: 'andring', text: 'Stationskontrollens status heter samma sak i alla vyer och rapporter, för kunden, teknikern och kontoret: Ingen aktivitet, Låg aktivitet, Måttlig aktivitet och Hög aktivitet. Orden ändras under Inspektionsstatus.' },
      { kind: 'andring', text: 'En station du markerar med snabb-OK visas som Ingen aktivitet, aldrig som OK. Bekräftelsen för snabb-OK säger nu vad kunden ser.' },
      { kind: 'buggfix', text: 'Kontrollrapportens summering räknar alla kontrollerade stationer, även de som gjorts med snabb-OK, så att siffrorna går ihop med Totalt.' },
      { kind: 'buggfix', text: 'Upphämtade stationer får inget nummer och visas som Upphämtad med datum i Genomförda kontroller, Fällor & stationer och stationskortet. De räknas inte som okontrollerade och inte i antalet stationer.' },
      { kind: 'andring', text: 'Plåtstationer har nu Förbrukning (g) med samma gränser som betesstationer.' },
    ],
  },
  {
    version: '3.132.23',
    date: '2026-11-25',
    title: 'Stationskorten visar rätt typ och ikon',
    items: [
      { kind: 'buggfix', text: 'Stationskortet i kundportalen visar stationstypens egen ikon, till exempel avloppsfälla, i stället för en låda.' },
      { kind: 'buggfix', text: 'Kortet som öppnas från kartan i ett ärende visar stationstypens namn och färg. Tidigare kunde nyare typer visas med en intern kod i grått.' },
      { kind: 'buggfix', text: 'Mätvärdet i stationskortet skriver enheten en gång, till exempel Antal avdödade (st): 2.' },
      { kind: 'buggfix', text: 'Kundkortet och ärendepanelen på kontoret visar stationstypens riktiga namn i summeringen per typ.' },
    ],
  },
  {
    version: '3.132.22',
    date: '2026-11-24',
    title: 'Avloppsfällor som egna stationstyper',
    items: [
      { kind: 'nyhet', text: 'Två nya stationstyper finns att välja när du placerar en station: Avloppsfälla Trap-X och Avloppsfälla RAT-EXX. För RAT-EXX väljer du dimension som produkt (110, 160, 200, 250 eller 315).' },
      { kind: 'nyhet', text: 'En avloppsfälla som tidigare lagts upp som Mekanisk fälla byter du till rätt typ med Byt typ i stationsarket.' },
      { kind: 'buggfix', text: 'Kunden ser stationstypens namn på utplacerade stationer i sitt ärende, också för nyare typer som tidigare visades med en intern kod.' },
    ],
  },
  {
    version: '3.132.21',
    date: '2026-11-24',
    title: 'Tydligare text om Boka återbesök',
    items: [
      { kind: 'andring', text: 'Boka återbesök beskrivs nu som det det är: du bokar nästa besök när du har varit på plats, och dagens besök sparas. Ett besök som inte blivit av flyttar du genom att ändra tiden i ärendet.' },
    ],
  },
  {
    version: '3.132.20',
    date: '2026-11-23',
    title: 'Fakturanummer går alltid uppåt',
    items: [
      { kind: 'buggfix', text: 'En ny faktura får alltid nästa nummer i ordningen och ett nummer används aldrig två gånger. Tidigare kunde en ny faktura få ett lägre nummer som blivit ledigt när en faktura tagits bort.' },
    ],
  },
  {
    version: '3.132.19',
    date: '2026-11-23',
    title: 'Delfakturan visar samma pris som ärendet',
    items: [
      { kind: 'buggfix', text: 'När du bokar återbesök och skapar en delfaktura för en privatperson visas beloppen nu inklusive moms, samma som under Pris och fakturering. Företag visas som förut utan moms.' },
    ],
  },
  {
    version: '3.132.18',
    date: '2026-11-23',
    title: 'Besked syns ovanpå ärendet',
    items: [
      { kind: 'buggfix', text: 'Bekräftelser och felmeddelanden syns nu när ett ärende eller en annan ruta är öppen. Tidigare hamnade de bakom, och i telefonen syntes de inte alls.' },
    ],
  },
  {
    version: '3.132.17',
    date: '2026-11-23',
    title: 'Ta bort ärende säger vad som händer',
    items: [
      { kind: 'andring', text: 'Rutan Ta bort ärende säger nu vad som händer: provision som väntar på faktura stryks, ett kontrollbesök som inte är gjort ställs in, och rapporter, bilder och historik ligger kvar.' },
    ],
  },
  {
    version: '3.132.16',
    date: '2026-11-23',
    title: 'Borttagna ärenden lämnar ingen provision eller kontroll kvar',
    items: [
      { kind: 'buggfix', text: 'När ett ärende tas bort försvinner provisionen som väntade på faktura. Provision på fakturerade ärenden påverkas inte, de ärendena går inte att ta bort.' },
      { kind: 'buggfix', text: 'När ett kontrollärende tas bort ställs dess kontrollbesök in och syns inte längre som bokat eller försenat hos kunden eller i Stationer. Kundens schema och övriga besök ligger kvar.' },
    ],
  },
  {
    version: '3.132.15',
    date: '2026-11-23',
    title: 'Kontroller och etableringar avslutas bara den riktiga vägen',
    items: [
      { kind: 'andring', text: 'Admin och koordinator kan inte heller avsluta en kontroll eller etablering genom att välja Avslutat. Den avslutas med Klarmarkera kontrollen eller Färdig med etablering, och ska ärendet inte göras tar du bort det i stället.' },
    ],
  },
  {
    version: '3.132.14',
    date: '2026-11-23',
    title: 'Avslut av kontroller och borttagning av fakturerade ärenden',
    items: [
      { kind: 'buggfix', text: 'Som tekniker avslutar du en kontroll med Klarmarkera kontrollen och en etablering med Färdig med etablering. Statusen Avslutat går inte att välja för dem längre, så stationerna blir kontrollerade och rapporten skriven.' },
      { kind: 'buggfix', text: 'Ett ärende vars faktura redan är skickad till Fortnox går inte att ta bort. Rutan Ta bort ärende säger det direkt, innan du väljer anledning.' },
    ],
  },
  {
    version: '3.132.13',
    date: '2026-11-23',
    title: 'Rätt kontrolldatum och säkrare schemaändringar',
    items: [
      { kind: 'buggfix', text: 'Senaste kontroll på Stationer visar nu den senast avslutade kontrollen hos kunden. Tidigare visades dagen då en station senast placerades.' },
      { kind: 'buggfix', text: 'Nästa kontroll visar datumet även när din nästa kontroll ligger mer än ett år fram. Finns ett schema utan utlagda kontroller står det inga kontroller utlagda än.' },
      { kind: 'andring', text: 'Guiden Nytt schema säger att alla datum är med och visar vilka datum du tagit bort, med en knapp för att ta tillbaka alla. Kunde ett kontrolltillfälle inte skapas visas vilka datum det gäller.' },
      { kind: 'buggfix', text: 'Ändra schema lägger ut kontroller för hela avtalsperioden och behåller schemats rytm. Tidigare blev schemat bara 14 månader och perioderna räknades från dagens datum.' },
    ],
  },
  {
    version: '3.132.12',
    date: '2026-11-20',
    title: 'Offerter till privatpersoner visar priset inkl. moms',
    items: [
      { kind: 'buggfix', text: 'En offert på mallen Inkl moms (Privatperson) visar nu priserna inkl. moms i Oneflow. Tidigare stod priset exkl. moms under rubriken inkl. moms, så priset blev 20 % för lågt. Priset behöver inte längre rättas för hand i Oneflow.' },
      { kind: 'andring', text: 'Sidokortet i guiden visar både summan exkl. moms och det kunden ser inkl. moms.' },
    ],
  },
  {
    version: '3.132.11',
    date: '2026-11-18',
    title: 'Tydligt vems schemat är',
    items: [
      { kind: 'andring', text: 'Ett kontrollschema som ligger på en kollega går inte längre att ändra. Rutan säger vems schemat är och att en koordinator byter tekniker.' },
      { kind: 'andring', text: 'När kunden redan har ett schema visar guiden Nytt schema vem det ligger på och att en koordinator byter tekniker.' },
      { kind: 'buggfix', text: 'När ett schema ändras tas de gamla kommande besöken bort helt, även de som låg på en kollega. Tidigare kunde ett bokat ärende bli kvar utan kontroll.' },
    ],
  },
  {
    version: '3.132.10',
    date: '2026-11-18',
    title: 'Kontrollrapporten går att mejla igen',
    items: [
      { kind: 'buggfix', text: 'Kontrollrapportens satellitkarta, planritningar och foton komprimeras innan PDF:en skapas. Rapporter som blev över 8 MB och stoppades vid utskick blir nu en bråkdel så stora.' },
    ],
  },
  {
    version: '3.132.9',
    date: '2026-11-16',
    title: 'Frånvaro i schemat går att öppna',
    items: [
      { kind: 'buggfix', text: 'De randiga rutorna i dagens schema, till exempel Admin, Möte och Kundbesök, går att trycka på. De fälls ut med tid, typ och anteckning, och ett kundbesök med adress får knappen Navigera.' },
    ],
  },
  {
    version: '3.132.8',
    date: '2026-11-16',
    title: 'Schema åt en kollega',
    items: [
      { kind: 'buggfix', text: 'En tekniker som lägger upp eller ändrar ett kontrollschema där en kollega är ansvarig tekniker får nu besöken skapade. Tidigare stoppades varje besök och schemat stod med 0 kvar.' },
    ],
  },
  {
    version: '3.132.7',
    date: '2026-11-13',
    title: 'Fakturan visar bara tjänsten',
    items: [
      { kind: 'andring', text: 'Artiklar med kundpris, till exempel silverfiskfällor på ett LOU-avtal, skrivs inte längre ut på fakturaraden. Fakturan visar bara tjänsten. Artiklarna mappas fortfarande i prisguiden och syns i marginalen.' },
    ],
  },
  {
    version: '3.132.6',
    date: '2026-11-13',
    title: 'Stationer på avropsavtal blir tillägg',
    items: [
      { kind: 'buggfix', text: 'Stationer som sattes ut på en etablering för ett avropsavtal räknades som en del av avtalet och fakturerades aldrig, om ingen kryssade i Tillägg utöver avtal. Nu är Tillägg utöver avtal med Per år förvalt när avropsavtalet är kundens enda avtal, med texten Avropsavtalet omfattar inga stationer, alla stationer är tillägg.' },
      { kind: 'buggfix', text: 'Texten om att stationerna ingår i premien vid etablering av ett vanligt avtal syns nu även för tekniker, och Tillägg utöver avtal förväljs inte där.' },
    ],
  },
  {
    version: '3.132.5',
    date: '2026-11-13',
    title: 'Radens summa på tjänster',
    items: [
      { kind: 'andring', text: 'En tjänst med antal över ett visar radens summa under priset, till exempel 2 st, totalt 1 064 kr.' },
    ],
  },
  {
    version: '3.132.4',
    date: '2026-11-13',
    title: 'Medel anges i ml och g',
    items: [
      { kind: 'buggfix', text: 'Medel som K-Othrine och betesblock lades in som 1 liter eller 1 kilo om du inte ändrade mängden, så materialkostnaden blev flera tusen kronor för fel. Nu anger du mängden i ml eller g och raden startar på 1. Skriv in det du faktiskt använde.' },
      { kind: 'andring', text: 'Artikellistan visar medlets pris per ml eller g och vad förpackningen kostar, till exempel 3,63 kr/ml · 871 kr/fp.' },
    ],
  },
  {
    version: '3.132.3',
    date: '2026-11-13',
    title: 'Pris på tjänster utan fast pris går att ändra',
    items: [
      { kind: 'buggfix', text: 'Prisguiden räknade doseringsprodukter som K-Othrine med flaskans pris per ml, så en sanering kunde bli över en miljon kronor. Nu räknas priset per ml, samma som i interna kostnader.' },
      { kind: 'andring', text: 'En tjänst utan fast pris i kundens prislista låses inte längre när en artikel med kundpris kopplas till den. Du kan sätta priset själv. Tjänster med fast pris är låsta som förut.' },
    ],
  },
  {
    version: '3.132.2',
    date: '2026-11-13',
    title: 'Guiderna om rapporten efter avslut',
    items: [
      { kind: 'nyhet', text: 'Handboken: ny guide för tekniker, Skicka en rapport i efterhand. Den visar hur du hittar ett avslutat ärende under Rapporter och skickar eller laddar ned rapporten, med övning i telefonen och på datorn.' },
      { kind: 'andring', text: 'Handboken: guiderna Stäng ärendet eller bara besöket, Skicka kontrollrapporten till kunden, Gör en stationskontroll, Gör ett besök steg för steg och Hitta rätt i nya arbetsvyn visar nu rutan Rapporten är klar i steget Klart och menyvalet Rapporter.' },
    ],
  },
  {
    version: '3.132.1',
    date: '2026-11-12',
    title: 'Frågan Skicka till kund syns i ärendet',
    items: [
      { kind: 'buggfix', text: 'Nya teknikervyn: frågan Skicka till kund? i steget Klart hamnade bakom ärendet och syntes inte. Nu visas den överst. Periodvalet på sidan Rapporter får också plats på en rad i telefonen.' },
    ],
  },
  {
    version: '3.132.0',
    date: '2026-11-12',
    title: 'Rapporten direkt efter avslut och sidan Mina rapporter',
    items: [
      { kind: 'nyhet', text: 'Nya teknikervyn: när du stängt ett ärende visar steget Klart rutan Rapporten är klar. Där skickar du rapporten till kunden, laddar ned den, skickar den till dig själv eller väljer Skicka inte nu. Inget skickas av sig självt.' },
      { kind: 'nyhet', text: 'Nya teknikervyn: ny sida Rapporter under Min dag (i Mer på telefonen). Den listar dina avslutade ärenden de senaste 30 dagarna, 90 dagarna eller 12 månaderna, med sök, typ och kundens e-post, så att du kan skicka eller ladda ned rapporten i efterhand.' },
      { kind: 'andring', text: 'Nya teknikervyn: Skicka till kund frågar alltid först och visar adressen rapporten går till. Skicka till mig går till din egen e-post, inte till ansvarig tekniker.' },
    ],
  },
  {
    version: '3.131.3',
    date: '2026-11-12',
    title: 'Alla stationsnummer syns på rapportkartan',
    items: [
      { kind: 'buggfix', text: 'Satellitkartan i kontrollrapporten och stationskartan visar nu numret för varje station. Förut kunde nummer längst ner i bilden skäras av, en grannstation kunde dölja ett nummer och två stationer på nästan samma plats visades som en.' },
      { kind: 'buggfix', text: 'Stationer som står nästan på samma plats ritas nu en bit isär på kartbilden så att båda numren går att läsa. Stationernas sparade position ändras inte.' },
    ],
  },
  {
    version: '3.131.2',
    date: '2026-11-12',
    title: 'Fastighetsbeteckning utan kolon godtas',
    items: [
      { kind: 'buggfix', text: 'ROT-offerten och fakturan godtar nu fastighetsbeteckningar med bara nummer, som STOCKHOLM FÄLTSKÄREN 8. Förut krävdes kolon, till exempel 1:23, och en giltig beteckning stoppades.' },
    ],
  },
  {
    version: '3.131.1',
    date: '2026-11-12',
    title: 'Etablering av nytt avtal faktureras via avtalet',
    items: [
      { kind: 'buggfix', text: 'Stationer som sätts ut i en etablering hamnar nu på avtalet som etableringen är bokad för. Förut fick de kundens första avtal när kunden hade flera, och tillägg räknades då mot fel avtal och fel årsdag.' },
      { kind: 'andring', text: 'I en etablering av ett bokat avtal är "Tillägg utöver avtal" aldrig förvalt och följer inte med från föregående station. Rutan påminner om att avtalets stationer ingår i premien.' },
      { kind: 'buggfix', text: 'Etableringskostnaden i en etablering av ett bokat avtal blir 0 kr och märks Ingår i avtalet. Priset går inte att ändra, årspremien faktureras på avtalsfakturan.' },
    ],
  },
  {
    version: '3.131.0',
    date: '2026-11-12',
    title: 'ROT- och RUT-offerten fungerar som vanligt',
    items: [
      { kind: 'andring', text: 'I en ROT- eller RUT-offert har varje rad nu pris, antal och papperskorg som i en vanlig offert. Prisguiden föreslår priset men du kan skriva ett eget. Material och utrustning, Servicebil och Övriga kostnader går att ta bort och kommer inte tillbaka. Arbetskostnad går inte att ta bort.' },
      { kind: 'andring', text: 'Du mappar alla interna kostnader själv i prisguiden, ingenting flyttas automatiskt. Mallen ger avdraget på arbetstiden som ligger på Arbetskostnad, du väljer aldrig ROT eller RUT på raden. Arbetstid får bara ligga på Arbetskostnad och inget annat får ligga där.' },
      { kind: 'nyhet', text: 'Tjänster du lägger till i en ROT- eller RUT-offert, till exempel Tippavgift, blir egna rader med pris och utan avdrag, i offerten, i Oneflow och på fakturan.' },
      { kind: 'buggfix', text: 'Sifferfälten under Tjänster och i prisguiden går att tömma och skriva i fritt. Värdet sparas när du lämnar fältet eller trycker Enter, och komma fungerar som decimaltecken.' },
    ],
  },
  {
    version: '3.130.1',
    date: '2026-11-11',
    title: 'Ärendetyp och stationer i Om ärendet',
    items: [
      { kind: 'andring', text: 'Om ärendet i Idag visar nu ärendetypen överst. För avtalsbesök står också hur många stationer kunden har och hur de fördelar sig utomhus och inomhus, till exempel "Att kontrollera: 4 stationer (3 utomhus, 1 inomhus)" vid kontroll- och rutinbesök.' },
    ],
  },
  {
    version: '3.130.0',
    date: '2026-11-11',
    title: 'Kundens tidigare besök syns för teknikern',
    items: [
      { kind: 'nyhet', text: 'Om ärendet i Idag visar nu också förra besöket hos avtalskunden, med datum, typ, tekniker och rapport, även när en kollega gjorde det. Det står i en egen ruta märkt Annat ärende, skild från det som hör till ärendet du ska till.' },
      { kind: 'nyhet', text: 'Besökshistoriken i avtalsärenden har fått en sektion Tidigare ärenden hos kunden under historiken för ärendet. Där ser teknikern kundens alla avslutade ärenden och rapporter, oavsett vem som gjorde dem. Varje rad är märkt Annat ärende.' },
    ],
  },
  {
    version: '3.129.0',
    date: '2026-11-11',
    title: 'Om ärendet i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'I Idag har Nästa uppdrag och varje besök i Dagens rutt en rad Om ärendet. Ett tryck visar koordinatorns beskrivning och senaste rapporten i ärendet, så att du kan förbereda dig, packa bilen och hämta på lagret innan du kör. Bara ett besök är utfällt åt gången.' },
    ],
  },
  {
    version: '3.128.5',
    date: '2026-11-11',
    title: 'Möten, admin och kundbesök syns i teknikernas schema',
    items: [
      { kind: 'buggfix', text: 'Tekniker med det gamla schemat ser nu möten, admin, kundbesök och annan frånvaro som koordinatorn lagt in, med typ, rubrik, klockslag och anteckning i dagens lista. Tidigare syntes bara frånvaro som täckte hela dagen. Dagar med frånvaro får en färgad prick i månadskalendern.' },
      { kind: 'buggfix', text: 'Tekniker med en annan roll än tekniker, till exempel säljare, ser nu också sin egen frånvaro i schemat.' },
    ],
  },
  {
    version: '3.128.4',
    date: '2026-11-11',
    title: 'Mindre PDF för specialrapporter med bilder',
    items: [
      { kind: 'buggfix', text: 'Specialrapporter med många bilder blir nu en bråkdel så stora som PDF, några MB i stället för över 30 MB, så att de går att mejla till kunden. Bilderna ser likadana ut i rapporten.' },
    ],
  },
  {
    version: '3.128.3',
    date: '2026-11-11',
    title: 'Rättat månadsvalet i Egenkontroll och datumfältet i Löptid',
    items: [
      { kind: 'buggfix', text: 'Egenkontroll öppnar nu på innevarande månad, eller senaste månaden med ronderingar, i stället för januari 2001. Byter du kund börjar vyn om från rätt månad.' },
      { kind: 'buggfix', text: 'När du ändrar Löptid i avtalets inställningar fälls kalendern inte längre ut av sig själv. Den öppnas först när du klickar i datumfältet.' },
    ],
  },
  {
    version: '3.128.2',
    date: '2026-11-10',
    title: 'Guide för betalningsspärren',
    items: [
      { kind: 'nyhet', text: 'Ny guide i handboken under Pris och fakturering: Häva en betalningsspärr. Den visar vägen från den röda rutan i Skapa ärende till kundkortet, när spärren stoppar och när den bara varnar, och har en övning.' },
    ],
  },
  {
    version: '3.128.1',
    date: '2026-11-10',
    title: 'Betalningsspärren går inte att kringgå',
    items: [
      { kind: 'buggfix', text: 'Undantaget för följeärenden och ärenden som skapas med varning gäller nu bara personal. En spärrad kund kan inte längre boka förbi spärren.' },
      { kind: 'andring', text: 'Alla kunder omfattas av den automatiska spärren, även de som har konkurs angiven som orsak när avtalet sades upp.' },
    ],
  },
  {
    version: '3.128.0',
    date: '2026-11-10',
    title: 'Betalningsspärr för kunder med obetalda fakturor',
    items: [
      { kind: 'nyhet', text: 'Kunder med förfallna fakturor från portalen spärras automatiskt för nya bokningar, som standard när skulden är över 100 kr och mer än 20 dagar efter förfallodagen. Spärren hävs av sig själv när fakturan är betald. Gränserna ändras under Inställningar, Betalningsvillkor.' },
      { kind: 'nyhet', text: 'Skapa ärende visar en röd ruta och går inte att spara för en spärrad kund. Spärren hävs, pausas eller sätts manuellt på kundkortet under Fakturering, alltid med kommentar, och historiken visar vem som gjorde vad. Följeärenden, återbesök och scheman varnar men stoppas inte.' },
      { kind: 'nyhet', text: 'Spärrade kunder ser en ruta i kundportalen om obetalda fakturor med vårt telefonnummer och e-post, och kan inte skicka nya förfrågningar där. Kundansvarig och fakturagodkännare får en notis när en spärr sätts eller hävs automatiskt.' },
      { kind: 'buggfix', text: 'Fakturorna i portalen visar nu kvar att betala och förfallodag direkt från Fortnox. ROT- och RUT-fakturor där kunden betalat sin del står inte längre som förfallna, och makulerade fakturor i Fortnox blir makulerade i portalen.' },
    ],
  },
  {
    version: '3.127.6',
    date: '2026-11-10',
    title: 'ROT- och RUT-offerten: förhandsvisning och guider',
    items: [
      { kind: 'buggfix', text: 'Sidokortet Din offert skrev "att betala efter rot" med små bokstäver. Nu står det som i Oneflow, och granskningen visar mallens pristext ordagrant. Offertinnehållet listar samma rader som offerten även när tjänstekoden bara finns i katalogen.' },
      { kind: 'andring', text: 'Personnummer kan skrivas med 10 eller 12 siffror, det står nu under fältet.' },
      { kind: 'andring', text: 'Guiderna för offerter beskriver ROT- och RUT-offerten som den är: två priskolumner, avdraget i beskrivningen på Arbetskostnad och ingen fastighet för RUT. Guiden Skapa och skicka en offert övar nu en offert utan avdrag, ROT och RUT har en egen guide.' },
      { kind: 'buggfix', text: 'Ligger ROT eller RUT på en rad som inte är arbetstid hänvisar offerten nu till arbetstiden under Interna kostnader, inte till knappen Dela upp för ROT/RUT som inte finns där.' },
    ],
  },
  {
    version: '3.127.5',
    date: '2026-11-10',
    title: 'ROT- och RUT-offerten visar två priskolumner',
    items: [
      { kind: 'andring', text: 'ROT- och RUT-offerten i Oneflow har nu två priskolumner, "Pris inkl. moms" och "Att betala efter ROT" (eller RUT), med en summa för var och en. Rabattraden med avdraget är borta.' },
      { kind: 'andring', text: 'Avdraget står i beskrivningen på raden Arbetskostnad, till exempel "ROT-avdrag 30 %: 3 600 kr". Granskningen och sidokortet i Skapa offert visar samma två kolumner och summor som Oneflow.' },
      { kind: 'andring', text: 'Offertens värde i portalen är fortfarande totalen före avdrag, och portalen varnar om något av de två priserna ändras i Oneflow. Fakturan och Fortnox fungerar som förut.' },
    ],
  },
  {
    version: '3.127.4',
    date: '2026-11-10',
    title: 'RUT behöver ingen fastighetsbeteckning',
    items: [
      { kind: 'andring', text: 'Fastighetsbeteckning behövs bara för ROT. Med RUT-mallen finns inga fält för fastighet eller bostadsrätt, och listan Kvar innan du kan gå vidare frågar inte efter dem.' },
      { kind: 'andring', text: 'Ett ärende eller en faktura med RUT stoppas inte längre för att fastigheten saknas. ROT fungerar som förut: fastighetsbeteckning, eller föreningens org.nr och lägenhetsnummer vid bostadsrätt, krävs.' },
      { kind: 'andring', text: 'RUT-fakturan skickas till Fortnox med avdraget men utan fastighet, och raden Fastighetsbeteckning står bara på ROT-fakturor.' },
    ],
  },
  {
    version: '3.127.3',
    date: '2026-11-10',
    title: 'ROT- och RUT-avdraget syns som egen rad i offerten',
    items: [
      { kind: 'andring', text: 'I ROT- och RUT-offerter står avdraget nu som en egen rad sist i prislistan, till exempel "ROT-avdrag 30 %" med minusbelopp. Summan kunden ser i Oneflow är det kunden betalar efter avdraget.' },
      { kind: 'andring', text: 'Varje rad i offerten har en kort beskrivning av vad kostnaden avser, och priskolumnen heter "Att betala (inkl moms)". Granskningen i Skapa offert visar samma rader och samma summa som Oneflow.' },
      { kind: 'andring', text: 'Offertens värde i portalen är fortfarande totalen före avdrag. Avdragsraden blir aldrig en rad på ärendet eller fakturan, och Fortnox räknar skattereduktionen som förut.' },
    ],
  },
  {
    version: '3.127.2',
    date: '2026-11-10',
    title: 'Personnummer med tio siffror fungerar för ROT och RUT',
    items: [
      { kind: 'buggfix', text: 'ROT- och RUT-offerter och fakturor godtar nu personnummer med tio siffror (ÅÅMMDD-XXXX), som de flesta ärenden har. Till Fortnox skickas numret med sekel. Förut stoppades fakturan tills numret skrevs om med tolv siffror.' },
      { kind: 'buggfix', text: 'Personnumret kontrolleras nu mot kontrollsiffran, så ett felskrivet nummer upptäcks redan i offerten i stället för hos Skatteverket.' },
    ],
  },
  {
    version: '3.127.1',
    date: '2026-11-10',
    title: 'ROT- och RUT-avdraget registreras i Fortnox',
    items: [
      { kind: 'buggfix', text: 'ROT- och RUT-avdraget registreras nu i Fortnox när fakturan skickas. Förut nekades registreringen, så avdraget fick läggas in för hand i Fortnox.' },
      { kind: 'buggfix', text: 'I ROT- och RUT-offerten heter kolumnen bredvid raderna nu Avdrag. Förut hette den Avser, samma ord som rubriken, och visade till exempel "Avser: Inget avdrag".' },
    ],
  },
  {
    version: '3.127.0',
    date: '2026-11-10',
    title: 'ROT och RUT hela vägen från offert till Fortnox',
    items: [
      { kind: 'nyhet', text: 'Väljer du ROT- eller RUT-mallen i Skapa offert skapas raderna Arbetskostnad, Material och utrustning, Servicebil och Övriga kostnader åt dig. Ärendets tjänst blir rubriken Avser på 0 kr, de interna kostnaderna läggs på rätt rad och prisguiden räknar priset. Kunden ser priserna inkl. moms, avdraget och att betala, men aldrig timmarna.' },
      { kind: 'nyhet', text: 'Teknikern väljer ROT eller RUT direkt på arbetstiden under Interna kostnader. Fastighetsbeteckning (eller bostadsrättens org.nr och lägenhetsnummer) och personnummer fylls i samma steg, och listan Kvar innan du kan gå vidare visar exakt vad som stoppar offerten. De runda i-knapparna förklarar varje rad.' },
      { kind: 'nyhet', text: 'Fakturan har en ROT/RUT-ruta med maskerat personnummer, fastighet, timmar, begärt avdrag jämfört med Fortnox och status för begäran hos Skatteverket, som du markerar själv. Timmarna går till Skatteverket via Fortnox.' },
      { kind: 'andring', text: 'En ROT- eller RUT-faktura som saknar personnummer, fastighet, plats eller datum stoppas nu med ett tydligt besked i stället för att skickas utan avdrag. ROT/RUT-fakturor går inte heller att exportera som CSV, de skickas med Skapa utkast i Fortnox.' },
    ],
  },
  {
    version: '3.126.3',
    date: '2026-11-10',
    title: 'Stationsfoton i kontrollrapporten',
    items: [
      { kind: 'buggfix', text: 'Foton som du tar på en enskild station kommer nu med i kontrollrapporten, under stationstabellen och märkta med stationens nummer. Tidigare kom bara bilderna från hela besöket med.' },
      { kind: 'buggfix', text: 'Om du öppnade en redan kontrollerad station igen och sparade utan att ta en ny bild, försvann det tidigare fotot från kontrollen och rapporten. Nu ligger fotot kvar tills du själv tar bort det eller tar ett nytt.' },
    ],
  },
  {
    version: '3.126.2',
    date: '2026-11-06',
    title: 'Enheter med eget kundkort i Fortnox',
    items: [
      { kind: 'andring', text: 'En enhet med eget kundnummer visar nu sitt eget nummer även när den har samma org.nr som huvudkontoret. Gäller till exempel Stockholms stads förvaltningar, som har varsitt kundkort i Fortnox.' },
    ],
  },
  {
    version: '3.126.1',
    date: '2026-11-06',
    title: 'Ärendehistoriken skiljer på faktura och delfaktura',
    items: [
      { kind: 'buggfix', text: 'Ärendehistoriken skrev Delfaktura skapad för alla fakturor på ett ärende. Nu står det Faktura skapad för en vanlig faktura och Delfaktura skapad bara för delfakturor.' },
    ],
  },
  {
    version: '3.126.0',
    date: '2026-11-05',
    title: 'Guiderna för nya Fakturering',
    items: [
      { kind: 'andring', text: 'Guiden Skicka avtalsfakturor i tid är omskriven efter nya Avtalskunder: statusgrupperna, datumraden i fakturan, Godkänn markerade, Skicka godkända till Fortnox med resultatet och varningen när en faktura skickas för tidigt. Den visas som oläst igen.' },
      { kind: 'nyhet', text: 'Ny guide i handboken: Fakturera extraarbeten hos avtalskunder, om arbetslistan i Merförsäljning Avtal.' },
      { kind: 'nyhet', text: 'Ny guide i handboken: Följ upp skickade fakturor i arkivet, om period, statusfilter, Visa makulerade och Exportera.' },
      { kind: 'andring', text: 'Guiden Fakturera från ärende till betalning visar Merförsäljning Avtal som den ser ut nu och förklarar skillnaden mellan Till Fortnox och Skicka godkända till Fortnox.' },
    ],
  },
  {
    version: '3.125.0',
    date: '2026-11-05',
    title: 'Skicka godkända skapar utkast i Fortnox',
    items: [
      { kind: 'andring', text: 'Skicka godkända till Fortnox under Avtalskunder och Merförsäljning avtal skapar nu ett utkast i Fortnox för varje godkänd faktura, en i taget, på samma sätt som Skapa utkast i Fortnox i fakturan. Förut laddades en fil ner.' },
      { kind: 'nyhet', text: 'Innan något skickas visas listan med kund, faktura och belopp. Under sändningen syns hur många som är klara, och efteråt vilka som blev utkast med Fortnox-nummer, vilka som misslyckades och varför.' },
      { kind: 'andring', text: 'En faktura som inte går att skicka stoppar inte de andra. Den ligger kvar i listan och öppnas för att rätta det som saknas.' },
    ],
  },
  {
    version: '3.124.0',
    date: '2026-11-05',
    title: 'Nytt arkiv för avtalsfakturor och merförsäljning',
    items: [
      { kind: 'nyhet', text: 'Avtalskunder och Merförsäljning avtal har växeln Att hantera och Arkiv. Arkivet visar skickade fakturor per månad med status Skickad, Förfallen, Betald eller Krediterad, och summerar Fakturerat, Betalt, Obetalt och Förfallet för vald period.' },
      { kind: 'nyhet', text: 'Filtrera arkivet på period och status, sök på kund, fakturanummer, Fortnox-nummer eller ärende och exportera listan till en fil för Excel. Makulerade utkast som aldrig skickades är dolda tills du bockar i Visa makulerade.' },
      { kind: 'nyhet', text: 'Ny guide i handboken: Skicka avtalsfakturor i tid.' },
    ],
  },
  {
    version: '3.123.0',
    date: '2026-11-05',
    title: 'Merförsäljning avtal som arbetslista',
    items: [
      { kind: 'nyhet', text: 'Fliken Merförsäljning avtal visar tre grupper: Utfört arbete utan faktura, Kräver godkännande och Godkända, redo för Fortnox. Varje rad visar när jobbet utfördes, ärendet, märkningen som kommer på fakturan och teknikern.' },
      { kind: 'andring', text: 'Den gula rutan Ofakturerad merförsäljning är borta. Ärendena finns nu överst i gruppen Utfört arbete utan faktura, med knappen Skapa faktura som förut.' },
      { kind: 'nyhet', text: 'Bocka i fakturor eller en hel grupp och godkänn dem på en gång. Utfört för mer än en vecka sedan visas i orange.' },
    ],
  },
  {
    version: '3.122.0',
    date: '2026-11-05',
    title: 'Varning innan en avtalsfaktura skickas för tidigt',
    items: [
      { kind: 'nyhet', text: 'Fakturamodalen visar för ej skickade avtalsfakturor när fakturan skulle skickas, när perioden börjar och när den förfaller om den skickas idag. Förfallodagen blir röd om kunden betalar efter att perioden börjat.' },
      { kind: 'nyhet', text: 'Portalen frågar innan en månadsfaktura skickas mer än 10 dagar före sin period, eller en års-, halvårs- eller kvartalsfaktura mer än 60 dagar före periodstart. Välj Vänta till datumet eller Skicka ändå. Gäller både Skapa utkast i Fortnox och Skicka godkända till Fortnox.' },
    ],
  },
  {
    version: '3.121.0',
    date: '2026-11-05',
    title: 'Avtalskunder som faktureringsschema',
    items: [
      { kind: 'nyhet', text: 'Fliken Avtalskunder visar fakturorna som ett schema: när varje faktura ska skickas, när perioden börjar och när den förfaller om den skickas idag. Grupperna Perioden har börjat, Försenade, Skicka denna vecka, Kommande och Väntar på beslut visar vad som ska göras först.' },
      { kind: 'nyhet', text: 'Bocka i fakturor eller en hel grupp och godkänn alla på en gång med Godkänn markerade. Skicka godkända till Fortnox tar de godkända.' },
      { kind: 'nyhet', text: 'Sidopanelen har en kalender med skickdatum, reglerna för när avtalen faktureras och det som skickats senaste veckan. Det gamla arkivet finns under Arkiv.' },
    ],
  },
  {
    version: '3.120.0',
    date: '2026-11-05',
    title: 'Månadsfakturor skickas den 1:a',
    items: [
      { kind: 'andring', text: 'Månadsfakturor för avtal får fakturadatum den 1:a i den månad de gäller och förfaller 30 dagar senare. Års-, halvårs- och kvartalsfakturor skickas som förut 40 dagar före perioden.' },
      { kind: 'andring', text: 'Nattjobbet skapar månadsutkastet en vecka före fakturadatumet, så att det hinner godkännas.' },
      { kind: 'andring', text: 'Maserfrakt Moras och Miniriders kommande månadsutkast har fått fakturadatum den 1:a. Kista Galleria är orört tills frågan om efterskott är avgjord.' },
    ],
  },
  {
    version: '3.119.1',
    date: '2026-11-05',
    title: 'Fakturadatum i svensk tid',
    items: [
      { kind: 'buggfix', text: 'En faktura som skickades till Fortnox mellan midnatt och klockan ett fick gårdagens fakturadatum. Fakturadatum och förfallodag räknas nu från svensk dag.' },
    ],
  },
  {
    version: '3.119.0',
    date: '2026-11-04',
    title: 'Glappfakturor delas per ärende',
    items: [
      { kind: 'buggfix', text: 'Tilläggsstationer från utsättning som satts ut i olika ärenden hamnade på samma glappfaktura utan ärende. Märkning, arbetsorder, objekt och leveransadress kom då inte med till Fortnox.' },
      { kind: 'andring', text: 'Planera fakturor gör nu en glappfaktura per ärende. Fakturan får ärendets fakturamärkning som Er referens, arbetsorder och objekt som Ert ordernummer och textrad, och ärendets adress som leveransadress. Ett gammalt ihopslaget utkast tas bort och ersätts.' },
    ],
  },
  {
    version: '3.118.1',
    date: '2026-11-04',
    title: 'Avtalsfakturans text visar rätt premie och period',
    items: [
      { kind: 'buggfix', text: 'Avtalsfakturor skrev "Betalning 6/6" i kommentaren, vilket på kundens faktura såg ut som sista betalningen fast avtalet löper vidare. Kommentaren visar nu bara premien och perioden.' },
      { kind: 'buggfix', text: 'Premien heter Månadspremie, Kvartalspremie, Halvårspremie eller Årspremie efter fakturans period, både i kommentaren och på fakturaraden. Tidigare stod det Årspremie även på månads- och kvartalsfakturor.' },
    ],
  },
  {
    version: '3.118.0',
    date: '2026-11-03',
    title: 'Bara Säg upp avslutar ett signerat avtal',
    items: [
      { kind: 'andring', text: 'När ett avtal är signerat styr portalen dess status. Nattsynken mot Oneflow och händelser från Oneflow (raderat, avvisat, avslutat, signaturen återställd) ändrar inte längre ett signerat eller aktivt avtal. Händelsen skrivs i avtalsloggen och administratörerna får en notis. Ett avtal avslutas med Säg upp på avtalskartan, när uppsägningstiden löpt ut eller när det ersätts av ett nytt avtal.' },
      { kind: 'andring', text: 'Varje statusändring på ett avtal skrivs i avtalsloggen med tid, vem som gjorde den och varifrån. Databasen stoppar dessutom ett försök att avsluta ett signerat avtal utan uppsägning.' },
      { kind: 'buggfix', text: 'Nattsynken skrev om status och ändringstid på alla aktiva avtal varje natt klockan 03.01, så att ändringstiden inte gick att lita på. Den rör nu bara dokument som ännu inte är signerade. Synken avbryts utan ändringar om Oneflow svarar med fel, och läser alla avtal även när de blir fler än 1 000.' },
      { kind: 'buggfix', text: 'Ersatt av nytt avtal på avtalskartan sätter nu ändringstid och skriver en rad i avtalsloggen.' },
    ],
  },
  {
    version: '3.117.2',
    date: '2026-11-03',
    title: 'Faktureringsgrupperna tappar inga dagar',
    items: [
      { kind: 'buggfix', text: 'När en station sätts ut i en faktureringsgrupp räknas pro rata på etableringsärendet nu fram till den första faktura som gruppen faktiskt skapar. Förut kunde pro rata sluta vid en period som redan passerat, till exempel oktober för en månadsgrupp som skapades i november, och dagarna däremellan blev aldrig fakturerade. Samma sak gäller tillägg per månad utan grupp. Besluta tillägg visar samma datum och belopp som sparas.' },
      { kind: 'buggfix', text: 'En tilläggsrad som byter faktureringsgrupp får gruppens startdatum i stället för sitt gamla, så att Planera fakturor börjar på rätt period.' },
      { kind: 'buggfix', text: 'Tomma tilläggsrader utan stationer makuleras när avtalskartan synkas, så länge de aldrig legat på en faktura. Rader som har fakturahistorik ligger kvar men räknas inte.' },
    ],
  },
  {
    version: '3.117.1',
    date: '2026-11-03',
    title: 'Besluta tillägg följer faktureringsgruppen',
    items: [
      { kind: 'buggfix', text: 'När du väljer en faktureringsgrupp i Besluta tillägg visar rutan nu gruppens takt, till exempel Egen faktura varje månad, och datumet för första fakturan och beloppet som faktureras nu räknas med gruppens takt, precis som när beslutet sparas. Förut visades avtalets vanliga datum och belopp, och pro rata på etableringsärendet räknades till avtalets nästa periodstart i stället för gruppens.' },
      { kind: 'andring', text: 'En tilläggsrad kan nu delas mellan faktureringsgrupper, och två grupper med samma märkning kan faktureras för samma period.' },
    ],
  },
  {
    version: '3.117.0',
    date: '2026-11-03',
    title: 'Faktureringsgrupper för tilläggsstationer',
    items: [
      { kind: 'nyhet', text: 'Avtal med tilläggsreglerna Följer premien kan ha faktureringsgrupper. En grupp har ett eget intervall (varje månad, kvartal, halvår eller år, eller samma som premien), en startdag och en egen märkning. Tilläggsraderna i gruppen faktureras på egna fakturor med gruppens intervall, till exempel varje månad fast premien är årlig. Grupperna skapas i avtalskartan under Innehåll och utrustning › Faktureringsgrupper, där du också väljer grupp för varje tilläggsrad.' },
      { kind: 'nyhet', text: 'I Besluta tillägg kan du välja faktureringsgrupp för stationerna när de läggs som tillägg utöver avtalet. Pro rata och fakturan Tillägg från utsättning räknas då till gruppens nästa periodstart.' },
      { kind: 'andring', text: 'Planera fakturor visar gruppens namn på tilläggsfakturorna, och fakturan i Fakturering visar vilken faktureringsgrupp den hör till.' },
    ],
  },
  {
    version: '3.116.1',
    date: '2026-11-03',
    title: 'Betald till och med för delvis betalda stationer',
    items: [
      { kind: 'buggfix', text: 'När en tilläggsfaktura med en station som redan var betald för en del av perioden skickas, räknas stationen som betald från dagen efter den tidigare betalningen. Förut blev det en krock i stället, och stationens betald till och med stod kvar på det gamla datumet.' },
    ],
  },
  {
    version: '3.116.0',
    date: '2026-11-03',
    title: 'Tillägg per månad faktureras månadsvis',
    items: [
      { kind: 'nyhet', text: 'Tilläggsstationer som är beslutade per månad faktureras nu på en egen faktura varje månad, också när avtalet har tilläggsreglerna Följer premien och premien går årsvis. Stationer per år följer premien som förut.' },
      { kind: 'nyhet', text: 'En tilläggsstation som redan är betald för en del av perioden faktureras bara för resten. Raden visar vilka dagar som faktureras, till exempel 2027-08-10 t.o.m. 2028-02-29, och priset räknas på dagarna.' },
    ],
  },
  {
    version: '3.115.2',
    date: '2026-11-03',
    title: 'Kundraden behåller prislistan',
    items: [
      { kind: 'buggfix', text: 'När löptiden, premien eller annat sparas i avtalskartan behåller kundraden sin prislista, sitt slutdatum och sin uppsägningstid om avtalet saknar värdet. Förut kunde en löptidsändring tömma kundens prislista. Prislistan tas bara bort när någon tar bort den i avtalskartan.' },
    ],
  },
  {
    version: '3.115.1',
    date: '2026-11-02',
    title: 'Makulerade fakturor ligger kvar',
    items: [
      { kind: 'buggfix', text: 'När ett avtal sägs upp, eller när Planera fakturor tar bort utkast som inte längre behövs, ligger makulerade fakturor nu kvar med sin anteckning. Förut kunde ett makulerat utkast efter slutdatumet raderas. Fakturor med Fortnox-nummer och historiska fakturor raderas inte heller.' },
    ],
  },
  {
    version: '3.115.0',
    date: '2026-11-02',
    title: 'Guiderna om tilläggsstationer',
    items: [
      { kind: 'andring', text: 'Guiden Besluta och fakturera tilläggsstationer visar arbetslistan på avtalskartan, notisen "att göra på avtalskartan", betald till och med per station och skillnaden mellan tilläggsreglerna Följer premien och Som tidigare.' },
      { kind: 'andring', text: 'Guiderna Sätt ut en tilläggsstation och Boka etablering för tilläggsstationer berättar att stationen kopplas till etableringsärendet där den sätts ut.' },
    ],
  },
  {
    version: '3.114.3',
    date: '2026-11-02',
    title: 'Borttagna avtalsrader räknas inte',
    items: [
      { kind: 'buggfix', text: 'Avtalsrader som tagits bort (till exempel en gammal premierad som avtalskartan ersatt) räknas inte längre i Avtalsöversikten, kundkortet, avtalsinsikterna, faktureringsinställningarna, offertvyerna eller när ett avtal förnyas.' },
    ],
  },
  {
    version: '3.114.2',
    date: '2026-11-02',
    title: 'Nattens fakturor som Planera fakturor',
    items: [
      { kind: 'andring', text: 'Fakturor som skapas automatiskt på natten ser nu ut precis som de som skapas med Planera fakturor: samma radtexter, samma fördelning av premien, samma märkning och anteckning.' },
    ],
  },
  {
    version: '3.114.1',
    date: '2026-11-02',
    title: 'Förlängningsfakturor får premien',
    items: [
      { kind: 'buggfix', text: 'Förlängningsfakturor som nattjobbet skapar får avtalets premie även när tjänsteraden i avtalskartan står på 0 kr. Tidigare kunde fakturan bli 0 kr, som för Brf Årsta Torg.' },
    ],
  },
  {
    version: '3.114.0',
    date: '2026-10-30',
    title: 'Nya avtal följer avtalsdagen',
    items: [
      { kind: 'andring', text: 'Nya avtal faktureras från avtalsdagen och tilläggsstationerna följer premiens takt från början. Startdatumet hämtas ur Oneflow när avtalet signeras.' },
    ],
  },
  {
    version: '3.113.0',
    date: '2026-10-30',
    title: 'Avtalsåret kan följa avtalsdagen',
    items: [
      { kind: 'nyhet', text: 'I avtalskartan kan avtalsåret följa avtalsdagen, till exempel 30 juni till 29 juni, i stället för den 1:a. Du ser vilka utkast som får nya datum innan du sparar.' },
      { kind: 'nyhet', text: 'Varje tilläggsstation visar betald till och med, även för manuella Fortnox-fakturor och efterskänkta debiteringar.' },
      { kind: 'andring', text: 'Kundkortet och avtalskartan visar om ärenden faktureras per ärende eller samlat per månad.' },
      { kind: 'buggfix', text: 'Kundens avtalsblad i kundportalen visar avtalet igen. Det föll på ett fel i prislistan.' },
      { kind: 'andring', text: 'Nya kunder får inget faktureringsintervall förrän någon väljer ett. Har kunden årspremie föreslås årsvis. Tidigare blev det månadsvis utan att det syntes.' },
    ],
  },
  {
    version: '3.112.0',
    date: '2026-10-30',
    title: 'Arbetslista på avtalskartan',
    items: [
      { kind: 'nyhet', text: 'Avtalskartan visar en arbetslista: vad som måste göras på kunden, på vilken enhet och vilken knapp man trycker på. Notisen tar dig direkt dit.' },
      { kind: 'andring', text: 'Notisen, sidomenyn och Kräver åtgärd räknar allt som väntar på avtalskartan, inte bara tillägg att besluta.' },
    ],
  },
  {
    version: '3.111.0',
    date: '2026-10-30',
    title: 'Tilläggsstationen hör till sitt ärende',
    items: [
      { kind: 'andring', text: 'En ny tilläggsstation kopplas till etableringsärendet där den sattes ut. Har kunden flera öppna etableringsärenden får du veta vilket ärende stationen kopplas till.' },
    ],
  },
  {
    version: '3.110.0',
    date: '2026-10-30',
    title: 'Skydd mot dubbla avtalsfakturor',
    items: [
      { kind: 'andring', text: 'Systemet stoppar nu en avtalsfaktura som skulle täcka samma period som en annan. Felet visas med vilken faktura som redan finns.' },
    ],
  },
  {
    version: '3.109.0',
    date: '2026-10-30',
    title: 'Befintliga kunder sorteras på nyast',
    items: [
      { kind: 'nyhet', text: 'I Befintliga kunder kan du välja Sortera: Senast tillagda. Då visas alla kunder i en lista med den nyaste överst och datumet bredvid namnet, så att ingen ny kund missas.' },
    ],
  },
  {
    version: '3.108.3',
    date: '2026-10-29',
    title: 'Hovertexten för frånvaro syns överst i schemat',
    items: [
      { kind: 'buggfix', text: 'Håller du muspekaren över en frånvaro på översta raden i Schema visas texten nu under blocket, som för ärenden. Tidigare hamnade den bakom tidslinjen.' },
    ],
  },
  {
    version: '3.108.2',
    date: '2026-10-29',
    title: 'Frånvarorutan går att klicka i',
    items: [
      { kind: 'buggfix', text: 'Klick i den nya frånvarorutan i Schema gick igenom till schemat bakom. Nu går det att ändra, spara och ta bort, och frågan om att flytta en gruppfrånvaro går att svara på.' },
      { kind: 'buggfix', text: 'Datum och tid i frånvarorutan visas alltid på svenska, ÅÅÅÅ-MM-DD och 24-timmarsklocka, även i en webbläsare på engelska.' },
    ],
  },
  {
    version: '3.108.1',
    date: '2026-10-29',
    title: 'Ärenden och frånvaro ritas inte ovanpå varandra',
    items: [
      { kind: 'buggfix', text: 'När ett ärende och en frånvaro låg samtidigt hos samma tekniker i Schema ritades de ovanpå varandra så att texten gick ihop. Nu delar de på raden, som två ärenden redan gjorde.' },
    ],
  },
  {
    version: '3.108.0',
    date: '2026-10-29',
    title: 'Frånvaro går att ändra, flytta och dela',
    items: [
      { kind: 'nyhet', text: 'Klicka på en frånvaro i Schema för att ändra tid, typ och tekniker, eller ta bort den. Tidigare gick den bara att titta på.' },
      { kind: 'nyhet', text: 'Frånvaro för flera tekniker, till exempel teknikermötet, är nu en händelse. Ändra tiden en gång så gäller den alla, och bocka ur en tekniker för att ta bort frånvaron bara för den personen.' },
      { kind: 'nyhet', text: 'Dra en frånvaro till ny tid i dagvyn. Gäller den flera tekniker väljer du om alla eller bara en ska flyttas.' },
      { kind: 'nyhet', text: 'Nya typer med egna färger och ikoner: Möte, Kundbesök, Bilservice, Kompledigt och Läkarbesök. Frånvaron syns nu också i veckovyn, och teknikerna ser typ och rubrik i sitt schema.' },
    ],
  },
  {
    version: '3.107.0',
    date: '2026-10-28',
    title: 'Avtalsfakturor visar om avtalet är kontrollerat',
    items: [
      { kind: 'nyhet', text: 'Under kundnamnet i Fakturering, fliken Avtalskunder, står Kontrollerat, Ändrat efter kontroll eller Ej kontrollerat. Håll muspekaren över för att se vad som är kontrollerat: premien mot det signerade avtalet, Fortnox-kortet, perioden och att inget är fakturerat tidigare.' },
      { kind: 'nyhet', text: 'Filtret Alla, Kontrollerade och Ej kontrollerade och rutan Varav kontrollerade gör det lätt att godkänna de kontrollerade fakturorna först.' },
      { kind: 'nyhet', text: 'Fakturan visar samma sak överst. Ändras premien, faktureringen eller kundnumret efter kontrollen står det vad som ändrades, och Kontrollera igen öppnar avtalskartan.' },
      { kind: 'nyhet', text: 'I avtalskartan finns knappen Markera som kontrollerat för den som gått igenom ett avtal mot avtalet och Fortnox. 17 avtal är markerade från genomgången 2026-10-28.' },
    ],
  },
  {
    version: '3.105.2',
    date: '2026-10-28',
    title: 'Rätt personnummer och adress från offerter',
    items: [
      { kind: 'buggfix', text: 'När en offert till en privatperson signerades sparade portalen Begones eget org.nr i stället för kundens personnummer, och utförandeadressen följde inte med. Nu läses personnummer, org.nr och utförandeadress från rätt fält i offerten.' },
    ],
  },
  {
    version: '3.106.0',
    date: '2026-10-28',
    title: 'Mallen bestämmer ROT och RUT i offerten',
    items: [
      { kind: 'buggfix', text: 'I Skapa avtal eller offert bestämmer mallen nu avdraget: med ROT-mallen går bara ROT att välja, med RUT-mallen bara RUT och med övriga mallar inget avdrag. Både ROT och RUT, avdrag på en tjänst som inte är arbetstid eller ett avdrag som inte passar mallen spärrar Nästa med en rad om vad som ska rättas. Arbetskostnaden i en offert utan ärende behåller sin koppling till tjänsten när offerten bokas in, och kontorets guide Skapa och skicka en offert visar hur det går till.' },
    ],
  },
  {
    version: '3.105.1',
    date: '2026-10-28',
    title: 'Org.nr och adress följer med när en offert bokas in',
    items: [
      { kind: 'buggfix', text: 'Boka in från Offertuppföljning tog bara med kontaktperson, e-post och telefon. Ärendet saknade då org.nr (eller personnummer) och adress, och fakturan fick inga sådana uppgifter. Nu följer båda med från det signerade dokumentet.' },
    ],
  },
  {
    version: '3.105.0',
    date: '2026-10-28',
    title: 'Klarmarkera kontrollen överallt och i guiden',
    items: [
      { kind: 'andring', text: 'Medan stationskontrollen pågår är Vidare till rapport en vit knapp. Klarmarkera kontrollen är den enda gröna knappen i steget Arbetet.' },
      { kind: 'andring', text: 'Sidan Stationskontroll som öppnas utanför ärendet har samma klarmarkeringsknapp som steget Arbetet.' },
      { kind: 'andring', text: 'Guiden Gör en stationskontroll visar den nya knappen och den vita Vidare-knappen.' },
    ],
  },
  {
    version: '3.104.0',
    date: '2026-10-28',
    title: 'Tydlig knapp för att klarmarkera stationskontrollen',
    items: [
      { kind: 'andring', text: 'Förloppet i stationskontrollen är nu en stor knapp. Den fylls i takt med kontrollerade stationer, ute och inne tillsammans, och blir grön med texten Klarmarkera kontrollen när alla är klara. Trycker du innan dess ser du hur många som är kvar ute och inne och kan gå direkt till rätt område.' },
    ],
  },
  {
    version: '3.104.0',
    date: '2026-10-28',
    title: 'Avtalets summa i Oneflow räknar med antal',
    items: [
      { kind: 'buggfix', text: 'I fyra avtalsmallar räknade Oneflow ihop priserna utan antal, så ett avtal med 5 fällor à 5 592 kr kunde visa summan 5 592 kr för kunden. Nu skapar portalen avtal och offerter så att summan alltid är pris gånger antal, med rabatten synlig per rad. Gäller nya dokument från Skapa avtal eller offert.' },
    ],
  },
  {
    version: '3.103.1',
    date: '2026-10-28',
    title: 'Hela stationskontrollen syns i steget Arbetet',
    items: [
      { kind: 'buggfix', text: 'Stationskontrollen i steget Arbetet hade en egen scrollyta som var högre än ärendefönstret, så botten gick inte att nå. Nu scrollar kontrollen med resten av ärendet och hela kontrollen syns.' },
    ],
  },
  {
    version: '3.103.0',
    date: '2026-10-28',
    title: 'Guider för avtalsförslag och offerter',
    items: [
      { kind: 'nyhet', text: 'Ny guide i handboken: Skapa och skicka ett avtalsförslag, för tekniker och för kontoret och säljarna. Den visar Befintlig kund med enheter, ny kund med kundgrupp och att inget skickas förrän du har sett Oneflows PDF.' },
      { kind: 'andring', text: 'Teknikernas offertguide heter nu Skapa och skicka en offert. Den visar Befintlig kund i Motpart och förklarar ROT och RUT i offerten.' },
    ],
  },
  {
    version: '3.102.0',
    date: '2026-10-28',
    title: 'Premie från avtal gjorda direkt i Oneflow bekräftas',
    items: [
      { kind: 'buggfix', text: 'Avtal som gjorts direkt i Oneflow kunde få fel årspremie när mallen har en dold priskolumn, till exempel Anlos 2 som fick 23 960 kr i stället för avtalets 27 960 kr. Nu räknas premien på den priskolumn som syns i avtalet, efter rabatt.' },
      { kind: 'nyhet', text: 'Premien från ett sådant avtal markeras med Premien är uträknad ur Oneflows produkttabell. Avtalsfakturan går inte att godkänna eller skicka förrän någon stämt av premien och tryckt Bekräfta premien i avtalskartan. Avtal från portalens wizard berörs inte.' },
      { kind: 'buggfix', text: 'Ett avtals värde nollas inte längre när Oneflow skickar en uppdatering som saknar pris.' },
    ],
  },
  {
    version: '3.101.0',
    date: '2026-10-28',
    title: 'Avtalskunder får sitt kundnummer från Fortnox',
    items: [
      { kind: 'nyhet', text: 'En kund som saknar kundnummer i portalen men redan har ett kundkort i Fortnox med samma org.nr kopplas automatiskt inom tio minuter. Portalen skapar och byter aldrig nummer själv.' },
      { kind: 'buggfix', text: 'Skapa utkast i Fortnox stoppade avtalskunder utan kundgrupp, även när kunden redan fanns i Fortnox. Nu används det befintliga kortet, och kundgruppen hämtas från numret. Kundgrupp krävs bara när ett nytt kort ska skapas.' },
      { kind: 'buggfix', text: 'Avtalsfakturor visade Kundnr saknas i rött fast inget var fel. Nu står det om numret finns i Fortnox eller tilldelas när utkastet skapas, och rött bara när något stoppar, till exempel att kundgrupp eller org.nr saknas.' },
    ],
  },
  {
    version: '3.100.0',
    date: '2026-10-28',
    title: 'Välj befintlig kund när du skapar avtal eller offert',
    items: [
      { kind: 'nyhet', text: 'I steget Motpart kan du söka fram en befintlig kund på namn, org.nr eller kundnummer. Uppgifterna fylls i från kundkortet och går att ändra för just det här dokumentet, kundkortet ändras inte. Skriver du ett org.nr som redan finns föreslås kunden.' },
      { kind: 'nyhet', text: 'För kunder med enheter väljer du om avtalet gäller hela verksamheten, bara huvudkontoret eller utvalda enheter, eller lägger avtalet på en enskild enhet. Valet blir avtalets omfattning när kunden signerat.' },
      { kind: 'andring', text: 'Motpart kommer nu före Kundgrupp i avtal. Har kunden redan en kundgrupp väljs den automatiskt och steget hoppas över, men det går att öppna och ändra.' },
      { kind: 'buggfix', text: 'En kund sätts inte längre som inaktiv när ett av dess avtal avslutas i Oneflow om kunden har andra avtal som fortfarande gäller.' },
    ],
  },
  {
    version: '3.99.0',
    date: '2026-10-27',
    title: 'Fakturan visar var jobbet gjordes',
    items: [
      { kind: 'nyhet', text: 'När ärendets adress skiljer sig från fakturaadressen skickas den som leveransadress till Fortnox och syns på fakturan. Kunden ser var jobbet gjordes, även när fakturan går till ett huvudkontor eller en skanningscentral.' },
      { kind: 'andring', text: 'Rutan Utfört arbete i fakturan är omgjord: tekniker, datum, arbetstid och skadedjur överst, och raden Utfört på talar om ifall adressen blir leveransadress på fakturan.' },
      { kind: 'nyhet', text: 'Arbetsrapporten för alla besök och ärendets specialrapport läser du direkt från fakturan. Tryck Läs eller Visa så öppnas de i en panel, utan att du lämnar fakturan.' },
    ],
  },
  {
    version: '3.98.1',
    date: '2026-10-27',
    title: 'Premiefakturor visas inte längre som inaktuella',
    items: [
      { kind: 'buggfix', text: 'Premiefakturor för nya avtal kunde stå som "Fakturan är inaktuell" med en Uppdatera-knapp som inte fungerade. Varningen var fel: premiefakturan byggs ur avtalet och räknas om när den skickas. Nu visas varningen bara för fakturor från ärenden.' },
      { kind: 'andring', text: 'En faktura som väntar på godkännande säger Väntar på godkännande av faktureringsansvarig, inte Rabatt given, eftersom det inte alltid gäller en rabatt.' },
    ],
  },
  {
    version: '3.98.0',
    date: '2026-10-26',
    title: 'Arbetsrapporten skrivs automatiskt på kontroller och etableringar',
    items: [
      { kind: 'andring', text: 'I nya arbetsvyn skriver du inte längre i arbetsrapporten på kontroller och etableringar. Den skrivs automatiskt när du klarmarkerar eller avslutar: antalet stationer och din Kommentar från tekniker. Du ser den i steget Rapport efteråt.' },
      { kind: 'nyhet', text: 'När du avslutar en etablering skriver du en Kommentar från tekniker, på samma sätt som när du klarmarkerar en kontroll.' },
      { kind: 'andring', text: 'Kunden ser kommentaren i besöksrapporten i kundportalen och i ärendets rapport, inte två gånger.' },
    ],
  },
  {
    version: '3.97.1',
    date: '2026-10-26',
    title: 'Godkännanden för alla rabattansvariga',
    items: [
      { kind: 'andring', text: 'Godkännanden finns i menyn för den som är rabattansvarig, oavsett roll: admin, koordinator eller säljare. Övriga ser inte längre menyposten.' },
    ],
  },
  {
    version: '3.97.1',
    date: '2026-10-26',
    title: 'Schemat visar alla ärenden igen',
    items: [
      { kind: 'buggfix', text: 'Schemat visade bara de 1 000 senast skapade avtalsärendena. När fler ärenden lades upp föll äldre bort ur schemat, till exempel en kontroll hos Syrisk ortodoxa i Mathias schema 2026-10-23. Nu hämtas alla.' },
    ],
  },
  {
    version: '3.97.0',
    date: '2026-10-25',
    title: 'Rabatt i prisguiden med godkännande',
    items: [
      { kind: 'nyhet', text: 'Rabatt ges i procent per tjänst i prisguiden, direkt under Totalt på denna rad. Du ser listpris, rabatt i kronor och pris efter rabatt, och en motivering krävs innan priserna kan appliceras.' },
      { kind: 'nyhet', text: 'Varje rabatt godkänns av en rabattansvarig, som får en notis med länk. En offert eller ett avtal med rabatt kan inte skickas till kunden förrän rabatten är godkänd. Kunden ser listpris, rabatt i procent och pris efter rabatt i Oneflow, och på ett avtal gäller rabatten varje årspremie.' },
      { kind: 'andring', text: 'Prisrutan på tjänsteraden varnar när priset sätts under listpriset: ge rabatten i prisguiden i stället så att den godkänns. Godkännanden har fått fliken Offerter och avtal.' },
      { kind: 'buggfix', text: 'En godkänd rabatt behöver inte godkännas igen när fakturan skapas om, och rabatten dras inte två gånger på avtalets årspremiefaktura.' },
    ],
  },
  {
    version: '3.96.1',
    date: '2026-10-24',
    title: 'Krysset i Placera station stänger bara rutan',
    items: [
      { kind: 'buggfix', text: 'Krysset och Avbryt i Placera station stänger bara rutan i nya arbetsvyn. Etableringen är kvar öppen tills du trycker Färdig med etablering, till exempel i rutan Pågående etablering.' },
    ],
  },
  {
    version: '3.96.0',
    date: '2026-10-24',
    title: 'Rapporten krävs innan ärendet stängs',
    items: [
      { kind: 'andring', text: 'Privat- och företagsärenden, avtalsbesök och ronderingar går inte att avsluta förrän rapporten är skriven. Kontroller och etableringar dokumenteras i stationerna och behöver ingen skriven rapport.' },
      { kind: 'andring', text: 'I nya arbetsvyn krävs Kommentar från tekniker innan kontrollen klarmarkeras. Fältet finns direkt i rutan Klarmarkera ärende?.' },
      { kind: 'andring', text: 'Kommentaren heter Kommentar från tekniker i kontrollrapporten och i kundportalen.' },
    ],
  },
  {
    version: '3.95.0',
    date: '2026-10-24',
    title: 'Bilder i tillbudsrapporter',
    items: [
      { kind: 'nyhet', text: 'Du kan lägga till upp till sex bilder när du rapporterar ett tillbud, en olycka eller en avvikelse, och fler i efterhand under Mina rapporter.' },
      { kind: 'nyhet', text: 'Är rapporten kopplad till ett ärende öppnar du ärendet direkt från rapporten.' },
      { kind: 'andring', text: 'Leads ser ut och fungerar som innan. Menyerna heter Tillbud & Avvikelser igen.' },
    ],
  },
  {
    version: '3.93.0',
    date: '2026-10-24',
    title: 'Tillbud & Avvikelser i ny form',
    items: [
      { kind: 'andring', text: 'Sidan Tillbud & Avvikelser öppnas med formuläret direkt och fungerar lika bra i telefonen som på datorn. Formuläret har fyra steg och visar vad som saknas innan du kan skicka.' },
      { kind: 'nyhet', text: 'Under Mina rapporter ser du rapporter du har skickat eller står som berörd i, och hur långt de har kommit. Tryck på en rapport för att se åtgärd och uppföljning.' },
      { kind: 'nyhet', text: 'Koppla till ärende visar dina besök i går och i dag och hittar nu även avtalsärenden.' },
      { kind: 'andring', text: 'Den som tar emot rapporter utreder dem under Registret, grupperat efter status, med filter och export. Länken i mejlet öppnar rapporten direkt.' },
    ],
  },
  {
    version: '3.92.0',
    date: '2026-10-24',
    title: 'Mitt konto i ny form för alla',
    items: [
      { kind: 'andring', text: 'Mitt konto är omgjort i tydliga grupper: Profil, Visning, Appen på hemskärmen, Säkerhet och Konto. Sidan fungerar lika bra i telefonen som på datorn.' },
      { kind: 'nyhet', text: 'Under Visning väljer du tema direkt: Mörkt, Ljust eller Som enheten. Valet sparas på ditt konto.' },
      { kind: 'nyhet', text: 'Lösenordsbytet visar med punkter vad som är uppfyllt och om de två nya lösenorden är lika. Ögat i fältet visar vad du skriver.' },
      { kind: 'andring', text: 'På datorn visas stegen för att lägga portalen på hemskärmen i iPhone och Android. Tekniker med rätt att byta vy kan slå på nya arbetsvyn igen under Visning.' },
      { kind: 'buggfix', text: 'Namnet du sparar under Profil syns direkt i menyn, och Spara ändringar går att trycka först när något är ändrat.' },
    ],
  },
  {
    version: '3.91.1',
    date: '2026-10-24',
    title: 'Tickets till din roll räknas, anledning när ärenden tas bort',
    items: [
      { kind: 'andring', text: 'Siffran på Tickets-klockan räknar nu också olästa frågor till din roll eller till Alla som ingen har svarat på. Den försvinner när du har läst tråden.' },
      { kind: 'andring', text: 'När ett ärende tas bort väljer du en anledning, till exempel Kund avbokade eller Dublett. Vid Övrigt skriver du en kommentar. Anledningen sparas på ärendet.' },
      { kind: 'buggfix', text: 'Återbesök går att boka även i ett följeärende, så samma ärende kan få flera återbesök. Skapa nytt ärende och Duplicera görs fortfarande från huvudärendet.' },
      { kind: 'buggfix', text: 'Ta bort ärende i egenkontroller fungerar igen.' },
    ],
  },
  {
    version: '3.91.0',
    date: '2026-10-24',
    title: 'Ny handbok för teknikerna i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'Handboken för tekniker är omskriven för nya arbetsvyn: 27 guider steg för steg, från menyn och din dag till stationskontroll, pris, provision och avtal.' },
      { kind: 'nyhet', text: 'Varje guide visar skärmarna för telefonen eller datorn. Den väljer efter skärmen du läser på, och du kan byta överst i guiden.' },
      { kind: 'nyhet', text: 'Guiderna har övningar, prov och interaktiva exempel, till exempel en ROT-räknare, en provisionsräknare och vad som händer när du stänger ärendet eller bara besöket.' },
      { kind: 'andring', text: 'Nya arbetsvyn: arbetstiden visas inte längre någonstans, varken i ärendet, schemat eller Mina ärenden. Den räknas i bakgrunden.' },
      { kind: 'andring', text: 'Sökrutan visar nya arbetsvyns sidor med deras namn, till exempel Idag, Stationer och Provision.' },
      { kind: 'buggfix', text: 'Knappen Tipsa om en lead i telefonen ligger ovanför bottenmenyn i nya arbetsvyn.' },
      { kind: 'buggfix', text: 'Etableringen hänvisar till sidan Stationer, snabb-OK visas som OK, schemasidan har å, ä och ö och GPS-felet säger Tryck på Hämta GPS.' },
    ],
  },
  {
    version: '3.90.0',
    date: '2026-10-24',
    title: 'Tickets heter Tickets igen och arbetstiden räknas i bakgrunden',
    items: [
      { kind: 'andring', text: 'Sidan Frågor och uppdrag heter Tickets igen. Allt fungerar som förut: personer, roller och Alla, och trådarna ligger kvar i ärendet.' },
      { kind: 'andring', text: 'Nya arbetsvyn: den gröna knappen heter Jag är framme. Arbetstiden räknas i bakgrunden från det du är framme tills du stänger besöket, utan någon klocka att hålla koll på.' },
      { kind: 'andring', text: 'En kollega som öppnar ditt ärende via en ticket ser det men får ingen Jag är framme-knapp och startar ingen tid.' },
      { kind: 'buggfix', text: 'Varje besök får sin egen arbetstid i besökshistoriken, även vid återbesök. Tidigare saknades tiden vid återbesök och slutbesöket fick hela ärendets tid.' },
      { kind: 'buggfix', text: 'Stationskontrollen visar enheten en gång, till exempel Förbrukning (g).' },
    ],
  },
  {
    version: '3.89.4',
    date: '2026-10-24',
    title: 'Avtalswizarden i nya arbetsvyn och kundportalens kommande besök',
    items: [
      { kind: 'buggfix', text: 'Nya arbetsvyn i mobilen: knapparna Tillbaka och Nästa i Skapa avtal eller offert låg dolda bakom bottenmenyn. De ligger nu ovanför den.' },
      { kind: 'buggfix', text: 'Kundportalen: avslutade besök visas inte längre som kommande, och ett besök senare samma dag heter Idag i stället för Imorgon.' },
      { kind: 'buggfix', text: 'Dokumentsignering för kontoret: en tekniker som skickat från flera e-postadresser visas en gång i teknikerfiltret och filtret visar alla deras dokument.' },
    ],
  },
  {
    version: '3.89.3',
    date: '2026-10-24',
    title: 'Rättningar i nya arbetsvyn efter testkörningen',
    items: [
      { kind: 'buggfix', text: 'Avtalsärenden i nya arbetsvyn: arbetstiden räknas in och klockan stoppas när ärendet stängs eller när du väljer Bara besöket.' },
      { kind: 'buggfix', text: 'Steget Klart säger nu att ingen provision registreras när underlaget är under provisionsgränsen, i stället för att lova provision.' },
      { kind: 'buggfix', text: 'Stationslistan i kontrollen visas i nummerordning, station 1 först.' },
      { kind: 'buggfix', text: 'Frågan om att återställa förlorad arbetstid försvinner när tiden redan har sparats.' },
      { kind: 'buggfix', text: 'Klarmarkera i stationskontrollen och Avsluta etablering stoppar klockan och sparar arbetstiden.' },
      { kind: 'buggfix', text: 'En kollega som öppnar ett ärende via en tråd lägger inte längre in fakturarader på det.' },
      { kind: 'buggfix', text: 'Koordinatorer som skapats via personalkortet ser kollegorna, till exempel i Ny fråga eller uppdrag.' },
    ],
  },
  {
    version: '3.89.2',
    date: '2026-10-24',
    title: 'Arbetstiden följer med när ärendet stängs i nya arbetsvyn',
    items: [
      { kind: 'buggfix', text: 'Nya arbetsvyn: går klockan när du stänger ärendet eller väljer Bara besöket stoppas den först, så att besöket får rätt tid. Tidigare blev tiden 0 och klockan fortsatte på det avslutade ärendet.' },
    ],
  },
  {
    version: '3.89.1',
    date: '2026-10-23',
    title: 'Tätare behörigheter för kommentarer, bilagor, notiser och fakturarader',
    items: [
      { kind: 'andring', text: 'Tekniker ser kommunikationen i ärenden de är delaktiga i, och i trådar där de har skrivit eller är nämnda som person, som Tekniker eller via Alla. Admin, koordinator och säljare ser allt som förut.' },
      { kind: 'andring', text: 'Bilagor i ärendets kommunikation öppnas med en tidsbegränsad länk och kan inte längre nås av någon utanför portalen.' },
      { kind: 'andring', text: 'Tekniker kan ändra faktureringsrader bara i ärenden de är delaktiga i. Säljare ändrar bara avtalsrader i avtalskartan. Läsningen är oförändrad för det arbete var och en gör.' },
      { kind: 'buggfix', text: 'Notiser om rabattsvar och rabattbegäran sparas nu, och avsändaren är alltid den som är inloggad.' },
      { kind: 'buggfix', text: 'De 41 avslutade ärenden som saknade avslutsdatum har fått datum från senaste besöket, annars från senaste ändringen.' },
    ],
  },
  {
    version: '3.89.0',
    date: '2026-10-23',
    title: 'Tickets blir Frågor och uppdrag',
    items: [
      { kind: 'nyhet', text: 'Tickets heter nu Frågor och uppdrag i alla roller. Sidan visar det som väntar på dig, det du väntar svar på, det du är nämnd i för kännedom och det som är klart, med tråden bredvid listan på datorn och som egen vy i telefonen.' },
      { kind: 'nyhet', text: 'Ny fråga eller uppdrag skickar en fråga till en kollega, en roll eller alla, om ett ärende du väljer. Tråden sparas i ärendets kommunikation, så den syns både där och i mottagarens inkorg. I nya teknikervyn öppnar Skapa dialogen direkt.' },
      { kind: 'nyhet', text: 'Admin och koordinator har läget Alla med filter på mottagare, avsändare, ärendetyp, status och olästa, och kan välja Jag tar den på frågor till en roll. Anteckningar utan mottagare ligger på en egen rad och räknas inte som öppna.' },
      { kind: 'buggfix', text: 'Frågor till @admin, @koordinator, @tekniker och @alla syns nu hos alla i gruppen. Siffran i menyn, klockan och sidan är densamma överallt, och den som är nämnd i en tråd kan markera den som klar även i ärendets kommunikation.' },
      { kind: 'andring', text: 'Kommentarer och trådar i ärenden kan bara läsas av personalen. Kundkonton och organisationernas konton ser dem inte längre.' },
    ],
  },
  {
    version: '3.88.0',
    date: '2026-10-23',
    title: 'Min kundresa i nya arbetsvyn och stängda behörigheter',
    items: [
      { kind: 'nyhet', text: 'Min kundresa i nya arbetsvyn visar vägen från skickad offert eller avtal till signerat som ett flöde, med det som förföll eller raderades som egna grenar och tiden mellan stegen. Jämförelser görs bara mot din egen tidigare period, aldrig mot kollegor.' },
      { kind: 'andring', text: 'Behörigheterna för fakturor och Oneflows händelselogg är åtstramade. Tekniker ser och hanterar fakturor på sina egna ärenden och kunder, kunder kan inte längre ändra fakturarader och händelseloggen syns bara för kontoret. Arbetet går som förut för alla roller.' },
    ],
  },
  {
    version: '3.87.0',
    date: '2026-10-23',
    title: 'Ny Dokumentsignering för kontoret och Boka in',
    items: [
      { kind: 'nyhet', text: 'Dokumentsignering för koordinator och admin är omgjord. Kön visar Att boka in, Väntar på kontoret, Fastnat hos tekniker och Bokade, och varje dokument har en kontaktlogg med samtal, Oneflow-meddelanden, förlängningar och påminnelser. Koordinatorstatusen är borta. Påminn teknikern skickar en notis, och Skriv av tar bort en död affär med anledning.' },
      { kind: 'nyhet', text: 'Boka in väljer rätt ärendetyp efter avtalet eller offertmallen, visar underlaget från signeringen och öppnar Nytt ärende med bara den ansvariga teknikern ibockad. Ursprungsärendet stängs och offertens rader flyttas till det nya ärendet. Avropsavtal kan bokas in som Inget ärende. Boka in finns också i schemats Att boka in.' },
      { kind: 'nyhet', text: 'Lades kunden inte upp automatiskt vid signeringen visar Boka in vad som saknas. Koordinatorn kan fylla i det, provköra och köra signeringen igen.' },
      { kind: 'nyhet', text: 'Tekniker med Ny arbetsvy får en egen Dokumentsignering ordnad efter vad de själva ska göra, med Nästa steg och Förläng och påminn.' },
    ],
  },
  {
    version: '3.86.0',
    date: '2026-10-23',
    title: 'Etableringen visar avtalets stationer',
    items: [
      { kind: 'nyhet', text: 'En pågående etablering på Stationer visar hur många av avtalets stationer som är ute, till exempel 18 av 24 stationer placerade, och per typ när avtalet anger typ. Antalet läses ur avtalets text. Saknas det står Avtalets antal saknas.' },
      { kind: 'andring', text: 'Färdig heter nu Avsluta etablering och frågar alltid först. När alla stationer är ute är knappen grön, annars står det hur många som saknas innan du kan avsluta ändå.' },
    ],
  },
  {
    version: '3.85.0',
    date: '2026-10-23',
    title: 'Stationer i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'Utrustning heter Stationer i nya arbetsvyn och är omgjord. Pågående etableringar och kontroller som väntar står i Att göra vid sidan av, och en etablering utan stationer efter 30 dagar markeras så att den inte glöms bort. Kunderna visas som tabell med senaste och nästa kontroll, avvikelser och schema.' },
      { kind: 'nyhet', text: 'Kontroller grupperas efter läge: försenade äldst först, idag, denna vecka, resten av månaden och kunder utan schema. Kundens stationer visar listan bredvid kartan på datorn, och stationsarket visar senaste kontroll även för stationer ute. Kartan har fått knappen Visa alla stationer.' },
    ],
  },
  {
    version: '3.84.7',
    date: '2026-10-23',
    title: 'Klick i kontrollrundan når fram',
    items: [
      { kind: 'buggfix', text: 'I nya arbetsvyn gick klick i stationsarket och kontrollrundans andra fönster rakt igenom till ärendet bakom, så krysset och andra knappar svarade inte. Nu tar fönstren emot klicken.' },
    ],
  },
  {
    version: '3.84.6',
    date: '2026-10-23',
    title: 'Stationsarket går att stänga utan att spara',
    items: [
      { kind: 'buggfix', text: 'I nya arbetsvyn gick stationsarket i kontrollrundan inte att stänga med krysset om man öppnat fel station. Nu stänger krysset, ett klick utanför och Esc arket utan att spara.' },
      { kind: 'buggfix', text: 'Stationens nummer, rubriken Stationskontroll och mätvärdet syntes inte i ljust tema i kontrollrundan. Nu följer texten temat, även i den vanliga kontrollrundan.' },
    ],
  },
  {
    version: '3.84.5',
    date: '2026-10-23',
    title: 'Kontrollrundan läsbar i ljust tema',
    items: [
      { kind: 'buggfix', text: 'I kontrollrundan var valt preparat och anteckningen vit text på ljus bakgrund i ljust tema, så det gick inte att läsa. Nu följer texten temat.' },
    ],
  },
  {
    version: '3.84.4',
    date: '2026-10-23',
    title: 'Kartan i nya Utrustning visar dina stationer',
    items: [
      { kind: 'andring', text: 'Fliken Karta under Utrustning i nya arbetsvyn visar nu bara stationer du själv har satt ut, med antal ute, inne och kunder. Kundlistan har kvar valet Alla eller Mina.' },
    ],
  },
  {
    version: '3.84.3',
    date: '2026-10-23',
    title: 'Kontrollrundan i nya arbetsvyn går att använda',
    items: [
      { kind: 'buggfix', text: 'I nya arbetsvyn öppnades stationens kontroll, snabb-OK, klarmarkering och bilder bakom ärendet, så kontrollrundan gick inte att göra. Nu hamnar de överst. Stegraden har också fått helt täckande bakgrund så att text inte skymtar igenom.' },
    ],
  },
  {
    version: '3.84.2',
    date: '2026-10-23',
    title: 'Kartan i Utrustning säger vems stationer den visar',
    items: [
      { kind: 'buggfix', text: 'Rubriken över statistiken i fliken Karta under Utrustning sa alltid Utplacerat av mig, fast siffrorna och kartan visade alla stationer. Nu står det Alla stationer, eller Utplacerat av mig när du har valt Mina.' },
    ],
  },
  {
    version: '3.84.1',
    date: '2026-10-23',
    title: 'Utrustning i nya arbetsvyn öppnas igen',
    items: [
      { kind: 'buggfix', text: 'Utrustning i nya arbetsvyn blev helt vit när en pågående etablering hade adressen sparad i ärendet. Nu visas adressen som text och sidan öppnas.' },
    ],
  },
  {
    version: '3.84.0',
    date: '2026-10-23',
    title: 'Mina ärenden, Utrustning och Provision i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'Mina ärenden i nya arbetsvyn har lägena Att göra, Kommande och Avslutade. Det som väntar delas upp i ärenden som behöver en tid och passerade besök att avsluta, äldst först. På datorn visas valt ärende i en panel bredvid listan, och länkar från sök och notiser öppnar ärendet direkt.' },
      { kind: 'nyhet', text: 'Utrustning i nya arbetsvyn visar en pågående etablering överst med Placera station och Färdig, kunderna med typfärger och senaste kontroll, och kundens stationer som karta, lista eller planritning. Allt som fanns finns kvar, och Färdig med etablering fakturerar tilläggsstationer precis som förut.' },
      { kind: 'nyhet', text: 'Provision i nya arbetsvyn säger i klartext vad du tjänat och vad som kommer med nästa lön, visar de senaste tolv månaderna och förklarar varje status. Vyerna är bara påslagna för de som har Ny arbetsvy.' },
    ],
  },
  {
    version: '3.83.0',
    date: '2026-10-23',
    title: 'Nytt schema i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'Schemat i nya arbetsvyn visar dagen som en tidslinje med körtid mellan besöken och lediga luckor, veckan som rutnät på datorn och månaden som kalender. Varje dag säger i klartext hur mycket som är bokat, till exempel 5 av 8 timmar. Sök, filter och statistik finns kvar. Vyn är fortfarande bara påslagen för de som har Ny arbetsvy.' },
    ],
  },
  {
    version: '3.82.4',
    date: '2026-10-23',
    title: 'Nya arbetsvyn: etablering ingår i avtalet',
    items: [
      { kind: 'andring', text: 'I nya arbetsvyn räknas etablering som en del av kundens avtal, precis som stationskontroll. Det som ingår faktureras inte. Tilläggsstationer som sätts ut utöver avtalet räknas när du trycker Färdig i utplaceringen och faktureras då, som förut.' },
    ],
  },
  {
    version: '3.82.3',
    date: '2026-10-22',
    title: 'Nya arbetsvyn: avtalsbesök faktureras inte',
    items: [
      { kind: 'buggfix', text: 'I nya arbetsvyn öppnades Ärendets verktyg bakom ärendet. Nu hamnar det överst.' },
      { kind: 'andring', text: 'Stationskontroller, ronderingar och egenkontroller som ingår i kundens avtal säger nu att besöket inte faktureras. Steget heter Utöver avtalet och är valfritt, för sådant kunden har beställt utöver avtalet.' },
    ],
  },
  {
    version: '3.82.2',
    date: '2026-10-22',
    title: 'Specialrapporter: tekniker ser sina egna',
    items: [
      { kind: 'buggfix', text: 'I teknikervyn visar Specialrapporter nu bara rapporter du själv har skapat och rapporter på ärenden där du är tekniker, även på ett av ärendets besök. Förut kunde den som också hade adminbehörighet se alla rapporter även i teknikervyn.' },
    ],
  },
  {
    version: '3.82.1',
    date: '2026-10-22',
    title: 'Kartan i nya arbetsvyn visar dagväljaren',
    items: [
      { kind: 'buggfix', text: 'Kartan i nya arbetsvyn lade sig över valet Idag eller Imorgon och över sidomenyn, så valet blinkade bara till och listan till höger klipptes. Nu ligger kartan under dem.' },
    ],
  },
  {
    version: '3.82.0',
    date: '2026-10-22',
    title: 'Restid till nästa kund i nya arbetsvyn',
    items: [
      { kind: 'nyhet', text: 'Nya arbetsvyn visar hur lång tid det tar att köra till nästa kund, räknat från bilens position i Abax och med trafiken just nu. Saknar bilen fordons-ID på personalkortet används telefonens position. Vyn är fortfarande bara påslagen för Christian.' },
      { kind: 'andring', text: 'En parkerad bil skickar sällan sin position, så den senaste positionen från en bil som står still gäller i upp till ett dygn. En enhet som slutat skicka räknas inte, då används telefonen.' },
    ],
  },
  {
    version: '3.81.0',
    date: '2026-10-22',
    title: 'Ny arbetsvy för tekniker, på prov',
    items: [
      { kind: 'nyhet', text: 'På personalkortet under Användarkonton finns växlarna Ny arbetsvy och Får byta själv. Den nya teknikervyn har en startsida för dagen, karta över dagens besök, ärendelista i grupper och ärendet steg för steg. Den testas först av Christian och är avstängd för alla andra.' },
    ],
  },
  {
    version: '3.80.7',
    date: '2026-10-22',
    title: 'Alla ärenden får avslutsdatum',
    items: [
      { kind: 'buggfix', text: 'Privat- och företagsärenden fick inget avslutsdatum sedan slutet av augusti, och ronderingar och egenkontroller fick det aldrig från sina rutor. Nu sätts datumet när ärendet får status Avslutat, oavsett var det avslutas. Avslutas ärendet igen efter ett återbesök gäller det nya datumet.' },
    ],
  },
  {
    version: '3.80.6',
    date: '2026-10-22',
    title: 'Tydligt med eller utan moms i fakturan',
    items: [
      { kind: 'andring', text: 'Ärendets fakturakedja säger att beloppen är inklusive moms, och beloppet exklusive moms syns när du håller muspekaren över det. Rutan för ofakturerade rader säger inkl. moms och kostnadsuppdelningen exkl. moms, så att det aldrig behöver gissas.' },
    ],
  },
  {
    version: '3.80.5',
    date: '2026-10-22',
    title: 'Ofakturerat belopp visas inklusive moms',
    items: [
      { kind: 'andring', text: 'Ofakturerade rader i fakturan och i ärendets fakturakedja visas nu inklusive moms, som fakturornas belopp bredvid. Förut stod till exempel 656 kr fast kunden betalar 820 kr.' },
    ],
  },
  {
    version: '3.80.4',
    date: '2026-10-22',
    title: 'Nya rader på ett redan fakturerat ärende får en egen faktura',
    items: [
      { kind: 'buggfix', text: 'Bokades ett återbesök på ett ärende som redan var avslutat och fakturerat gick de nya raderna inte att fakturera: avslutet stoppades av att den första fakturan var låst. Nu får de ofakturerade raderna en egen faktura när ärendet avslutas igen. Den första fakturan rörs inte.' },
    ],
  },
  {
    version: '3.80.3',
    date: '2026-10-22',
    title: 'Förfallna fakturor visar rätt steg',
    items: [
      { kind: 'buggfix', text: 'En förfallen faktura visade alla steg som grå, som om den aldrig skickats. Nu är stegen till och med Skickad klara och Betald är nästa steg, med Förfallen bredvid.' },
      { kind: 'andring', text: 'Rutan Kunden i fakturan heter nu Kundens övriga fakturor. Den räknar inte fakturan du har öppen, och därför kunde det stå 0 kr förfallet på en förfallen faktura.' },
    ],
  },
  {
    version: '3.80.2',
    date: '2026-10-22',
    title: 'Arbetsorder och objekt kommer med på fakturan',
    items: [
      { kind: 'buggfix', text: 'Arbetsorder nr och Objekt från ärendet kom inte med på fakturan i Fortnox, bara märkningen. Nu står de i Ert ordernummer och som första rad på fakturan, till exempel "Arbetsorder 000139192-00, objekt 10556". Rutan Ärendemärkning i fakturan visar vad som skickas.' },
    ],
  },
  {
    version: '3.80.1',
    date: '2026-10-22',
    title: 'Fakturavägen täcker inte fakturan',
    items: [
      { kind: 'buggfix', text: 'Rutan Fakturaväg i fakturan låg ovanpå innehållet. Nu är den en rad överst i fakturan, och varför vägen är satt syns när du håller muspekaren över den.' },
    ],
  },
  {
    version: '3.80.0',
    date: '2026-10-22',
    title: 'Befintliga kunder visar om kunden är färdigupplagd',
    items: [
      { kind: 'nyhet', text: 'Kolumnen Status i Befintliga kunder har fem ikoner: avtal, Fortnox, fakturaväg, schema och kundportalen. Grön betyder klart, en halv prick påbörjat och en ring med streck saknas. Håll muspekaren över en ikon för att se varför, och tryck för att komma direkt dit det ska åtgärdas.' },
      { kind: 'nyhet', text: 'Snabbvyn Inte kompletta visar kunderna med flest steg kvar först. Ikonerna ovanför listan filtrerar, till exempel bara de som saknar Fortnox. Den ersätter Saknar avtalskarta, Ofullständig karta och siffran saknar Fortnox-nr.' },
      { kind: 'andring', text: 'Kolumnen Händelse visar en ikon och ett kort datum eller antal: ny period, uppsagd eller tilläggsstationer att besluta. Hela texten syns när du håller muspekaren över.' },
      { kind: 'nyhet', text: 'Knappen Hjälp förklarar ikonerna och hur du jobbar i vyn. På telefon visar kundpanelen Uppläggning med en knapp för det som saknas.' },
    ],
  },
  {
    version: '3.79.1',
    date: '2026-10-22',
    title: 'Sök fungerar i Rondering & Schema',
    items: [
      { kind: 'buggfix', text: 'Sökrutan i Rondering & Schema söker nu bland alla kunder på sidan, även organisationernas enheter. Du kan söka på kundnamn, enhet, region, adress eller tekniker. Träffar på huvudkontoret visar hela organisationen, annars visas bara de enheter som matchar.' },
    ],
  },
  {
    version: '3.79.0',
    date: '2026-10-22',
    title: 'Fakturavägen sätts automatiskt',
    items: [
      { kind: 'andring', text: 'Ingen behöver välja fakturaväg. Den sätts ur avtalet: står det en e-postadress i fakturafältet går fakturan dit, står det en adress går den som brev, och står det inget går den till kontaktpersonens e-post.' },
      { kind: 'nyhet', text: 'Fakturavägen är en inställning på kundsidan under fliken Fakturering. Där står vart fakturan går, varför, och vad som stod i avtalet. Pennan ändrar vägen, och Fortnox-kortet uppdateras direkt.' },
      { kind: 'andring', text: 'I fakturan visas fakturavägen bara, så att du ser vart fakturan går innan du godkänner. Den kan inte ändras där. Guiden Fakturera från ärende till betalning beskriver det, och den separata guiden om fakturaväg är borttagen.' },
    ],
  },
  {
    version: '3.78.0',
    date: '2026-10-22',
    title: 'Varning när ett engångsjobb gäller en avtalskund',
    items: [
      { kind: 'nyhet', text: 'Fyller du i ett engångsjobb med en adress, ett företagsnamn eller ett organisationsnummer som tillhör en avtalskund visar Nytt ärende en gul ruta. Tryck Byt till Extrabesök så byts typen och kunden väljs, eller Det är ett engångsjobb om det verkligen är det.' },
    ],
  },
  {
    version: '3.77.0',
    date: '2026-10-22',
    title: 'Fakturavägen bekräftas vid första fakturan',
    items: [
      { kind: 'nyhet', text: 'Varje kund har en fakturaväg: e-post, e-faktura eller brev. Den syns överst i fakturan och under Faktureringsinställningar på kunden. Faktureringsansvarig kan ändra den där, och Fortnox-kortet uppdateras direkt. Ska fakturan till kontaktpersonen räcker ett tryck på Använd kontaktpersonens e-post. Den nya guiden Välj fakturaväg för en kund i handboken visar hur det går till.' },
      { kind: 'andring', text: 'En faktura kan inte godkännas eller skickas till Fortnox förrän kundens fakturaväg är bekräftad. Saknas den väljer faktureringsansvarig vägen i fakturan. Säljaren behöver inte veta hur kunden vill betala.' },
      { kind: 'andring', text: 'Det kunden skriver om fakturan i Oneflow-avtalet tas om hand. En e-postadress blir fakturavägen e-post. En postadress eller skanningsadress hamnar som fakturaadress, och ekonomi bekräftar vägen vid första fakturan. Förut kunde en adress hamna i fältet för fakturamejl.' },
      { kind: 'buggfix', text: 'En ändring i ett Oneflow-avtal kunde koppla loss avtalet från kunden som valts i avtalswizarden. Nu ligger kopplingen kvar.' },
    ],
  },
  {
    version: '3.76.0',
    date: '2026-10-22',
    title: 'Admin ser vem som läst guiderna',
    items: [
      { kind: 'nyhet', text: 'Läskvittenser har en ny flik, Guider. Där ser admin för varje medarbetare vilka guider för den egna rollen som är öppnade och genomgångna, när, hur länge, hur långt man kom i stegen, om övningen gjordes och hur det gick på frågorna. Det går också att se per guide vilka som inte har läst den.' },
      { kind: 'andring', text: 'Handboken säger nu att portalen sparar vilka guider man har öppnat och hur det gick. Bara admin ser det.' },
    ],
  },
  {
    version: '3.75.0',
    date: '2026-10-21',
    title: 'Webbförfrågningar visar om de kom via en film',
    items: [
      { kind: 'nyhet', text: 'En förfrågan från begone.se som skickas efter knappen under en film får raden "Kom till formuläret via: Knappen under filmen". Då ser vi om filmerna på råttsidan och mussidan ger förfrågningar.' },
    ],
  },
  {
    version: '3.74.0',
    date: '2026-10-21',
    title: 'Statusknappen syns',
    items: [
      { kind: 'andring', text: 'Knappen för att byta status i ärendefönstren heter nu "Ändra status" och är grön med en egen ikon, så den är lätt att hitta. Önskemål från teknikerna.' },
      { kind: 'andring', text: 'Mellanstatusar som Återbesök visas som text med en färgad punkt bredvid stegen.' },
      { kind: 'andring', text: 'Handbokens guide Skapa ett ärende och välj rätt ärendetyp förklarar nu alla ärendetyper, och när en avtalskund ska ha Extrabesök Avtalskund i stället för ett engångsjobb.' },
      { kind: 'buggfix', text: 'Tekniker som öppnade portalen från hemskärmen eller en länk kunde få handboken för admin, med texten "Inga guider för din roll ännu". Nu följer handboken och ärendefönstren alltid portalen man står i.' },
    ],
  },
  {
    version: '3.73.1',
    date: '2026-10-21',
    title: 'Avtalsfakturor går att skicka till Fortnox',
    items: [
      { kind: 'buggfix', text: 'Avtalsfakturor får Vår referens i Fortnox: kundansvarig, annars säljaren som skickade avtalet. Förut kom referensen bara med om avtalet hade en kundansvarig, vilket nästan inga avtal har.' },
      { kind: 'buggfix', text: 'Avtalsfakturor stoppades av Fortnox med "Dokumenttext innehåller ogiltiga tecken". Fakturatexten innehöll mittpunkter (·) som Fortnox inte godtar. Text som skickas till Fortnox tvättas nu från sådana tecken, i portalen ser texten ut som förut.' },
    ],
  },
  {
    version: '3.73.0',
    date: '2026-10-21',
    title: 'Avtalskunder får kundnummer från Fortnox',
    items: [
      { kind: 'andring', text: 'En ny avtalskund får sitt kundnummer första gången ett utkast skickas till Fortnox, på samma sätt som engångskunder. Numret tas ur kundgruppen som valdes i avtalsguiden. Finns personen eller bolaget redan i Fortnox används det kortet.' },
      { kind: 'buggfix', text: 'Förut fick avtalskunden ett nummer redan vid signeringen, men bara i portalen. Fortnox kunde då ge samma nummer till en annan kund innan första fakturan skickades.' },
      { kind: 'andring', text: 'En kund utan kundnummer visas inte längre som ett fel. Kundkortet säger "Kundnummer ges vid första Fortnox-utkastet" och punkten i kundlistan är grå.' },
    ],
  },
  {
    version: '3.72.4',
    date: '2026-10-21',
    title: 'Fakturor hamnar aldrig på fel Fortnox-kund',
    items: [
      { kind: 'buggfix', text: 'Innan en faktura skickas till Fortnox kontrolleras att kundnumret där har samma person- eller organisationsnummer som kunden. Gäller nu även avtalsfakturor, inte bara engångskunder. Stämmer det inte stoppas sändningen med ett meddelande om vem numret tillhör.' },
    ],
  },
  {
    version: '3.72.3',
    date: '2026-10-21',
    title: 'Uppsagda avtal faktureras till slutdatumet',
    items: [
      { kind: 'buggfix', text: 'Ett uppsagt avtal faktureras till och med sista giltiga dag. Förut stängdes faktureringen av direkt vid uppsägningen, så ett månadsfakturerat avtal missade sina sista månader.' },
      { kind: 'andring', text: 'Uppsägningsrutorna föreslår sista giltiga dag enligt avtalet. Hinner uppsägningen före sista uppsägningsdag gäller avtalet till periodskiftet, annars har det redan förlängts ett år. Datumet går att ändra.' },
    ],
  },
  {
    version: '3.72.2',
    date: '2026-10-21',
    title: 'Uppsagda avtal försvinner ur schemat',
    items: [
      { kind: 'buggfix', text: 'När ett avtal sägs upp tas ärendena efter slutdatumet bort ur schemat. Förut avbokades bara kontrollerna, och ärendena låg kvar som Bokad. Besök på sista giltiga dagen ligger kvar.' },
      { kind: 'andring', text: 'Ångras uppsägningen kommer både kontrollerna och ärendena tillbaka i schemat.' },
    ],
  },
  {
    version: '3.72.1',
    date: '2026-10-21',
    title: 'Schemat för avtal utan slutdatum',
    items: [
      { kind: 'andring', text: 'Avtal utan slutdatum räknas som avtalsstarten plus avtalstiden, till exempel 3 år, eller ett år om avtalstid saknas. Hela den perioden läggs ut i schemat, sedan ett år i taget som faktureringen.' },
    ],
  },
  {
    version: '3.72.0',
    date: '2026-10-21',
    title: 'Återkommande kontroller följer avtalsåret',
    items: [
      { kind: 'buggfix', text: 'Ett schema med till exempel 6 kontroller per år fick 6 kontroller varannan månad när det förlängdes. Nu får det 6 per år, jämnt fördelade.' },
      { kind: 'andring', text: 'Kontrollerna läggs ut till avtalets periodskifte. Dagen efter sista uppsägningsdag läggs hela nästa avtalsår ut automatiskt, om avtalet inte är uppsagt. Förut förlängdes schemat två månader i taget.' },
      { kind: 'andring', text: 'Har kunden redan ett återkommande schema går det inte att lägga ett till. Rutan visar det befintliga schemat och när nästa avtalsår läggs ut.' },
      { kind: 'nyhet', text: 'Startdatumet för ett schema kan väljas fritt, även efter periodskiftet. Ett datum bakåt sätter bara rytmen, kontroller läggs aldrig ut före i dag.' },
    ],
  },
  {
    version: '3.71.2',
    date: '2026-10-20',
    title: 'Dokumentlistan i upphandlingar',
    items: [
      { kind: 'andring', text: 'Dokumentlistan under Underlag är en lista i stället för en tabell, så att Ta bort och Kör igen alltid syns. Felmeddelandet visas i sin helhet.' },
      { kind: 'andring', text: 'Listan över senaste uppladdningen går att stänga.' },
      { kind: 'buggfix', text: 'Läs in frågorna i en RFI visar inte längre "svar följde med" när inga svar var ifyllda, och varnar bara för AI:n när inte alla frågor hittades.' },
    ],
  },
  {
    version: '3.71.1',
    date: '2026-10-20',
    title: 'RFI-frågorna går att läsa in',
    items: [
      { kind: 'buggfix', text: 'Läs in frågorna i en RFI misslyckades med "null value" när formuläret hade både företagsuppgifter och fritextfrågor. Frågorna sparas nu.' },
    ],
  },
  {
    version: '3.71.0',
    date: '2026-10-20',
    title: 'RFI-läge i upphandlingsportalen',
    items: [
      { kind: 'nyhet', text: 'En RFI har nu ett eget läge med fyra steg: Översikt, Underlag, Svar och Uppföljning. Kalkyl, krav och prisbilaga visas inte, och knappen heter Markera som besvarad. Läget kan bytas i sidhuvudet om annonstypen är fel.' },
      { kind: 'nyhet', text: 'Köparens frågeformulär läses in fråga för fråga, ordagrant och i ordning, med var svaret ska stå. Under Svar fyller du i varje fråga, låter AI skriva utkast ur BeGones eget material och godkänner svaren ett i taget.' },
      { kind: 'nyhet', text: 'Exportera ifyllt formulär skriver svaren i en kopia av köparens Word-fil på rätt ställen. Företagsuppgifter som omsättning och moderbolag sparas och fylls i automatiskt nästa gång.' },
      { kind: 'nyhet', text: 'När RFI:n är besvarad följs köparen under Signaler, godkända svar kan sparas i anbudsbiblioteket och Uppföljning visar den riktiga annonsen när den dyker upp.' },
    ],
  },
  {
    version: '3.70.4',
    date: '2026-10-19',
    title: 'Avtalspriset är exkl. moms för alla',
    items: [
      { kind: 'buggfix', text: 'Avtalswizarden lade på moms på privatpersoners pris innan avtalet skickades till Oneflow, och signeringen drog sedan av momsen igen. Nu är priset i Oneflow-avtalet alltid exkl. moms, för privatpersoner som för företag, och premien i portalen är exakt avtalspriset. Momsen läggs på fakturan.' },
    ],
  },
  {
    version: '3.70.3',
    date: '2026-10-19',
    title: 'Besök som försvann ur schemat',
    items: [
      { kind: 'buggfix', text: 'Flyttar du ett besöks Från tid i ärendet följer Till tid med och besöket behåller sin längd. Förut stod sluttiden kvar på det gamla datumet och besöket syntes inte i schemat.' },
      { kind: 'andring', text: 'Ett besök går inte att spara med en sluttid före starttiden. Du får meddelandet "Sluttid kan inte vara tidigare än starttiden." Det gäller när du skapar ärenden, ändrar dem, bokar återbesök och flyttar besök i schemat.' },
    ],
  },
  {
    version: '3.70.0',
    date: '2026-10-18',
    title: 'Handboken i ordning',
    items: [
      { kind: 'nyhet', text: 'Handboken visar guiderna i fem ämnen i den ordning du bör läsa dem: Kom igång, Ärenden och besök, Stationer och kontroller, Pris och fakturering och Försäljning. Överst ser du hur många du har läst och vilken guide som är nästa.' },
      { kind: 'andring', text: 'Du ser guiderna för vyn du står i. Har du flera roller byter du vy för att se de andra rollernas guider.' },
      { kind: 'buggfix', text: 'I guiderna som visar datorns skärm lade sig skärmen över stegen. Nu står stegen överst och skärmen i full bredd under.' },
      { kind: 'buggfix', text: 'Gamla länkar och bokmärken till guider leder till din egen version av guiden. Öppnar du teknikerns version från kontorsvyn kommer du till kontorets.' },
    ],
  },
  {
    version: '3.69.1',
    date: '2026-10-17',
    title: 'Delfaktura och anpassat pris, offerttext från ärendet',
    items: [
      { kind: 'buggfix', text: 'Har ett ärende ett anpassat pris för hela jobbet går det inte att delfakturera. Rutan är grå och priset faktureras en gång, när ärendet avslutas. Fasta priser från kundens prislista påverkas inte.' },
      { kind: 'buggfix', text: 'En offert som skapas från ett ärende får texten från ärendets tjänster i stället för avtalets standardtext. Står standardtexten kvar i en offert blir kontrollen gul: Kontrollera offertinnehållet.' },
      { kind: 'buggfix', text: 'Ärenden som tagits bort med papperskorgen i Mina ärenden syns inte längre i schemat.' },
      { kind: 'andring', text: 'Ett följeärende har samma ärendenummer som det första ärendet, som det var tidigare.' },
    ],
  },
  {
    version: '3.69.0',
    date: '2026-10-17',
    title: 'Rättningar i återbesök, tickets, säljarvyn och borttagna ärenden',
    items: [
      { kind: 'buggfix', text: 'Återbesök i avtalsärenden: rutan stängs när återbesöket är bokat, du måste välja en ny tid och samma merförsäljning kan inte delfaktureras två gånger. Återbesök från en egenkontroll fungerar igen.' },
      { kind: 'buggfix', text: 'Markera löst och Återöppna på tickets fungerar för den som startade ticketen, den som är nämnd i den och för admin och koordinator. Går det inte står det varför. Svara syns alltid i telefonen.' },
      { kind: 'nyhet', text: 'Säljare kan söka med Ctrl+K, byta vy och rapportera tillbud från säljarvyn.' },
      { kind: 'buggfix', text: 'Följeärenden får ett eget ärendenummer. Ett borttaget ärende försvinner direkt ur schemat och listan, och papperskorgen i Mina ärenden tar bort på samma sätt som Radera.' },
    ],
  },
  {
    version: '3.68.0',
    date: '2026-10-16',
    title: 'Ny handbok: en guide per uppgift och roll',
    items: [
      { kind: 'nyhet', text: 'Alla guider i handboken är omgjorda efter samma mall: kort svar överst, steg bredvid en skärm som ser ut som portalen, vad du gör om det krånglar, en övning där du provar själv och några frågor på slutet.' },
      { kind: 'andring', text: 'Du ser bara guiderna för din roll. Tekniker får guider med telefonens skärm, kontoret med datorns. Samma ämne kan finnas i två versioner, en för varje.' },
      { kind: 'andring', text: 'Knappen för återbesök i ärendet har fått en egen ikon med två fotspår, samma som i guiderna.' },
    ],
  },
  {
    version: '3.67.0',
    date: '2026-10-16',
    title: 'Handboken: delfakturering och återbesök',
    items: [
      { kind: 'nyhet', text: 'Ny guide i handboken om delfakturering: fakturera det som är gjort när återbesöket bokas, samla en månads besök på en faktura och delfakturera merförsäljning hos avtalskunder. Med en övning där du provar själv.' },
      { kind: 'nyhet', text: 'Ny guide om att boka återbesök, med en klickbar övning från fotspåren till bokat besök. Guiderna länkar till varandra, och båda faktureringsguiderna länkar till delfakturering.' },
    ],
  },
  {
    version: '3.66.1',
    date: '2026-10-16',
    title: 'Färre felträffar i upphandlingsbevakningen',
    items: [
      { kind: 'buggfix', text: 'Korta sökord som möss, mygg och duvor räknas inte längre mitt i andra ord. "Studentmössor" gav tidigare en träff på möss. Husmöss, myggor och myggbekämpning ger fortfarande träff.' },
    ],
  },
  {
    version: '3.66.0',
    date: '2026-10-16',
    title: 'Bearbetningsfönstret räknas mot basavtalet',
    items: [
      { kind: 'andring', text: 'Bearbetningsfönstret (18 till 12 månader före slut) räknas nu mot basavtalets slut, inte mot sista möjliga slut med förlängningsoptioner. Köparen kan välja att inte förlänga, så vi börjar bearbeta i tid. Det gäller avtalsklockans lägen och sortering, Idag, notisen och sammandraget. I prognosen räknas annonsen tidigast inför basavtalets slut, och avtal med optioner visas som osäkra eftersom annonsen kan komma senare om köparen förlänger.' },
      { kind: 'nyhet', text: 'Slutdatumet i avtalsklockan, köparprofilens avtal och upphandlingens översikt är basavtalets slut. Har avtalet förlängningsoptioner står en liten ikon efter datumet: håll muspekaren över eller tryck på den för att se optionerna, sista möjliga slut, varifrån uppgiften kommer och om en option troligen är avropad.' },
    ],
  },
  {
    version: '3.65.0',
    date: '2026-10-16',
    title: 'Avtalsklocka med tidslinje, kontaktpersoner och egna poster',
    items: [
      { kind: 'nyhet', text: 'Avtalsklockan ritar varje avtal på en tidslinje med bearbetningsfönster, förlängningsoption och avtalsslut. Sök, sortera, välj område och filtrera på köpare där bara två anbudsgivare brukar svara. Status och ansvarig byts i en meny, felträffar ligger under Status och listan går att exportera till Excel.' },
      { kind: 'andring', text: 'Förlängningsoptionerna läses nu ur annonsen (antal, längd eller sista möjliga slut) innan avtalsklockan antar ett år per förlängning. Hur slutdatumet räknats syns på raden.' },
      { kind: 'nyhet', text: 'Köparprofilen har Kontaktpersoner: kontakten ur TED-annonserna kommer med automatiskt, och du kan lägga till egna med roll, telefon, e-post och senast kontakt. Kontaktpersonen syns också i avtalsklockan och i upphandlingens översikt.' },
      { kind: 'nyhet', text: 'Ny post på Anbud: lägg upp en direktupphandling, ett avrop från ramavtal eller en offertförfrågan som inte kommer via någon annons. Den hamnar som Bedöms på tavlan.' },
      { kind: 'nyhet', text: 'Notis när ett avtal går in i bearbetningsfönstret, en gång per avtal, med länk till köparen. Stängs av under Inställningar, Sammandrag och notiser.' },
      { kind: 'andring', text: 'Prognos visar en enda prognos per kvartal: avtalsklockans väntade annonser plus öppna anbud, med ljusare stapel för osäkert slutdatum. Signaler går att exportera till Excel och status byts i en meny. I köparprofilen begärs handlingar per tidigare avtal.' },
    ],
  },
  {
    version: '3.64.0',
    date: '2026-10-16',
    title: 'Annonser, anbudstavla och upphandlingen i steg',
    items: [
      { kind: 'nyhet', text: 'Annonser är en inkorg med Nya, Alla öppna, Under tröskeln och Osorterad e-post. Sök, välj område och sortering, ta upp eller avstå direkt i listan och exportera listan till Excel.' },
      { kind: 'nyhet', text: 'Anbud öppnar på en tavla med Bedöms, Anbud pågår, Lämnat och Avgjort. Dra korten mellan kolumnerna på datorn eller byt status i kortets meny på mobilen. Listan finns kvar under Lista.' },
      { kind: 'andring', text: 'En upphandling visas i fem steg: Översikt, Underlag, Kalkyl, Anbud och Utfall, plus Logg. Status och ansvarig byts i sidhuvudet, där också Avstå och Markera som lämnat finns.' },
      { kind: 'nyhet', text: 'Hämta underlaget öppnar rätt sida hos e-Avrop, TendSign eller Kommers. Släpp sedan zip-filen på upphandlingen, så packas den upp och varje fil läses av AI.' },
      { kind: 'nyhet', text: 'Prisbilagan i fyra steg: läs in köparens prisbilaga, föreslå priser ur prislistan och kalkylen med marginal per rad, justera och exportera med priserna inskrivna i köparens egen Excel-fil.' },
    ],
  },
  {
    version: '3.63.0',
    date: '2026-10-15',
    title: 'Ny ordning i upphandlingsportalen',
    items: [
      { kind: 'nyhet', text: 'Upphandlingsportalen öppnar på Idag: sista anbudsdag inom 14 dagar, nya annonser att ta upp eller avstå från, avtal som just gått in i bearbetningsfönstret, dina uppgifter och nya signaler.' },
      { kind: 'andring', text: 'Menyn följer jobbet: Idag, Framförhållning (avtalsklocka, signaler, prognos), Annonser (tidigare Bevakning), Anbud (lista och anbudsbibliotek) och Marknad (översikt, köpare, konkurrenter, lärdomar, fråga datan). Inställningar och Mitt konto ligger i kontomenyn, och sök öppnas med Ctrl+K.' },
      { kind: 'andring', text: 'Nya statusord: Bedöms ersätter Bevakas och Analyseras, Lämnat ersätter Anbud lämnat. I avtalsklockan heter Öppen nu Ej kontaktad och Planerad heter Möte bokat, och signaler som bevakas heter Följs.' },
      { kind: 'andring', text: 'Marknad, avtalsklockan och köparlistan visar hela Sverige från början, och går att avgränsa till Norrland, Svealand, Götaland eller ett län.' },
      { kind: 'buggfix', text: 'Sökning på BGU-nummer när man flyttar e-post till en upphandling hittade inga träffar.' },
    ],
  },
  {
    version: '3.62.0',
    date: '2026-10-15',
    title: 'Fakturaplan inom bindningstiden',
    items: [
      { kind: 'andring', text: 'Planera fakturor planerar bara avtalets nuvarande bindningstid. Nästa avtalsperiod skapas automatiskt dagen efter sista uppsägningsdag, om avtalet inte sagts upp.' },
      { kind: 'andring', text: 'Förlängningen av avtal kontrolleras nu varje natt i stället för en gång i månaden.' },
      { kind: 'buggfix', text: 'Förlängningen kunde skapa dubbla fakturautkast för kunder utan avtalsrad.' },
      { kind: 'buggfix', text: 'Artiklar faktureras aldrig som egna rader med inköpspris. De ingår i tjänsten de hör till.' },
    ],
  },
  {
    version: '3.61.0',
    date: '2026-10-15',
    title: 'Signerade avtal läggs upp av sig själva',
    items: [
      { kind: 'nyhet', text: 'När ett avtal från portalen signeras skapas kunden, avtalskartan och fakturaplanen automatiskt. Premiefakturan hamnar under Avtalskunder och faktureringsansvariga får en notis om vad som ska kontrolleras.' },
      { kind: 'nyhet', text: 'Ärenden med avtal får egna statusar: "Avtal skickat" och "Avtal signerat - Etablera". Offerter behåller sina.' },
      { kind: 'buggfix', text: 'Avtal som signerades på eller efter startdatum fick ingen kund och försvann ur Dokumentsignering. Nu syns de under Signerade och räknas i signeringsgraden.' },
      { kind: 'andring', text: 'Ett ärende som stängs med 0 kr skapar ingen faktura. Avtalsraden på ett ärende faktureras aldrig som engångstjänst när avtalet signerats.' },
    ],
  },
  {
    version: '3.60.0',
    date: '2026-10-15',
    title: 'Arbetskostnad för ROT och RUT',
    items: [
      { kind: 'nyhet', text: 'Privatärenden: skriv totalpriset inkl. moms på tjänsten och ange hur mycket som är arbete. Arbetet blir en egen rad och visas under tjänsten, med uträkning av avdraget och vad kunden betalar.' },
      { kind: 'andring', text: 'Totalpriset ändras inte när arbetet delas upp. Uppdelningen kan ändras eller tas bort i efterhand.' },
      { kind: 'andring', text: 'Fakturan kallar arbetsraden "Arbetskostnad" med tjänstens namn och skickar timmarna till Fortnox för Skatteverket.' },
      { kind: 'buggfix', text: 'Fakturan stoppas om ärendet har både ROT och RUT eller avdrag på fel tjänst, och anpassat pris ger inte längre avdrag på hela beloppet.' },
    ],
  },
  {
    version: '3.59.1',
    date: '2026-10-15',
    title: 'Dela upp för ROT/RUT',
    items: [
      { kind: 'buggfix', text: 'Dela upp för ROT/RUT säger direkt i formuläret varför uppdelningen inte går, till exempel när arbetet är större än radens pris.' },
    ],
  },
  {
    version: '3.59.0',
    date: '2026-10-15',
    title: 'Fakturaplanen kollar Fortnox',
    items: [
      { kind: 'nyhet', text: 'Planera fakturor kontrollerar perioder som redan har börjat mot kundens fakturor i Fortnox. Finns fakturan redan där kopplas utkastet till den i stället för att ligga kvar som Väntar, så att ingen dubblett skickas.' },
      { kind: 'nyhet', text: 'Har Fortnox-fakturan ett indexerat belopp kopplas den ändå och årspremien får ett indexsteg från periodstart. Passar flera fakturor väljer du själv vilken som är periodens.' },
      { kind: 'nyhet', text: 'Saknas fakturan i Fortnox fast perioden har börjat står det Saknas i Fortnox, att skicka. Avtalskartan varnar i § 6 när en period är fakturerad i Fortnox men inte kopplad.' },
    ],
  },
  {
    version: '3.58.0',
    date: '2026-10-15',
    title: 'Automatisk prislista',
    items: [
      { kind: 'andring', text: 'Förvalslistan heter nu Automatisk prislista och innehåller hela den generella avropslistan: saneringar, hundsök, värmebehandling, tilläggsstationer, ljusfälla och timpris. Kunder utan egen prislista får alla priserna i § 2 på avtalskartan.' },
      { kind: 'andring', text: 'Standard avropsavtal har fått tilläggsstation, ljusfälla och timpris. Artikellistan med interna kostnader heter Intern prislista.' },
    ],
  },
  {
    version: '3.57.0',
    date: '2026-10-15',
    title: 'Egna ikoner i bokningen',
    items: [
      { kind: 'andring', text: 'Nytt ärende, bokningsförslagen och tjänstelistan använder portalens egna ikoner, med nya ritningar för bland annat team, restid, bokningsförslag och etablering.' },
      { kind: 'buggfix', text: 'Utskick, restid och Lägg till i avtalet har fått ikoner som visar vad de gör.' },
      { kind: 'andring', text: 'Bokningsförslagen visar rang, Bäst val och betyg på en lugn statusrad överst i kortet i stället för brickor.' },
    ],
  },
  {
    version: '3.56.1',
    date: '2026-10-15',
    title: 'Kundgrupp bara där den behövs',
    items: [
      { kind: 'buggfix', text: 'Nytt ärende för avtalskund frågar inte längre efter kundgrupp. Gruppen och kundnumret finns redan på kunden.' },
    ],
  },
  {
    version: '3.56.0',
    date: '2026-10-14',
    title: 'Specialrapporter i ärendena',
    items: [
      { kind: 'nyhet', text: 'Specialrapporter syns i alla ärenden: privat, företag, avtal, rondering och egenkontroll, med knappar för att öppna rapporten och ladda ner PDF:en.' },
      { kind: 'andring', text: 'Tillbaka från en specialrapport leder till ärendet du kom ifrån.' },
      { kind: 'andring', text: 'Varning om osparade ändringar i ärendet när du öppnar en specialrapport.' },
      { kind: 'buggfix', text: 'Ny specialrapport från ett ärende väljer alltid rätt ärende.' },
      { kind: 'buggfix', text: 'Rondering: bilder som inte sparats sparas nu när ärendet stängs, i stället för att stängningen kunde fastna.' },
    ],
  },
  {
    version: '3.55.0',
    date: '2026-10-14',
    title: 'Specialrapporter: tätare redigering och hela rapporten i förhandsvisningen',
    items: [
      { kind: 'nyhet', text: 'Händelserna går att sortera själv: dra i greppet, använd Flytta upp och Flytta ned i menyn eller Alt och piltangenterna. Ordningen följer med till rapporten och PDF:en.' },
      { kind: 'andring', text: 'Händelser och bilder visas mycket tätare: en rad per händelse som öppnas för redigering med ett klick, och bilderna i ett rutnät med upp till fem i bredd. Delens rubrik och egenskaper tar mindre plats.' },
      { kind: 'nyhet', text: 'Förhandsvisningen visar alla sidor under varandra med sidbrytningar och sidnummer, och följer med till delen du redigerar. Med Hela PDF:en ser du rapporten sida för sida i helskärm och kan ladda ner eller skicka direkt.' },
    ],
  },
  {
    version: '3.54.2',
    date: '2026-10-14',
    title: 'Specialrapporter: nya ikoner för händelsetyperna',
    items: [
      { kind: 'andring', text: 'Händelsetyperna har fått egna ikoner i samma stil som avtalswizarden, i snabbknapparna, typväljaren, händelsekorten, hämtningen från ärendet och i mobilen. Snabbknapparna är nu en lugn grupp där typen syns i ikonen, och Avvikelse känns igen på sin röda varningstriangel.' },
    ],
  },
  {
    version: '3.54.1',
    date: '2026-10-14',
    title: 'Specialrapporter: tydligare slutsats och en guide i handboken',
    items: [
      { kind: 'andring', text: 'Bedömning och åtgärder har samma kort som Om rapporten: en banderoll med antal avvikelser, händelser och åtgärder, ett kort för bedömningen, en lista över rapportens avvikelser som leder till rätt del och ett tydligt kort för de rekommenderade åtgärderna.' },
      { kind: 'nyhet', text: 'Handboken har en ny guide, Specialrapporter: en rapport för krångliga uppdrag, för tekniker, koordinator och admin. Den går igenom hela vägen från ny rapport till utskick, med en klickbar bild av rapportens delar och en övning i Snygga till.' },
    ],
  },
  {
    version: '3.54.0',
    date: '2026-10-14',
    title: 'Specialrapporter: avvikelser och rekommenderade åtgärder syns tydligt',
    items: [
      { kind: 'nyhet', text: 'Ny händelsetyp Avvikelse för sådant kunden behöver åtgärda. Den har en egen röd snabbknapp och syns som ett rött kort med varningsikon i redigeraren.' },
      { kind: 'nyhet', text: 'I rapporten får avvikelser en röd markering i händelsetabellen, en ruta överst i delen och en sammanfattning på översikten med vilken del varje avvikelse hör till.' },
      { kind: 'andring', text: 'Rekommendationer heter nu Rekommenderade åtgärder och skrivs som en numrerad lista, en åtgärd per rad. Enter ger nästa rad, och raderna kan flyttas upp och ned eller tas bort. Det du redan skrivit delas upp i rader automatiskt.' },
      { kind: 'andring', text: 'Kunden ser åtgärderna som numrerade punkter i en grön panel, och översikten visar de tre första under Det här rekommenderar vi.' },
    ],
  },
  {
    version: '3.53.0',
    date: '2026-10-14',
    title: 'Specialrapporter: tydligare redigerare och bilder kopplade till händelser',
    items: [
      { kind: 'nyhet', text: 'Bifoga bilder direkt från en händelse med gemknappen. Bilden hamnar i delens bildblock, händelsen visar miniatyrerna och rapportens händelsetabell hänvisar till bildens nummer.' },
      { kind: 'nyhet', text: 'Varje bild kan kopplas till en händelse i bildblocket med valet Hör till händelse. I PDF:en står det vilken händelse bilden hör till.' },
      { kind: 'andring', text: 'Om rapporten visar rapportens framsida med titel, period, siffror och karta, ett kundkort med klickbar telefon, e-post och adress för alla sorters kunder, typ av rapport som tre kort och startfraser för inledningen.' },
      { kind: 'andring', text: 'En del har nu ett rubrikband i delens färg, typ, färg och plats samlade på en rad, och blocken som kort där flytta och ta bort finns under menyn med tre punkter.' },
      { kind: 'andring', text: 'Bilder till en händelse kan tas med kameran eller väljas ur bildbiblioteket i mobilen, även i Ny händelse.' },
    ],
  },
  {
    version: '3.52.0',
    date: '2026-10-14',
    title: 'Specialrapporter: Snygga till texten',
    items: [
      { kind: 'nyhet', text: 'Snygga till läser igenom texten i en specialrapport och föreslår rättelser av stavning, stor bokstav, skiljetecken och stycken. Knappen finns på varje textblock, händelseblock och bildblock, i Om rapporten och i Bedömning och åtgärder, och i rubrikraden för hela rapporten på en gång.' },
      { kind: 'nyhet', text: 'Du ser alla förslag innan något ändras: borttaget rött och överstruket, nytt i grönt. Bocka i eller ur per förslag eller per grupp. Förslag om formulering är avbockade från början. Ångra finns direkt efteråt.' },
      { kind: 'nyhet', text: 'Siffror, datum, mängder, kundens namn och adress och alla namn på artiklar, tjänster, produkter, preparat och stationstyper ändras aldrig, utom för att skriva ett produktnamn exakt som i listan. Är ett ord rätt stavat kan du lägga till det i ordlistan direkt från förslaget.' },
      { kind: 'nyhet', text: 'Ordlistan (för koordinator och admin) visar alla skyddade ord. Lägg till egna ord, ta bort dem igen eller stäng av ett namn som hämtats automatiskt.' },
    ],
  },
  {
    version: '3.51.0',
    date: '2026-10-14',
    title: 'Specialrapporter: se rapporten som kunden medan du skriver',
    items: [
      { kind: 'nyhet', text: 'Bredvid det du skriver syns nu en sida som ser ut som rapporten kunden får. Den uppdateras medan du skriver, fältet du står i ramas in, och trycker du på något på sidan hamnar du i rätt fält. På smalare skärmar öppnas sidan med Visa som kund i en panel från höger, så att skrivytan aldrig blir för smal. I mobilen finns samma sida under Visa som kund.' },
      { kind: 'nyhet', text: 'Varje del har en egen färg som syns i listan, på kartan och i PDF:en, så det är lätt att se vilket område som är vilket. Färgen går att byta.' },
      { kind: 'nyhet', text: 'Klar att skicka visar vad som återstår: inledning, minst en del, händelser, bedömning och rekommendationer. Tryck på en rad för att komma dit. Du kan alltid skicka, men utskicket påminner om det som saknas.' },
      { kind: 'nyhet', text: 'Lägg till del frågar vad delen ska handla om: område, besök, underleverantör eller fritt. Har ärendet besök som inte finns i rapporten kan du skapa en del per besök med ett tryck. När du ritat ett område på kartan får du namnge det och välja färg direkt.' },
      { kind: 'andring', text: 'Sektion heter nu del, och försättssidan heter Om rapporten med kort för kund, ärende, kontaktperson och adress. Nya delar och textblock är tomma med exempel i stället för ifylld text, och typ av rapport föreslås utifrån ärendet när du skapar en rapport.' },
      { kind: 'andring', text: 'I mobilen finns en flikrad längst ned med Delar, Redigera och Visa som kund, och varje del kan flyttas upp eller ned från menyn vid delen.' },
    ],
  },
  {
    version: '3.50.1',
    date: '2026-10-14',
    title: 'Specialrapporter: bättre ritning av områden',
    items: [
      { kind: 'andring', text: 'När du ritar ett område syns en streckad linje från sista hörnet till pekaren och tillbaka till första hörnet, så du ser hur området blir innan du klickar. Hörnen går att dra för att justera, och området stängs bara när du trycker på första hörnet eller Skapa sektion.' },
      { kind: 'andring', text: 'Områdena på kartan syns tydligt i grönt, och det valda området har vit kant.' },
      { kind: 'buggfix', text: 'Redigeraren blev bredare än skärmen, så att knapparna för förhandsgranskning, nedladdning, skicka och ta bort sektion hamnade utanför. Nu får allt plats.' },
    ],
  },
  {
    version: '3.50.0',
    date: '2026-10-14',
    title: 'Specialrapporter',
    items: [
      { kind: 'nyhet', text: 'Specialrapporter: en egen rapport kopplad till ett ärende, för uppdrag som inte passar i en vanlig rapport. Dela in den i sektioner per område, besök, underleverantör eller fritt, och bygg varje sektion av text, händelser med datum, bilder och kartutsnitt.' },
      { kind: 'nyhet', text: 'Rita områden på en satellitkarta, så blir varje område en egen sektion. Händelser kan läggas till ute på plats i mobilen, och besök och kontroller kan hämtas från ärendet.' },
      { kind: 'nyhet', text: 'Rapporten blir en PDF enligt vår dokumentstandard och mejlas till kunden. Varje skickad version låses och sparas, och du kan fortsätta arbeta i nästa version när något nytt har hänt.' },
      { kind: 'nyhet', text: 'Teknikerna på ärendet och koordinatorerna arbetar i samma rapport. Specialrapporter finns i menyn och under Utförande i ärendet.' },
    ],
  },
  {
    version: '3.49.0',
    date: '2026-10-14',
    title: 'Byt stationstyp och ny kontrollrunda',
    items: [
      { kind: 'nyhet', text: 'Byt typ på en utplacerad station, till exempel mekanisk fälla till betesstation, direkt i kontrollrundan eller från utrustningsvyn. Produkt och serienummer väljs för den nya typen, tidigare kontroller står kvar med typen stationen hade då och inomhusstationer får nytt nummer i den nya typens serie.' },
      { kind: 'nyhet', text: 'Byter en tilläggsstation som inte är fakturerad typ gäller den nya typens årspris, och den som godkänner fakturor får en notis. Betald framåt kan den inte byta typ.' },
      { kind: 'andring', text: 'Kontrollrundan har fått egna ikoner i stället för textknappar: verktygsrad med Flytta, Byt typ, Historik och Hämta upp, stationstypens ikon i listan och på kartan, OK som bockknapp och antal med minus och plus.' },
      { kind: 'andring', text: 'Flyttläget på kartan och planritningen visar hur långt stationen flyttas.' },
      { kind: 'buggfix', text: 'På telefon hamnade kartans förklaring och knappar ovanpå kommentarer och flikar när man scrollade i kontrollrundan. Nu stannar de i kartan, och bara rubriken och förloppet ligger kvar överst så att stationslistan får plats.' },
      { kind: 'buggfix', text: 'Byte av typ i utrustningsvyns redigeringsformulär slog inte igenom i kartor, rapporter och fakturering.' },
    ],
  },
  {
    version: '3.48.3',
    date: '2026-10-13',
    title: 'Provisionsinställningar bara för admin',
    items: [
      { kind: 'buggfix', text: 'Bara admin kan ändra provisionsinställningarna och tipsbonusen.' },
    ],
  },
  {
    version: '3.48.2',
    date: '2026-10-13',
    title: 'Svart skärm från ärendet',
    items: [
      { kind: 'buggfix', text: 'Avtal och Offert i ett engångsärende gav svart skärm i stället för att öppna avtalsguiden. Nu öppnas guiden med kundens uppgifter som vanligt, och Skapa lead fungerar som förut.' },
    ],
  },
  {
    version: '3.48.1',
    date: '2026-10-10',
    title: 'Handboken: hoppa till avsnitt',
    items: [
      { kind: 'buggfix', text: 'Hoppa till-korten och innehållsförteckningen i handbokens guider skickade dig till startsidan. Nu går de till rätt avsnitt i guiden.' },
    ],
  },
  {
    version: '3.48.0',
    date: '2026-10-10',
    title: 'Handboken: guider till nya Leads',
    items: [
      { kind: 'nyhet', text: 'Handboken har tre nya guider om Leads, en per roll: Tipsa om en lead för tekniker, Leads för säljare och Leads för koordinator och admin. Var och en ser bara sin.' },
      { kind: 'nyhet', text: 'Guiderna har övningar där du skapar en lead från ett påhittat ärende, trycker Klar, välj nästa och ser tidslinjen fyllas, klickar dig igenom stegen och räknar på tipsbonusen med de inställningar som gäller nu. Ingenting sparas.' },
    ],
  },
  {
    version: '3.47.0',
    date: '2026-10-10',
    title: 'Tipsbonus för leads i provisionerna',
    items: [
      { kind: 'nyhet', text: 'Den som tipsar om en lead som blir vunnen får en tipsbonus i provisionerna, som Tipsbonus: företaget. Bonusen blir klar för utbetalning när kundens första faktura är betald. Ägaren av leaden får ingen tipsbonus.' },
      { kind: 'nyhet', text: 'Under Inställningar på Provisioner finns Tipsbonus för leads: på eller av, procent av första årets premie, lägsta och högsta belopp, lägsta årspremie, om utökning hos befintlig kund räknas, om bara tekniker får bonus och från vilket datum.' },
      { kind: 'nyhet', text: 'Leadens historik visar när tipsbonusen bokförs och när den blir klar för utbetalning.' },
    ],
  },
  {
    version: '3.46.0',
    date: '2026-10-10',
    title: 'Leads: statistiken flyttar in på Leads-sidan',
    items: [
      { kind: 'nyhet', text: 'Fliken Statistik på Leads-sidan visar pipeline per steg och ägare, vinstgrad, vunnen årspremie per månad (nya avtal och utökning för sig), kedjan från lead till affär per källa och ursprung, tid i steg, förlustorsaker och tips per tipsare.' },
      { kind: 'nyhet', text: 'Hygien per ägare visar försenade och saknade nästa steg och hur många nya leads som kontaktades inom två arbetsdagar. Kedjan, hygienen och tipsen kan exporteras till CSV.' },
      { kind: 'andring', text: 'Den gamla sidan Leadsstatistik är borttagen ur menyn; gamla länkar öppnar fliken Statistik. Admin och koordinator ser alla leads, övriga ser statistik över sina egna, tipsade och delade.' },
    ],
  },
  {
    version: '3.45.0',
    date: '2026-10-10',
    title: 'Leads: tips från ärendet och statusen sätter sig själv',
    items: [
      { kind: 'nyhet', text: 'Skapa lead finns i engångsärenden för privatpersoner och företag, både på kontoret och i teknikerns vy. Välj vad det gäller och skriv en rad; kontakt, telefon, adress och skadedjur följer med från ärendet, och finns redan en öppen lead kan tipset läggas som anteckning där.' },
      { kind: 'nyhet', text: 'Boka besök i en lead öppnar ärendemodalen förifylld, och när ärendet sparas blir leaden Besök bokat. Skapa offert öppnar Oneflow-guiden med leaden som källa.' },
      { kind: 'nyhet', text: 'När offerten eller avtalet skickas blir leaden Offert skickad, avböjs det går den tillbaka till Kontaktad med ett nytt nästa steg, och signeras det blir den Vunnen. Den som tipsade får en notis vid offert och vunnen affär.' },
      { kind: 'nyhet', text: 'En vunnen lead utan kund visar steget Koppla eller skapa kund med förslag från kundregistret.' },
    ],
  },
  {
    version: '3.44.0',
    date: '2026-10-10',
    title: 'Nya Leads (B2B): en arbetskö med nästa steg',
    items: [
      { kind: 'nyhet', text: 'Leads (B2B) är omgjord. Fliken Att göra visar försenade, dagens och leads utan nästa steg, plus parkerade som vaknar i dag. Pågående, Nya tips och Alla finns bredvid, och sök och filter sparas i adressen så att en länk visar samma urval.' },
      { kind: 'nyhet', text: 'En lead öppnas med nästa steg överst. Klar, välj nästa loggar vad som gjordes och kräver ett nytt steg, parkering med datum eller förlorad med orsak. Samtal, mejl, möten och anteckningar loggas direkt i tidslinjen.' },
      { kind: 'nyhet', text: 'Ägaren kan överlåta leaden och dela den med kollegor. Ny lead kräver bara fem fält och varnar om samma org.nr, telefon eller e-post redan finns.' },
      { kind: 'andring', text: 'Tekniker hittar sina tips under Mina leads och tips och kan tipsa från mobilen med knappen längst ned.' },
    ],
  },
  {
    version: '3.43.0',
    date: '2026-10-10',
    title: 'Leads: ägare, nästa steg och riktig behörighet',
    items: [
      { kind: 'nyhet', text: 'Varje lead har nu en ägare, ett steg (Ny, Kontaktad, Besök bokat, Offert skickad, Vunnen, Förlorad eller Parkerad), en källa ur en fast lista och ett nästa steg med datum. De 23 befintliga leadsen är överflyttade med den som skapade dem som ägare.' },
      { kind: 'nyhet', text: 'En lead kan delas med kollegor och överlåtas till någon annan. Tekniker och säljare ser bara leads de äger, har tipsat om eller fått delade med sig. Admin och koordinator ser alla.' },
      { kind: 'andring', text: 'Historiken på en lead skrivs nu av systemet med före och efter, och samtal, mejl, möten och anteckningar ligger i samma tidslinje. De gamla "uppdaterad"-raderna följer inte med.' },
      { kind: 'buggfix', text: 'Startsidan för tekniker och säljare räknar nu egna leads och dagens uppföljningar rätt. Förut visade de alltid 0.' },
    ],
  },
  {
    version: '3.42.0',
    date: '2026-10-10',
    title: 'Ett eget ikonset för hela portalen',
    items: [
      { kind: 'nyhet', text: 'Portalen har fått en gemensam ikonstandard med egna ikoner för leads, ärenden, kontakt, dokument, skadedjur och källor. De tas i bruk vy för vy, först i nya Leads. Ikonerna i Leads (Webb) och söklådan ingår redan och ser ut som förut.' },
      { kind: 'nyhet', text: 'Admin kan granska alla ikoner i alla storlekar på sidan Ikoner (/admin/ikoner), söka på namn och växla mellan ljust och mörkt tema.' },
    ],
  },
  {
    version: '3.41.1',
    date: '2026-10-10',
    title: 'Leads: sparning tömmer inte längre fält',
    items: [
      { kind: 'buggfix', text: 'När en lead sparades i Redigera skrevs fält som hemsida, adress, verksamhetstyp, beslutsfattare, upphandling, offertdatum och kontaktdatum över med tomt. Nu sparas bara de fält du faktiskt ändrat.' },
      { kind: 'buggfix', text: 'Historiken på en lead fylls inte längre av dubbla rader och "uppdaterad"-rader för fält som inte ändrats. Varje sparning ger en rad som listar de ändrade fälten.' },
    ],
  },
  {
    version: '3.41.0',
    date: '2026-10-09',
    title: 'Avtalswizarden: tydligare val och en sammanfattning bredvid',
    items: [
      { kind: 'andring', text: 'Valen i avtalswizarden, som dokumenttyp, mall, avtalspart och kundgrupp, visas som kort med egna illustrationer så att det går fort att hitta rätt.' },
      { kind: 'andring', text: 'På bred skärm syns en sammanfattning av avtalet bredvid formuläret, med det du fyllt i hittills: mall, kundgrupp, avtalstid, motpart, årspremie och avtalsobjekt.' },
    ],
  },
  {
    version: '3.40.0',
    date: '2026-10-09',
    title: 'Avtalswizarden: granska avtalet och se Oneflows PDF innan det skickas',
    items: [
      { kind: 'nyhet', text: 'Sista steget visar avtalet som kunden kommer att läsa, med en kontrollista bredvid. Röda punkter, som ett tomt avtalsobjekt eller en ogiltig e-post, måste rättas innan du går vidare. Ändra tar dig till rätt steg och tillbaka till granskningen.' },
      { kind: 'nyhet', text: 'Avtal och offerter skapas först som utkast och du ser Oneflows riktiga PDF i portalen. Därifrån skickar du för signering, går tillbaka och ändrar, eller sparar utkastet till senare.' },
      { kind: 'nyhet', text: 'Sparade utkast ligger överst i Dokumentsignering under "Utkast, ej skickade". Där kan du öppna PDF:en och skicka utan att gå in i Oneflow.' },
      { kind: 'andring', text: 'Motpart har ett nytt fält, E-post för faktura, som följer med till avtalet. Wizarden har fått ett lugnare utseende med stegen överst och knapparna fast i nederkant.' },
    ],
  },
  {
    version: '3.39.0',
    date: '2026-10-09',
    title: 'Avtalswizarden: avtalslängd med enhet och snygga kontaktuppgifter',
    items: [
      { kind: 'nyhet', text: 'Kontaktuppgifterna snyggas till när du lämnar fältet: namn får stor bokstav, telefon skrivs som 070-123 45 67, adressen som "Storgatan 15, 111 22 Stockholm", e-post med gemener och org.nr med bindestreck. Företagsnamn med egen skiftning lämnas som de är.' },
      { kind: 'buggfix', text: 'Avtalet skrev "inledande period om 2." utan enhet. Nu väljer du år eller månader vid avtalslängden och avtalet säger "om 2 år" eller "om 6 månader".' },
      { kind: 'buggfix', text: 'Avtalsöversikten räknade avtal på "6 månader" som sex år i avtalsvärde och snittlängd.' },
    ],
  },
  {
    version: '3.38.1',
    date: '2026-10-08',
    title: 'Fakturamodalen: kundnummer för engångskunder',
    items: [
      { kind: 'buggfix', text: 'Fakturor till privatpersoner och företag utan avtal visar inte längre "Kundnr saknas" i rött. Där står nu att kundnumret tilldelas när utkastet skapas i Fortnox, vilket sker automatiskt.' },
    ],
  },
  {
    version: '3.38.0',
    date: '2026-10-08',
    title: 'Marknad: retargeting',
    items: [
      { kind: 'nyhet', text: 'Sidan Marknad har en ny sektion Retargeting: hur stora besökslistorna är per tjänst och när de är stora nog för att användas i sökannonser.' },
      { kind: 'nyhet', text: 'Lönar det sig? jämför besökare som varit på sajten förut med nya, per kampanj och tjänst, och säger i klartext om det är lönsamt, inte lönsamt eller om det är för lite data än.' },
    ],
  },
  {
    version: '3.37.1',
    date: '2026-10-08',
    title: 'Samtyckesloggen räknar även statistik',
    items: [
      { kind: 'andring', text: 'Cookiesamtycket på sidan Marknad räknar nu valet för Statistik (Google Analytics) tillsammans med Marknadsföring, så godkänt, nekat och delvis stämmer när statistiken slås på på begone.se.' },
    ],
  },
  {
    version: '3.37.0',
    date: '2026-10-07',
    title: 'Leads (Webb): AI-assistenter och hänvisningar per källa',
    items: [
      { kind: 'nyhet', text: 'Förfrågningar från en AI-chatt visar vilken assistent kunden kom från, till exempel ChatGPT, Copilot eller Perplexity, med en egen AI-ikon. Hänvisningar visar källan direkt, till exempel Trustpilot.' },
      { kind: 'nyhet', text: 'Källfiltret går att sätta på AI-assistent eller Hänvisning som helhet eller på en enskild källa.' },
      { kind: 'nyhet', text: 'I statistiken fälls AI-assistent och Hänvisning ut per källa och går att sortera på båda nivåerna. Ny vy Per källa inom kanal, och CSV-exporten tar med källan.' },
    ],
  },
  {
    version: '3.36.0',
    date: '2026-10-07',
    title: 'Ny statistik i Leads (Webb)',
    items: [
      { kind: 'nyhet', text: 'Statistikfliken har nyckeltal med förändring mot föregående period och trendlinje, en tratt från förfrågan till vunnen affär, trend per dag, vecka eller månad, fördelning per tjänst, källa och kundgrupp, och en värmekarta över när förfrågningarna kommer in.' },
      { kind: 'nyhet', text: 'Tabellen Från förfrågan till affär går att sortera, visar värdet av vunna affärer och kan exporteras till CSV. Nya flikar för kanal och ingångssida.' },
      { kind: 'andring', text: 'Statistiken räknas nu i databasen, så den stämmer och går snabbt även med tusentals förfrågningar.' },
    ],
  },
  {
    version: '3.35.0',
    date: '2026-10-07',
    title: 'Leads (Webb) i ny form och sidan Marknad',
    items: [
      { kind: 'nyhet', text: 'Leads (Webb) har filter för fritext, status, tjänst, kundgrupp, källa, tilldelad och datum. Filtren sparas i adressen, så en filtrerad lista går att länka till.' },
      { kind: 'nyhet', text: 'Förfrågningar kan arkiveras en och en eller flera åt gången, så att skräp och avslutade inte syns. Visa arkiverade tar fram dem igen, och Ångra finns direkt efteråt.' },
      { kind: 'andring', text: 'Tabellen i Leads (Webb) har ikoner för tjänst och källa (till exempel Google Ads eller organisk sökning), statuspunkt, fast rubrikrad och kort på mobil.' },
      { kind: 'nyhet', text: 'Ny sida Marknad, nås från Leads (Webb): annonskostnad, visningar, klick, konverteringar, bokade och genomförda uppdrag med värde, förfrågningar per källa och cookiesamtycke. Kräver den nya behörigheten Marknadsansvarig, som sätts i personalvyn.' },
    ],
  },
  {
    version: '3.34.0',
    date: '2026-10-06',
    title: 'Förberett för cookiebannern på begone.se',
    items: [
      { kind: 'nyhet', text: 'Portalen tar emot och sparar besökarnas cookieval från begone.se, utan IP-adress, så att samtycket kan visas i efterhand.' },
      { kind: 'nyhet', text: 'En webbförfrågan sparar nu även annonsklick från iPhone och om besökaren har godkänt mätning, så att förfrågan kan kopplas till rätt annons.' },
    ],
  },
  {
    version: '3.33.0',
    date: '2026-10-06',
    title: 'Guide till sökrutan',
    items: [
      { kind: 'nyhet', text: 'Ny guide i Intranät & Hjälpcenter: Sökrutan. Tekniker och kontor har var sin version med vad du kan skriva, vad ikonerna betyder och vilka snabbval som finns.' },
      { kind: 'nyhet', text: 'I guiden finns en övningssökruta med exempeldata, där du kan prova sökningen och tangenterna utan att röra riktiga ärenden.' },
      { kind: 'nyhet', text: 'När sökrutan är tom finns länken Ny här? Så fungerar sökningen, som går direkt till guiden för din roll.' },
    ],
  },
  {
    version: '3.32.0',
    date: '2026-10-06',
    title: 'Sökrutan fungerar',
    items: [
      { kind: 'nyhet', text: 'Sökrutan högst upp, eller Ctrl+K, söker nu i hela systemet: ärenden, kunder, offerter och avtal, webbleads, tekniker och fakturor. Den känner igen ärendenummer, org.nr, telefon, e-post, kundnummer och postnummer.' },
      { kind: 'nyhet', text: 'Varje träff har en egen ikon för sin typ. Under den markerade raden finns snabbval, till exempel Boka in, Schemat, Ny offert och Nytt avtal med kunden ifylld. Tab hoppar mellan valen.' },
      { kind: 'nyhet', text: 'Tekniker hittar sina egna ärenden och ärenden de delar med andra, kundernas samlade stationsvy och sina egna dokument. Koordinator och admin hittar allt. Skriv ordet arkiv för att även få med gamla ClickUp-ärenden.' },
      { kind: 'buggfix', text: 'Notiser och Gå till ärende i Dokumentsignering ledde till inloggningssidan i stället för till ärendet.' },
    ],
  },
  {
    version: '3.31.0',
    date: '2026-10-06',
    title: 'Ny start: bara portalens egna ärenden räknas',
    items: [
      { kind: 'andring', text: 'Statistik, översikter och listor räknar nu bara ärenden och offerter från portalen. Det gäller dashboards, ekonomi, teknikerstatistik, kundresa, försäljningspipeline, dokumentsignering och AI-assistenterna. De gamla ClickUp-ärendena är arkiverade.' },
      { kind: 'andring', text: 'Kalendrarna för koordinator och tekniker visar inte längre gamla ClickUp-bokningar, inte heller bakåt i tiden.' },
      { kind: 'nyhet', text: 'Ärendesöken och sökningen i schemat har kryssrutan Visa arkiv, för när en kund hör av sig om ett gammalt ärende. Arkiverade träffar är märkta Arkiv (ClickUp).' },
      { kind: 'andring', text: 'Kundkortets siffror räknar bara nya ärenden. Historiken visar fortfarande allt, med gamla ärenden märkta Arkiv (ClickUp). Kunderna ser inte längre gamla offerter i kundportalen.' },
    ],
  },
  {
    version: '3.30.0',
    date: '2026-10-06',
    title: 'Gamla ärenden från ClickUp är arkiverade',
    items: [
      { kind: 'andring', text: 'Ärenden som importerades från ClickUp är arkiverade. De syns inte längre i Mina ärenden, på Översikt eller i Min kundresa, så listorna visar bara det som hanteras i portalen.' },
      { kind: 'andring', text: 'Offerter och avtal från före 2026-05-01 som väntar på signering, har förfallit eller redan är signerade syns inte längre i Dokumentsignering eller i offertstatistiken. Aktiva avtal påverkas inte.' },
    ],
  },
  {
    version: '3.29.1',
    date: '2026-10-06',
    title: 'Leads (Webb): tydligare länkar',
    items: [
      { kind: 'andring', text: 'Öppna ärende, Öppna kunden, Öppna offerten och länken till Leads (B2B) i en webbförfrågan ser nu ut som knappar.' },
    ],
  },
  {
    version: '3.29.0',
    date: '2026-10-06',
    title: 'Leads (Webb): befintliga avtalskunder',
    items: [
      { kind: 'nyhet', text: 'En förfrågan från en befintlig avtalskund visar en ruta med kunden, avtalets slutdatum och hur den känns igen (org.nr, e-postdomän eller telefonnummer), med länk till kunden.' },
      { kind: 'nyhet', text: 'Skapa ärende öppnar då ärendemodalen för avtalskunder med kunden vald, och du väljer extrabesök, stationskontroll eller etablering. Är det fel kund väljer du bort matchningen och skapar ärendet som vanligt.' },
      { kind: 'nyhet', text: 'Koppla befintligt ärende: har ärendet redan skapats på annat sätt söker du fram det på ärendenumret och kopplar det till förfrågan.' },
      { kind: 'nyhet', text: 'Ny status Befintlig kund. Avtalskundernas ärenden räknas inte som vunna eller förlorade, och statistiken visar dem för sig med hur många ärenden som genomförts.' },
      { kind: 'buggfix', text: 'Allmänna e-posttjänster känns igen även med utländsk ändelse, till exempel hotmail.co.uk, och fler svenska leverantörer som Comhem och Tele2, så att de aldrig matchar en kund.' },
    ],
  },
  {
    version: '3.28.0',
    date: '2026-10-06',
    title: 'Bildanalysen: vägen och bilden följer med förfrågan',
    items: [
      { kind: 'nyhet', text: 'En förfrågan från bildanalysen på begone.se visar nu vilken väg sajten har lovat, till exempel fast pris per telefon eller mejl, kostnadsfri inspektion eller råd först, så att ingen erbjuder ett besök i onödan.' },
      { kind: 'nyhet', text: 'Bilden från analysen följer med förfrågan och syns bland bilderna i Leads (Webb).' },
      { kind: 'nyhet', text: 'Analysen känner igen fem arter till: stadsduva, trut eller fiskmås, kaja, skogsmus och brokig pälsänger.' },
      { kind: 'buggfix', text: 'Analysen skiljer husmus från skogsmus på buken: husmusen har ingen skarp gräns mellan rygg och buk.' },
    ],
  },
  {
    version: '3.27.0',
    date: '2026-10-05',
    title: 'Leads (Webb): rätt adress och personnummer eller org.nr',
    items: [
      { kind: 'buggfix', text: 'Adressen i förfrågan, listan, ärendet och offerten skrivs nu utan dubbletter, med kundens egen ort, postnummer som 196 31 och stor bokstav i gata och ort. Ett område som Kungsängen och Bro skrivs inte som ort.' },
      { kind: 'nyhet', text: 'Under Uppgifter efter samtalet i förfrågan fyller du i personnummer eller org.nr och rättar adressen medan du pratar med kunden. Kundens egna svar står kvar.' },
      { kind: 'nyhet', text: 'Numret kontrolleras med kontrollsiffran och personnumret visas dolt tills du klickar på Visa. Uppgifterna följer med till Skapa ärende och Skapa offert.' },
    ],
  },
  {
    version: '3.26.0',
    date: '2026-10-05',
    title: 'Leads (Webb): offert, bokad tjänst och ärendenummer',
    items: [
      { kind: 'nyhet', text: 'Skapa offert i förfrågan öppnar offertguiden med kundens uppgifter ifyllda. När offerten skickats får förfrågan status Offert och en rad i historiken med länk till offerten.' },
      { kind: 'andring', text: 'Status Offert kan inte längre sättas för hand. Den sätts bara när en offert faktiskt skickats från förfrågan.' },
      { kind: 'andring', text: 'En offert kan bara kopplas till förfrågan av den som skapade den, och en offert hör alltid till en enda förfrågan.' },
      { kind: 'nyhet', text: 'När ett ärende skapas från förfrågan sparas ärendenumret och den bokade tjänsten. Båda syns i förfrågan och i listan, och kundens eget val står kvar.' },
      { kind: 'nyhet', text: 'Statistiken visar kundens val mot bokad tjänst, till exempel hur ofta Vet inte blev möss.' },
    ],
  },
  {
    version: '3.25.1',
    date: '2026-10-05',
    title: 'Leads (Webb): rättningar efter granskning',
    items: [
      { kind: 'buggfix', text: 'Escape i ärendemodalen stänger inte längre förfrågan bakom, så att ett påbörjat ärende inte försvinner.' },
      { kind: 'buggfix', text: 'En förfrågan kan bara kopplas till ärendet som skapades från den, inte till ett äldre ärende som redan fakturerats.' },
    ],
  },
  {
    version: '3.25.0',
    date: '2026-10-05',
    title: 'Leads (Webb): från förfrågan till ärende',
    items: [
      { kind: 'nyhet', text: 'Knappen Skapa ärende i en webbförfrågan öppnar ärendemodalen förifylld med kundens namn, telefon, e-post, adress, tjänst, svar och meddelande. Bilderna följer med till ärendet.' },
      { kind: 'nyhet', text: 'Förfrågan får status Bokad när ärendet skapas, och knappen blir Öppna ärendet så att samma förfrågan inte blir två ärenden.' },
      { kind: 'nyhet', text: 'Vunnen och Förlorad sätts automatiskt varje natt: vunnen om ärendet fakturerats inom 30 dagar från bokningen, 90 dagar om en offert skickats. Förlorad och Skräp kan fortfarande sättas för hand på förfrågningar som inte bokats.' },
      { kind: 'nyhet', text: 'Statistiken visar kedjan från förfrågan till bokad och vunnen, och hur många som förlorats efter respektive utan bokning, per tjänst, källa, kundgrupp, vecka, kampanj och sökord.' },
    ],
  },
  {
    version: '3.24.1',
    date: '2026-10-05',
    title: 'Notis om nya webbförfrågningar',
    items: [
      { kind: 'nyhet', text: 'Koordinatorerna får en notis under klockan när en ny förfrågan kommer in från begone.se.' },
      { kind: 'buggfix', text: 'Formulären på den nya sajten kan nu skicka förfrågningar även från testadressen innan begone.se har flyttats.' },
    ],
  },
  {
    version: '3.24.0',
    date: '2026-10-05',
    title: 'Leads (Webb): förfrågningar från begone.se',
    items: [
      { kind: 'andring', text: 'Leads heter nu Leads (B2B) i menyn och på sidan. Inget annat är ändrat.' },
      { kind: 'nyhet', text: 'Leads (Webb) under Försäljning samlar förfrågningarna från formulären på nya begone.se, med bilder, svaren från formuläret och varifrån på sajten de kom. Räknaren i menyn visar hur många som är nya.' },
      { kind: 'nyhet', text: 'Varje förfrågan har status från Ny till Vunnen, Förlorad eller Skräp, kan tilldelas en kollega och får anteckningar med historik. Företag och BRF:er blir en B2B-lead med ett klick, förifylld.' },
      { kind: 'nyhet', text: 'Fliken Statistik visar efterfrågan per vecka, tjänst, kundgrupp och sida, och hur många som fick kontakt samma dag.' },
      { kind: 'buggfix', text: 'Sidan på en förfrågan är nu sidan där formuläret skickades, inte sidan besökaren landade på först.' },
    ],
  },
  {
    version: '3.23.0',
    date: '2026-10-04',
    title: 'Artanalysen på nya begone.se',
    items: [
      { kind: 'nyhet', text: 'Portalen tar emot bildrutor från artanalysen på nya begone.se och föreslår en art bland 24 vanliga skadedjur. Inga bilder sparas, och en besökare kan bara göra ett fåtal analyser per dygn. Analysen har inga nummer och syns inte bland ärendena.' },
    ],
  },
  {
    version: '3.22.0',
    date: '2026-10-02',
    title: 'Tydligare stationskarta',
    items: [
      { kind: 'buggfix', text: 'Utrustningskartan visar nu alla utomhusstationer. Tidigare stannade den vid 1 000, så 154 stationer syntes inte på kartan och räknades inte i siffrorna.' },
      { kind: 'andring', text: 'Kartan under Utrustning fyller hela höjden. Teckenförklaringen ligger inte längre över kartan utan i listan till vänster, där varje stationstyp visas med samma markör som på kartan.' },
      { kind: 'nyhet', text: 'Så läser du kartan: en förklaring av färg, ikon, plusbricka, nummerbricka och kantfärgerna för status. Finns under filtren och vid utplacering.' },
      { kind: 'nyhet', text: 'Markörerna i personalens kartor visar produktens eller stationstypens ikon, och grupperna har en ring i typernas färger. Kartan går att filtrera på Saknas, Skadade och Bara tillägg.' },
      { kind: 'nyhet', text: 'Vid utplacering visas den nya stationen som den kommer att se ut, och GPS-positionen får en cirkel och en text som till exempel GPS ± 6 m. Över 15 m visas en uppmaning att dra nålen till rätt plats.' },
      { kind: 'nyhet', text: 'Kunderna får samma tydliga karta under Fällor & stationer, i både kundportalen och organisationsportalen: stationstypens ikon i markören, numret under, typerna som knappar ovanför kartan och Så läser du kartan. Kunderna ser aldrig produkternas ikoner.' },
      { kind: 'buggfix', text: 'Numret i kundens stationslista är nu samma som på kartan. Tidigare räknade listan från den nyaste stationen och kartan från den äldsta.' },
      { kind: 'nyhet', text: 'Kontrollrapporten och stationskartan som PDF visar samma markörer som portalen: typens färg och ikon, numret under och status i kanten, med en teckenförklaring under varje karta. Utrustningsrapporten har markören i listorna.' },
      { kind: 'buggfix', text: 'Kontrollrapporten skriver nu ut Tillägg utöver avtal för tilläggsstationer. Uppgiften hämtades aldrig tidigare, så raden var alltid tom.' },
      { kind: 'buggfix', text: 'Stationsnumren är nu desamma i kundportalen, stationskartan och kontrollrapporten. Utomhus numreras för sig och varje planritning börjar om på 1, äldst först. Borttagna stationer får inget nummer. Tidigare visade kundens inomhuslista teknikerns beteckning och PDF:en räknade inomhus vidare efter utomhus.' },
      { kind: 'andring', text: 'Kunderna ser nu produktens ikon i markören när stationen har en produkt med ikon, i portalen och i rapporterna. Texten säger fortfarande stationstypen, till exempel Betesstation, aldrig produktens namn.' },
    ],
  },
  {
    version: '3.21.0',
    date: '2026-10-01',
    title: 'Tilläggsfakturan förklarar sig själv',
    items: [
      { kind: 'nyhet', text: 'Fakturor med tilläggsstationer visar ett block Tillägg utöver avtalet med samma tidslinje som ärendets Ekonomi-flik: vilken period fakturan gäller, hur många dagar av året och uträkningen per station och per timme.' },
      { kind: 'nyhet', text: 'Kostnaderna på tilläggsfakturan visar utrustningen som en engångskostnad, den interna arbetstiden per år och ungefär när tillägget är betalt tillbaka, i stället för en negativ marginal.' },
      { kind: 'andring', text: 'Priskontrollen räknar tilläggsrader mot avtalspriset för just de dagar fakturan gäller. Stämmer det står det Stämmer mot avtalspriset och fakturan larmar inte längre rött.' },
      { kind: 'andring', text: 'Tilläggsraderna har perioden under namnet och arbetstiden faktureras i timmar, till exempel 2 h à 400,82 kr. Kundens faktura i Fortnox får samma period och en rad om när tilläggen faktureras nästa gång.' },
      { kind: 'andring', text: 'Sidokortet på tilläggsfakturan visar period, nästa tilläggsfaktura, avtalet och hur många stationer som väntar på beslut i avtalskartan.' },
      { kind: 'buggfix', text: 'Teknikerns namn hämtas nu alltid från teknikerregistret när en etablering stängs. Tidigare kunde e-postadressen hamna som namn på besöket och raderna, och andrateknikern kom inte med på besöket.' },
      { kind: 'andring', text: 'Blocket Tillägg utöver avtalet på fakturan är hopfällt och visar en sammanfattning på en rad. Tryck på Visa uträkning för tidslinjen och uträkningen per station och timme.' },
      { kind: 'nyhet', text: 'Under Stationer & Fällor har varje stationstyp en sektion Produkter. Där väljer du vilka artiklar teknikern kan välja mellan vid utplacering, vilken som är förval och i vilken ordning de visas.' },
      { kind: 'andring', text: 'En tilläggsstation per år eller per månad som kunden redan har betalat kan inte byta stationstyp, tilläggsläge eller betalning. Formuläret visar vilket datum den är betald till. Produkt, position och övriga fält går att ändra som vanligt.' },
      { kind: 'buggfix', text: 'Byts produkten på en tilläggsstation räknas den interna kostnaden om till den nya produktens inköpspris. Tidigare låg det gamla priset kvar.' },
      { kind: 'andring', text: 'Guiden Tilläggsstationer är uppdelad per roll. Överst väljer du Tekniker, Koordinator, Faktureringsansvarig eller Admin och hamnar direkt i ditt avsnitt, med nya delar om produktval och låsta stationer.' },
      { kind: 'nyhet', text: 'Nya stationsikoner ritade efter produkterna ni använder, till exempel Rat Box, plåtstation på vägg, Chameleon, Aurotrap, A24 och avloppsfälla. Välj under Ikon i Stationer & Fällor: dagens fem knappar finns kvar och Alla ikoner fäller ned hela listan.' },
      { kind: 'nyhet', text: 'En produkt kan få en egen intern ikon med ikonknappen på produktraden. Personalen ser den i alla kartvyer, både utomhuskartan och planritningen, med stationsnumret i en liten bricka under. Kunderna ser allt som förut.' },
      { kind: 'nyhet', text: 'Handbokens guider har en innehållsförteckning även på mobilen och en knapp Innehåll som tar dig tillbaka när du har scrollat ned.' },
    ],
  },
  {
    version: '3.20.0',
    date: '2026-09-30',
    title: 'Varning när en betald tilläggsstation tas bort',
    items: [
      { kind: 'nyhet', text: 'Tar du bort en tilläggsstation som kunden redan har betalat för visas vilket datum den är betald till och med, att kunden inte får något tillbaka och att den inte faktureras från nästa period. Klicka igen för att ta bort den ändå.' },
      { kind: 'nyhet', text: 'Är tilläggsstationen inte fakturerad än står det i stället att den inte räknas med om den tas bort.' },
      { kind: 'andring', text: 'Guiden Tilläggsstationer beskriver varningen vid borttag, har en ny fråga om varför fakturan skapas innan tilläggen är beslutade och en luftigare tabell över vem som gör vad.' },
      { kind: 'buggfix', text: 'Lägg till i avtalet i Besluta tillägg gäller nu från avtalets nästa periodstart som förval, inte från idag. Tiden fram till dess betalas redan på ärendet, så kunden betalar inte samma tid två gånger.' },
      { kind: 'andring', text: 'Guiden Tilläggsstationer skriver ut vad som faktureras när ärendet stängs: tiden fram till avtalets nästa periodstart.' },
      { kind: 'andring', text: 'Kontrollformuläret i kontrollrundan har Flytta och Spara längst ned i full bredd och ett kryss för att stänga uppe till höger, så inget trycks ihop på mobilen. Med Hämta upp ikryssat heter knappen Spara och ta bort.' },
    ],
  },
  {
    version: '3.19.0',
    date: '2026-09-30',
    title: 'Ny guide om tilläggsstationer',
    items: [
      { kind: 'nyhet', text: 'Handboken har en ny guide om tilläggsstationer: vem gör vad, hela kedjan steg för steg med bilder på skärmarna, ett räkneexempel där du kan byta datum och timmar, och svar på vanliga frågor' },
    ],
  },
  {
    version: '3.18.1',
    date: '2026-09-30',
    title: 'Renare Ekonomi-flik för tillägg',
    items: [
      { kind: 'andring', text: 'Tilläggets kalkyl visas inte längre i ärendets Ekonomi-flik. Den finns kvar när tillägget beslutas i avtalskartan och på avtalet' },
    ],
  },
  {
    version: '3.18.0',
    date: '2026-09-30',
    title: 'Ett mail per återkommande schema',
    items: [
      { kind: 'andring', text: 'När ett återkommande schema läggs upp får teknikern ett enda mail med kund, adress, frekvens, dag, klockslag och antal tillfällen, i stället för en lista med varje tillfälle. Samma sak när schemat förlängs eller byter tekniker' },
      { kind: 'andring', text: 'Engångsärenden ger ett mail per ärende, även när flera bokas inom samma minuter' },
    ],
  },
  {
    version: '3.17.2',
    date: '2026-09-30',
    title: 'Återkommande kontroller ger datum igen',
    items: [
      { kind: 'buggfix', text: 'Återkommande kontroller gav 0 tillfällen med Varje vecka och Andra veckans dag. Nu läggs kontrollen på veckodagen i stället, och ett startdatum efter avtalsperiodens slut går inte längre att välja' },
    ],
  },
  {
    version: '3.17.1',
    date: '2026-09-30',
    title: 'Arbetstiden i tilläggets resultat',
    items: [
      {
        kind: 'buggfix',
        text: 'Tilläggets resultat över tid i avtalskartan räknar nu med arbetstiden för att hantera tilläggen - intäkt och intern kostnad per år från beslutet, så hittills, till avtalsslutet och brytpunkten stämmer',
      },
    ],
  },
  {
    version: '3.17.0',
    date: '2026-09-30',
    title: 'Tillägg bredvid avtalet',
    items: [
      { kind: 'nyhet', text: 'Tilläggsstationer i Ekonomi-fliken visar en tidslinje: vad kunden betalar nu för månaderna kvar till avtalets år och vad som gäller sedan, med pris per station på båda sidor' },
      { kind: 'nyhet', text: 'Arbetstid för att hantera tilläggen: teknikern anger timmar per år när nya tillägg sätts ut, priset kommer alltid från kundens timpris i prislistan' },
      { kind: 'nyhet', text: 'Besluta tillägg i avtalskartan visar vad teknikern satte ut, arbetstiden, tilläggets kalkyl och när det är betalt tillbaka. Välj Tillägg utöver avtalet eller Lägg till i avtalet' },
      { kind: 'andring', text: 'Tillägg faktureras alltid på en egen faktura i samband med årsfakturan, en rad per stationstyp, och slutar när avtalet slutar' },
      { kind: 'buggfix', text: 'Ärendets marginal räknas bara på ärendets egna rader, tilläggens utrustning drar inte längre ned den' },
    ],
  },
  {
    version: '3.16.0',
    date: '2026-09-29',
    title: 'Kontrollrapporten direkt i ärendet',
    items: [
      { kind: 'nyhet', text: 'Avslutade stationskontroller visar kontrollrapporten under Utförande i ärendet. Den laddas ned som PDF eller Excel och kan mejlas till kunden därifrån, utan att logga in som kunden' },
      { kind: 'buggfix', text: 'Sökfältet i schemat hittar nu även avtalsärenden, som stationskontroller och avtalsbesök, på ärendenummer, kundnamn eller kontaktperson' },
    ],
  },
  {
    version: '3.15.0',
    date: '2026-09-29',
    title: 'Enheter hanteras på kundkortet',
    items: [
      { kind: 'nyhet', text: 'Enheter läggs till, redigeras och avaktiveras direkt på kundkortets Enheter-flik. Användarkonton kund visar enheterna med en länk dit' },
      { kind: 'nyhet', text: 'Kundnumret hämtas från Fortnox på org.nr när en enhet eller ny kund läggs upp. Finns kunden inte i Fortnox skapas den där med nästa lediga nummer i kundgruppen, i stället för att numret skrivs in för hand' },
      { kind: 'andring', text: 'Enheter som är egna bolag visar sin Fortnox-status i kundlistan, och räknas med under Saknar Fortnox-nr när numret saknas' },
      { kind: 'andring', text: 'Indexera alla på avtalskartan tar med enhetsavtalen, kan lägga steget vid varje avtals nästa periodstart, räknar på premien som gäller vid datumet och hoppar över avtal som redan är indexerade' },
      { kind: 'andring', text: 'Enheternas kundnummer står i samma kolumn som huvudkontorets i kundlistan' },
      { kind: 'buggfix', text: 'Nya Fortnox-kundkort får bolagets juridiska namn, inte enhetsnamnet' },
    ],
  },
  {
    version: '3.14.5',
    date: '2026-09-27',
    title: 'Sökhistoriken hämtas in av sig själv',
    items: [
      { kind: 'andring', text: 'Historiken från Google Search Console hämtas nu in automatiskt i omgångar tills den är komplett, utan att någon behöver starta hämtningen' },
    ],
  },
  {
    version: '3.14.4',
    date: '2026-09-26',
    title: 'Sökdata från Google hämtas varje natt',
    items: [
      { kind: 'nyhet', text: 'Klick, visningar och placering i Googles sökresultat för begone.se hämtas automatiskt varje natt, per sida och per sökfråga, med historik 16 månader bakåt' },
    ],
  },
  {
    version: '3.14.3',
    date: '2026-09-26',
    title: 'Google-omdömen hämtas varje natt',
    items: [
      { kind: 'nyhet', text: 'Begones betyg och senaste omdömen på Google hämtas automatiskt varje natt, så att nya begone.se alltid kan visa aktuella omdömen' },
    ],
  },
  {
    version: '3.14.2',
    date: '2026-09-25',
    title: 'Teknikern syns på fakturan och Återställ skapar inga dubbletter',
    items: [
      { kind: 'buggfix', text: 'Ärenden där teknikern valdes för hand i Nytt ärende sparades utan teknikerns namn, så fakturan visade inte vem som utfört arbetet. Namnet sparas nu alltid, och de ärenden som saknade det är ifyllda' },
      { kind: 'buggfix', text: 'Återställ på en makulerad faktura som redan finns i Fortnox ger den tillbaka sin Fortnox-status och sitt nummer, i stället för att skapa ett nytt utkast med nytt nummer' },
    ],
  },
  {
    version: '3.14.1',
    date: '2026-09-25',
    title: 'Inkommen e-post syns på upphandlingen',
    items: [
      {
        kind: 'nyhet',
        text: 'Under Utfall och handlingar på varje upphandling listas nu inkommen e-post med avsändare, bilagor, AI:ns sammanfattning och brödtext. Ett felkopplat mejl flyttas till rätt upphandling eller till Osorterat, och bilagor och utlästa anbudsgivare följer med.',
      },
    ],
  },
  {
    version: '3.14.0',
    date: '2026-09-25',
    title: 'Upphandlingsbevakning på egen adress, säkrare avtalsklocka och anbudsstöd',
    items: [
      { kind: 'nyhet', text: 'Upphandlingsbevakningen har en egen adress, upphandling.begone.se, med egen inloggning och bara upphandlingarna. Menyposten Upphandlingar öppnar den i en ny flik' },
      { kind: 'andring', text: 'Avtalsklockan räknar slutdatum från avtalets start och avtalstid när den finns, visar hur datumet räknats och skriver "annons väntas nu" i stället för att lägga gamla avtal i ett passerat kvartal' },
      { kind: 'andring', text: 'Köpare som redan annonserat eller tilldelat en ny upphandling tas ur fönstret och visas med länk till den nya annonsen. Felträffar som lokalvård och hissar är bortfiltrerade och kan granskas längst ned i avtalsklockan' },
      { kind: 'nyhet', text: 'Under fliken Fråga kan du ställa frågor om marknaden i vanlig svenska och få svar med länkar till upphandlingarna' },
      { kind: 'nyhet', text: 'I anbudsverkstaden skriver knappen Skriv utkast ett förslag på svar per kvalitetskriterium ur vårt eget material. Bra svar sparas i anbudsbiblioteket och kan användas igen. Lärdomar från vunna och förlorade anbud visas under Marknad' },
    ],
  },
  {
    version: '3.13.0',
    date: '2026-09-24',
    title: 'Upphandlingar: bevakning, marknad och anbudskalkyl',
    items: [
      { kind: 'nyhet', text: 'Upphandlingar under Försäljning samlar alla offentliga upphandlingar inom skadedjur i Sverige från Mercell och TED, med poäng för hur väl de passar oss, sista anbudsdag och länk till annonsen' },
      { kind: 'nyhet', text: 'Varje upphandling har en egen sida med köparens historik, konkurrenterna, anbudskalkyl mot vår marginalmotor (golvpris, målpris och förväntat täckningsbidrag) och en anbudsverkstad med kravlista, prisbilaga och frågor till köparen' },
      { kind: 'nyhet', text: 'Ladda upp förfrågningsunderlaget så läser AI:n ut volymer, kriterier med vikter, skallkrav och vad som avgör affären. Handlingar efter tilldelning kan begäras ut direkt från sidan' },
      { kind: 'nyhet', text: 'Under Användarkonton (Personal) finns reglaget Upphandlingsansvarig. Den som slås på får åtkomst, notiser vid nya träffar och ett dagligt sammandrag på vardagsmorgnar' },
    ],
  },
  {
    version: '3.12.0',
    date: '2026-09-24',
    title: 'Tilläggsstationer med plustecken, stationer som står tätt sprids ut',
    items: [
      { kind: 'andring', text: 'Tilläggsstationer visas med ett litet plustecken i markörens kant i stället för en violett ring, både på kartan och på planritningen. Plustecknet syns även när stationen är kontrollerad eller markerad' },
      { kind: 'nyhet', text: 'Stationer som står så tätt att de täcker varandra sprids ut i en liten ring med en tunn linje till pricken där stationen faktiskt står. Alla går att trycka på, och linjerna försvinner när man zoomat in så att de får plats' },
      { kind: 'andring', text: 'Kartans förklaring ritar symbolerna som markörerna ser ut och förklarar linjen när någon grupp är utspridd' },
    ],
  },
  {
    version: '3.11.1',
    date: '2026-09-24',
    title: 'Tilläggsstationer på kartan och kundkortet',
    items: [
      { kind: 'buggfix', text: 'Kartans förklaring säger nu vad den violetta ringen betyder: stationen är ett tillägg utöver avtalet' },
      { kind: 'buggfix', text: 'Kundkortets utrustning visar vilken tekniker som satte ut stationen, i stället för "Okänd"' },
      { kind: 'buggfix', text: 'Pro rata-raden för tilläggsstationer räknar med rätt årspris per stationstyp, så ljusfällor får sitt eget pris' },
    ],
  },
  {
    version: '3.11.0',
    date: '2026-09-23',
    title: 'Ny version av sig själv',
    items: [
      { kind: 'nyhet', text: 'Portalen märker när en ny version finns, till exempel när appen öppnas igen efter en paus, och visar "Ny version finns" med en knapp för att ladda om' },
      { kind: 'nyhet', text: 'Vid nästa sidbyte hämtas den nya versionen av sig själv, aldrig mitt i ett formulär' },
      { kind: 'andring', text: 'Punkterna under Uppdateringar är märkta Nyhet, Ändring eller Buggfix' },
    ],
  },
  {
    version: '3.10.1',
    date: '2026-09-23',
    title: 'Uppdateringar fungerar på telefonen',
    items: [
      { kind: 'buggfix', text: 'Listan under Uppdateringar går att scrolla och stänga på mobilen, även i appläget' },
    ],
  },
  {
    version: '3.10.0',
    date: '2026-09-23',
    title: 'Portalen som app på mobilen',
    items: [
      { kind: 'nyhet', text: 'Under Mitt konto finns "Använd som app": lägg portalen på hemskärmen och kör den utan adressfält, med egen ikon' },
      { kind: 'nyhet', text: 'Android installerar direkt från knappen, iPhone får en kort guide till Dela-menyn' },
      { kind: 'nyhet', text: 'Ny version hämtas av sig själv vid nästa start - inga omladdningar mitt i arbetet' },
    ],
  },
  {
    version: '3.9.0',
    date: '2026-09-23',
    title: 'Tydligare kartor vid utplacering',
    items: [
      { kind: 'nyhet', text: 'Andra kunders stationer visas nedtonade på kartan när du placerar ut, så de inte blandas ihop med kundens egna' },
      { kind: 'nyhet', text: 'Knappen "Dölj andra kunder" på kartan stänger av dem helt - valet kommer ihåg sig' },
      { kind: 'nyhet', text: 'Fliken Karta följer den kund du håller på med och visar grannarna inom 500 meter nedtonade' },
      { kind: 'andring', text: 'Kundfiltret på fliken Karta är en kundväljare i stället för kryssrutor' },
    ],
  },
  {
    version: '3.8.0',
    date: '2026-09-21',
    title: 'Signerade avtal aktiveras själva',
    items: [
      'Ett avtal som signeras i Oneflow blir aktivt av sig självt och kundraden följer det riktiga avtalet',
      'Kundkortets tidslinje visar när kommande fakturor skapas och skickas',
      'Fortnox-verifieringen stämplas automatiskt ur kundspegeln',
      'Avtalskartan går ner i lugnt läge när fakturorna redan är planerade',
    ],
  },
  {
    version: '3.7.0',
    date: '2026-09-18',
    title: 'Fakturaplan och utrustning',
    items: [
      'Avtal som förlängs får rullande slutdatum och planeras förbi det gamla slutdatumet',
      'En passerad period kan registreras som fakturerad utanför portalen',
      'Kvar att betala hämtas från Fortnox, delbetalda fakturor får egen status',
      'Faktureringsansvariga får en notis när ett avtal signeras',
      'Utrustningssidan visar kundens alla stationer, med växeln Alla/Mina',
    ],
  },
  {
    version: '3.6.0',
    date: '2026-09-17',
    title: 'Fakturafliken på kundkortet',
    items: [
      'Fakturafliken delar upp årspremie, merförsäljning och avtal, och visar kommande fakturor',
      'Avtalskartan har fakturaplanen som eget steg och en markör i kundlistan',
      'Enhetskoden är fakturamärkningen och kontakten följer enheten',
      'Tilläggsstationer utan avtal syns som brickor att besluta',
    ],
  },
  {
    version: '3.5.0',
    date: '2026-09-15',
    title: 'Stationskarta som PDF',
    items: [
      'Kunden kan ladda ned stationskarta och stationsöversikt som PDF från kundportalen',
    ],
  },
  {
    version: '3.4.0',
    date: '2026-09-09',
    title: 'Avtalet har en källa för premien',
    items: [
      'Avtalstypen bär premien, § 4 visar andelar och trappan styr kolumnerna',
      'Kontrollschemat kommer ur § 3 och nästa faktura står på pappret',
      'Ramavtalet skrivs en gång och enheterna står i en bilaga',
      'Ekonomin har fått en egen läsyta med strukturerad historik och hopfällbara paragrafer',
    ],
  },
  {
    version: '3.3.0',
    date: '2026-09-08',
    title: 'Avtalskartan i tre lager',
    items: [
      'Pappret läser, panelen styr och pulsen visar hur avtalet mår',
      'Ronden visas som en svärm på ärendefliken - en rad per enhet på gemensam tidsaxel',
      'Obeslutade tilläggsstationer letar upp faktureringsansvarig och kan beslutas samlat per avtal',
    ],
  },
  {
    version: '3.2.0',
    date: '2026-09-05',
    title: 'Stationstyper med produkt och pris',
    items: [
      'Varje stationstyp har produkt och pris, tilläggsstationer faktureras i tre lägen',
      'Kundens prislista styrs av avtalskartan',
      'Varaktig utrustning bokförs som engångskostnad och all marginal räknas i en motor',
      'Tekniker kan avsluta ärenden med faktura och kunder ser inga inköpspriser',
    ],
  },
  {
    version: '3.1.0',
    date: '2026-09-03',
    title: 'Tilläggsstationer och kundpriser',
    items: [
      'Tilläggsstationer kan betalas på tre sätt och teknikern väljer vid utsättningen',
      'Avtalade kundpriser på artiklar följer med till fakturan med låst tjänst och specifikation',
      'Engångskunder får kundnummer från Fortnox via en spegel som synkas var tionde minut',
      'Privatpersoner får priser inklusive moms på fakturautkasten',
    ],
  },
  {
    version: '3.0.0',
    date: '2026-09-02',
    title: 'Avtalskartans motor',
    items: [
      'Avtalsbladet har fått § 7 Premie, § 8 Referenser och § 9 Löptid, och avtalet är källan till årspremiefakturan',
      'Besök per enhet, optioner och bevakning planeras ur avtalet',
      'Ingår i avtalet, katalog, arkiv och ångra på avtalskartan',
      'Fakturering kan pausas per avtal och kundkortsavtal nollas när kunden fått ett riktigt avtal',
    ],
  },
  {
    version: '2.4.0',
    date: '2026-09-01',
    title: 'Kundansvarig och prislistor',
    items: [
      'Kundansvarig sätts på avtalet i Avtalskartan och följer avtalets omfattning',
      'Prislista, avtalstyp och säljare från avtalet speglas till kundens inställningar',
      'Artikelväljaren visar alla artiklar och kan lägga till en hel kategori i taget',
    ],
  },
  {
    version: '2.3.0',
    date: '2026-08-31',
    title: 'Tilläggsstationer',
    items: [
      'Stationer utöver avtalet kan placeras, märkas och faktureras - både etablering och per kontrollrunda',
      'Preparat kommer ihåg sig per station till nästa kontroll och arbetsrapporten fylls i automatiskt',
      'Etableringsärenden går inte längre att avsluta utan placerade stationer',
      'Enhetens egna uppgifter visas i ärendemodalen med val av rätt avtal',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-08-30',
    title: 'Säkrad åtkomst till systemets API:er',
    items: [
      'Alla API-anrop kräver nu inloggning och rätt behörighet',
      'Kunder och enheter kan bara nå sina egna uppgifter',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-08-28',
    title: 'Besök och provisioner',
    items: [
      'Besöket är nu en egen post - flera tekniker kan dela på samma ärende med provision per besök',
      'Provisionen frigörs i takt med att kunden betalar fakturan',
      'Kunden anger adress, märkning och enhet direkt i serviceanmälan',
      'Kundkortet visar inloggningsrytm, täckning och kontohistorik',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-08-26',
    title: 'Fakturering 2.0 och Provisioner 2.0',
    items: [
      'Faktureringen har fått arbetskö, färgsatt status och egen arkivvy',
      'Faktureringsansvarig kvitterar innan fakturan kan skickas till Fortnox',
      'Rabatt och provision visas i godkännandet, betalvillkor räknas från sändningen',
      'Provisioner samlas till en utbetalning per tekniker och månad',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-08-25',
    title: 'Fakturamodal och ärendehistorik',
    items: [
      'Fakturamodalen visar prisavstämning, besökstidslinje och hela fakturakedjan',
      'Ärendehistoriken ger en ny tekniker full besökskontext med fakturor och betalstatus',
      'Avtalskunder utan rumsnummer får en vaktrondsvy i stället för rumsdesignen',
      'Ärenden kan öppnas direkt i schemat från kundkortet',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-08-24',
    title: 'Rumsanalys',
    items: [
      'Nytt fält Rum nr för kunder med boendeverksamhet',
      'Kundkortet visar statistik per rum och pekar ut problemrum efter frekvens och riktning',
      'Grundorsaksbokning förifyller tjänsten och föreslår rätt tekniker',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-08-21',
    title: 'Intäktsmodell och säljare',
    items: [
      'En gemensam intäktsmodell för portalen och historiken - inga dubbelräknade ärenden',
      'Avtalspremien tillhör säljaren och ärendet teknikern',
      'Säljare kan sättas direkt på avtalskartan',
      'Svenskt datumformat i hela portalen',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-08-20',
    title: 'Avtalskartan',
    items: [
      'Avtal visas som dokument med drag och släpp för vilka enheter som omfattas',
      'Tjänster, interna kostnader och marginal syns direkt på avtalet',
      'Avtal kan sägas upp, avslutade avtal ligger kvar synliga',
      'Kontrollbesök och scheman kopplas till rätt avtal',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-08-19',
    title: 'Ny kundvy och utrustningssida',
    items: [
      'Kundsidan har byggts om med avtalskort, tidslinje och faktureringskedja',
      'Ny listvy med grupper och snabbpanel utan paginering',
      'Egen flik för Åtkomst och konton per kund',
      'Utrustningssidan har fått tabbar för Kunder, Karta och Kontroller med sökbara kundrader',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-08-18',
    title: 'Dokumentsignering',
    items: [
      'Master-detail-arbetsyta med prioriterad kö för avtal och offerter',
      'Statistikvy med djupanalys och jämförelse mellan tekniker',
      'Konversationen synkar från Oneflow och ursprungsärendet länkas i panelen',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-08-17',
    title: 'Rapporter enligt dokumentstandarden',
    items: [
      'Saneringsrapporten och ärenderapporten följer företagets dokumentstandard',
      'Ärendets bilder följer med i saneringsrapporten',
      'Schemat visar beläggning uppdelad på engångskunder och avtalskunder',
      'Tekniker kan bytas och fördelas på scheman med kontroll mot krockar',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-08-12',
    title: 'Avtalstillägg och rabattgodkännande',
    items: [
      'Tekniker kan lägga till en tjänst i avtalet från fältet - pro rata nu, höjd årspremie sedan',
      'Rabatter kräver motivering och godkännande av ansvarig',
      'Ärendemodalerna har designats om för avtal, privat och företag',
      'Avtalshistoriken visas som tidslinje på kundkortet',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-08-11',
    title: 'Intranät och handbok',
    items: [
      'Nytt intranät med start, anslag, kontakter, KMA och handbok',
      'Policys kräver läskvittens och visar vem som kvitterat vilken version',
      'Interaktiva guider för prissättning, fakturering, ärendetyper och schema',
      'Mitt konto för profil och byte av lösenord i alla rollvyer',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-08-10',
    title: 'Ljust läge och incidentflöde',
    items: [
      'Ljust läge finns i hela systemet och väljs per användare',
      'Portalroller kan kombineras fritt med växlare mellan vyerna',
      'ISO-utredningsflöde för incidenter med grundorsak, åtgärd och uppföljning',
      'Mottagare för tillbud och olyckor ställs in direkt på personkorten',
    ],
  },
]

/** Senaste versionen - används för att avgöra om användaren har osedda uppdateringar */
export const LATEST_VERSION = CHANGELOG[0]?.version ?? ''
