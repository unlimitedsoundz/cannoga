-- Security: never trust a role supplied in client sign-up metadata.
-- Previously anyone could call supabase.auth.signUp({ options: { data: { role: 'ADMIN' } } })
-- with the public anon key and receive an ADMIN profile.
-- Every self-service sign-up becomes APPLICANT; staff roles are
-- assigned server-side (e.g. registerAdmin, which requires an existing ADMIN).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, first_name, last_name, country_of_residence, role, date_of_birth)
  VALUES (
    new.id,
    new.email,
    new.raw_user_meta_data->>'first_name',
    new.raw_user_meta_data->>'last_name',
    new.raw_user_meta_data->>'country_of_residence',
    'APPLICANT'::public.user_role,
    CASE
      WHEN (new.raw_user_meta_data->>'date_of_birth') IS NOT NULL AND (new.raw_user_meta_data->>'date_of_birth') <> ''
      THEN (new.raw_user_meta_data->>'date_of_birth')::DATE
      ELSE NULL
    END
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
