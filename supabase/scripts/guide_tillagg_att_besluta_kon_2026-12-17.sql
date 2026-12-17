-- 3.161.0 (2026-12-17): Tillägg att besluta går inte att missa. Guidetexterna i intranet_documents.
-- EJ KÖRD. Körs först efter Christians ja. Ingen schemaändring, bara intranet_documents.
--
-- Modulen (skärmarna) är redan ändrad i koden:
--   src/pages/shared/intranet/guider/guide-besluta-tillagg-kontor.tsx  (steg 1: klockans sektion
--   Att besluta med knappen Besluta i stället för en vanlig notis)
-- Texterna nedan ska följa skärmen och det nya beteendet:
--   guide-besluta-tillagg-kontor  var, kortsvar, steg 1, ett felsök och bra att veta.
--   guide-avtalsfakturor-kontor   gruppen Tillägg att besluta överst i Avtalskunder (bra att veta, punkt 2).
--
-- Idempotent: varje ändring görs bara när den gamla texten finns kvar.

begin;

-- ─── 1. Besluta tilläggsstationer och skapa fakturan ───────────────────────

update public.intranet_documents
set content = replace(replace(replace(replace(replace(replace(content::text,
      -- intro.var
      '"var": "Notisen N tilläggsstationer att besluta, eller kundkortet › Översikt › Att göra › Tillägg att besluta"',
      '"var": "Klockan › Att besluta, Fakturering › Tillägg att besluta, eller kundkortet › Översikt › Att göra"'),
      -- kortsvar
      '"text": "Tryck på notisen, så öppnas rutan Besluta tillägg i kundkortet.',
      '"text": "Tryck [[Besluta|kund.beslut]] under Att besluta i klockan eller i Fakturering, så öppnas rutan Besluta tillägg.'),
      -- steg 1
      '"text": "Tryck på notisen 2 tilläggsstationer att besluta · Exempel AB."',
      '"text": "Öppna klockan. Under Att besluta står 2 tilläggsstationer att besluta · Exempel AB. Tryck [[Besluta|kund.beslut]]."'),
      -- felsök: nytt första svar om notisen som inte går att markera läst
      '"items": [{"svar": "Ingen faktura skapas direkt.',
      '"items": [{"svar": "Notisen ligger kvar under Att besluta tills tilläggen är beslutade. Att öppna den eller trycka Läs alla tar inte bort den. Den försvinner av sig själv när någon av de faktureringsansvariga har beslutat.", "fraga": "Notisen går inte att markera som läst"}, {"svar": "Ingen faktura skapas direkt.'),
      -- felsök: högst fem, Försök igen (sällsynt) får ge plats
      ', {"svar": "Ett av besluten kunde inte sparas. De som blev klara ligger kvar beslutade. Tryck [[Försök igen]] för att fortsätta med resten.", "fraga": "Knappen heter Försök igen"}',
      ''),
      -- bra att veta, första punkten
      '"Samma ruta öppnas från notisen, från raden Tillägg att besluta under Att göra, från Besluta tillägg i § 3 och från Kräver åtgärd i kundlistan."',
      '"Samma ruta öppnas från Att besluta i klockan, från Tillägg att besluta överst i Fakturering (Avtalskunder och Merförsäljning Avtal), från Att göra och § 3 i kundkortet och från Kräver åtgärd i kundlistan. Har tillägget väntat två arbetsdagar får alla faktureringsansvariga ett mejl. Efter fem arbetsdagar syns det på koordinatorns startsida."'
    )::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-besluta-tillagg-kontor'
  and content::text like '%"var": "Notisen N tilläggsstationer att besluta, eller kundkortet › Översikt › Att göra › Tillägg att besluta"%';

-- ─── 2. Skicka avtalsfakturor i tid ────────────────────────────────────────

update public.intranet_documents
set content = replace(content::text,
      'Väntar på beslut går inte att godkänna förrän premien är bekräftad i avtalskartan."',
      'Väntar på beslut går inte att godkänna förrän premien är bekräftad i avtalskartan. Tillägg att besluta (gul) står överst när tilläggsstationer väntar: tryck [[Besluta|kund.beslut]] i raden, så skapas fakturan och hamnar i schemat för godkännande."')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-avtalsfakturor-kontor'
  and content::text like '%Väntar på beslut går inte att godkänna förrän premien är bekräftad i avtalskartan."%'
  and content::text not like '%Tillägg att besluta (gul)%';

commit;
