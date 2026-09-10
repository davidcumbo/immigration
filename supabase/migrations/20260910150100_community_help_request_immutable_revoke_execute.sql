-- Trigger functions in this codebase are never directly RPC-callable (see
-- community_contribution_immutable for the established pattern). This one
-- was created without the matching revoke, leaking EXECUTE to PUBLIC and
-- authenticated via /rest/v1/rpc/community_help_request_immutable.
revoke all on function public.community_help_request_immutable() from public, anon, authenticated;
