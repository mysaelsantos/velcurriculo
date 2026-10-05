-- ============================================================================
--  Limite de uso do endpoint publico de leitura de curriculo
--
--  POR QUE: `/api/analyze-resume-pdf` responde sem autenticacao (verificado em
--  05/10/2026) e cada chamada consome Gemini + DeepSeek na conta do projeto. Um
--  script simples esgota a cota e deixa CLIENTE DE VERDADE sem importar.
--
--  O contador vive no banco (e nao na memoria da funcao) porque a Vercel roda
--  varias instancias: memoria local nao soma entre elas.
--
--  HONESTIDADE: quem troca de IP a cada chamada contorna isto. E mitigacao, nao
--  solucao - o que limita o prejuizo de fato e o teto de tamanho do corpo e o
--  custo por chamada. A funcao devolve `true` quando NAO da para checar, e o
--  endpoint trata como liberado: nunca se bloqueia cliente por falha nossa.
-- ============================================================================
create table if not exists public.api_rate_limits (
  chave        text primary key,          -- ex.: "analyze:189.45.10.7"
  janela       timestamptz not null,
  contagem     integer not null default 0,
  atualizado_em timestamptz not null default now()
);

create index if not exists api_rate_limits_janela_idx on public.api_rate_limits (janela);

alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from anon, authenticated;
grant select, insert, update, delete on public.api_rate_limits to service_role;

/**
 * Conta a chamada e diz se ainda esta dentro do limite.
 *
 * Atomico: o upsert com incremento no proprio SQL evita a corrida de "ler,
 * decidir, gravar" entre duas requisicoes simultaneas.
 *
 * Devolve TRUE (liberado) quando:
 *  - o limite e 0 (desligado);
 *  - a janela virou (o contador reinicia).
 */
create or replace function public.api_rate_limit_check(
  chave_value text,
  limite_por_janela integer,
  janela_segundos integer default 3600
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  agora timestamptz := now();
  linha public.api_rate_limits%rowtype;
begin
  if limite_por_janela is null or limite_por_janela <= 0 then
    return true;
  end if;
  if chave_value is null or length(trim(chave_value)) = 0 then
    return true;
  end if;

  select * into linha from public.api_rate_limits where chave = chave_value for update;

  if not found or linha.janela < agora - make_interval(secs => janela_segundos) then
    insert into public.api_rate_limits (chave, janela, contagem, atualizado_em)
    values (chave_value, agora, 1, agora)
    on conflict (chave) do update
      set janela = agora, contagem = 1, atualizado_em = agora;
    return true;
  end if;

  if linha.contagem >= limite_por_janela then
    update public.api_rate_limits set atualizado_em = agora where chave = chave_value;
    return false;
  end if;

  update public.api_rate_limits
  set contagem = contagem + 1, atualizado_em = agora
  where chave = chave_value;
  return true;
end;
$$;

revoke all on function public.api_rate_limit_check(text, integer, integer) from public, anon, authenticated;
grant execute on function public.api_rate_limit_check(text, integer, integer) to service_role;

-- Faxina: linhas de janelas antigas nao servem para nada.
create or replace function public.api_rate_limits_limpar(dias integer default 2)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removidas integer;
begin
  delete from public.api_rate_limits where janela < now() - make_interval(days => dias);
  get diagnostics removidas = row_count;
  return removidas;
end;
$$;

revoke all on function public.api_rate_limits_limpar(integer) from public, anon, authenticated;
grant execute on function public.api_rate_limits_limpar(integer) to service_role;
