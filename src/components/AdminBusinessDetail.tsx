import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Mail, Phone, MapPin, Calendar, Hash, FileText, Star, Heart,
  CalendarCheck, Users, Briefcase, MessageSquare, CheckCircle2, XCircle,
  Globe, Tag, Trash2, Loader2
} from 'lucide-react';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { localeTag } from '../lib/i18n/language';
import { formatBookingWhen, viewerTimeZone } from '../lib/bookingTime';
import { CONFIRMATION_LABEL_KEYS, VIDEO_MODE_LABEL_KEYS, formatServicePrice, formatSession } from '../lib/serviceCatalog';
import { DashCard, DashFigure } from '../dashboard/DashKit';
import { statusChipClass } from './console/consoleUi';
import '../dashboard/people.css';
import { mediaSrc } from '../lib/platform';

interface AdminBusinessDetailProps {
  businessId: string;
  onBack: () => void;
  onMessage: (user: any) => void;
  onAction: (businessId: string, action: 'delete' | 'activate' | 'deactivate', ownerId?: string) => void;
  /** Opens a user's profile in the Users tab (owner / customer cross-links). */
  onOpenUser?: (userId: string) => void;
  refreshKey?: number;
}

/**
 * The chip of a booking's or a service request's status: green once it is approved, orange while it
 * waits for someone, red when it was refused, plain for the rest (the dashboards' colours, which carry a meaning).
 */
function requestChipClass(status?: string | null): string {
  if (status === 'approved' || status === 'confirmed' || status === 'completed' || status === 'active') return 'dash-chip dash-chip--good';
  if (status === 'pending') return 'dash-chip dash-chip--accent';
  if (status === 'rejected') return 'dash-chip dash-chip--bad';
  return 'dash-chip';
}

export function AdminBusinessDetail({
  businessId, onBack, onMessage, onAction, onOpenUser, refreshKey = 0,
}: AdminBusinessDetailProps) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const locale = localeTag(language);
  const [loading, setLoading] = useState(true);
  const [business, setBusiness] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [postCount, setPostCount] = useState(0);
  const [videoCount, setVideoCount] = useState(0);
  const [services, setServices] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [followers, setFollowers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchDetail = async () => {
      try {
        setLoading(true);
        const [
          { data: biz },
          { data: postRows, count: postsTotal },
          { count: videosTotal },
          { data: serviceRows },
          { data: reviewRows },
          { data: bookingRows },
          { data: requestRows },
          { data: followerRows },
        ] = await Promise.all([
          supabase
            .from('business_profiles')
            .select('*, owner:profiles_private!business_profiles_owner_id_fkey(id, full_name, email, avatar_url)')
            .eq('id', businessId)
            .maybeSingle(),
          supabase
            .from('posts')
            .select('id, title, content, image_url, created_at', { count: 'exact' })
            .eq('business_id', businessId)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('video_posts')
            .select('id', { count: 'exact', head: true })
            .eq('business_id', businessId),
          supabase
            .from('services')
            .select('id, title, description, price, currency, session_minutes, confirmation, video_mode, created_at')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
          supabase
            .from('reviews')
            .select('id, rating, comment, created_at, user_id')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
          // Visible to admins since migration 20260726000003.
          supabase
            .from('bookings')
            .select('id, status, created_at, starts_at, ends_at, time_zone, zone_assumed, user_id, service_id')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
          supabase
            .from('menu_requests')
            .select('id, status, total_price, currency, created_at, user_id')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
          supabase
            .from('business_followers')
            .select('id, created_at, follower:profiles_private!business_followers_user_id_fkey(id, full_name, email, avatar_url)')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
        ]);

        if (cancelled) return;

        setBusiness(biz);
        setPosts(postRows || []);
        setPostCount(postsTotal || 0);
        setVideoCount(videosTotal || 0);
        setServices(serviceRows || []);
        setReviews(reviewRows || []);
        setBookings(bookingRows || []);
        setRequests(requestRows || []);
        setFollowers(followerRows || []);

        // Everyone who has actually transacted with this business, in one list.
        const ids = Array.from(new Set([
          ...(reviewRows || []).map((r: any) => r.user_id),
          ...(bookingRows || []).map((b: any) => b.user_id),
          ...(requestRows || []).map((r: any) => r.user_id),
        ].filter(Boolean)));

        if (ids.length > 0) {
          const { data: people } = await supabase
            .from('profiles_private')
            .select('id, full_name, email, avatar_url')
            .in('id', ids);
          if (!cancelled) setCustomers(people || []);
        } else if (!cancelled) {
          setCustomers([]);
        }
      } catch (err) {
        console.error('Error fetching business detail:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchDetail();
    return () => { cancelled = true; };
  }, [businessId, refreshKey]);

  const formatDate = (value?: string | null) =>
    value ? new Date(value).toLocaleDateString() : '—';

  // Admin moderation. The DELETE is authorised in the database by the
  // "Admins can delete any post" policy — this button is only the trigger.
  const deletePost = async (postId: string) => {
    if (!confirm(t('confirmDeletePost'))) return;
    setDeletingPostId(postId);
    try {
      const { error } = await supabase.from('posts').delete().eq('id', postId);
      if (error) throw error;
      setPosts((current) => current.filter((p) => p.id !== postId));
      setPostCount((c) => Math.max(0, c - 1));
      addToast(t('postDeleted'), 'success');
    } catch (err: any) {
      addToast(err?.message || t('postDeleteError'), 'error');
    } finally {
      setDeletingPostId(null);
    }
  };

  const money = (value?: number | null, currency?: string | null) =>
    value === null || value === undefined ? '—' : formatServicePrice(value, currency ?? null, locale, t('serviceFree'));

  const number = (value: number) => new Intl.NumberFormat(language).format(value);

  if (loading) {
    return (
      <div className="dash-grid dash-people" aria-busy="true">
        <div className="dash-skeleton dash-span-12" style={{ height: 190 }} />
        <div className="dash-skeleton dash-span-12" style={{ height: 150 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 300 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 300 }} />
        <div className="dash-skeleton dash-span-12" style={{ height: 220 }} />
      </div>
    );
  }

  if (!business) {
    return (
      <div className="dash-grid dash-people">
        <DashCard span={12}>
          <p className="dash-empty">{t('businessNotFound')}</p>
          <div className="dash-actions people-center">
            <button type="button" className="dash-btn" onClick={onBack}>
              <ArrowLeft size={15} aria-hidden="true" /> {t('backToBusinesses')}
            </button>
          </div>
        </DashCard>
      </div>
    );
  }

  const averageRating = reviews.length > 0
    ? (reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviews.length).toFixed(1)
    : null;

  const requestsValue = requests.reduce((sum, r) => sum + (Number(r.total_price) || 0), 0);

  const infoRows = [
    { icon: Tag, label: t('category'), value: business.category || (business.categories || []).join(', ') },
    { icon: Mail, label: t('email'), value: business.email },
    { icon: Phone, label: t('phone'), value: business.phone },
    { icon: MapPin, label: t('address'), value: business.address },
    { icon: Calendar, label: t('memberSince'), value: formatDate(business.created_at) },
    { icon: Globe, label: t('publicIdLabel'), value: business.public_id, mono: true },
    { icon: Hash, label: t('businessIdLabel'), value: business.id, mono: true },
  ];

  const stats = [
    { icon: Heart, label: t('followers'), value: business.followers_count ?? followers.length },
    { icon: FileText, label: t('posts'), value: postCount },
    { icon: Briefcase, label: t('services'), value: services.length },
    { icon: Star, label: t('reviewsLabel'), value: reviews.length, hint: averageRating ? `★ ${averageRating}` : null },
    { icon: CalendarCheck, label: t('bookings'), value: bookings.length },
    { icon: Users, label: t('customers'), value: customers.length },
  ];

  let order = 0;
  const next = () => order++;

  return (
    <div className="dash-grid dash-people">
      {/* Header with the same actions as the list */}
      <DashCard span={12} index={next()}>
        <div className="people-bar">
          <button type="button" className="dash-btn" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> {t('backToBusinesses')}
          </button>
          <div className="people-actions">
            {business.owner && (
              <button type="button" className="dash-icon-btn" onClick={() => onMessage(business.owner)} title={t('contactAdmin')} aria-label={t('contactAdmin')}>
                <MessageSquare size={15} aria-hidden="true" />
              </button>
            )}
            {business.status === 'active' ? (
              <button type="button" className="dash-icon-btn" onClick={() => onAction(business.id, 'deactivate', business.owner?.id)} title={t('deactivate')} aria-label={t('deactivate')}>
                <XCircle size={15} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="dash-icon-btn" onClick={() => onAction(business.id, 'activate', business.owner?.id)} title={t('activate')} aria-label={t('activate')}>
                <CheckCircle2 size={15} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="dash-icon-btn" onClick={() => onAction(business.id, 'delete', business.owner?.id)} title={t('delete')} aria-label={t('delete')}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="people-identity">
          <Avatar src={business.logo_url} alt="" className="people-avatar" />
          <div className="people-who">
            <h2 className="people-name">{business.business_name || business.name || '—'}</h2>
            <div className="people-chips">
              <span className={statusChipClass(business.status)}>{t(business.status) || business.status}</span>
              {business.is_verified && (
                <span className="dash-chip"><VerifiedBadge size={13} /> {t('verified')}</span>
              )}
            </div>
          </div>
        </div>
      </DashCard>

      <div className="people-stats people-stats--3">
        {stats.map((stat) => (
          <DashCard key={stat.label} index={next()} title={stat.label}
            action={<span className="people-ico"><stat.icon size={15} aria-hidden="true" /></span>}>
            <DashFigure value={Number(stat.value) || 0} format={number} small />
            {stat.hint && <p className="dash-card-desc">{stat.hint}</p>}
          </DashCard>
        ))}
      </div>

      {/* Identity: the owner (cross-links into the user detail) and the page's facts */}
      <DashCard span={6} index={next()} title={t('basicInfo')}>
        {business.owner && (
          <ul className="dash-rows">
            <li>
              <button type="button" className="dash-row people-link" onClick={() => onOpenUser?.(business.owner.id)}>
                <Avatar src={business.owner.avatar_url} alt="" className="dash-photo" />
                <span className="dash-row-main">
                  <span className="dash-row-desc">{t('owner')}</span>
                  <span className="dash-row-title">{business.owner.full_name || '—'}</span>
                  <span className="dash-row-desc">{business.owner.email}</span>
                </span>
              </button>
            </li>
          </ul>
        )}

        <dl className="people-facts">
          {infoRows.map((row) => (
            <div key={row.label} className={cn('people-fact', row.mono && 'people-fact--mono')}>
              <dt><row.icon size={12} aria-hidden="true" /> {row.label}</dt>
              <dd>{row.value || '—'}</dd>
            </div>
          ))}
          {business.bio && (
            <div className="people-fact people-fact--wide">
              <dt>{t('bio')}</dt>
              <dd>{business.bio}</dd>
            </div>
          )}
          {(business.deactivation_reason || business.deactivated_until) && (
            <div className="people-fact people-fact--wide">
              <dt><span className="text-error">{t('deactivated')}</span></dt>
              {business.deactivation_reason && <dd>{business.deactivation_reason}</dd>}
              {business.deactivated_until && (
                <dd className="people-muted">{t('until')} {formatDate(business.deactivated_until)}</dd>
              )}
            </div>
          )}
        </dl>
      </DashCard>

      {/* Services */}
      <DashCard span={6} index={next()} title={t('servicesOffered')}>
        {services.length > 0 ? (
          <ul className="dash-rows">
            {services.map((service) => (
              <li key={service.id} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title">{service.title}</span>
                  <span className="dash-row-desc">{t(CONFIRMATION_LABEL_KEYS[service.confirmation])}</span>
                  {service.video_mode !== 'off' && (
                    <span className="dash-row-desc">
                      {`${t('adminServiceFaceToFace')} · ${t(VIDEO_MODE_LABEL_KEYS[service.video_mode])}`}
                    </span>
                  )}
                </span>
                <span className="dash-row-actions">
                  <span className="dash-row-value">{money(service.price, service.currency)}</span>
                  <span className="dash-row-meta">{formatSession(service.session_minutes, locale)} · {formatDate(service.created_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noServices')}</p>
        )}
      </DashCard>

      {/* Reviews */}
      <DashCard span={6} index={next()} title={t('reviewsLabel')}
        action={averageRating ? <span className="dash-chip dash-chip--accent">★ {averageRating} · {reviews.length}</span> : undefined}>
        {reviews.length > 0 ? (
          <ul className="dash-rows">
            {reviews.slice(0, 8).map((review) => {
              const author = customers.find((c) => c.id === review.user_id);
              const stars = Math.max(0, Math.min(5, review.rating || 0));
              return (
                <li key={review.id} className="dash-row">
                  <span className="dash-row-main" style={{ gap: 4 }}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="dash-row-title">{author?.full_name || t('user')}</span>
                      <span className="dash-row-value people-stars" role="img" aria-label={`${stars} / 5`}>{'★'.repeat(stars)}</span>
                    </span>
                    {review.comment && <span className="people-text">{review.comment}</span>}
                    <span className="dash-row-desc">{formatDate(review.created_at)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="dash-empty">{t('noReviews')}</p>
        )}
      </DashCard>

      {/* Bookings */}
      <DashCard span={6} index={next()} title={t('bookings')}>
        {bookings.length > 0 ? (
          <ul className="dash-rows">
            {bookings.slice(0, 10).map((booking) => {
              const client = customers.find((c) => c.id === booking.user_id);
              return (
                <li key={booking.id} className="dash-row dash-row--wrap">
                  <span className="dash-row-main">
                    <span className="dash-row-title">{client?.full_name || '—'}</span>
                    <span className="dash-row-desc people-wrap">
                      {formatBookingWhen(
                        { startsAt: booking.starts_at, endsAt: booking.ends_at, timeZone: booking.time_zone, zoneAssumed: booking.zone_assumed },
                        'specialist',
                        viewerTimeZone(),
                        locale,
                        t,
                      )}
                    </span>
                  </span>
                  <span className="dash-row-actions">
                    <span className={requestChipClass(booking.status)}>{t(booking.status) || booking.status}</span>
                    <span className="dash-row-meta">{formatDate(booking.created_at)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="dash-empty">{t('noBookings')}</p>
        )}
      </DashCard>

      {/* Service requests */}
      <DashCard span={6} index={next()} title={t('serviceRequests')}
        description={requests.length > 0 ? `${t('totalValue')}: ${money(requestsValue, requests[0]?.currency)}` : undefined}>
        {requests.length > 0 ? (
          <ul className="dash-rows">
            {requests.slice(0, 8).map((request) => {
              const client = customers.find((c) => c.id === request.user_id);
              return (
                <li key={request.id} className="dash-row dash-row--wrap">
                  <span className="dash-row-main">
                    <span className="dash-row-title">{client?.full_name || '—'}</span>
                    <span className="dash-row-desc">{money(request.total_price, request.currency)} · {formatDate(request.created_at)}</span>
                  </span>
                  <span className="dash-row-actions">
                    <span className={requestChipClass(request.status)}>{t(request.status) || request.status}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="dash-empty">{t('noServiceRequests')}</p>
        )}
      </DashCard>

      {/* Posts */}
      <DashCard span={6} index={next()} title={t('recentPostsTitle')}
        description={`${postCount} ${t('posts')}${videoCount > 0 ? ` · ${videoCount} ${t('videos')}` : ''}`}>
        {posts.length > 0 ? (
          <ul className="dash-rows">
            {posts.map((post) => (
              <li key={post.id} className="dash-row">
                {post.image_url ? (
                  <img src={mediaSrc(post.image_url)} alt="" className="dash-thumb" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                ) : (
                  <span className="dash-thumb people-thumb-empty"><FileText size={16} aria-hidden="true" /></span>
                )}
                <span className="dash-row-main">
                  <span className="dash-row-title">{post.title || (post.content || '').slice(0, 60) || '—'}</span>
                  <span className="dash-row-desc">{formatDate(post.created_at)}</span>
                </span>
                <span className="dash-row-actions">
                  <button
                    type="button"
                    className="dash-icon-btn"
                    onClick={() => deletePost(post.id)}
                    disabled={deletingPostId === post.id}
                    title={t('deletePost')}
                    aria-label={t('deletePost')}
                  >
                    {deletingPostId === post.id
                      ? <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      : <Trash2 size={14} aria-hidden="true" />}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noPostsFromBusiness')}</p>
        )}
      </DashCard>

      {/* Followers */}
      <DashCard span={6} index={next()} title={t('followers')}
        action={<span className="dash-chip dash-chip--accent">{business.followers_count ?? followers.length}</span>}>
        {followers.length > 0 ? (
          <ul className="dash-rows">
            {followers.map((row) => (
              <li key={row.id}>
                <button type="button" className="dash-row people-link" onClick={() => row.follower?.id && onOpenUser?.(row.follower.id)}>
                  <Avatar src={row.follower?.avatar_url} alt="" className="dash-photo" />
                  <span className="dash-row-main">
                    <span className="dash-row-title">{row.follower?.full_name || t('user')}</span>
                    <span className="dash-row-desc">{row.follower?.email}</span>
                  </span>
                  <span className="dash-row-meta">{formatDate(row.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noFollowers')}</p>
        )}
      </DashCard>

      {/* Audience: everyone who has actually transacted with this business */}
      <DashCard span={6} index={next()} title={t('customers')} description={t('customersHint')}>
        {customers.length > 0 ? (
          <ul className="dash-rows">
            {customers.map((customer) => (
              <li key={customer.id}>
                <button type="button" className="dash-row people-link" onClick={() => onOpenUser?.(customer.id)}>
                  <Avatar src={customer.avatar_url} alt="" className="dash-photo" />
                  <span className="dash-row-main">
                    <span className="dash-row-title">{customer.full_name || t('user')}</span>
                    <span className="dash-row-desc">{customer.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noCustomers')}</p>
        )}
      </DashCard>
    </div>
  );
}

export default AdminBusinessDetail;
