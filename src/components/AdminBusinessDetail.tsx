import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Mail, Phone, MapPin, Calendar, Hash, FileText, Star, Heart,
  CalendarCheck, Users, Briefcase, MessageSquare, CheckCircle2, XCircle, Plus,
  AlertCircle, Globe, Tag, User as UserIcon, Trash2, Loader2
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

  const statusClass = (status?: string | null) => cn(
    "px-3 py-1 rounded-sm text-xs font-semibold border",
    status === 'deactivated'
      ? "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
      : status === 'pending'
        ? "bg-muted-foreground/10 text-foreground border-border"
        : "bg-accent/10 text-accent border-accent/20"
  );

  const money = (value?: number | null, currency?: string | null) =>
    value === null || value === undefined ? '—' : formatServicePrice(value, currency ?? null, locale, t('serviceFree'));

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-12 bg-background border border-border rounded-sm animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="h-96 bg-background border border-border rounded-sm animate-pulse" />
          <div className="lg:col-span-2 space-y-8">
            <div className="h-28 bg-background border border-border rounded-sm animate-pulse" />
            <div className="h-64 bg-background border border-border rounded-sm animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!business) {
    return (
      <div className="bg-background border border-border rounded-sm p-12 text-center">
        <AlertCircle size={32} className="text-muted-foreground mx-auto mb-4" />
        <p className="text-sm font-semibold text-foreground">{t('businessNotFound')}</p>
        <button
          onClick={onBack}
          className="mt-6 px-4 py-2 bg-accent/10 text-accent border border-accent/20 text-xs font-semibold rounded-sm inline-flex items-center gap-2"
        >
          <ArrowLeft size={14} /> {t('backToBusinesses')}
        </button>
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

  return (
    <div className="space-y-8">
      {/* Header with the same actions as the list */}
      <div className="bg-background border border-border rounded-sm p-6 flex flex-col md:flex-row md:items-center gap-4 justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-3 text-xs font-semibold text-muted-foreground hover:text-accent transition-colors"
        >
          <span className="p-2 bg-surface border border-border rounded-sm">
            <ArrowLeft size={16} />
          </span>
          {t('backToBusinesses')}
        </button>

        <div className="flex items-center gap-2">
          {business.owner && (
            <button
              onClick={() => onMessage(business.owner)}
              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
              title={t('contactAdmin')}
            >
              <MessageSquare size={16} />
            </button>
          )}
          {business.status === 'active' ? (
            <button
              onClick={() => onAction(business.id, 'deactivate', business.owner?.id)}
              className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all"
              title={t('deactivate')}
            >
              <XCircle size={16} />
            </button>
          ) : (
            <button
              onClick={() => onAction(business.id, 'activate', business.owner?.id)}
              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
              title={t('activate')}
            >
              <CheckCircle2 size={16} />
            </button>
          )}
          <button
            onClick={() => onAction(business.id, 'delete', business.owner?.id)}
            className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
            title={t('delete')}
          >
            <Plus className="rotate-45" size={16} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Identity */}
        <div className="bg-background border border-border rounded-sm overflow-hidden h-fit">
          <div className="p-8 border-b border-border flex flex-col items-center text-center">
            <Avatar
              src={business.logo_url}
              alt={business.business_name || business.name || t('business')}
              className="w-24 h-24 rounded-sm border border-border"
            />
            <h3 className="mt-4 text-sm font-semibold text-foreground">
              {business.business_name || business.name || '—'}
            </h3>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className={statusClass(business.status)}>{t(business.status) || business.status}</span>
              {business.is_verified && (
                <span className="px-3 py-1 rounded-sm text-xs font-semibold border border-border text-foreground inline-flex items-center gap-1.5">
                  <VerifiedBadge size={14} /> {t('verified')}
                </span>
              )}
            </div>
          </div>

          {/* Owner — cross-links into the user detail */}
          {business.owner && (
            <button
              onClick={() => onOpenUser?.(business.owner.id)}
              className="w-full px-8 py-4 border-b border-border flex items-center gap-3 hover:bg-white/[0.02] transition-colors text-left group"
            >
              <Avatar
                src={business.owner.avatar_url}
                alt={business.owner.full_name || ''}
                className="w-10 h-10 rounded-sm border border-border"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted-foreground">{t('owner')}</p>
                <p className="text-xs font-bold text-foreground group-hover:text-accent transition-colors truncate">
                  {business.owner.full_name || '—'}
                </p>
                <p className="text-xs text-muted-foreground truncate">{business.owner.email}</p>
              </div>
            </button>
          )}

          <div className="divide-y divide-border/40">
            {infoRows.map((row) => (
              <div key={row.label} className="px-8 py-4 flex items-start gap-3">
                <row.icon size={14} className="text-muted-foreground mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">{row.label}</p>
                  <p className={cn("text-xs text-foreground mt-1 break-words", row.mono && "font-mono opacity-80")}>
                    {row.value || '—'}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {business.bio && (
            <div className="px-8 py-6 border-t border-border">
              <p className="text-xs font-semibold text-muted-foreground mb-2">{t('bio')}</p>
              <p className="text-xs text-foreground leading-relaxed whitespace-pre-line">{business.bio}</p>
            </div>
          )}

          {(business.deactivation_reason || business.deactivated_until) && (
            <div className="px-8 py-6 border-t border-border">
              <p className="text-xs font-semibold text-error mb-2">{t('deactivated')}</p>
              {business.deactivation_reason && (
                <p className="text-xs text-foreground leading-relaxed">{business.deactivation_reason}</p>
              )}
              {business.deactivated_until && (
                <p className="text-xs text-muted-foreground mt-1">
                  {t('until')} {formatDate(business.deactivated_until)}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 space-y-8">
          {/* Stats */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {stats.map((stat) => (
              <div key={stat.label} className="bg-background border border-border rounded-sm p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                    <stat.icon size={16} />
                  </div>
                </div>
                <p className="text-2xl font-semibold text-foreground">{stat.value}</p>
                <p className="text-xs font-semibold text-muted-foreground mt-1">
                  {stat.label}{stat.hint ? ` · ${stat.hint}` : ''}
                </p>
              </div>
            ))}
          </div>

          {/* Services */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('servicesOffered')}</h3>
            </div>
            {services.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-6 py-4">{t('name')}</th>
                      <th className="px-6 py-4">{t('price')}</th>
                      <th className="px-6 py-4">{t('serviceSessionLength')}</th>
                      <th className="px-6 py-4">{t('created')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {services.map((service) => (
                      <tr key={service.id} className="hover:bg-white/[0.01] transition-colors">
                        <td className="px-6 py-4 text-xs font-bold text-foreground">
                          <span className="block">{service.title}</span>
                          <span className="block font-semibold text-muted-foreground">{t(CONFIRMATION_LABEL_KEYS[service.confirmation])}</span>
                          {service.video_mode !== 'off' && (
                            <span className="block font-semibold text-muted-foreground">
                              {`${t('adminServiceFaceToFace')} · ${t(VIDEO_MODE_LABEL_KEYS[service.video_mode])}`}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{money(service.price, service.currency)}</td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{formatSession(service.session_minutes, locale)}</td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{formatDate(service.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noServices')}</div>
            )}
          </div>

          {/* Reviews */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-foreground">{t('reviewsLabel')}</h3>
              {averageRating && (
                <span className="px-3 py-1 rounded-sm text-xs font-semibold border bg-accent/10 text-accent border-accent/20">
                  ★ {averageRating} · {reviews.length}
                </span>
              )}
            </div>
            {reviews.length > 0 ? (
              <div className="divide-y divide-border/40">
                {reviews.slice(0, 8).map((review) => {
                  const author = customers.find((c) => c.id === review.user_id);
                  return (
                    <div key={review.id} className="p-6">
                      <div className="flex items-center justify-between gap-4 mb-2">
                        <p className="text-xs font-bold text-foreground truncate">
                          {author?.full_name || t('user')}
                        </p>
                        <span className="text-xs font-semibold text-accent shrink-0">
                          {'★'.repeat(Math.max(0, Math.min(5, review.rating || 0)))}
                        </span>
                      </div>
                      {review.comment && (
                        <p className="text-xs text-foreground leading-relaxed">{review.comment}</p>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">{formatDate(review.created_at)}</p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noReviews')}</div>
            )}
          </div>

          {/* Bookings */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('bookings')}</h3>
            </div>
            {bookings.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-6 py-4">{t('user')}</th>
                      <th className="px-6 py-4">{t('date')}</th>
                      <th className="px-6 py-4">{t('status')}</th>
                      <th className="px-6 py-4">{t('created')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {bookings.slice(0, 10).map((booking) => {
                      const client = customers.find((c) => c.id === booking.user_id);
                      return (
                        <tr key={booking.id} className="hover:bg-white/[0.01] transition-colors">
                          <td className="px-6 py-4 text-xs font-bold text-foreground">
                            {client?.full_name || '—'}
                          </td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">
                            {formatBookingWhen(
                              { startsAt: booking.starts_at, endsAt: booking.ends_at, timeZone: booking.time_zone, zoneAssumed: booking.zone_assumed },
                              'specialist',
                              viewerTimeZone(),
                              locale,
                              t,
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <span className={statusClass(booking.status)}>{t(booking.status) || booking.status}</span>
                          </td>
                          <td className="px-6 py-4 text-xs text-muted-foreground">{formatDate(booking.created_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noBookings')}</div>
            )}
          </div>

          {/* Service requests */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-foreground">{t('serviceRequests')}</h3>
              {requests.length > 0 && (
                <span className="text-xs font-semibold text-muted-foreground">
                  {t('totalValue')}: {money(requestsValue, requests[0]?.currency)}
                </span>
              )}
            </div>
            {requests.length > 0 ? (
              <div className="divide-y divide-border/40">
                {requests.slice(0, 8).map((request) => {
                  const client = customers.find((c) => c.id === request.user_id);
                  return (
                    <div key={request.id} className="p-6 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{client?.full_name || '—'}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {money(request.total_price, request.currency)} · {formatDate(request.created_at)}
                        </p>
                      </div>
                      <span className={statusClass(request.status)}>{t(request.status) || request.status}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noServiceRequests')}</div>
            )}
          </div>

          {/* Posts */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-foreground">{t('recentPostsTitle')}</h3>
              <span className="text-xs font-semibold text-muted-foreground">
                {postCount} {t('posts')}{videoCount > 0 ? ` · ${videoCount} ${t('videos')}` : ''}
              </span>
            </div>
            {posts.length > 0 ? (
              <div className="divide-y divide-border/40">
                {posts.map((post) => (
                  <div key={post.id} className="p-6 flex items-start gap-4 group">
                    {post.image_url ? (
                      <img src={mediaSrc(post.image_url)} alt="" className="w-12 h-12 object-cover rounded-sm border border-border shrink-0" />
                    ) : (
                      <div className="w-12 h-12 bg-surface border border-border rounded-sm flex items-center justify-center shrink-0">
                        <FileText size={16} className="text-muted-foreground" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground truncate">
                        {post.title || (post.content || '').slice(0, 60) || '—'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">{formatDate(post.created_at)}</p>
                    </div>
                    <button
                      onClick={() => deletePost(post.id)}
                      disabled={deletingPostId === post.id}
                      className="p-2 shrink-0 text-muted-foreground hover:text-danger border border-transparent hover:border-danger/30 hover:bg-surface-2 rounded-sm transition-all active:scale-95 disabled:opacity-60"
                      title={t('deletePost')}
                    >
                      {deletingPostId === post.id
                        ? <Loader2 size={14} className="animate-spin" />
                        : <Trash2 size={14} />}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noPostsFromBusiness')}</div>
            )}
          </div>

          {/* Followers */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-foreground">{t('followers')}</h3>
              <span className="px-3 py-1 rounded-sm text-xs font-semibold border bg-accent/10 text-accent border-accent/20">
                {business.followers_count ?? followers.length}
              </span>
            </div>
            {followers.length > 0 ? (
              <div className="divide-y divide-border/40">
                {followers.map((row) => (
                  <button
                    key={row.id}
                    onClick={() => row.follower?.id && onOpenUser?.(row.follower.id)}
                    className="w-full p-6 flex items-center gap-4 hover:bg-white/[0.02] transition-colors text-left group"
                  >
                    <Avatar
                      src={row.follower?.avatar_url}
                      alt={row.follower?.full_name || ''}
                      className="w-10 h-10 rounded-sm border border-border"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground group-hover:text-accent transition-colors truncate">
                        {row.follower?.full_name || t('user')}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">{row.follower?.email}</p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">{formatDate(row.created_at)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noFollowers')}</div>
            )}
          </div>

          {/* Audience: everyone who has actually transacted with this business */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('customers')}</h3>
              <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('customersHint')}</p>
            </div>
            {customers.length > 0 ? (
              <div className="divide-y divide-border/40">
                {customers.map((customer) => (
                  <button
                    key={customer.id}
                    onClick={() => onOpenUser?.(customer.id)}
                    className="w-full p-6 flex items-center gap-4 hover:bg-white/[0.02] transition-colors text-left group"
                  >
                    <Avatar
                      src={customer.avatar_url}
                      alt={customer.full_name || ''}
                      className="w-10 h-10 rounded-sm border border-border"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground group-hover:text-accent transition-colors truncate">
                        {customer.full_name || t('user')}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">{customer.email}</p>
                    </div>
                    <UserIcon size={14} className="text-muted-foreground shrink-0" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noCustomers')}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminBusinessDetail;
