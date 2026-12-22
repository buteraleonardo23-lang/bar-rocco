-- Bar Rocco: database completo. Si può rilanciare senza perdere dati.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profili (
  id uuid primary key references auth.users(id) on delete restrict,
  nome text not null check (length(trim(nome)) between 1 and 24),
  utente text not null unique,
  ruolo text not null check (ruolo in ('gestore','dipendente')),
  attivo boolean not null default true,
  creato_il timestamptz not null default now()
);

create table if not exists public.prodotti (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 1 and 40),
  prezzo numeric(8,2) not null check (prezzo > 0),
  categoria text not null default 'Bibite',
  emoji text not null default 'stella',
  quantita integer check (quantita >= 0),            -- vuoto = non numerabile
  verde integer not null default 20 check (verde >= 0),
  rosso integer not null default 10 check (rosso >= 0),
  parti uuid[],                                      -- solo per le combo
  nascosto boolean not null default false,
  eliminato_il timestamptz,
  ordine bigint generated always as identity,
  check (parti is null or quantita is null)
);

create table if not exists public.vendite (
  id uuid primary key,
  numero bigint generated always as identity,
  creata_il timestamptz not null default clock_timestamp(), -- ora vera, anche se la vendita ha aspettato una chiusura cassa
  venditore uuid not null references public.profili(id),
  pagamento text not null check (pagamento in ('contanti','POS')),
  totale numeric(10,2) not null,
  annullata_il timestamptz,
  annullata_da uuid references public.profili(id)
);
create index if not exists vendite_data on public.vendite (creata_il desc);

create table if not exists public.righe (
  vendita uuid not null references public.vendite(id),
  prodotto uuid not null references public.prodotti(id),
  nome text not null,
  emoji text not null,
  quantita integer not null check (quantita > 0),
  prezzo numeric(8,2) not null,
  primary key (vendita, prodotto)
);

create table if not exists public.movimenti (
  id bigint generated always as identity primary key,
  creato_il timestamptz not null default now(),
  prodotto uuid not null references public.prodotti(id),
  pezzi integer not null,
  motivo text not null,
  vendita uuid references public.vendite(id),
  chi uuid not null references public.profili(id)
);
create index if not exists movimenti_vendita on public.movimenti (vendita);

create table if not exists public.chiusure (
  id bigint generated always as identity primary key,
  creata_il timestamptz not null default now(),
  dal timestamptz not null,
  fondo numeric(10,2) not null,
  contanti numeric(10,2) not null,
  pos numeric(10,2) not null,
  contati numeric(10,2) not null,
  chi uuid not null references public.profili(id)
);

-- Gli orari degli spettacoli li scrive Rocco nel report
create table if not exists public.spettacoli (
  id bigint generated always as identity primary key,
  inizio timestamptz not null unique
);

-- Chi sono io
create or replace function public.sono_attivo() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profili where id = (select auth.uid()) and attivo) $$;

create or replace function public.sono_gestore() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profili where id = (select auth.uid()) and attivo and ruolo = 'gestore') $$;

create or replace function public.serve_primo_accesso() returns boolean
language sql stable security definer set search_path = '' as
$$ select not exists (select 1 from public.profili) $$;

create or replace function public.solo_gestori() returns void
language plpgsql stable security definer set search_path = '' as
$$ begin if not public.sono_gestore() then raise exception 'Questa operazione la può fare solo un gestore.'; end if; end $$;

-- Regole di lettura: i dipendenti vedono solo i prodotti e il proprio nome
alter table public.profili enable row level security;
alter table public.prodotti enable row level security;
alter table public.vendite enable row level security;
alter table public.righe enable row level security;
alter table public.movimenti enable row level security;
alter table public.chiusure enable row level security;
alter table public.spettacoli enable row level security;

drop policy if exists leggi on public.profili;
create policy leggi on public.profili for select to authenticated using (id = (select auth.uid()) or (select public.sono_gestore()));
drop policy if exists leggi on public.prodotti;
create policy leggi on public.prodotti for select to authenticated using ((select public.sono_attivo()));
drop policy if exists leggi on public.vendite;
create policy leggi on public.vendite for select to authenticated using ((select public.sono_gestore()));
drop policy if exists leggi on public.righe;
create policy leggi on public.righe for select to authenticated using ((select public.sono_gestore()));
drop policy if exists leggi on public.movimenti;
create policy leggi on public.movimenti for select to authenticated using ((select public.sono_gestore()));
drop policy if exists leggi on public.chiusure;
create policy leggi on public.chiusure for select to authenticated using ((select public.sono_gestore()));

drop policy if exists leggi on public.spettacoli;
create policy leggi on public.spettacoli for select to authenticated using ((select public.sono_gestore()));

-- Nessuno scrive direttamente nelle tabelle: si passa solo dalle funzioni qui sotto
revoke all on public.profili, public.prodotti, public.vendite, public.righe, public.movimenti, public.chiusure, public.spettacoli from anon, authenticated;
grant select on public.profili, public.prodotti, public.vendite, public.righe, public.movimenti, public.chiusure, public.spettacoli to authenticated;
grant select, insert, update, delete on public.profili to service_role;

-- Pezzi che una lista di prodotti toglie dal magazzino (le combo tolgono i loro ingredienti)
create or replace function public.consumo(p_righe jsonb) returns table (prodotto uuid, pezzi integer)
language sql stable security definer set search_path = '' as $$
  select x.pid, sum(x.q)::int from (
    select unnest(coalesce(p.parti, array[p.id])) as pid, (r->>'q')::int as q
    from jsonb_array_elements(p_righe) r join public.prodotti p on p.id = (r->>'id')::uuid
  ) x join public.prodotti m on m.id = x.pid and m.quantita is not null
  group by x.pid
$$;

create or replace function public.registra_vendita(p_id uuid, p_righe jsonb, p_pagamento text, p_totale numeric) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_tot numeric; v_manca text; v_io uuid := auth.uid(); v_vecchia public.vendite;
begin
  if not public.sono_attivo() then raise exception 'Il tuo accesso è spento. Chiedi a Rocco.'; end if;
  if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) = 0 then raise exception 'Ordine vuoto.'; end if;
  if exists (select 1 from jsonb_array_elements(p_righe) r where (r->>'q')::int not between 1 and 999) then raise exception 'Quantità non valida.'; end if;
  perform pg_advisory_xact_lock(hashtext(p_id::text));
  -- stesso ordine inviato due volte (rete lenta): non si registra di nuovo
  select * into v_vecchia from public.vendite where id = p_id;
  if found then
    if v_vecchia.venditore <> v_io then raise exception 'Vendita non valida.'; end if;
    return v_vecchia.totale;
  end if;
  perform 1 from public.prodotti p
    where p.id in (select (r->>'id')::uuid from jsonb_array_elements(p_righe) r)
       or p.id in (select unnest(q.parti) from public.prodotti q where q.id in (select (r->>'id')::uuid from jsonb_array_elements(p_righe) r))
    order by p.id for update;
  if exists (select 1 from jsonb_array_elements(p_righe) r left join public.prodotti p on p.id = (r->>'id')::uuid
             where p.id is null or p.eliminato_il is not null or p.nascosto) then
    raise exception 'Un prodotto non è più in vendita. Ricontrolla l''ordine.';
  end if;
  select sum(p.prezzo * (r->>'q')::int) into v_tot from jsonb_array_elements(p_righe) r join public.prodotti p on p.id = (r->>'id')::uuid;
  if v_tot <> p_totale then raise exception 'Un prezzo è cambiato. Ricontrolla il totale.'; end if;
  select p.nome into v_manca from public.consumo(p_righe) c join public.prodotti p on p.id = c.prodotto where p.quantita < c.pezzi limit 1;
  if v_manca is not null then raise exception 'Non ci sono abbastanza pezzi di %.', v_manca; end if;
  insert into public.vendite (id, venditore, pagamento, totale) values (p_id, v_io, p_pagamento, v_tot);
  insert into public.righe (vendita, prodotto, nome, emoji, quantita, prezzo)
    select p_id, p.id, p.nome, p.emoji, sum((r->>'q')::int), p.prezzo from jsonb_array_elements(p_righe) r join public.prodotti p on p.id = (r->>'id')::uuid group by p.id;
  insert into public.movimenti (prodotto, pezzi, motivo, vendita, chi) select prodotto, -pezzi, 'Vendita', p_id, v_io from public.consumo(p_righe);
  update public.prodotti p set quantita = p.quantita + m.pezzi from public.movimenti m where m.vendita = p_id and m.prodotto = p.id;
  return v_tot;
end $$;

create or replace function public.annulla_vendita(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  update public.vendite set annullata_il = now(), annullata_da = auth.uid() where id = p_id and annullata_il is null;
  if not found then raise exception 'Questa vendita è già annullata.'; end if;
  perform 1 from public.prodotti where id in (select prodotto from public.movimenti where vendita = p_id) order by id for update;
  update public.prodotti p set quantita = p.quantita - m.pezzi from public.movimenti m
    where m.vendita = p_id and m.motivo = 'Vendita' and m.prodotto = p.id and p.quantita is not null;
  insert into public.movimenti (prodotto, pezzi, motivo, vendita, chi)
    select prodotto, -pezzi, 'Vendita annullata', p_id, auth.uid() from public.movimenti where vendita = p_id and motivo = 'Vendita';
end $$;

-- Ricarica (pezzi positivi) e scarico senza vendita (pezzi negativi). p_righe: [{"id":…, "q":…}]
create or replace function public.muovi_magazzino(p_righe jsonb, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform public.solo_gestori();
  if p_motivo not in ('Ricarica','Rotto','Scaduto','Omaggio','Artisti') then raise exception 'Motivo non valido.'; end if;
  for r in select (x->>'id')::uuid as id, (x->>'q')::int as q from jsonb_array_elements(p_righe) x order by 1 loop
    if r.q = 0 or (r.q > 0) <> (p_motivo = 'Ricarica') then raise exception 'Quantità non valida.'; end if;
    update public.prodotti set quantita = quantita + r.q where id = r.id and quantita is not null and eliminato_il is null and quantita + r.q >= 0;
    if not found then raise exception 'Non ci sono abbastanza pezzi in magazzino.'; end if;
    insert into public.movimenti (prodotto, pezzi, motivo, chi) values (r.id, r.q, p_motivo, auth.uid());
  end loop;
end $$;

-- Crea o modifica. In modifica, "quantita" si passa solo se Rocco l'ha cambiata.
create or replace function public.salva_prodotto(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_tipo text := p->>'tipo'; v_q int := (p->>'quantita')::int; v_prima int; v_dopo int;
        v_parti uuid[] := case when p->>'tipo' = 'combo' then (select array_agg(distinct x::uuid) from jsonb_array_elements_text(p->'parti') x) end;
begin
  perform public.solo_gestori();
  if v_tipo not in ('fin','inf','combo') then raise exception 'Tipo non valido.'; end if;
  if (p->>'verde')::int <= (p->>'rosso')::int then raise exception 'Il numero del verde deve essere più alto di quello del rosso.'; end if;
  if v_tipo = 'combo' and (coalesce(array_length(v_parti,1),0) < 2
     or exists (select 1 from unnest(v_parti) u left join public.prodotti q on q.id = u where q.id is null or q.eliminato_il is not null or q.parti is not null)) then
    raise exception 'Una combo ha bisogno di almeno due prodotti in vendita.';
  end if;
  if exists (select 1 from public.prodotti where lower(trim(nome)) = lower(trim(p->>'nome')) and eliminato_il is null and id is distinct from v_id) then
    raise exception 'C''è già un prodotto con questo nome.';
  end if;
  if v_id is null then
    insert into public.prodotti (nome, prezzo, categoria, emoji, quantita, verde, rosso, parti, nascosto)
      values (trim(p->>'nome'), (p->>'prezzo')::numeric, p->>'categoria', p->>'emoji', case when v_tipo = 'fin' then coalesce(v_q,0) end,
              (p->>'verde')::int, (p->>'rosso')::int, v_parti, coalesce((p->>'nascosto')::boolean,false))
      returning id, quantita into v_id, v_dopo;
  else
    if v_tipo = 'combo' and exists (select 1 from public.prodotti where v_id = any(parti) and eliminato_il is null) then raise exception 'Questo prodotto è dentro una combo.'; end if;
    select quantita into v_prima from public.prodotti where id = v_id and eliminato_il is null for update;
    if not found then raise exception 'Prodotto non trovato.'; end if;
    v_dopo := case when v_tipo = 'fin' then coalesce(v_q, v_prima, 0) end;
    update public.prodotti set nome = trim(p->>'nome'), prezzo = (p->>'prezzo')::numeric, categoria = p->>'categoria', emoji = p->>'emoji', quantita = v_dopo,
      verde = (p->>'verde')::int, rosso = (p->>'rosso')::int, parti = v_parti, nascosto = coalesce((p->>'nascosto')::boolean,false) where id = v_id;
  end if;
  if coalesce(v_dopo,0) <> coalesce(v_prima,0) then
    insert into public.movimenti (prodotto, pezzi, motivo, chi) values (v_id, coalesce(v_dopo,0) - coalesce(v_prima,0), 'Correzione', auth.uid());
  end if;
  return v_id;
end $$;

create or replace function public.salva_soglie(p_id uuid, p_verde int, p_rosso int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  if p_verde <= p_rosso then raise exception 'Il numero del verde deve essere più alto di quello del rosso.'; end if;
  update public.prodotti set verde = p_verde, rosso = p_rosso where id = p_id;
end $$;

create or replace function public.elimina_prodotto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_combo text;
begin
  perform public.solo_gestori();
  select string_agg(nome, ', ') into v_combo from public.prodotti where p_id = any(parti) and eliminato_il is null;
  if v_combo is not null then raise exception 'Fa parte di: %. Prima sistema la combo.', v_combo; end if;
  update public.prodotti set eliminato_il = now() where id = p_id and eliminato_il is null;
end $$;

create or replace function public.accendi_accesso(p_id uuid, p_attivo boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  if p_id = auth.uid() then raise exception 'Non puoi spegnere il tuo stesso accesso.'; end if;
  update public.profili set attivo = p_attivo where id = p_id;
end $$;

create or replace function public.aggiungi_spettacolo(p_inizio timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  insert into public.spettacoli (inizio) values (p_inizio) on conflict do nothing;
end $$;

create or replace function public.togli_spettacolo(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  delete from public.spettacoli where id = p_id;
end $$;

-- La giornata di lavoro finisce alle 5 del mattino: le vendite dopo mezzanotte restano nella serata giusta
create or replace function public.giornata(t timestamptz) returns date
language sql stable set search_path = '' as $$ select ((t at time zone 'Europe/Rome') - interval '5 hours')::date $$;

-- Tutti i numeri del report tra due momenti
create or replace function public.report(p_da timestamptz, p_a timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.solo_gestori();
  return (with v as (select * from public.vendite where creata_il >= p_da and creata_il < p_a),
  ok as (select * from v where annullata_il is null)
  select jsonb_build_object(
    'persone', (select coalesce(jsonb_agg(t), '[]') from (
      select p.id, p.nome, count(ok.id) as n, coalesce(sum(ok.totale) filter (where ok.pagamento = 'contanti'), 0) as contanti,
             coalesce(sum(ok.totale) filter (where ok.pagamento = 'POS'), 0) as pos
      from public.profili p left join ok on ok.venditore = p.id group by p.id having p.attivo or count(ok.id) > 0) t),
    'prodotti', (select coalesce(jsonb_agg(t), '[]') from (
      select ok.venditore, r.prodotto, (array_agg(r.nome order by ok.creata_il desc))[1] as nome, (array_agg(r.emoji order by ok.creata_il desc))[1] as emoji,
             sum(r.quantita) as pezzi, sum(r.quantita * r.prezzo) as totale
      from ok join public.righe r on r.vendita = ok.id group by 1, 2) t),
    'giorni', (select coalesce(jsonb_agg(t order by t.giorno desc), '[]') from (
      select public.giornata(creata_il) as giorno, sum(totale) as totale from ok group by 1) t),
    -- ogni vendita va allo spettacolo già iniziato (o che inizia entro un'ora); prima di tutti, al primo della giornata
    'spettacoli', (select coalesce(jsonb_agg(t order by t.inizio desc), '[]') from (
      select s.id, s.inizio, coalesce(sum(a.totale), 0) as totale from public.spettacoli s
      left join (select ok.totale, (select x.id from public.spettacoli x where public.giornata(x.inizio) = public.giornata(ok.creata_il)
                   order by (x.inizio - interval '1 hour' <= ok.creata_il) desc, case when x.inizio - interval '1 hour' <= ok.creata_il then x.inizio end desc, x.inizio limit 1) as sp
                 from ok) a on a.sp = s.id
      where s.inizio >= p_da and s.inizio < p_a group by s.id) t),
    'ultime', (select coalesce(jsonb_agg(t order by t.creata_il desc), '[]') from (
      select v.id, v.creata_il, v.pagamento, v.totale, v.annullata_il is not null as annullata, p.nome as chi,
             (select string_agg(r.quantita || ' ' || r.nome, ', ' order by r.nome) from public.righe r where r.vendita = v.id) as cosa
      from v join public.profili p on p.id = v.venditore order by v.creata_il desc limit 60) t)));
end $$;

-- Cassa dall'ultima chiusura a ora
create or replace function public.cassa_aperta() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_dal timestamptz; v_fondo numeric;
begin
  perform public.solo_gestori();
  select creata_il, fondo into v_dal, v_fondo from public.chiusure order by id desc limit 1;
  v_dal := coalesce(v_dal, '2000-01-01');
  return (select jsonb_build_object('dal', v_dal, 'fondo', v_fondo, 'n', count(*),
    'contanti', coalesce(sum(totale) filter (where pagamento='contanti'),0), 'pos', coalesce(sum(totale) filter (where pagamento='POS'),0))
    from public.vendite where annullata_il is null and creata_il > v_dal);
end $$;

create or replace function public.chiudi_cassa(p_fondo numeric, p_contati numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare c jsonb;
begin
  perform public.solo_gestori();
  if p_fondo < 0 or p_contati < 0 then raise exception 'Importo non valido.'; end if;
  lock table public.vendite in share row exclusive mode; -- nessuna vendita a metà mentre si chiude
  c := public.cassa_aperta();
  if (c->>'n')::int = 0 then raise exception 'Non ci sono vendite da chiudere.'; end if;
  insert into public.chiusure (creata_il, dal, fondo, contanti, pos, contati, chi)
    values (clock_timestamp(), (c->>'dal')::timestamptz, p_fondo, (c->>'contanti')::numeric, (c->>'pos')::numeric, p_contati, auth.uid());
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.serve_primo_accesso() to anon, authenticated, service_role;
grant execute on function public.sono_attivo(), public.sono_gestore(), public.registra_vendita(uuid,jsonb,text,numeric), public.annulla_vendita(uuid),
  public.muovi_magazzino(jsonb,text), public.salva_prodotto(jsonb), public.salva_soglie(uuid,int,int), public.elimina_prodotto(uuid), public.aggiungi_spettacolo(timestamptz), public.togli_spettacolo(bigint), public.accendi_accesso(uuid,boolean),
  public.report(timestamptz,timestamptz), public.cassa_aperta(), public.chiudi_cassa(numeric,numeric) to authenticated;

-- I primi sette prodotti. Prezzi e pezzi sono INDICATIVI: li corregge Rocco dall'app.
insert into public.prodotti (nome, categoria, emoji, prezzo, quantita)
select * from (values
  ('Acqua naturale', 'Bibite', 'acqua', 1.00, 24), ('Acqua frizzante', 'Bibite', 'frizzante', 1.00, 24),
  ('Popcorn', 'Snack', 'popcorn', 3.00, null), ('Zucchero filato', 'Snack', 'zucchero', 3.00, null),
  ('Coca', 'Bibite', 'cola', 2.00, 24), ('Coca Zero', 'Bibite', 'zero', 2.00, 24), ('Fanta', 'Bibite', 'arancia', 2.00, 24)) v(a, b, c, d, e)
where not exists (select 1 from public.prodotti);
