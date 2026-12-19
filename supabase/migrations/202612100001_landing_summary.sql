-- Public marketing totals are computed server-side. Only service_role may call this function.
begin;
create or replace function public.vet_landing_summary()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with available as materialized (
    select q.id, coalesce(nullif(lower(btrim(q.codigo)), ''), q.id::text) as question_key,
      lower(btrim(coalesce(q."instituição", ''))) as institution,
      lower(btrim(coalesce(q.banca, ''))) as exam,
      q.ano, lower(btrim(coalesce(to_jsonb(q)->>'disciplina', to_jsonb(q)->>'diciplina', ''))) as discipline,
      exists(select 1 from public.resolucoes r where r.questao_id = q.id and (
        (r.tipo is distinct from 'imagem' and nullif(btrim(r.texto), '') is not null)
        or nullif(btrim(r.url_imagem), '') is not null
      )) as has_resolution
    from public.questoes q where q.publicada is true
  ), canonical as (
    select question_key, institution, exam, ano, discipline, bool_or(has_resolution) as has_resolution
    from available group by question_key, institution, exam, ano, discipline
  )
  select jsonb_build_object(
    'questionCount', (select count(*) from canonical),
    'resolvedCount', (select count(*) from canonical where has_resolution),
    'institutions', coalesce((select jsonb_agg(name order by name) from (
      select institution as name from available where institution <> ''
      union select exam from available where exam <> ''
    ) names), '[]'::jsonb)
  );
$$;
revoke all on function public.vet_landing_summary() from public, anon, authenticated;
grant execute on function public.vet_landing_summary() to service_role;
commit;
