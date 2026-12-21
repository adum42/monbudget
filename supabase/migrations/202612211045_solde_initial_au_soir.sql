-- Correctif : le solde initial est un solde « au soir du », les opérations du jour même sont déjà dedans
--
-- Constat du 21/12/2026 : solde initial saisi au soir du 20/12, une opération datée du 20/12
-- était quand même ajoutée au solde calculé (double comptage).
--
-- Règle : solde calculé = solde_initial + entrées − sorties des transactions datées
-- STRICTEMENT APRÈS date_solde_initial (`>` au lieu de `>=`, choix de #5) ; toutes si la date est vide.
-- S'applique aussi à solde_calcule_a_date_banque et à ecart, calculés sur les mêmes transactions.
-- Un relevé banque daté du jour même du solde initial reste comparable (deux soldes du soir) : `>=` conservé.
--
-- Mêmes colonnes, même ordre : `create or replace` conserve les droits ; security_invoker reste activé.
-- Aucune table ni donnée modifiée. Compatible avec l'interface actuelle.

create or replace view public.v_soldes_comptes
with (security_invoker = on)
as
select
  c.id                 as compte_id,
  c.user_id,
  c.nom,
  c.type,
  c.solde_initial,
  c.date_solde_initial,
  c.solde_initial + coalesce(f.total, 0)                     as solde_calcule,
  b.montant                                                  as dernier_solde_banque,
  b.date                                                     as date_dernier_solde_banque,
  case when b.date >= coalesce(c.date_solde_initial, '-infinity'::date)
       then c.solde_initial + coalesce(f.a_date_banque, 0) end as solde_calcule_a_date_banque,
  case when b.date >= coalesce(c.date_solde_initial, '-infinity'::date)
       then b.montant - (c.solde_initial + coalesce(f.a_date_banque, 0)) end as ecart,
  current_date - b.date                                      as nb_jours_depuis_releve
from public.comptes c
-- Dernier solde banque du compte (index unique soldes (compte_id, date))
left join lateral (
  select s.date, s.montant
  from public.soldes s
  where s.compte_id = c.id
    and s.user_id = c.user_id
  order by s.date desc
  limit 1
) b on true
-- Flux du compte après date_solde_initial (jour même exclu : déjà dans le solde du soir) : total, et total arrêté à la date du solde banque
left join lateral (
  select
    sum(case when t.type = 'entrée' then t.montant else -t.montant end) as total,
    sum(case when t.type = 'entrée' then t.montant else -t.montant end)
      filter (where t.date <= b.date)                                   as a_date_banque
  from public.transactions t
  where t.compte_id = c.id
    and t.date > coalesce(c.date_solde_initial, '-infinity'::date)
) f on true;

comment on view public.v_soldes_comptes is
  'Une ligne par compte : solde calculé (solde initial au soir de date_solde_initial + entrées − sorties datées après ce jour), dernier solde banque saisi, solde calculé à la date de ce solde banque et écart (banque − calculé). security_invoker : soumis à la RLS de l''utilisateur. Tickets #5 et #68, règle « au soir du » du 21/12/2026.';
