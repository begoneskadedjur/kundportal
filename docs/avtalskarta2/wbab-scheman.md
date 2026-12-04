# WBAB:s scheman mot avtalets takt (torrkörning)

Framtaget 2026-12-05. Ingenting är ändrat. Skript: `supabase/scripts/avtalskarta2_wbab_scheman_kvartal.sql` (`v_torr = true`; en skarp körning stoppas medvetet i skriptet).

## Läget
Det sammanslagna avtalet "Skadedjursavtal GNU 2026/60" (d86fbf4e) och alla tre delarna säger varje kvartal. Av 31 aktiva scheman går 2 varje kvartal (Pos. 1, Avfallsanläggningar) och 29 varje halvår (1 i Pos. 1, 1 i Pos. 2, 27 i Pos. 3). Halvårsschemana har 87 framtida besök, 0 genomförda, 5 passerade som inte är klarmarkerade och 4 makulerade. Två tekniker berörs.

## Vad en rättning skulle göra
- Frekvensen ändras från varje halvår till varje kvartal på 29 scheman.
- Befintliga besök och datum rörs inte. Halvårsbesöken ligger redan i varannan kvartalsperiod räknat från schemats startdag, så bara kvartalen däremellan får nya besök.
- 96 nya besök (ärende och kontrollrunda per besök) från i dag till schemats slut (2028-06-29 eller 2028-06-30).
- 8 av dem gäller pågående kvartal som i dag saknar besök (7 scheman med start 2026-08-27 till 2026-08-31 vars kvartal slutar 2027-02-26/27, och Getbo Vattenverk vars kvartal slutar 2026-12-16). De skulle läggas från 2026-12-07 och framåt. Getbo får dessutom ett besök 2026-12-23 för nästa kvartal, eftersom schemat saknar besök före 2027-03-17.

Nya besök per månad (idealdatum):

| Månad | Besök |
|---|---|
| 2026-12 | 9 |
| 2027-05 | 2 |
| 2027-06 | 27 |
| 2027-11 | 7 |
| 2027-12 | 22 |
| 2028-05 | 7 |
| 2028-06 | 22 |

Per tekniker: Hans Norman 76 besök (cirka 80,5 timmar på plats), Liam Norman 20 besök (cirka 22 timmar). Toppen är juni 2027 (Hans 23 besök, 25 timmar), december 2027 (22 besök) och juni 2028 (22 besök), eftersom de flesta schemana startar 2027-03-01 och då får sitt mellankvartal 2027-06-01, 2027-12-01 och 2028-06-01. De flesta idealdatumen hamnar samma dag (förmiddag 09:00), så schemaguiden skulle sprida dem över dagarna efter krockkontroll. Restid ingår inte i timmarna.

## Skillnad mot appen
Skriptet räknar schemaguidens idealdatum (dagmönster och röda dagar). Generatorn i appen flyttar också vid krock med teknikerns bokningar, frånvaro och arbetstider, så verkliga datum kan hamna några dagar senare inom samma kvartal. Kolumnen `bokat_samma_dag` i rapporten visar hur mycket teknikern redan har bokat den dagen.

## Om rättningen ska göras
Den görs genom appens schematjänst (`recurringScheduleService`), inte i SQL, så att varje besök får ärende, ärendenummer, stationsantal och krockkontroll som vanligt. Beslut som behövs:
1. Ska de 8 besöken i pågående kvartal bokas nu (december 2026 till februari 2027), eller börjar kvartalstakten vid nästa hela kvartal?
2. Ska juni- och decembertopparna jämnas ut (till exempel genom att flytta schemanas startdag i kvartalet), eller får guiden sprida besöken inom kvartalet?
3. Behåller varje schema sin tekniker (Hans Norman får 76 av de 96 nya besöken), eller fördelas de nya besöken?
