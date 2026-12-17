-- Guiderna för rapporter till flera mottagare (3.157.0, 2026-12-17).
-- Arket Skicka till kund? har en mottagarlista: kontaktpersonen förifylld, fler läggs till
-- med fältet och Lägg till eller under Tidigare mottagare hos kunden. Ett mejl till alla,
-- högst 10. Skicka till kund i Klart går att trycka även utan e-post i ärendet.
-- Skärmarna: guider/_rapporter.tsx, guide-kontrollrapport.tsx, guide-skicka-rapport-efterhand.tsx,
-- guide-fakturering.tsx och guide-utfora-arende.tsx.
--  1. guide-kontrollrapport: förvaltaren läggs till direkt i arket i Klart. Kortsvar, visning
--     (i synk med VISNING i TSX), felsök, bra att veta, övning och quizfrågan om förvaltaren.
--  2. guide-skicka-rapport-efterhand: kortsvar, visningens steg 5 och 6, felsök om adressen,
--     bra att veta och quizförklaringen.
--  3. guide-fakturering: visningens sista steg (arket med mottagarna).
--  4. guide-utfora-arende: visningens steg 5 (knappen öppnar arket) och felsök om
--     Kontaktpersonen saknar e-post.
-- Idempotent: jsonb_set med fasta värden och villkor på strukturen.

-- 1. Skicka kontrollrapporten till kunden ────────────────────────────────

update public.intranet_documents
set content = jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(content,
      '{1,text}', to_jsonb('När kontrollen är klarmarkerad visar steget Klart rutan Rapporten är klar. Tryck [[Skicka till kund|rapport.skicka]], kontrollera mottagarna och tryck [[Skicka|rapport.skicka]]. Ska fler ha rapporten, till exempel förvaltaren, lägger du till dem i samma ruta och alla får ett mejl. Kunden hittar samma rapport i sin portal under Rapporter.'::text)),
      '{2,steg}', $json$[
        {"text":"Tryck [[Skicka till kund|rapport.skicka]] i rutan Rapporten är klar i steget Klart. Under knappen står kundens adress.","ser":"Frågan Skicka till kund? visar Kontrollrapporten för ärendenumret skickas till: och kundens adress i listan. Under listan finns ett fält och [[Lägg till|allman.plus]]."},
        {"text":"Ska fler ha rapporten, till exempel förvaltaren: tryck i fältet under adressen och skriv deras adress.","ser":"Adressen står i fältet."},
        {"text":"Tryck [[Lägg till|allman.plus]].","ser":"Adressen läggs i listan och det står skickas i ett mejl till 2 mottagare:. En fel adress tar du bort med krysset på raden."},
        {"text":"Kontrollera mottagarna och tryck [[Skicka|rapport.skicka]].","ser":"Notisen Kontrollrapporten skickad till och båda adresserna visas. Rutan visar Kontrollrapporten är skickad och Skickad till båda adresserna."},
        {"text":"Du kan också skicka från steget Rapport: tryck på ikonen för steget Rapport i stegraden, den tredje från vänster.","ser":"Steget Rapport visar Arbetsrapport och kortet Kontrollrapport med Kontrollrunda avslutad och knapparna PDF, Excel och Skicka till kund."},
        {"text":"Tryck [[Skicka till kund]] i kortet.","ser":"Mottagare öppnas med kundens adress i listan, samma fält med Lägg till och knappen Skicka."},
        {"text":"Lägg till fler mottagare om det behövs och tryck [[Skicka]]. Tryck sedan [[Bekräfta och skicka]].","ser":"Först visas frågan Skicka kontrollrapporten som PDF till och adresserna. Efter Bekräfta och skicka visas notisen Kontrollrapporten skickad till och adresserna. Alla får rapporten som PDF i samma mejl."}
      ]$json$::jsonb),
      '{3,items}', $json$[
        {"fraga":"Rutan Rapporten är klar eller kortet Kontrollrapport syns inte","svar":"De visas först när kontrollrundan är klarmarkerad. Gå till steget Arbetet och klarmarkera rundan."},
        {"fraga":"Det står Ingen e-post i ärendet, lägg till mottagare","svar":"Kunden saknar kontakt-e-post i kundregistret. Tryck [[Skicka till kund|rapport.skicka]] ändå, skriv adressen i fältet och tryck [[Lägg till|allman.plus]]. Be koordinatorn lägga in adressen på kunden så att den finns nästa gång."},
        {"fraga":"Det står Ange en giltig e-postadress.","svar":"Adressen i fältet saknar något, till exempel @ eller punkt. Rätta den eller töm fältet, så går Skicka att trycka på."},
        {"fraga":"Tidigare mottagare hos kunden syns inte","svar":"Där står adresser som rapporter har skickats till hos samma kund från och med 2026-12-17. Äldre utskick finns inte med. En adress som redan står i listan visas inte där."},
        {"fraga":"Kunden säger att mejlet inte kom","svar":"Rapporten skickas från noreply@begone.se. Be kunden titta i skräpposten. Bilagor över 8 MB skickas inte, ladda då ned PDF:en och skriv en ticket till rollen Koordinator."}
      ]$json$::jsonb),
      '{4,items}', $json$[
        "Kunden hittar samma rapport själv i sin portal under Rapporter, fliken Kontrollrapporter, som PDF eller Excel.",
        "Rapporten skickas aldrig av sig själv. Skicka inte nu fäller ihop rutan i Klart. Rapporten finns sedan under Rapporter, där du kan skicka eller ladda ned den när du vill.",
        "Rutan i Klart har också Ladda ned PDF, Ladda ned Excel och Skicka till mig, som går till din egen e-post. I Skicka till kund? går ett mejl till alla mottagare, högst 10. Mottagarna gäller bara utskicket, kundregistret ändras inte.",
        "Svar från kunden går till info@begone.se, inte till dig. Utskicket syns i ärendets Kommunikation som Kontrollrapport skickad till och adresserna.",
        "I Ärendets verktyg uppe till höger leder Kontrollrapport också till steget Rapport."
      ]$json$::jsonb),
      '{5,uppdrag}', to_jsonb('Skicka kontrollrapporten för Brf Exempelgården till både kunden, info@exempelgarden.se, och förvaltaren, forvaltning@exempelgarden.se, i samma mejl.'::text)),
      '{6,fragor,2}', $json${"fraga":"Kunden vill att förvaltaren också får rapporten. Vad gör du?","alternativ":["Lägger till förvaltarens adress i Skicka till kund? och trycker Skicka","Skickar rapporten två gånger, en gång per adress","Ändrar kundens e-post i kundregistret"],"ratt":0,"forklaring":"Lägg till förvaltaren under kundens adress, så går ett mejl till båda. Mottagarna gäller bara utskicket och kundregistret ändras inte."}$json$::jsonb),
    source_updated_at = now()
where slug = 'guide-kontrollrapport'
  and content->1->>'type' = 'kortsvar'
  and content->2->>'type' = 'visning'
  and jsonb_array_length(content->2->'steg') = 7
  and content->3->>'type' = 'felsok'
  and content->4->>'type' = 'bra'
  and content->5->>'type' = 'ovning'
  and content->6->>'type' = 'quiz'
  and jsonb_array_length(content->6->'fragor') = 3;

-- 2. Skicka en rapport i efterhand ───────────────────────────────────────

update public.intranet_documents
set content = jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(content,
      '{1,text}', to_jsonb('Under Rapporter står dina avslutade ärenden med rapporten. Tryck [[Skicka|rapport.skicka]] på raden, välj Till kunden, kontrollera mottagarna och tryck [[Skicka|rapport.skicka]]. Fler mottagare lägger du till i samma ruta. [[Ladda ned|rapport.ladda]] ger dig PDF:en. Inget skickas av sig självt.'::text)),
      '{2,steg,4,ser}', to_jsonb('Frågan Skicka till kund? visar mottagarna rapporten går till, med ett fält för att lägga till fler. Inget är skickat än.'::text)),
      '{2,steg,5,text}', to_jsonb('Kontrollera mottagarna och tryck [[Skicka|rapport.skicka]].'::text)),
      '{2,steg,5,ser}', to_jsonb('Notisen Rapporten skickad till Anna Exempel visas. Kunden får rapporten som PDF.'::text)),
      '{3,items,1}', $json${"fraga":"Adressen är fel, eller det står Ingen e-post i ärendet, lägg till mottagare","svar":"Mottagarna börjar med ärendets kontaktperson. Är adressen fel: tryck krysset på raden, skriv rätt adress i fältet och tryck [[Lägg till|allman.plus]]. Saknas adress: skriv den i fältet. Mottagarna gäller bara det utskicket, ärendet ändras inte. Ska adressen rättas på ärendet: öppna ärendet, på datorn med [[Öppna ärendet|arende.arende]] i panelen, i telefonen under Mina ärenden, Avslutade. För en kontrollrapport kommer adressen från kundkortet, be koordinatorn rätta den."}$json$::jsonb),
      '{4,items,1}', to_jsonb('Inget skickas av sig självt. Till kunden frågar alltid Skicka till kund? och visar mottagarna först. Till mig skickar direkt till din egen e-post.'::text)),
      '{4,items,3}', to_jsonb('På datorn finns Ladda ned Excel för kontrollrapporter. Fler mottagare, till exempel en förvaltare, lägger du till i frågan Skicka till kund? eller i panelens fält under Skicka till kund. Ett mejl går till alla, högst 10. Tidigare mottagare hos kunden visar adresser som fått rapporter hos samma kund sedan 2026-12-17.'::text)),
      '{6,fragor,2,forklaring}', to_jsonb('Frågan visar mottagarna. Rapporten skickas när du trycker Skicka där.'::text)),
    source_updated_at = now()
where slug = 'guide-skicka-rapport-efterhand'
  and content->1->>'type' = 'kortsvar'
  and content->2->>'type' = 'visning'
  and jsonb_array_length(content->2->'steg') = 7
  and content->3->>'type' = 'felsok'
  and content->3->'items'->1->>'fraga' like 'Adressen är fel%'
  and content->4->>'type' = 'bra'
  and jsonb_array_length(content->4->'items') = 5
  and content->6->>'type' = 'quiz'
  and jsonb_array_length(content->6->'fragor') = 3;

-- 3. Stäng ärendet eller bara besöket ────────────────────────────────────

update public.intranet_documents
set content = jsonb_set(content,
      '{2,steg,6,ser}', to_jsonb('Frågan Skicka till kund? visar kundens adress. Ska fler ha rapporten: skriv adressen i fältet och tryck [[Lägg till|allman.plus]]. Tryck [[Skicka|rapport.skicka]], så får alla rapporten i ett mejl. Vill du vänta: tryck Avbryt och sedan Skicka inte nu. Rapporten finns kvar under Rapporter.'::text)),
    source_updated_at = now()
where slug = 'guide-fakturering'
  and content->2->>'type' = 'visning'
  and jsonb_array_length(content->2->'steg') = 7
  and content->2->'steg'->6->>'text' like 'Tryck [[Skicka till kund|rapport.skicka]]%';

-- 4. Gör ett besök steg för steg ─────────────────────────────────────────

update public.intranet_documents
set content = jsonb_set(jsonb_set(content,
      '{2,steg,4,ser}', to_jsonb('Ärendet sparas först. Frågan Skicka till kund? visar familjens adress, och fler mottagare kan läggas till. Tryck [[Skicka|rapport.skicka]]. Det står Rapporten skickad till Familjen Exempel och under knapparna vilken version som är skickad till kund.'::text)),
      '{3,items,2,svar}', to_jsonb('Du kan skicka ändå. Tryck på knappen Skicka till och kundens namn, skriv adressen i fältet i Skicka till kund? och tryck [[Skicka|rapport.skicka]]. Adressen gäller bara utskicket. Ska den sparas på ärendet: skriv den under Kontaktinformation i steget Framme.'::text)),
    source_updated_at = now()
where slug = 'guide-utfora-arende'
  and content->2->>'type' = 'visning'
  and jsonb_array_length(content->2->'steg') = 7
  and content->3->>'type' = 'felsok'
  and content->3->'items'->2->>'fraga' = 'Det står Kontaktpersonen saknar e-post';
