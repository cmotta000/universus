-- Papel (professor/aluno) no cadastro pelo Google + brecha em profiles.
--
-- 1. BRECHA: a policy "Usuarios podem atualizar proprio perfil" (baseline)
--    libera UPDATE sem restringir coluna, e authenticated tinha UPDATE em
--    todas. Pela API, qualquer usuario logado mudava o proprio role (aluno
--    virava professor) e o proprio xp/nivel. O INSERT tinha o mesmo
--    problema (a policy so confere o id).
--
--    O app so altera name (PerfilPage) e avatar_config (PersonagemPage).
--    XP e nivel vem de private.finalizar_jogador, que e SECURITY DEFINER,
--    e o perfil nasce pelo trigger novo_usuario, tambem DEFINER: nenhum
--    dos dois depende destes grants.
--
-- 2. GOOGLE: o signUp por e-mail manda o tipo nos metadados, mas o OAuth
--    nao tem como mandar; novo_usuario cai no padrao e todo cadastro pelo
--    Google virava aluno. A tela de cadastro guarda o tipo escolhido e,
--    na volta do Google, chama definir_papel_inicial. Para isso nao virar
--    uma porta de promocao, a funcao so age:
--      - uma unica vez por conta (marca em raw_app_meta_data, que o
--        usuario nao consegue editar);
--      - em conta criada ha menos de 30 minutos;
--      - em conta que nasceu SEM tipo nos metadados (cadastro por e-mail
--        ja escolheu o papel no signUp).

-- ---------------------------------------------------------------------
-- 1. So name e avatar_config sao editaveis pelo proprio usuario.
-- ---------------------------------------------------------------------

revoke insert, update on public.profiles from anon, authenticated;
grant update (name, avatar_config) on public.profiles to authenticated;

drop policy if exists "Usuarios podem inserir proprio perfil" on public.profiles;

drop policy if exists "Usuarios podem atualizar proprio perfil" on public.profiles;
create policy "Usuarios podem atualizar proprio perfil"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);


-- ---------------------------------------------------------------------
-- 2. Papel escolhido antes do OAuth.
-- ---------------------------------------------------------------------

create or replace function public.definir_papel_inicial(p_tipo text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_user auth.users;
  v_role text;
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if v_tipo not in ('professor', 'aluno') then
    raise exception 'Tipo de conta invalido: %', p_tipo;
  end if;

  select * into v_user from auth.users u where u.id = v_uid for update;
  select p.role into v_role from profiles p where p.id = v_uid;

  if v_role is null then
    raise exception 'Perfil nao encontrado.';
  end if;

  -- Fora da regra: devolve o papel atual sem mudar nada. Nao e erro: quem
  -- ja tinha conta e clicou em "Criar conta com Google" so faz login.
  if coalesce((v_user.raw_app_meta_data->>'papel_inicial_definido')::boolean, false)
     or v_user.created_at < now() - interval '30 minutes'
     or nullif(v_user.raw_user_meta_data->>'tipo', '') is not null
  then
    return v_role;
  end if;

  update profiles set role = v_tipo where id = v_uid;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             || jsonb_build_object('papel_inicial_definido', true)
   where id = v_uid;

  return v_tipo;
end;
$$;

revoke all on function public.definir_papel_inicial(text) from public, anon;
grant execute on function public.definir_papel_inicial(text) to authenticated;
