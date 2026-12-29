import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useNavigate, useParams } from 'react-router-dom';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import { fetchPublicBlogPost } from '../lib/publicSeoDetail';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { applyHeadSeo } from '../lib/pageHead';
import { removeSeoStatic } from '../lib/bootSplash';
import { blogArticlePath, buildBlogHeadSeo, isBlogSlug, parseBlogArticle } from '../lib/blogPage';
import {
  BookOpen,
  User,
  Calendar,
  Clock,
  ArrowLeft,
  ChevronRight,
  Share2,
  Bookmark,
  Check,
  TrendingUp,
  FileText,
  Search,
  CheckCircle2,
  Sparkles,
  Newspaper,
  Rss,
  AlertTriangle,
  Languages,
  Plus,
  X,
  Trash2,
  Pencil,
  Loader2
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { PageHeader } from '../components/ui/PageHeader';
import { UiField } from '../components/ui/Surface';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { ImageUpload } from '../components/ImageUpload';
import { Skeleton } from '../components/ui/Skeleton';
import { useHubBusinessProfile, isPublishingSpecialist } from '../lib/professionalHub';
import { mediaSrc, siteUrl } from '../lib/platform';
import { viewerScoped } from '../lib/queryKeys';
import { ArticleRecommendPrompt } from '../components/blog/ArticleRecommendPrompt';

// Shape shared by the hardcoded news defaults below and rows fetched from `blog_posts`.
// `urgency` is only set on news items — articles leave it undefined.
export interface BlogPostItem {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  cover_image: string | null;
  category: string | null;
  author_name: string | null;
  read_time: number | null;
  created_at: string | null;
  /** Absent on a list item (BLOG_LIST_COLUMNS): the text is read when the article is opened. */
  content?: string;
  urgency?: string | null;
  // Set on rows created through the News Centre (see 20260903120000_news_center.sql).
  // Absent/false on evergreen blog articles and on the hardcoded news defaults below.
  is_news?: boolean;
  author_id?: string | null;
  is_published?: boolean | null;
}

/** What the blog's list reads: every column but the article's text. */
const BLOG_LIST_COLUMNS = 'id, title, slug, summary, cover_image, category, author_name, read_time, urgency, is_published, created_at, is_news, author_id';

// The two kinds of row `blog_posts` holds. They share ONE composer below — same modal, same
// payload shaping, same "RLS is the real gate" model — because they are the same feature with
// two audiences. Only the category list, the urgency field and the copy differ:
//   'news'    → is_news = true,  published by admins, leaders and coordinators
//   'article' → is_news = false, published by admins and specialists
type PostKind = 'news' | 'article';

// A news row is created by admins, national leaders (platform_role 'leader') and city
// leaders (platform_role 'coordinator') — see is_platform_leader() in the migration above.
// Kept as a plain heuristic on `profile` rather than a network round trip: `profile` already
// carries `role`/`platform_role` via profiles_private (AuthContext.tsx).
function canManageNews(profile: any): boolean {
  return profile?.role === 'admin' || profile?.platform_role === 'leader' || profile?.platform_role === 'coordinator';
}

// One id both distinguishes a news row from an article (see `isNewsPost` heuristic used
// across BlogPage/Feed) and keeps titles that collide (two leaders covering the same event)
// from colliding on the unique `slug` column.
function slugifyPostTitle(title: string, kind: PostKind): string {
  const base = title
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${base || (kind === 'news' ? 'noticia' : 'artigo')}-${Date.now().toString(36)}`;
}

const NEWS_CREATE_CATEGORIES = ['Imigração', 'Viagens'];
// The composer offers exactly the categories the filter above the grid can select, from one
// list, so a specialist can never publish an article into a category no reader can filter to.
const ARTICLE_CREATE_CATEGORIES = ['Visas', 'Citizenship', 'Work', 'Estudo', 'Life Abroad'];
const NEWS_FILTER_CATEGORIES = ['Todos', ...NEWS_CREATE_CATEGORIES];
const ARTICLE_FILTER_CATEGORIES = ['Todos', ...ARTICLE_CREATE_CATEGORIES];

function createCategoriesFor(kind: PostKind): string[] {
  return kind === 'news' ? NEWS_CREATE_CATEGORIES : ARTICLE_CREATE_CATEGORIES;
}

const NEWS_URGENCY_OPTIONS: { value: string; label: string }[] = [
  { value: 'alta', label: 'Urgente' },
  { value: 'media', label: 'Alerta' },
  { value: 'normal', label: 'Informação' },
];

interface PostFormState {
  title: string;
  summary: string;
  content: string;
  cover_image: string;
  category: string;
  urgency: string;
}

function emptyPostForm(kind: PostKind): PostFormState {
  return {
    title: '',
    summary: '',
    content: '',
    cover_image: '',
    category: createCategoriesFor(kind)[0],
    urgency: 'normal',
  };
}

/**
 * The rolling headline bar above the news section.
 *
 * Cycles through REAL published headlines. It used to cycle through four hardcoded
 * sentences about consulate appointments and visa fee changes — invented copy, presented
 * with a live "24h" badge, on a platform whose readers make immigration decisions. Someone
 * could plan around a fabricated deadline, so the strings are gone and this now shows
 * nothing at all when there is no real news to show.
 */
function NewsTicker({ headlines }: { headlines: string[] }) {
  const { t } = useLanguage();
  const [currentTickerIndex, setCurrentTickerIndex] = React.useState(0);

  React.useEffect(() => {
    if (headlines.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentTickerIndex((prev) => (prev + 1) % headlines.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [headlines.length]);

  // Guards against an index left over from a longer list after news is republished.
  const headline = headlines[currentTickerIndex % Math.max(1, headlines.length)];
  if (!headline) return null;

  return (
    <div id="news-ticker-bar" className="ui-card ui-card--padded mb-8 flex items-center gap-3">
      <span className="flex items-center gap-1.5 font-semibold text-xs bg-accent text-accent-foreground px-2.5 py-1.5 rounded-sm flex-shrink-0">
        <Rss size={12} className="animate-pulse text-foreground" /> {t('breakingNews24h')}
      </span>
      <span className="text-foreground font-semibold transition-all duration-500 animate-in fade-in slide-in-from-right-2">
        {headline}
      </span>
    </div>
  );
}

// Locally-hosted, aggressively-cached fallback (see public/_headers) — swapped in
// whenever a post's own cover_image fails to load (dead/rate-limited external URL).
const FALLBACK_COVER_IMAGE = '/blog-covers/passport-travel.webp';
function handleCoverImageError(e: React.SyntheticEvent<HTMLImageElement>) {
  if (e.currentTarget.src.endsWith(FALLBACK_COVER_IMAGE)) return;
  e.currentTarget.src = mediaSrc(FALLBACK_COVER_IMAGE);
}

export function BlogPage() {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // `/blog/<slug>` is the platform's public individual-article surface (the `/blog` list is
  // not): functions/blog/[slug].ts answers it with the article's own static page. A shared link or
  // a search result lands here with a slug and no other context, so this has to work before the
  // rest of the page's data does. The old `/blog?slug=<slug>` form still opens, then moves to the
  // path (the effect below), so links already shared keep working and end up on the one URL.
  const { slug: pathSlug } = useParams();
  const legacySlug = searchParams.get('slug');
  const deepLinkSlug = pathSlug ?? legacySlug;
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSearch, setShowSearch] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [savedPosts, setSavedPosts] = useState<string[]>([]);

  // Informational content is where a lot of real intent shows up — someone reading
  // three residence-permit guides is telling the platform something the feed never
  // will. Reported as a view of the article, not of the whole page.
  useEntityView('blog', selectedPostId, 'blog');
  const [copySuccess, setCopySuccess] = useState<boolean>(false);

  // Composer state, shared by the News Centre and the Articles tab. `composerKind` is the
  // only thing that decides which of the two a submit produces — see the migrations for the
  // matching RLS gate on each.
  const [showPostModal, setShowPostModal] = useState(false);
  const [composerKind, setComposerKind] = useState<PostKind>('news');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postForm, setPostForm] = useState<PostFormState>(() => emptyPostForm('news'));
  const [savingPost, setSavingPost] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  // Who may publish an ARTICLE: an admin, or a specialist whose business an admin has
  // approved. Unlike canManageNews() this needs a row the profile does not carry, so it goes
  // through the Hub's existing business lookup — one shared cache entry with the dashboard,
  // not a second query. The real enforcement is blog_posts_insert_specialist /
  // is_active_specialist() in the database; this only decides whether the button is on screen.
  const { data: myBusiness } = useHubBusinessProfile();
  const canManageArticles = Boolean(user)
    && (profile?.role === 'admin' || isPublishingSpecialist(myBusiness));

  // Fetch published blog articles from Supabase — this is now the sole source for the
  // Articles tab (no more hardcoded mock articles). Skipped for an anonymous deep link: the
  // list itself is not part of the public surface, anon holds no grant on `blog_posts`, and
  // the one article that matters is read by the query further down.
  //
  // Everything but the text (BLOG_LIST_COLUMNS). A list never shows an article's body, yet the
  // whole blog's text came down with it on every visit — 206 KB for 57 items on 2026-10-06,
  // growing with every article — and was written to this device's persisted cache. The text
  // of the one article opened is read when it is opened.
  //
  // Key left as the existing literal string: 'blog-posts' is on
  // PERSISTED_PUBLIC_QUERY_ROOTS (queryPolicy.ts). Renaming it to a
  // centralized-factory shape (e.g. ['blog', 'list']) without also updating
  // that allowlist entry would silently drop this query out of persistence —
  // the exact class of bug fixed elsewhere this phase, just approached from
  // the other direction. Policy is applied via the factory; identity is not.
  const { data: dbPosts, isLoading } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: user ? viewerScoped(['blog-posts'], user.id) : ['blog-posts'],
    enabled: Boolean(user) || !deepLinkSlug,
    queryFn: async () => {
      const list = supabase
        .from('blog_posts')
        .select(BLOG_LIST_COLUMNS);
      const { data, error } = await (user
        ? list.or(`is_published.eq.true,author_id.eq.${user.id}`)
        : list.eq('is_published', true))
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('Failed to load blog_posts:', error);
        return [];
      }
      return data || [];
    }
  });

  const [activeSection, setActiveSection] = useState<'artigos' | 'noticias'>('artigos');
  const [newsCategory, setNewsCategory] = useState<string>('Todos');

  // Everything shown here comes from the database. There are deliberately no hardcoded
  // fallback articles: this is an immigration platform, and a fabricated headline about a
  // visa rule is something a reader could act on. An empty section is honest; an invented
  // one is not.
  const allPosts = React.useMemo<BlogPostItem[]>(() => dbPosts || [], [dbPosts]);

  // The article being read: one opened from the list, or the one behind a `?slug=` deep link.
  const selectedListPost = selectedPostId ? allPosts.find((post) => post.id === selectedPostId) : undefined;
  const readingSlug = selectedListPost?.slug ?? deepLinkSlug ?? null;

  // Its text, via the public Worker endpoint — edge-cached, so opening a popular article does
  // not reach the database. Fetched the same way regardless of session: the payload has no
  // per-caller component, and calling it only for anonymous visitors would mean two different
  // code paths to the same page. An author's own edit is written into this entry when it is
  // saved (handleSubmitPost), so they never read the cached version of what they just changed.
  const { data: slugPost, isError: articleFailed } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: ['blog-post-slug', readingSlug],
    queryFn: () => fetchPublicBlogPost(readingSlug as string),
    enabled: Boolean(readingSlug),
  });

  useEffect(() => {
    if (!pathSlug && isBlogSlug(legacySlug)) navigate(blogArticlePath(legacySlug), { replace: true });
  }, [pathSlug, legacySlug, navigate]);

  // On the article's own path the page owns the head (App's usePageTitle leaves /blog/* alone): the
  // same title, canonical, share card and Article data the server wrote into the static page, so
  // moving between pages inside the app keeps it right. The static layer the server drew over the
  // empty #root goes once this article is on screen — or once it is known there is none.
  useEffect(() => {
    if (!pathSlug) return undefined;
    const article = parseBlogArticle(slugPost);
    if (article) applyHeadSeo(buildBlogHeadSeo(article));
    else if (!articleFailed && slugPost !== null) return undefined;
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => cancelAnimationFrame(frame);
  }, [pathSlug, slugPost, articleFailed]);

  // A row counts as news when it was published through the News Centre. The old
  // `id.startsWith('news-')` branch existed only to catch the hardcoded demo rows and went
  // with them; `category` is kept because real rows predate the is_news column.
  const isNewsPost = React.useCallback(
    (post: BlogPostItem) => post.is_news === true || post.category === 'Notícias',
    []
  );

  const allArticles = React.useMemo(() => {
    return allPosts.filter(post => !isNewsPost(post));
  }, [allPosts, isNewsPost]);

  const allNews = React.useMemo(() => {
    return allPosts.filter(isNewsPost);
  }, [allPosts, isNewsPost]);

  const categories = ARTICLE_FILTER_CATEGORIES;
  const newsCategories = NEWS_FILTER_CATEGORIES;

  const filteredPosts = allArticles.filter(post => {
    const matchesCategory = selectedCategory === 'Todos' || post.category === selectedCategory;
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          post.summary?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const filteredNews = allNews.filter(post => {
    const matchesCategory = newsCategory === 'Todos' || post.category === newsCategory;
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          post.summary?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const publishedArticles = filteredPosts.filter((post) => post.is_published !== false);
  const featuredPost = publishedArticles.length > 0 ? publishedArticles[0] : null;
  const remainingPosts = filteredPosts.filter((post) => post.id !== featuredPost?.id);

  const openArticle = (post: BlogPostItem) => {
    if (post.is_published === false) {
      addToast(t('articleWaitingReview'), 'success');
      return;
    }
    setSelectedPostId(post.id);
  };

  const featuredNews = filteredNews.length > 0 ? filteredNews[0] : null;
  const remainingNews = filteredNews.length > 1 ? filteredNews.slice(1) : filteredNews;

  const handleShare = (post: any) => {
    const url = siteUrl(blogArticlePath(post.slug));
    navigator.clipboard.writeText(url).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  // Mirrors PostCard.tsx's handleTranslate — same Google Translate hand-off pattern
  // used across the platform, targeting the reader's selected app language.
  const handleTranslate = (post: BlogPostItem) => {
    const cleanText = (post.content ?? post.summary ?? '').replace(/<[^>]*>/g, '');
    const organizedText = post.title ? `${post.title}\n\n${cleanText}` : cleanText;
    const encodedText = encodeURIComponent(organizedText);
    const url = `https://translate.google.com/?sl=auto&tl=${language}&text=${encodedText}&op=translate`;
    openSafeExternalUrl(url);
  };

  const toggleSavePost = (id: string) => {
    if (savedPosts.includes(id)) {
      setSavedPosts(prev => prev.filter(pId => pId !== id));
    } else {
      setSavedPosts(prev => [...prev, id]);
    }
  };

  const openCreateModal = (kind: PostKind) => {
    setComposerKind(kind);
    setEditingPostId(null);
    setPostForm(emptyPostForm(kind));
    setShowPostModal(true);
  };

  // The kind is read off the row rather than off the tab: an author editing their own item
  // can only ever be editing the kind it already is, which is exactly what RLS allows.
  const openEditModal = async (post: BlogPostItem) => {
    // The list carries no text, and the editor must start from the article's CURRENT text: read
    // it from the table itself, never from the public endpoint's edge-cached copy.
    const { data: current, error: readError } = await supabase
      .from('blog_posts')
      .select('content')
      .eq('id', post.id)
      .maybeSingle();
    if (readError || !current) {
      addToast(t('errorGeneric') || 'Ocorreu um erro. Tente novamente.', 'error');
      return;
    }
    const kind: PostKind = isNewsPost(post) ? 'news' : 'article';
    setComposerKind(kind);
    setEditingPostId(post.id);
    setPostForm({
      title: post.title,
      summary: post.summary || '',
      content: current.content || '',
      cover_image: post.cover_image || '',
      category: post.category || createCategoriesFor(kind)[0],
      urgency: post.urgency || 'normal',
    });
    setShowPostModal(true);
  };

  // Insert/update a `blog_posts` row, as news (is_news = true) or as an article (false).
  // RLS is the real gate for both — blog_posts_insert_leadership / _update_leadership
  // (20260903120000) for news, blog_posts_insert_specialist / _update_specialist
  // (20260926120000) for articles. This only shapes the payload the same way for every case;
  // a caller without the role gets a policy violation back from Postgres, not a client-side
  // bypass of the check.
  const handleSubmitPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    if (!postForm.title.trim() || !postForm.summary.trim() || !postForm.content.trim() || !postForm.cover_image) {
      addToast(t('fillAllFields') || 'Preencha todos os campos.', 'error');
      return;
    }

    const isNews = composerKind === 'news';
    setSavingPost(true);
    try {
      if (editingPostId) {
        const { error } = await supabase
          .from('blog_posts')
          .update({
            title: postForm.title.trim(),
            summary: postForm.summary.trim(),
            content: postForm.content.trim(),
            cover_image: postForm.cover_image,
            category: postForm.category,
            // Only a news item carries an urgency. Leaving an article's column alone keeps
            // the urgency badge logic from ever labelling an article "Urgente".
            ...(isNews ? { urgency: postForm.urgency } : {}),
          })
          .eq('id', editingPostId);
        if (error) throw error;
        // Readers get the article from the public endpoint's edge cache (up to 10 min old); the
        // author gets what they just saved.
        const edited = allPosts.find((post) => post.id === editingPostId);
        if (edited) {
          queryClient.setQueryData(['blog-post-slug', edited.slug], (cached: Record<string, unknown> | null | undefined) => (cached ? {
            ...cached,
            title: postForm.title.trim(),
            summary: postForm.summary.trim(),
            content: postForm.content.trim(),
            cover_image: postForm.cover_image,
            category: postForm.category,
            ...(isNews ? { urgency: postForm.urgency } : {}),
          } : cached));
        }
        addToast(
          isNews
            ? t('newsUpdatedToast')
            : (profile?.role === 'admin' ? t('articleUpdatedToast') : t('articleReviewToast')),
          'success',
        );
      } else {
        const wordCount = postForm.content.trim().split(/\s+/).filter(Boolean).length;
        const { error } = await supabase.from('blog_posts').insert([{
          title: postForm.title.trim(),
          slug: slugifyPostTitle(postForm.title, composerKind),
          summary: postForm.summary.trim(),
          content: postForm.content.trim(),
          cover_image: postForm.cover_image,
          category: postForm.category,
          ...(isNews ? { urgency: postForm.urgency } : {}),
          // The byline is the person's name: a specialist's page is their profile (one
          // profile per person, 2026-10-23), so there is no professional name apart from it.
          // Frozen at publish time, as it always was — older articles keep theirs.
          author_name: profile?.full_name || 'Comunidade HIMMIH TRIP',
          author_id: user.id,
          read_time: Math.max(1, Math.round(wordCount / 200)),
          is_published: true,
          is_news: isNews,
        }]);
        if (error) throw error;
        addToast(
          isNews
            ? t('newsPublishedToast')
            : (profile?.role === 'admin' ? t('articlePublishedToast') : t('articleReviewToast')),
          'success',
        );
      }
      setShowPostModal(false);
      queryClient.invalidateQueries({ queryKey: ['blog-posts'] });
    } catch (err: any) {
      console.error('Failed to save post:', err);
      addToast((isNews ? t('errPublishNews') : t('errPublishArticle')) + (err.message || err), 'error');
    } finally {
      setSavingPost(false);
    }
  };

  const handleDeletePost = async (post: BlogPostItem) => {
    const isNews = isNewsPost(post);
    if (!confirm(isNews ? t('confirmDeleteNews') : t('confirmDeleteBlogArticle'))) return;
    setDeletingPostId(post.id);
    try {
      const { error } = await supabase.from('blog_posts').delete().eq('id', post.id);
      if (error) throw error;
      addToast(isNews ? t('newsDeletedToast') : t('toastArticleDeleted'), 'success');
      queryClient.invalidateQueries({ queryKey: ['blog-posts'] });
    } catch (err: any) {
      console.error('Failed to delete post:', err);
      addToast((isNews ? t('errPublishNews') : t('errDeleteArticlePrefix')) + (err.message || err), 'error');
    } finally {
      setDeletingPostId(null);
    }
  };

  // A list item arrives without its text; the text is read with the item (slugPost). The cover,
  // title and byline are already known, so only the body waits — on its skeleton.
  const activeReadingPost: BlogPostItem | undefined = selectedListPost
    ? { ...selectedListPost, content: slugPost && slugPost.id === selectedListPost.id ? slugPost.content : selectedListPost.content }
    : (deepLinkSlug ? (slugPost ?? undefined) : undefined);

  // Parse markdown-like content to simple HTML paragraphs
  const renderFormattedContent = (content: string) => {
    if (!content) return null;
    return content.split('\n\n').map((paragraph, index) => {
      const trimmed = paragraph.trim();
      if (trimmed.startsWith('# ')) {
        return <h1 id={`h1-${index}`} key={index} className="text-3xl font-semibold text-foreground mt-8 mb-4 tracking-tight border-l-4 border-accent pl-3">{trimmed.replace('# ', '')}</h1>;
      }
      if (trimmed.startsWith('## ')) {
        return <h2 id={`h2-${index}`} key={index} className="text-xl font-bold text-foreground mt-6 mb-3 tracking-tight">{trimmed.replace('## ', '')}</h2>;
      }
      if (trimmed.startsWith('### ')) {
        return <h3 id={`h3-${index}`} key={index} className="text-lg font-bold text-accent mt-5 mb-2">{trimmed.replace('### ', '')}</h3>;
      }
      if (trimmed.startsWith('> ')) {
        return (
          <blockquote id={`quote-${index}`} key={index} className="border-l-4 border-accent bg-surface-2 p-4 rounded-r-md text-sm text-foreground my-4">
            {trimmed.replace('> ', '')}
          </blockquote>
        );
      }
      if (trimmed.startsWith('- ')) {
        return (
          <ul id={`ul-${index}`} key={index} className="list-disc pl-5 space-y-1 my-3 text-foreground">
            {trimmed.split('\n').map((li, i) => (
              <li key={i} className="text-sm md:text-base leading-relaxed">{li.replace('- ', '')}</li>
            ))}
          </ul>
        );
      }
      // Check for numbered lists
      if (/^\d+\.\s/.test(trimmed)) {
        return (
          <ol id={`ol-${index}`} key={index} className="list-decimal pl-5 space-y-1.5 my-3 text-foreground">
            {trimmed.split('\n').map((li, i) => (
              <li key={i} className="text-sm md:text-base leading-relaxed">{li.replace(/^\d+\.\s/, '')}</li>
            ))}
          </ol>
        );
      }
      // `text-foreground`, not the `text-slate-300` this used to hardcode: that is a
      // light grey meant for dark backgrounds, so on the light theme's white page the
      // article body came out at roughly 1.5:1 — the reading copy itself was the least
      // legible thing on the page. Same reason the list branches above changed.
      return <p id={`p-${index}`} key={index} className="text-sm md:text-base text-foreground leading-relaxed mb-4">{trimmed}</p>;
    });
  };

  if (activeReadingPost) {
    return (
      <div id="blog-reader-view" className="mx-auto mb-12 max-w-4xl animate-in px-4 py-8 fade-in duration-300 sm:px-6 lg:px-8">
        {/* Back Button */}
        <button
          id="btn-back-to-blog"
          onClick={() => setSelectedPostId(null)}
          className="flex items-center gap-3 mb-8 group"
        >
          <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-muted-foreground group-hover:text-foreground">
            <ArrowLeft size={24} />
          </span>
          <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{t('backToBlog')}</span>
        </button>

        {/* Cover Image */}
        <div id="blog-reader-cover" className="ui-card relative w-full h-[250px] md:h-[420px] mb-8">
          <img
            src={mediaSrc(activeReadingPost.cover_image)}
            alt={activeReadingPost.title}
            className="w-full h-full object-cover"
            onError={handleCoverImageError}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6">
            <span className="ui-chip ui-chip--on mb-3">
              {activeReadingPost.category}
            </span>
            {/* White in every look: it sits on the cover photo's black gradient. `!` because index.css
                colours every heading inside <main> with the theme's text colour (dark in Claro). */}
            <h1 className="text-xl md:text-3xl font-semibold !text-white leading-tight tracking-tight">
              {activeReadingPost.title}
            </h1>
          </div>
        </div>

        {/* Metadata section */}
        <div id="blog-reader-meta" className="flex flex-wrap items-center justify-between border-b border-border pb-5 mb-8 gap-4">
          <div className="flex items-center gap-6 text-sm font-semibold text-muted-foreground">
            <span className="flex items-center gap-1.5"><User size={14} className="text-accent" /> {activeReadingPost.author_name}</span>
            <span className="flex items-center gap-1.5"><Calendar size={14} /> {new Date(activeReadingPost.created_at).toLocaleDateString('pt-BR')}</span>
            <span className="flex items-center gap-1.5"><Clock size={14} /> {activeReadingPost.read_time} min leitura</span>
          </div>

          <div className="flex items-center gap-3">
            {/* Deep-links into the post composer with this article pre-attached as the
                reference (`/compose?refArticle=<id>` — CreatePostPage does the fetch/
                pre-fill itself, see its initialReferencedArticleId prop). News items are
                excluded: only an ARTICLE can be referenced (enforce_post_referenced_article,
                20260926150000_post_article_reference.sql) — showing this on a news item
                would just fail silently at publish time. */}
            {/* isNewsPost alone isn't enough here: the anonymous ?slug= deep-link path
                (fetchPublicBlogPost) doesn't select is_news, so it always falls through to
                the category heuristic — checking NEWS_CREATE_CATEGORIES directly closes that
                gap for the two real news categories without a backend change. */}
            {user && !isNewsPost(activeReadingPost) && !NEWS_CREATE_CATEGORIES.includes(activeReadingPost.category || '') && (
              <button
                id="btn-create-post-from-article"
                onClick={() => navigate(`/compose?refArticle=${activeReadingPost.id}`)}
                className="ui-pill ui-pill--primary"
              >
                <Plus size={16} />
                <span className="hidden md:inline">{t('createPostFromArticle')}</span>
              </button>
            )}
            <button
              id="btn-save-post"
              onClick={() => toggleSavePost(activeReadingPost.id)}
              className={cn(
                "p-2 rounded-sm border transition-colors",
                savedPosts.includes(activeReadingPost.id)
                  ? "bg-accent/10 text-accent border-accent/30"
                  : "bg-surface text-muted-foreground border-border hover:text-foreground"
              )}
              title={t('saveArticleTitle')}
            >
              <Bookmark size={16} />
            </button>
            <button
              id="btn-translate-post"
              onClick={() => handleTranslate(activeReadingPost)}
              className="ui-control"
              title={t('translate')}
              aria-label={t('translate')}
            >
              <Languages size={16} />
            </button>
            <button
              id="btn-share-post"
              onClick={() => handleShare(activeReadingPost)}
              className="ui-pill"
            >
              <Share2 size={16} />
              <span className="hidden md:inline">{copySuccess ? 'Copiado!' : 'Compartilhar'}</span>
            </button>
          </div>
        </div>

        {/* Article Body */}
        <div id="blog-reader-body" className="ui-card ui-card--flush ui-card--padded prose dark:prose-invert max-w-none text-foreground md:p-10">
          {activeReadingPost.content !== undefined ? (
            <>
              <ArticleRecommendPrompt
                articleId={activeReadingPost.id}
                isNews={isNewsPost(activeReadingPost)}
                isAuthor={!!user && activeReadingPost.author_id === user.id}
                placement="top"
              />
              {renderFormattedContent(activeReadingPost.content)}
              <ArticleRecommendPrompt
                articleId={activeReadingPost.id}
                isNews={isNewsPost(activeReadingPost)}
                isAuthor={!!user && activeReadingPost.author_id === user.id}
                placement="bottom"
              />
            </>
          ) : articleFailed || slugPost === null ? (
            <p role="alert" className="text-sm font-semibold text-error">{t('articleLoadError') || 'Não foi possível carregar o artigo.'}</p>
          ) : (
            <ArticleBodySkeleton />
          )}
        </div>

        {/* Call To Action Box */}
        <div id="blog-reader-cta" className="ui-card ui-card--padded mt-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-1.5 text-center md:text-left">
            <h4 className="ui-section-label">
              {t('needHelpWithProcess')}
            </h4>
            <p className="text-xs text-muted-foreground max-w-md">{t('qualifiedSpecialistsReady')}</p>
          </div>
          <Link 
            id="link-blog-cta-specialists"
            to="/specialists"
            className="ui-pill ui-pill--primary"
          >
            {t('talkToSpecialists')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div id="blog-container" className="ui-shell ui-shell--wide mb-12">
      {/* Header Panel */}
      <PageHeader
        backTo="/"
        title={t('emigrationBlogTitle')}
        search={{
          open: showSearch,
          value: searchQuery,
          onValueChange: setSearchQuery,
          onOpenChange: setShowSearch,
          placeholder: t('searchGuidesVisasCountries'),
          label: t('searchGuidesVisasCountries'),
          closeLabel: t('close') || 'Close',
        }}
      />

      <PageFilterBar label={t('filters') || 'Filtrar por:'}>
        <select
          value={activeSection === 'artigos' ? selectedCategory : newsCategory}
          onChange={(event) => activeSection === 'artigos'
            ? setSelectedCategory(event.target.value)
            : setNewsCategory(event.target.value)}
          className={filterSelectClassName}
        >
          {(activeSection === 'artigos' ? categories : newsCategories).map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
      </PageFilterBar>

      {/* Navigation Tabs for Articles vs News */}
      <div id="blog-section-tabs" className="flex border-b border-border mb-8 overflow-x-auto scrollbar-hide">
        <button 
          id="tab-blog-articles"
          onClick={() => { setActiveSection('artigos'); setSelectedPostId(null); }}
          className={cn(
            "px-6 py-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap",
            activeSection === 'artigos' 
              ? "border-accent text-foreground animate-pulse" 
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <BookOpen size={16} className={cn(activeSection === 'artigos' ? "text-accent" : "text-muted-foreground")} />
          {t('guidesAndArticles')}
        </button>
        <button 
          id="tab-blog-news"
          onClick={() => { setActiveSection('noticias'); setSelectedPostId(null); }}
          className={cn(
            "px-6 py-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 relative whitespace-nowrap",
            activeSection === 'noticias' 
              ? "border-accent text-foreground" 
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <Newspaper size={16} className={cn(activeSection === 'noticias' ? "text-accent" : "text-muted-foreground")} />
          {t('newsCentre24h')}
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-accent"></span>
          </span>
        </button>
      </div>

      {activeSection === 'artigos' ? (
        <>
          {/* Articles: create — admins and approved specialists only. Same composer as the
              News Centre below; see canManageArticles above and blog_posts_insert_specialist
              (migration 20260926120000_specialist_articles.sql), the real enforcement point.
              Rendered above the empty state too, so a specialist with no articles yet can
              still reach it. */}
          {canManageArticles && (
            <div className="flex justify-end mb-6 -mt-4">
              <button
                id="btn-create-article"
                onClick={() => openCreateModal('article')}
                className="ui-pill ui-pill--primary"
              >
                <Plus size={16} /> {t('createArticle')}
              </button>
            </div>
          )}

          {/* Featured / Empty Banner */}
          {filteredPosts.length === 0 ? (
            <div id="blog-empty-state" className="ui-card ui-card--padded text-center py-20">
              <FileText size={48} className="mx-auto text-muted-foreground mb-4" />
              <p className="ui-row-title">{t('noArticleFound')}</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">{t('noArticlesMatchFilters')}</p>
            </div>
          ) : (
            <div className="space-y-10">
              {/* Main Featured Post Card */}
              {featuredPost && selectedCategory === 'Todos' && !searchQuery && (
                <div id="blog-featured-card" className="ui-card ui-card--flush flex flex-col lg:flex-row group transition-all hover:border-muted-foreground">
                  <div className="lg:w-3/5 h-[280px] lg:h-[450px] overflow-hidden relative">
                    <img
                      src={mediaSrc(featuredPost.cover_image)}
                      alt={featuredPost.title}
                      className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                      onError={handleCoverImageError}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-transparent lg:hidden" />
                  </div>
                  <div className="lg:w-2/5 p-6 md:p-10 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="ui-chip ui-chip--sm ui-chip--accent">
                          {t('blogFeatured')} • {featuredPost.category}
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                          <Clock size={12} /> {featuredPost.read_time} min
                        </span>
                      </div>
                      <p className="ui-row-title text-xl md:text-2xl font-semibold leading-tight">
                        {featuredPost.title}
                      </p>
                      <p className="text-xs md:text-sm text-muted-foreground leading-relaxed">
                        {featuredPost.summary}
                      </p>
                    </div>

                    <div className="pt-6 border-t border-border mt-6 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground min-w-0">
                        <User size={12} className="text-accent shrink-0" />
                        <span className="truncate">{featuredPost.author_name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {featuredPost.author_id === user?.id && (
                          <>
                            <button
                              onClick={() => void openEditModal(featuredPost)}
                              title={t('editArticle')}
                              className="p-1 text-muted-foreground hover:text-accent transition-colors"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              onClick={() => handleDeletePost(featuredPost)}
                              disabled={deletingPostId === featuredPost.id}
                              title={t('deleteArticle')}
                              className="p-1 text-muted-foreground hover:text-accent transition-colors disabled:opacity-50"
                            >
                              {deletingPostId === featuredPost.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => openArticle(featuredPost)}
                          className="flex items-center gap-1.5 text-sm font-semibold text-foreground hover:text-accent transition-colors"
                        >
                          {t('readArticle')} <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Grid of Remaining Posts */}
              <div id="blog-grid" className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {(selectedCategory === 'Todos' && !searchQuery ? remainingPosts : filteredPosts).map((post) => (
                  <div 
                    key={post.id}
                    className="ui-card ui-card--flush h-[456px] flex flex-col justify-between hover:border-muted-foreground transition-all group"
                  >
                    <div>
                      <div className="h-[200px] overflow-hidden relative border-b border-border">
                        <img
                          src={mediaSrc(post.cover_image)}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                          onError={handleCoverImageError}
                        />
                        <span className="ui-chip ui-chip--sm absolute bottom-3 left-3">
                          {post.category}
                        </span>
                      </div>
                      <div className="p-5 space-y-3">
                        <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                          <span className="flex items-center gap-1"><Calendar size={12} /> {new Date(post.created_at).toLocaleDateString('pt-BR')}</span>
                          <span className="flex items-center gap-1"><Clock size={12} /> {post.read_time} min</span>
                        </div>
                        <p className="ui-row-title line-clamp-2 hover:text-accent transition-colors cursor-pointer" onClick={() => openArticle(post)}>
                          {post.title}
                        </p>
                        {post.is_published === false && (
                          <p className="text-xs font-semibold text-muted-foreground">{t('articleWaitingReview')}</p>
                        )}
                        <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                          {post.summary}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 pt-0">
                      <div className="border-t border-border pt-4 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted-foreground truncate max-w-[100px] inline-flex items-center gap-1">
                          <User size={10} className="text-accent" /> {post.author_name}
                        </span>
                        <div className="flex items-center gap-3 shrink-0">
                          {post.author_id === user?.id && (
                            <>
                              <button
                                onClick={() => void openEditModal(post)}
                                title={t('editArticle')}
                                className="p-1 text-muted-foreground hover:text-accent transition-colors"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                onClick={() => handleDeletePost(post)}
                                disabled={deletingPostId === post.id}
                                title={t('deleteArticle')}
                                className="p-1 text-muted-foreground hover:text-accent transition-colors disabled:opacity-50"
                              >
                                {deletingPostId === post.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => openArticle(post)}
                            className="text-xs font-semibold text-accent group-hover:text-foreground flex items-center gap-1 transition-colors"
                          >
                            {t('readArticle')} <ChevronRight size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* Rolling headlines, drawn from the real published news below. Renders nothing
              when there is none — see NewsTicker for why it no longer invents any. */}
          <NewsTicker headlines={allNews.map((post) => post.title).filter(Boolean)} />

          {/* News Centre: create — admins, national leaders and city leaders only.
              See canManageNews() above and blog_posts_insert_leadership (migration
              20260903120000_news_center.sql), which is the real enforcement point. */}
          {canManageNews(profile) && (
            <div className="flex justify-end mb-6 -mt-4">
              <button
                id="btn-create-news"
                onClick={() => openCreateModal('news')}
                className="ui-pill ui-pill--primary"
              >
                <Plus size={16} /> {t('createNews')}
              </button>
            </div>
          )}

          {/* News Grid / Content list */}
          {filteredNews.length === 0 ? (
            <div id="news-empty-state" className="ui-card ui-card--padded text-center py-20">
              <FileText size={48} className="mx-auto text-muted-foreground mb-4" />
              <p className="ui-row-title">{t('noNewsFound')}</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">{t('noNewsMatchSearch')}</p>
            </div>
          ) : (
            <div className="space-y-10">
              {/* Highlight News Card */}
              {featuredNews && newsCategory === 'Todos' && !searchQuery && (
                <div id="news-featured-card" className="ui-card ui-card--flush flex flex-col lg:flex-row group transition-all hover:border-accent/40">
                  <div className="lg:w-3/5 h-[280px] lg:h-[450px] overflow-hidden relative">
                    <img 
                      src={mediaSrc(featuredNews.cover_image)}
                      alt={featuredNews.title}
                      className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                      onError={handleCoverImageError}
                    />
                    <span className="absolute top-4 left-4 inline-flex items-center gap-1.5 text-xs font-semibold text-accent-foreground bg-accent px-3 py-1 rounded-sm border border-accent/20">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                      {t('featuredBreaking')}
                    </span>
                    <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-transparent lg:hidden" />
                  </div>
                  <div className="lg:w-2/5 p-6 md:p-10 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-sm border",
                          featuredNews.urgency === 'alta' 
                            ? "bg-accent/10 text-accent border-accent/20"
                            : featuredNews.urgency === 'media'
                              ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                              : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                        )}>
                          {featuredNews.urgency === 'alta' ? t('newsUrgent') : featuredNews.urgency === 'media' ? t('newsAlert') : t('newsInfo')} • {featuredNews.category}
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                          <Clock size={12} /> {featuredNews.read_time} min
                        </span>
                      </div>
                      <p className="ui-row-title text-xl md:text-2xl font-semibold leading-tight hover:text-accent transition-colors cursor-pointer" onClick={() => setSelectedPostId(featuredNews.id)}>
                        {featuredNews.title}
                      </p>
                      <p className="text-xs md:text-sm text-muted-foreground leading-relaxed">
                        {featuredNews.summary}
                      </p>
                    </div>

                    <div className="pt-6 border-t border-border mt-6 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground min-w-0">
                        <User size={12} className="text-accent shrink-0" />
                        <span className="truncate">{featuredNews.author_name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {featuredNews.author_id === user?.id && (
                          <>
                            <button
                              onClick={() => void openEditModal(featuredNews)}
                              title={t('editNews')}
                              className="p-1 text-muted-foreground hover:text-accent transition-colors"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              onClick={() => handleDeletePost(featuredNews)}
                              disabled={deletingPostId === featuredNews.id}
                              title={t('delete')}
                              className="p-1 text-muted-foreground hover:text-accent transition-colors disabled:opacity-50"
                            >
                              {deletingPostId === featuredNews.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => setSelectedPostId(featuredNews.id)}
                          className="flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-foreground transition-colors"
                        >
                          {t('readNews')} <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Grid of Remaining News */}
              <div id="news-grid" className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {(newsCategory === 'Todos' && !searchQuery ? remainingNews : filteredNews).map((post) => (
                  <div 
                    key={post.id}
                    className="ui-card ui-card--flush h-[456px] flex flex-col justify-between hover:border-accent/20 transition-all group"
                  >
                    <div>
                      <div className="h-[200px] overflow-hidden relative border-b border-border">
                        <img
                          src={mediaSrc(post.cover_image)}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                          onError={handleCoverImageError}
                        />
                        <span className={cn(
                          "absolute top-3 left-3 px-2 py-0.5 text-xs font-semibold rounded-sm border",
                          post.urgency === 'alta' 
                            ? "bg-accent text-accent-foreground border-red-600"
                            : post.urgency === 'media'
                              ? "bg-amber-500 text-black border-amber-600"
                              : "bg-surface text-muted-foreground border-border"
                        )}>
                          {post.urgency === 'alta' ? 'Urgente' : post.urgency === 'media' ? 'Alerta' : 'Notícia'}
                        </span>
                        <span className="ui-chip ui-chip--sm absolute bottom-3 left-3">
                          {post.category}
                        </span>
                      </div>
                      <div className="p-5 space-y-3">
                        <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                          <span className="flex items-center gap-1"><Calendar size={12} /> {new Date(post.created_at).toLocaleDateString('pt-BR')}</span>
                          <span className="flex items-center gap-1"><Clock size={12} /> {post.read_time} min</span>
                        </div>
                        <p className="ui-row-title line-clamp-2 hover:text-accent transition-colors cursor-pointer" onClick={() => setSelectedPostId(post.id)}>
                          {post.title}
                        </p>
                        <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                          {post.summary}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 pt-0">
                      <div className="border-t border-border pt-4 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted-foreground truncate max-w-[100px] inline-flex items-center gap-1">
                          <User size={10} className="text-accent" /> {post.author_name}
                        </span>
                        <div className="flex items-center gap-3 shrink-0">
                          {post.author_id === user?.id && (
                            <>
                              <button
                                onClick={() => void openEditModal(post)}
                                title={t('editNews')}
                                className="p-1 text-muted-foreground hover:text-accent transition-colors"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                onClick={() => handleDeletePost(post)}
                                disabled={deletingPostId === post.id}
                                title={t('delete')}
                                className="p-1 text-muted-foreground hover:text-accent transition-colors disabled:opacity-50"
                              >
                                {deletingPostId === post.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => setSelectedPostId(post.id)}
                            className="text-xs font-semibold text-accent group-hover:text-foreground flex items-center gap-1 transition-colors"
                          >
                            {t('readNews')} <ChevronRight size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* ONE create/edit modal for both kinds — news (admins, national and city leaders) and
          articles (admins and approved specialists). `composerKind` drives the copy, the
          category list and whether the urgency field exists; nothing else differs.
          Cover image goes through ImageUpload with useSupabaseStorage: no organise/crop
          modal (that step is profile avatar/cover only), then the usual client-side
          magic-byte pre-check, landing in Supabase Storage's "news" bucket (not R2/the
          Worker) per product requirement — see uploadToSupabaseStorage in src/lib/storage.ts
          and the bucket's storage.objects policies in 20260903150000_news_storage_bucket.sql
          (news) and 20260926120000_specialist_articles.sql (the specialist upload/delete
          policies on the same bucket). */}
      <AnimatePresence>
        {showPostModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[9999] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog w-full max-w-2xl max-h-[90vh] overflow-y-auto relative text-left"
            >
              <button
                onClick={() => setShowPostModal(false)}
                className="absolute top-6 right-6 p-2 text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors"
              >
                <X size={20} />
              </button>

              <h4 className="ui-section-label">
                {composerKind === 'news'
                  ? (editingPostId ? t('newsModalEditTitle') : t('newsModalCreateTitle'))
                  : (editingPostId ? t('articleModalEditTitle') : t('articleModalCreateTitle'))}
              </h4>

              <form onSubmit={handleSubmitPost} className="space-y-6 text-sm">
                <ImageUpload
                  bucket="news"
                  useSupabaseStorage
                  label={t('coverImage')}
                  currentUrl={postForm.cover_image}
                  onUpload={(url) => setPostForm(prev => ({ ...prev, cover_image: url }))}
                />

                <UiField label={t('articleTitle')}>
                  <input
                    type="text"
                    required
                    className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 fs-14 font-medium text-foreground outline-none"
                    value={postForm.title}
                    onChange={(e) => setPostForm(prev => ({ ...prev, title: e.target.value }))}
                  />
                </UiField>

                {/* Urgency is a news concept ("Urgente"/"Alerta"), so an article gets the
                    category field on its own rather than an empty second column. */}
                <div className={cn('grid grid-cols-1 gap-6', composerKind === 'news' && 'md:grid-cols-2')}>
                  <UiField label={t('category')}>
                    <select
                      value={postForm.category}
                      onChange={(e) => setPostForm(prev => ({ ...prev, category: e.target.value }))}
                    >
                      {createCategoriesFor(composerKind).map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </UiField>

                  {composerKind === 'news' && (
                    <UiField label={t('urgency')}>
                      <select
                        value={postForm.urgency}
                        onChange={(e) => setPostForm(prev => ({ ...prev, urgency: e.target.value }))}
                      >
                        {NEWS_URGENCY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </UiField>
                  )}
                </div>

                <UiField label={composerKind === 'news' ? t('newsSummaryLabel') : t('articleSummaryLabel')}>
                  <textarea
                    required
                    rows={2}
                    value={postForm.summary}
                    onChange={(e) => setPostForm(prev => ({ ...prev, summary: e.target.value }))}
                  />
                </UiField>

                <UiField label={composerKind === 'news' ? t('newsContentLabel') : t('articleContentLabel')}>
                  <textarea
                    required
                    rows={8}
                    placeholder={composerKind === 'news' ? t('newsContentPlaceholder') : t('articleContentPlaceholder')}
                    value={postForm.content}
                    onChange={(e) => setPostForm(prev => ({ ...prev, content: e.target.value }))}
                  />
                </UiField>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPostModal(false)}
                    className="ui-pill"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingPost}
                    className="ui-pill ui-pill--primary disabled:opacity-50"
                  >
                    {savingPost && <Loader2 size={14} className="animate-spin" />}
                    {t('publish')}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** An article's body while its text is on the way: three paragraphs of lines. */
function ArticleBodySkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      {[0, 1, 2].map((paragraph) => (
        <div key={paragraph} className="space-y-2.5">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}
