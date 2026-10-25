-- A journey document the AI review approved can become "validated": the member confirms Panfilo's
-- card in the chat (worker/ai/tools/registry.ts validate_document), and the document centre shows
-- it in green. Owner, 2026-10-25: "os documentos a IA só manda cartão de validação dum documento
-- se a IA aprovar o documento e quando validado, o status passa de aprovado para validado".
--
-- journey_documents.status is free text that the owner of a row may write from the browser (its only
-- policy lets the owner do anything, and the page itself writes 'uploaded' and 'pending'). So
-- "validated" is guarded here, not in the card: a card is the member's consent, never the control.
--   - Nobody sets 'validated' directly, on insert or update; only journey_document_validate does,
--     inside its own transaction (the setting app.journey_document_validator).
--   - journey_document_validate validates only the member's own document whose current file the
--     signed AI review approved (status 'approved', ai_verified, the review's verdict and file).
--   - Another file voids the validation (the AI verdict guard already voids ai_verified).
--   - A new review of the same file that approves it again keeps it validated; one that does not
--     takes the review's verdict, like any document.
--   - A validated document stays completed: every count that reads is_completed keeps counting it.

create or replace function public.journey_documents_guard_validated()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if current_setting('app.journey_document_validator', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' or old.status is distinct from 'validated' then
    if new.status = 'validated' then
      raise exception 'Só um documento aprovado pela análise da IA pode ser validado, pelo Panfilo.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- The document was validated.
  if new.storage_key is distinct from old.storage_key or new.image_url is distinct from old.image_url then
    if new.status = 'validated' then
      new.status := 'uploaded';
      new.is_completed := false;
    end if;
    return new;
  end if;
  if new.status = 'approved' and current_setting('app.journey_ai_review_writer', true) = 'on' then
    new.status := 'validated';
  end if;
  if new.status = 'validated' then
    new.is_completed := true;
  end if;
  return new;
end;
$$;
revoke all on function public.journey_documents_guard_validated() from public, anon, authenticated;

drop trigger if exists journey_documents_guard_validated_trigger on public.journey_documents;
create trigger journey_documents_guard_validated_trigger
  before insert or update on public.journey_documents
  for each row execute function public.journey_documents_guard_validated();

create or replace function public.journey_document_validate(p_document_id uuid, p_actor text default 'member')
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_doc public.journey_documents%rowtype;
  v_verdict text;
  v_reviewed_key text;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_actor not in ('member', 'panfilo') then
    raise exception 'Ator inválido.' using errcode = '22023';
  end if;
  select * into v_doc from public.journey_documents d
   where d.id = p_document_id and d.user_id = v_uid
   for update;
  if v_doc.id is null then
    raise exception 'Documento não encontrado.' using errcode = 'P0002';
  end if;
  if v_doc.status = 'validated' then
    return jsonb_build_object('id', v_doc.id, 'title', v_doc.title, 'status', v_doc.status);
  end if;
  select r.verdict, r.storage_key into v_verdict, v_reviewed_key
    from public.journey_document_ai_reviews r
   where r.id = v_doc.ai_review_id and r.document_id = v_doc.id and r.user_id = v_uid;
  if v_doc.status is distinct from 'approved' or not v_doc.ai_verified
     or v_verdict is distinct from 'approved' or v_reviewed_key is distinct from v_doc.storage_key then
    raise exception 'Só um documento que a análise da IA aprovou, com o ficheiro que foi analisado, pode ser validado.' using errcode = '22023';
  end if;
  perform set_config('app.journey_document_validator', 'on', true);
  update public.journey_documents d
     set status = 'validated', is_completed = true
   where d.id = v_doc.id
  returning * into v_doc;
  perform set_config('app.journey_document_validator', 'off', true);
  perform public.journey_audit_write(p_actor, 'document.validated', 'journey_document', v_doc.id,
    jsonb_build_object('title', v_doc.title, 'review_id', v_doc.ai_review_id));
  return jsonb_build_object('id', v_doc.id, 'title', v_doc.title, 'status', v_doc.status);
end;
$$;
revoke all on function public.journey_document_validate(uuid, text) from public, anon;
grant execute on function public.journey_document_validate(uuid, text) to authenticated;
