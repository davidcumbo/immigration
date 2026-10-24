import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fetchPublicSpecialistProfile } from '../lib/publicSeoDetail';
import { supabase } from '../lib/supabase';
import { ProfileRouteSkeleton } from './ui/RouteShell';

/**
 * A specialist's old address, /specialists/<page id>: one person, one profile (the owner,
 * 2026-10-22), so it only leads to the owner's profile, the deep link's query (?tab=services)
 * kept and the old address replaced. The public envelope answers for a listed page, to anyone; a
 * page that is not listed — pending, refused, deactivated — is found through one direct read,
 * which the table's policy answers only to its owner and to staff. Nothing else: the old page is
 * gone, and an address nobody may open ends on "not found", never on an endless skeleton.
 */
export function SpecialistRedirect() {
  const { id } = useParams();
  const { t } = useLanguage();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const resolve = async () => {
      let owner = (await fetchPublicSpecialistProfile(id))?.specialist.owner_id ?? null;
      if (!owner && session) {
        const { data } = await supabase.from('business_profiles').select('owner_id').eq('id', id).maybeSingle();
        owner = data?.owner_id ?? null;
      }
      if (cancelled) return;
      if (owner) navigate(`/profile/${owner}${search}`, { replace: true });
      else setMissing(true);
    };
    void resolve();
    return () => { cancelled = true; };
  }, [id, session, navigate, search]);

  if (missing) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-foreground">
        <p>{t('profileNotFound')}</p>
      </div>
    );
  }

  // Meanwhile, the profile's own shell: that is the page this address opens.
  return <ProfileRouteSkeleton />;
}
