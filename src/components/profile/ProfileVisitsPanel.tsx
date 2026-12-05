import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, MapPin } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { countryTurismoPath } from '../../lib/countryPaths';
import { countryByCode, geoLanguage } from '../../lib/geo/countries';
import { flagEmoji } from '../../lib/countryGuide';
import { requestCurrentPosition } from '../../lib/permissionAsk';
import { queryKeys } from '../../lib/queryKeys';
import {
  checkInFailure,
  checkInProfileVisit,
  fetchProfileVisits,
  type ProfileVisitCountry,
} from '../../lib/profileVisitsClient';
import { CountryFlag } from '../ui/CountryFlag';
import { cn } from '../../lib/utils';

function formatVisitDay(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ProfileVisitsPanel({
  profileId,
  isOwner,
}: {
  profileId: string;
  isOwner: boolean;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [countries, setCountries] = useState<ProfileVisitCountry[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    const data = await fetchProfileVisits(profileId);
    setCountries(data.countries);
    setLoading(false);
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.visitsCount(profileId) });
  }, [profileId, queryClient]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onCheckIn = () => {
    if (checkingIn || !isOwner) return;
    setCheckingIn(true);
    requestCurrentPosition(
      async (position) => {
        try {
          const result = await checkInProfileVisit(
            position.coords.latitude,
            position.coords.longitude,
          );
          const failure = checkInFailure(result);
          if (failure) {
            if (failure === 'duplicate') {
              addToast(t('visitsDuplicate') || 'Este local já está nas suas visitas.', 'info');
            } else if (failure === 'limit') {
              addToast(t('visitsLimit') || 'Limite de visitas atingido.', 'error');
            } else if (failure === 'Too many requests.') {
              addToast(t('visitsRateLimited') || 'Demasiados pedidos. Tente mais tarde.', 'error');
            } else {
              addToast(t('visitsCheckInFailed') || 'Não foi possível registar a visita.', 'error');
            }
            return;
          }
          addToast(t('visitsCheckInOk') || 'Visita registada.', 'success');
          await reload();
        } finally {
          setCheckingIn(false);
        }
      },
      () => {
        setCheckingIn(false);
        addToast(t('visitsLocationDenied') || 'Precisamos da sua localização para registar a visita.', 'error');
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const lang = geoLanguage(language);

  return (
    <div className="space-y-4">
      {isOwner && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onCheckIn}
            disabled={checkingIn}
            className="ui-pill ui-pill--primary ui-pill--keep-label inline-flex items-center gap-2"
          >
            {checkingIn ? <Loader2 size={16} className="animate-spin" /> : <MapPin size={16} />}
            {t('visitsImHere') || 'Estou aqui'}
          </button>
          <p className="text-sm text-muted-foreground max-w-md">
            {t('visitsImHereHint') || 'Usa a sua localização actual para registar o local e o país automaticamente.'}
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
          <Loader2 size={16} className="animate-spin" />
          {t('loading') || 'A carregar…'}
        </div>
      ) : countries.length === 0 ? (
        <div className="ui-card ui-card--padded ui-empty text-center py-10">
          <MapPin className="mx-auto mb-3 text-muted-foreground" size={28} />
          <p className="ui-empty-title text-base font-bold">
            {t('visitsEmptyTitle') || 'Ainda sem visitas'}
          </p>
          <p className="ui-empty-desc text-sm text-muted-foreground mt-1">
            {isOwner
              ? (t('visitsEmptyOwner') || 'Quando estiver num local, toque em Estou aqui.')
              : (t('visitsEmptyVisitor') || 'Este membro ainda não registou locais visitados.')}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {countries.map((group) => {
            const known = countryByCode(group.code);
            const title = known?.names[lang] || group.name || group.code;
            const code = group.code.toLowerCase();
            return (
              <section key={group.code} className="ui-card overflow-hidden">
                <Link
                  to={countryTurismoPath(code)}
                  className="flex items-center gap-3 px-4 py-3 border-b border-border hover:bg-surface-2 transition-colors"
                >
                  <CountryFlag code={group.code} emoji={flagEmoji(group.code)} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="ui-row-title truncate !font-bold">{title}</p>
                    <p className="ui-row-desc">
                      {(t('visitsPlacesCount') || '{n} locais').replace('{n}', String(group.places.length))}
                    </p>
                  </div>
                </Link>
                <ul className="divide-y divide-border">
                  {group.places.map((place) => (
                    <li key={place.id} className={cn('px-4 py-3 flex items-start gap-3')}>
                      <MapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[length:calc(15px*var(--a11y-text,1))] font-bold text-foreground truncate">
                          {place.place_name}
                        </p>
                        <p className="text-[length:calc(13px*var(--a11y-text,1))] text-muted-foreground">
                          {formatVisitDay(place.visited_at, language)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
