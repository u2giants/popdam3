-- =====================================================================================
-- PopDAM: a single sign-on sign-up accepts its pending invitation.
-- Work issue popcre/shared-db#8227 (claim #8228). App issue u2giants/popdam3#2033.
-- derived-from: none
--
-- public.handle_new_user returned early for azure and authentik sign-ups, before the
-- invitation was marked accepted. An invited employee who joined through Microsoft stayed
-- "pending" forever in PopDAM, which made their live account look like an unused one.
--
-- The only change is one UPDATE in that branch. Role, app access and the email and Google
-- branch are byte-for-byte unchanged. The base is the pre-adoption baseline body, which no
-- earlier migration rewrites; the guard refuses any other body. Owner, grants and the
-- trigger are kept by CREATE OR REPLACE.
--
-- No rows are corrected: on 2026-12-24 production had 4 pending invitations and none of
-- them had an account.
--
-- ROLLBACK (forward fix): a new migration that restores the body without the UPDATE.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

do $guard$
begin
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('public.handle_new_user()'))
     is distinct from '0a08e21d3adbc3bd086d7300c2a4ec24' then
    raise exception 'public.handle_new_user is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _invitation record;
  _email text;
  _full_name text;
  _provider text;
  _app public.app_name;
BEGIN
  _email := lower(NEW.email);
  _full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    _email
  );
  _provider := NEW.raw_app_meta_data->>'provider';

  -- Company SSO users come from managed identity providers and bypass
  -- invitation rows. Azure is the active UI path; Authentik is retained for
  -- existing/backend compatibility.
  IF _provider IN ('authentik', 'azure') THEN
    INSERT INTO public.profiles (user_id, email, full_name)
    VALUES (NEW.id, _email, _full_name)
    ON CONFLICT (user_id) DO UPDATE
      SET email = EXCLUDED.email,
          full_name = EXCLUDED.full_name,
          updated_at = now();

    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'user')
    ON CONFLICT (user_id, role) DO NOTHING;

    INSERT INTO public.app_access (user_id, app)
    VALUES (NEW.id, 'popdam'::public.app_name)
    ON CONFLICT (user_id, app) DO NOTHING;

    -- The person has joined, so their invitation is no longer pending
    -- (u2giants/popdam3#2033). Its role and apps are deliberately not applied.
    UPDATE public.invitations
    SET accepted_at = now()
    WHERE lower(email) = _email AND accepted_at IS NULL;

    RETURN NEW;
  END IF;

  -- Google and email/password remain invitation-only.
  SELECT * INTO _invitation
  FROM public.invitations
  WHERE lower(email) = _email AND accepted_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF _invitation IS NULL THEN
    RAISE EXCEPTION 'Access denied: no valid invitation found for %', _email;
  END IF;

  INSERT INTO public.profiles (user_id, email, full_name)
  VALUES (NEW.id, _email, _full_name)
  ON CONFLICT (user_id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        updated_at = now();

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, _invitation.role)
  ON CONFLICT (user_id, role) DO NOTHING;

  FOREACH _app IN ARRAY COALESCE(_invitation.apps, ARRAY['popdam']::public.app_name[])
  LOOP
    INSERT INTO public.app_access (user_id, app, granted_by)
    VALUES (NEW.id, _app, _invitation.invited_by)
    ON CONFLICT (user_id, app) DO NOTHING;
  END LOOP;

  IF NEW.invited_at IS NULL OR NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.invitations
    SET accepted_at = now()
    WHERE id = _invitation.id;
  END IF;

  RETURN NEW;
END;
$function$;

commit;
