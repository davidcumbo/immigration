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
import './profileVisits.css';

/** Mock format: 14/02/2025 (day without leading zero, month padded). */
export function formatVisitDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.getDate();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function placesCountLabel(count: number, t: (key: string) => string): string {
  if (count === 1) return t('visitsPlacesCountOne') || '1 local';
  return (t('visitsPlacesCount') || '{n} locais').replace('{n}', String(count));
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
  const lang = geoLanguage(language);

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

  return (
    <div className="profile-visits">
      {isOwner && (
        <div className="profile-visits-checkin">
          <button
            type="button"
            onClick={onCheckIn}
            disabled={checkingIn}
            className="ui-pill ui-pill--primary ui-pill--keep-label inline-flex items-center gap-2"
          >
            {checkingIn ? <Loader2 size={16} className="animate-spin" /> : <MapPin size={16} />}
            {t('visitsImHere') || 'Estou aqui'}
          </button>
          <p className="profile-visits-checkin-hint">
            {t('visitsImHereHint') || 'Usa a sua localização actual para registar o local e o país automaticamente.'}
          </p>
        </div>
      )}

      {loading ? (
        <div className="profile-visits-loading">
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
        <div className="profile-visits-list">
          {countries.map((group) => {
            const known = countryByCode(group.code);
            const title = known?.names[lang] || group.name || group.code;
            const code = group.code.toLowerCase();
            const count = placesCountLabel(group.places.length, t);
            return (
              <section key={group.code} className="profile-visits-country">
                <Link to={countryTurismoPath(code)} className="profile-visits-country-head">
                  <CountryFlag code={group.code} emoji={flagEmoji(group.code)} size="sm" />
                  <span className="profile-visits-country-title">
                    <span className="profile-visits-country-name">{title}</span>
                    <span className="profile-visits-country-count" aria-label={count}>
                      {' · '}
                      {count}
                    </span>
                  </span>
                </Link>
                <ul className="profile-visits-places">
                  {group.places.map((place) => (
                    <li key={place.id} className="profile-visits-place">
                      <MapPin size={18} className="profile-visits-place-pin" aria-hidden="true" />
                      <span className="profile-visits-place-main">
                        <span className="profile-visits-place-name">{place.place_name}</span>
                        <span className="profile-visits-place-date">{formatVisitDay(place.visited_at)}</span>
                      </span>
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
