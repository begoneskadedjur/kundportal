-- Rättning av 20261203_forsaljning_klassa.sql: PostgREST kör med pg-safeupdate, som nekar UPDATE utan
-- WHERE. Två uppdateringar av den tillfälliga tabellen t_x får `where true`. I övrigt oförändrad.

-- Försäljning och marknad, steg 2: forsaljning_klassa() klassar varje ej makulerad Fortnox-faktura från
-- 2026-02-02 och skriver forsaljning_fakturaklass. Överförd från avstämningens klassa.mjs (2026-12-02),
-- regel för regel, med två tillägg: kundmärkningen (forsaljning_kundmarkning) går före textreglerna,
-- och kundgrupp/kundtyp läses ur customer_groups nummerserier.
--
-- Grupper (i den ordning reglerna prövas, krediter först undantagna):
--   ovrigt               "Bonusmodel" i rader, anmärkning eller ert ordernummer.
--   avtal_nytt/_lopande  Portalens avtalsfaktura (invoice_type contract). Nytt = första fakturan på ett
--                        portalavtal som inte är inlagt i efterhand, signerat högst 92 dagar före (31 efter
--                        tillåts) och utan förnyelsetext. Nytt hos befintlig avtalskund märks.
--   avtal_lopande        Fortnox avtalsfakturering (AGREEMENTINVOICE).
--   engang_ramkund       Arbetsorder (AO 123456, "Arbetsorder 0...") på raderna eller kunden märkt ramkund,
--                        och inte en avtalsavgift skapad i Fortnox.
--   merforsaljning       Portalens adhoc-faktura på avtalskundens ärende (cases) eller avtal.
--   avtal_nytt/_lopande  Skapad i Fortnox med avtalstext (premie, förnyelse, hyra av stationer, ...).
--   merforsaljning       Kunden är avtalskund vid fakturadatum: signerat portalavtal, tidigare avtalsfaktura
--                        i Fortnox eller märkt avtal_i_fortnox.
--   engang_aterkommande  Faktura (ej samma ärende) eller portalkund mer än 45 dagar före affärens start.
--   engang_ny            Annars. Före 2026-04-01 osäker (Fortnox-historiken börjar 2026-02-02).
-- Krediter får originalfakturans grupp ("Kreditering av fakturanummer N", annars samma kund och belopp,
-- annars kundens senaste faktura). Hittas inget original klassas krediten som en egen faktura.

create or replace function public.forsaljning_klassa()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_start constant date := date '2026-02-02';
  c_re_avtal constant text := '(premie|skadedjursavtal|avtal |avtal$|enligt avtal|förnyelse|förlängning|hyra gnagarstation|månadskostnad|per station och månad|kontrolleras veckovis|plåtstation)';
  c_re_ao constant text := '\yAO ?\d{6}|arbetsorder \d';
  c_re_forny constant text := '(förnyelse|förlängning|premiejuster|indexering)';
  c_re_bonus constant text := 'bonusmodel';
  c_re_kredref constant text := 'kreditering av faktura(?:nummer|nr)?\s*(\d{1,15})';
  x record;
  v_orig bigint;
  v_c record;
  v_pc record;
  v_g text;
  v_skal text;
  v_avtal uuid;
  v_befintlig boolean;
  v_osaker boolean;
  v_ny boolean;
  v_sd date;
  v_affar date;
  v_tidig date;
  v_pcust timestamptz;
  v_m text[];
  v_ak text;
  v_nu timestamptz := now();
  v_antal int;
  v_borttagna int;
  v_per_grupp jsonb;
begin
  drop table if exists pg_temp.t_p, pg_temp.t_x, pg_temp.t_forsta, pg_temp.t_kund, pg_temp.t_pc, pg_temp.t_spar;

  -- Portalens fakturor per Fortnox-dokumentnummer (F-1234 och 1234 är samma)
  create temp table t_p on commit drop as
  select i.id, regexp_replace(i.fortnox_document_number, '^F-?', '', 'i') as doknr, i.status, i.invoice_type,
         i.contract_id, i.case_id, i.created_at
  from public.invoices i
  where i.fortnox_document_number is not null;
  create index on t_p (doknr);

  -- Fakturorna med portalkoppling och textflaggor
  create temp table t_x on commit drop as
  with bas as (
    select f.dokumentnummer as nr, f.fakturadatum as datum, f.kundnummer as kund, f.netto, f.kredit,
           f.fakturatyp as typ, coalesce(f.ert_ordernummer, '') as ordernr,
           coalesce((select string_agg(e->>'beskrivning', ' ; ' order by n)
                     from jsonb_array_elements(f.rader) with ordinality r(e, n)
                     where coalesce(e->>'beskrivning', '') <> ''), '')
             || ' ' || coalesce((regexp_split_to_array(coalesce(f.anmarkning, ''), 'Med v.nlig h.lsning', 'i'))[1], '') as txt,
           row_number() over (order by f.fakturadatum, f.dokumentnummer) as ord
    from public.fortnox_fakturor f
    where not f.makulerad and f.fakturadatum >= c_start
  ),
  pp as (
    select b.nr,
           array_agg(tp.id order by tp.created_at, tp.id) filter (where tp.id is not null) as p_alla,
           array_agg(tp.id order by tp.created_at, tp.id) filter (where tp.id is not null and tp.status is distinct from 'cancelled') as p_ok
    from bas b left join t_p tp on tp.doknr = b.nr::text
    group by b.nr
  )
  select b.*,
         coalesce(pp.p_alla, '{}'::uuid[]) as p_alla,
         coalesce(case when cardinality(pp.p_ok) > 0 then pp.p_ok else pp.p_alla end, '{}'::uuid[]) as p,
         false as portal, null::uuid as ci_forsta_avtal, false as har_ci, null::uuid as ci_avtal,
         false as har_adhoc, null::uuid as adhoc_arende, null::uuid as adhoc_avtal, null::timestamptz as pc_skapad,
         '{}'::uuid[] as arenden, '{}'::uuid[] as arenden_alla, false as portal_avtalsfaktura,
         b.txt ~* c_re_avtal as avtalsord, b.txt ~* c_re_ao as ao, b.txt ~* c_re_forny as forny,
         (b.txt || ' ' || b.ordernr) ~* c_re_bonus as bonus,
         exists (select 1 from public.forsaljning_kundmarkning m where m.kundnummer = b.kund and m.markning = 'avtal_i_fortnox') as mark_avtal,
         exists (select 1 from public.forsaljning_kundmarkning m where m.kundnummer = b.kund and m.markning = 'ramkund') as mark_ram,
         null::text as g, null::text as skal, null::uuid as avtal_id, false as befintlig, false as osaker, false as ny_kund,
         null::bigint as orig, false as gissad, false as sparad, null::uuid as inquiry, false as ads, null::uuid as offert
  from bas b left join pp on pp.nr = b.nr;
  create index on t_x (kund, datum);
  create index on t_x (nr);

  update t_x set
    portal = cardinality(p_alla) > 0,
    ci_forsta_avtal = (select tp.contract_id from unnest(t_x.p) with ordinality u(id, n) join t_p tp on tp.id = u.id
                       where tp.contract_id is not null and tp.invoice_type = 'contract' order by u.n limit 1),
    har_ci = exists (select 1 from unnest(t_x.p) u(id) join t_p tp on tp.id = u.id where tp.invoice_type = 'contract'),
    ci_avtal = (select tp.contract_id from unnest(t_x.p) with ordinality u(id, n) join t_p tp on tp.id = u.id
                where tp.invoice_type = 'contract' order by u.n limit 1),
    har_adhoc = exists (select 1 from unnest(t_x.p) u(id) join t_p tp on tp.id = u.id where tp.invoice_type = 'adhoc'),
    adhoc_arende = (select tp.case_id from unnest(t_x.p) with ordinality u(id, n) join t_p tp on tp.id = u.id
                    where tp.invoice_type = 'adhoc' order by u.n limit 1),
    adhoc_avtal = (select tp.contract_id from unnest(t_x.p) with ordinality u(id, n) join t_p tp on tp.id = u.id
                   where tp.invoice_type = 'adhoc' order by u.n limit 1),
    pc_skapad = (select tp.created_at from unnest(t_x.p) with ordinality u(id, n) join t_p tp on tp.id = u.id
                 where tp.case_id is not null order by u.n limit 1),
    arenden = coalesce((select array_agg(tp.case_id) from unnest(t_x.p) u(id) join t_p tp on tp.id = u.id where tp.case_id is not null), '{}'),
    arenden_alla = coalesce((select array_agg(tp.case_id) from unnest(t_x.p_alla) u(id) join t_p tp on tp.id = u.id where tp.case_id is not null), '{}'),
    portal_avtalsfaktura = exists (select 1 from unnest(t_x.p_alla) u(id) join t_p tp on tp.id = u.id where tp.invoice_type = 'contract')
  where true;

  -- Första (ej kredit) fakturan per portalavtal
  create temp table t_forsta on commit drop as
  select distinct on (ci_forsta_avtal) ci_forsta_avtal as avtal, nr
  from t_x where ci_forsta_avtal is not null and not kredit
  order by ci_forsta_avtal, ord;

  -- Portalkunder och portalavtal per Fortnox-kundnummer (enheter tar med huvudkontorets avtal)
  create temp table t_kund on commit drop as
  select cu.customer_number::text as kund, cu.id, cu.created_at, cu.parent_customer_id
  from public.customers cu where cu.customer_number is not null;
  create index on t_kund (kund);

  create temp table t_pc on commit drop as
  select distinct ids.kund, ct.id,
         coalesce(ct.signed_at, ct.contract_start_date, ct.start_date, (ct.created_at at time zone 'Europe/Stockholm')::date) as sd,
         (coalesce(ct.oneflow_contract_id, '') like 'local-%' or coalesce(ct.template_id, '') in ('imported', 'no_template')) as efterhand,
         ct.created_at
  from (select kund, id as cid from t_kund
        union select kund, parent_customer_id from t_kund where parent_customer_id is not null) ids
  join public.contracts ct on ct.customer_id = ids.cid and ct.type = 'contract' and ct.status in ('active', 'signed', 'ended');
  create index on t_pc (kund);

  -- Krediter: hitta originalet
  for x in select * from t_x where kredit order by ord loop
    v_m := regexp_match(x.txt, c_re_kredref, 'i');
    v_orig := null;
    if v_m is not null then
      select y.nr into v_orig from t_x y where y.nr = v_m[1]::bigint and not y.kredit;
    end if;
    if v_orig is null then
      select y.nr into v_orig from t_x y
      where y.kund = x.kund and not y.kredit and y.datum <= x.datum and abs(y.netto + x.netto) < 1
      order by y.ord desc limit 1;
    end if;
    if v_orig is null then
      select y.nr into v_orig from t_x y
      where y.kund = x.kund and not y.kredit and y.datum <= x.datum
      order by y.ord desc limit 1;
    end if;
    if v_orig is not null then
      update t_x set orig = v_orig, gissad = (v_m is null),
             skal = 'kredit av ' || v_orig || case when v_m is null then ' (gissad)' else '' end
      where nr = x.nr;
    else
      update t_x set gissad = true where nr = x.nr;
    end if;
  end loop;

  -- Grundklass för debetfakturor och för krediter utan original
  for x in select * from t_x where not kredit or orig is null order by ord loop
    v_g := null; v_skal := null; v_avtal := null; v_befintlig := false; v_osaker := false; v_ny := false;

    if x.bonus then
      v_g := 'ovrigt'; v_skal := 'bonus';

    elsif x.har_ci then
      v_avtal := x.ci_avtal;
      select ct.* into v_c from public.contracts ct where ct.id = x.ci_avtal;
      if found
         and not (coalesce(v_c.oneflow_contract_id, '') like 'local-%' or coalesce(v_c.template_id, '') in ('imported', 'no_template'))
         and exists (select 1 from t_forsta tf where tf.avtal = v_c.id and tf.nr = x.nr) then
        v_sd := coalesce(v_c.signed_at, v_c.contract_start_date, v_c.start_date, (v_c.created_at at time zone 'Europe/Stockholm')::date);
        if v_sd is not null and (x.datum - v_sd) between -31 and 92 then
          if x.forny then
            v_g := 'avtal_lopande'; v_skal := 'omtecknat avtal (förnyelsetext)';
          elsif exists (select 1 from t_x y where y.kund = x.kund and y.datum < v_sd and not y.kredit
                          and (y.typ = 'AGREEMENTINVOICE' or y.avtalsord or y.portal_avtalsfaktura))
                or x.mark_avtal then
            v_g := 'avtal_nytt'; v_skal := 'nytt avtal hos befintlig avtalskund'; v_befintlig := true;
          else
            v_g := 'avtal_nytt'; v_skal := 'portal, första fakturan, signerat ' || to_char(v_sd, 'YYYY-MM');
          end if;
        end if;
      end if;
      if v_g is null then
        v_g := 'avtal_lopande'; v_skal := 'portal avtalsfaktura';
      end if;

    elsif x.typ = 'AGREEMENTINVOICE' then
      v_g := 'avtal_lopande'; v_skal := 'Fortnox avtalsfakturering';

    elsif (x.ao or x.mark_ram) and not (not x.portal and x.avtalsord) then
      v_g := 'engang_ramkund';
      v_skal := case when x.ao then 'arbetsorder (AO) på raderna' else 'ramkund (märkt)' end;

    elsif x.har_adhoc and ((x.adhoc_arende is not null and exists (select 1 from public.cases cs where cs.id = x.adhoc_arende))
                           or x.adhoc_avtal is not null) then
      v_g := 'merforsaljning'; v_skal := 'portal adhoc på avtalskundens ärende'; v_avtal := x.adhoc_avtal;

    elsif not x.portal and x.avtalsord then
      select pc.* into v_pc from t_pc pc
      where pc.kund = x.kund and not pc.efterhand and pc.sd is not null and (x.datum - pc.sd) between -31 and 92
      order by pc.created_at, pc.id limit 1;
      if found and not x.forny
         and not x.mark_avtal
         and not exists (select 1 from t_x y where y.kund = x.kund and y.datum < v_pc.sd and not y.kredit
                           and (y.typ = 'AGREEMENTINVOICE' or y.avtalsord or y.portal_avtalsfaktura))
         and not exists (select 1 from t_x y where y.kund = x.kund and not y.kredit and y.datum < x.datum and y.datum >= v_pc.sd) then
        v_g := 'avtal_nytt'; v_skal := 'Fortnox, avtal signerat ' || to_char(v_pc.sd, 'YYYY-MM'); v_avtal := v_pc.id;
      else
        v_g := 'avtal_lopande';
        v_skal := 'Fortnox avtalstext' || case
          when x.mark_avtal then ' (avtal i Fortnox, märkt)'
          when not exists (select 1 from t_pc pc where pc.kund = x.kund) then ' (avtal saknas i portalen)'
          else '' end;
      end if;

    else
      v_ak := null;
      if exists (select 1 from t_pc pc where pc.kund = x.kund and pc.sd is not null and pc.sd <= x.datum) then
        v_ak := 'portal';
      elsif exists (select 1 from t_x y where y.kund = x.kund and y.datum < x.datum and not y.kredit
                      and (y.typ = 'AGREEMENTINVOICE' or y.avtalsord)) then
        v_ak := 'fortnox';
      elsif x.mark_avtal then
        v_ak := 'fortnox, märkt';
      end if;

      if v_ak is not null then
        v_g := 'merforsaljning'; v_skal := 'avtalskund (' || v_ak || ')';
      else
        v_affar := coalesce((x.pc_skapad at time zone 'Europe/Stockholm')::date, x.datum);
        select min(y.datum) into v_tidig from t_x y
        where y.kund = x.kund and y.nr <> x.nr and not y.kredit
          and (y.datum < x.datum or (y.datum = x.datum and y.nr < x.nr))
          and not (y.arenden_alla && x.arenden)
          and (v_affar - y.datum) > 45;
        select min(k.created_at) into v_pcust from t_kund k
        where k.kund = x.kund and k.created_at is not null
          and (k.created_at at time zone 'Europe/Stockholm')::date < v_affar - 45;
        if v_tidig is not null then
          v_g := 'engang_aterkommande'; v_skal := 'faktura ' || to_char(v_tidig, 'YYYY-MM-DD');
        elsif v_pcust is not null then
          v_g := 'engang_aterkommande'; v_skal := 'kund i portalen sedan ' || to_char(v_pcust at time zone 'Europe/Stockholm', 'YYYY-MM');
        elsif x.datum < date '2026-04-01' then
          v_g := 'engang_ny'; v_skal := 'ingen historik (osäker, Fortnox börjar 2026-02-02)'; v_osaker := true; v_ny := true;
        else
          v_g := 'engang_ny'; v_skal := 'ingen tidigare faktura sedan 2026-02-02'; v_ny := true;
        end if;
      end if;
    end if;

    -- Nytt avtal hos kund utan tidigare affär räknas också som ny kund
    if v_g = 'avtal_nytt' and not v_befintlig then
      v_ny := not exists (select 1 from t_x y where y.kund = x.kund and y.nr <> x.nr and not y.kredit
                            and y.datum < x.datum and (x.datum - y.datum) > 45)
              and not exists (select 1 from t_kund k where k.kund = x.kund and k.created_at is not null
                                and (k.created_at at time zone 'Europe/Stockholm')::date < x.datum - 45);
    end if;

    update t_x set g = v_g,
           skal = case when x.kredit then 'kredit, original saknas: ' || v_skal else v_skal end,
           avtal_id = v_avtal, befintlig = v_befintlig, osaker = v_osaker, ny_kund = v_ny
    where nr = x.nr;
  end loop;

  -- Krediter med original ärver grupp och flaggor
  update t_x k set g = o2.g, avtal_id = o2.avtal_id, befintlig = o2.befintlig, osaker = o2.osaker, ny_kund = o2.ny_kund
  from t_x o2 where k.kredit and k.orig = o2.nr;

  -- Spårning till webbförfrågan (alla förfrågningar med någon koppling) och Google Ads
  create temp table t_spar on commit drop as
  select s.invoice_id, k.inquiry_id, w.created_at,
         (coalesce(w.gclid, '') <> '' or coalesce(w.gbraid, '') <> '' or coalesce(w.wbraid, '') <> '') as ads
  from (select distinct inquiry_id from public.web_inquiry_kopplingar) k
  cross join lateral public.web_inquiry_fakturor(k.inquiry_id) s
  join public.web_inquiries w on w.id = k.inquiry_id;

  update t_x set
    sparad = exists (select 1 from t_spar s where s.invoice_id = any(t_x.p)),
    ads = exists (select 1 from t_spar s where s.invoice_id = any(t_x.p) and s.ads),
    inquiry = (select s.inquiry_id from t_spar s where s.invoice_id = any(t_x.p) order by s.ads desc, s.created_at limit 1)
  where true;

  -- Signerad offert på fakturans ärende
  update t_x set offert = (
    select ofr.id from public.contracts ofr
    where ofr.type = 'offer' and ofr.status = 'signed'
      and (ofr.booked_case_id = any(t_x.arenden) or ofr.source_id = any(t_x.arenden))
    order by ofr.signed_at nulls last, ofr.created_at limit 1)
  where cardinality(arenden) > 0;
  update t_x k set offert = o2.offert from t_x o2 where k.kredit and k.orig = o2.nr and k.offert is null;

  -- Skriv klassningen
  insert into public.forsaljning_fakturaklass as fk (
    dokumentnummer, fakturadatum, kundnummer, belopp, kredit, originalfaktura, original_gissad, grupp, kanal,
    kundtyp, kundgrupp_id, ny_kund, befintlig_avtalskund, sparad_forfragan, web_inquiry_id, sparad_google_ads,
    fran_offert, offert_id, avtal_id, portalfaktura_id, osaker, skal, klassad_at)
  select x2.nr, x2.datum, x2.kund, x2.netto, x2.kredit, x2.orig, x2.kredit and x2.gissad, x2.g,
         case when x2.portal then 'portal' else 'fortnox' end,
         case
           when cg.is_private_default then 'privat'
           when cg.id is not null then 'foretag'
           when fcn.customer_type = 'PRIVATE' then 'privat'
           when fcn.customer_type = 'COMPANY' then 'foretag'
           when length(fcn.org_digits) >= 10 then
             case when substr(right(fcn.org_digits, 10), 3, 1)::int >= 2 then 'foretag' else 'privat' end
           else 'okand'
         end,
         cg.id, x2.ny_kund, x2.befintlig, x2.sparad, x2.inquiry, x2.ads,
         x2.offert is not null, x2.offert, x2.avtal_id, x2.p[1], x2.osaker, x2.skal, v_nu
  from t_x x2
  left join lateral (
    select g.id, g.is_private_default from public.customer_groups g
    where x2.kund ~ '^\d{1,9}$' and x2.kund::int between g.series_start and g.series_end
    order by g.sort_order nulls last, g.series_start limit 1
  ) cg on true
  left join public.fortnox_customer_numbers fcn on fcn.customer_number = x2.kund
  on conflict (dokumentnummer) do update set
    fakturadatum = excluded.fakturadatum, kundnummer = excluded.kundnummer, belopp = excluded.belopp,
    kredit = excluded.kredit, originalfaktura = excluded.originalfaktura, original_gissad = excluded.original_gissad,
    grupp = excluded.grupp, kanal = excluded.kanal, kundtyp = excluded.kundtyp, kundgrupp_id = excluded.kundgrupp_id,
    ny_kund = excluded.ny_kund, befintlig_avtalskund = excluded.befintlig_avtalskund,
    sparad_forfragan = excluded.sparad_forfragan, web_inquiry_id = excluded.web_inquiry_id,
    sparad_google_ads = excluded.sparad_google_ads, fran_offert = excluded.fran_offert, offert_id = excluded.offert_id,
    avtal_id = excluded.avtal_id, portalfaktura_id = excluded.portalfaktura_id, osaker = excluded.osaker,
    skal = excluded.skal, klassad_at = excluded.klassad_at;
  get diagnostics v_antal = row_count;

  -- Fakturor som makulerats sedan förra klassningen
  delete from public.forsaljning_fakturaklass fk where fk.klassad_at < v_nu;
  get diagnostics v_borttagna = row_count;

  select jsonb_object_agg(g, jsonb_build_object('antal', n, 'belopp', b)) into v_per_grupp
  from (select g, count(*) as n, round(sum(netto)) as b from t_x group by g) s;

  return jsonb_build_object('klassade', v_antal, 'borttagna', v_borttagna, 'klassad_at', v_nu, 'per_grupp', v_per_grupp);
end;
$$;

revoke all on function public.forsaljning_klassa() from public, anon, authenticated;
grant execute on function public.forsaljning_klassa() to service_role;
