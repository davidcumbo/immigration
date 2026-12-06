import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ExternalLink, GraduationCap } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { safeExternalHref } from '../lib/safeUrl';
import { useLanguage } from '../lib/LanguageContext';
import { Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { UiEmptyState } from '../components/ui/Surface';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { useDirectoryList } from '../hooks/useDirectoryList';
import {
  fetchScholarship, fetchScholarshipsByIds, fetchScholarshipsPage, matchesLevel, type Scholarship,
} from '../lib/scholarshipsDirectory';
import '../components/ui/listRows.css';
import './contentPages.css';

/**
 * The scholarships, laid out as Settings is (the owner, 2026-11-01): the list in two groups — total funding,
 * then partial — each scholarship a row that opens its own screen at /statistics/:id, which is also the
 * address a shared link carries.
 */
export function ScholarshipsPage() {
  const { id: scholarshipId } = useParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  // A page at a time, searched on the server (hooks/useDirectoryList.ts); the level is applied
  // by the database while browsing, and to what a search found.
  const directory = useDirectoryList<Scholarship>({
    queryKey: [...queryKeys.catalog.scholarships(), selectedLevel],
    search: searchTerm,
    searchType: 'scholarship',
    browse: (range) => fetchScholarshipsPage(range, selectedLevel),
    hydrate: fetchScholarshipsByIds,
  });
  const loading = directory.isLoading;

  // A link straight to one scholarship opens it, whether or not it is on the page loaded.
  const linked = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.catalog.scholarships(), 'one', scholarshipId],
    queryFn: () => fetchScholarship(scholarshipId!),
    enabled: Boolean(scholarshipId) && !directory.items.some((s) => s.id === scholarshipId),
  });
  const selectedScholarship = scholarshipId ? directory.items.find((s) => s.id === scholarshipId) ?? linked.data ?? null : null;

  const LEVELS = [
    { id: 'all', label: t('all') },
    { id: 'licenciatura', label: t('licenciatura') },
    { id: 'mestrado', label: t('mestrado') },
    { id: 'doutoramento', label: t('doutoramento') },
    { id: 'cursos-profissionais', label: t('cursosProfissionais') },
  ];

  const filteredScholarships = useMemo(
    () => directory.items.filter((s) => matchesLevel(s, selectedLevel)),
    [directory.items, selectedLevel],
  );
  // Total funding first, then the partial ones (the column is free text: anything but 'total' is partial);
  // each group keeps the soonest-deadline order the list was read in.
  const groups = useMemo(() => [
    { id: 'total', label: t('totalFunding'), items: filteredScholarships.filter((s) => s.funding_type === 'total') },
    { id: 'partial', label: t('partialFunding'), items: filteredScholarships.filter((s) => s.funding_type !== 'total') },
  ].filter((group) => group.items.length > 0), [filteredScholarships, t]);

  if (selectedScholarship) {
    return (
      <div className="ui-page min-h-screen bg-background">
        <div className="ui-shell settings-shell pb-16">
          <PageHeader showOnMobile backTo="/statistics" title={t('scholarshipLabel')} />
          <div className="ui-list-page content-page">
            <section className="ui-card">
              <div className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{selectedScholarship.title}</span>
                  <span className="ui-list-desc">{selectedScholarship.provider}</span>
                </span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('country')}</p>
                <p className="ui-list-value--quiet">{selectedScholarship.country}</p>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('studyLevel')}</p>
                <p className="ui-list-value--quiet">{selectedScholarship.education_level}</p>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('fundingTypeLabel')}</p>
                <p className="ui-list-value--quiet">{selectedScholarship.funding_type === 'total' ? t('totalFunding') : t('partialFunding')}</p>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('deadline')}</p>
                <p className="ui-list-value--quiet">{new Date(selectedScholarship.deadline).toLocaleDateString()}</p>
              </div>
            </section>
            <section>
              <h2 className="ui-list-heading">{t('scholarshipRequirements')}</h2>
              <div className="ui-card ui-card--padded"><p className="content-text whitespace-pre-wrap">{selectedScholarship.requirements}</p></div>
            </section>
            <section>
              <nav className="ui-card" aria-label={t('scholarshipLabel')}>
                <a href={safeExternalHref(selectedScholarship.link)} target="_blank" rel="noopener noreferrer" className="ui-list-row">
                  <ExternalLink className="ui-list-icon ui-list-icon--accent" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('applyOnOfficialSite')}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </a>
              </nav>
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background" data-loading={loading}>
      <div className="ui-shell">
        <PageHeader
          backTo="/"
          title={t('globalScholarships')}
          search={{
            open: showSearch,
            value: searchTerm,
            onValueChange: setSearchTerm,
            onOpenChange: setShowSearch,
            placeholder: t('searchScholarships') || 'Pesquisar bolsas, instituições ou países...',
            label: t('searchScholarships') || 'Pesquisar',
            closeLabel: t('close') || 'Close',
          }}
        />
        <div className="ui-list-page content-page">
          <p className="content-intro">{t('fundingEducationDesc')}</p>

          <PageFilterBar label={t('filters') || 'Filtrar por:'}>
            <select value={selectedLevel} onChange={(e) => setSelectedLevel(e.target.value)} className={filterSelectClassName} aria-label={t('studyLevel')}>
              {LEVELS.map(level => (
                <option key={level.id} value={level.id}>{level.label}</option>
              ))}
            </select>
          </PageFilterBar>

          {loading || (scholarshipId && linked.isLoading) ? (
            <div className="ui-card" aria-busy="true">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="ui-list-row content-skeleton-row" aria-hidden="true">
                  <div className="ui-list-main">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-8 w-16" />
                </div>
              ))}
            </div>
          ) : filteredScholarships.length === 0 && !directory.isError ? (
            <UiEmptyState icon={<GraduationCap size={26} />} title={t('noScholarshipsFound')} desc={t('tryDifferentLevel')} />
          ) : (
            // Dimmed while the answer for new text or a level is on its way; the rows stay put.
            <div aria-busy={directory.isUpdating} className={cn('content-stack transition-opacity', directory.isUpdating && 'opacity-60')}>
              {groups.map((group) => (
                <section key={group.id} aria-labelledby={`scholarships-${group.id}`}>
                  <h2 id={`scholarships-${group.id}`} className="ui-list-heading">{group.label}</h2>
                  <nav className="ui-card" aria-label={group.label}>
                    {group.items.map((scholarship) => (
                      <button key={scholarship.id} type="button" onClick={() => navigate(`/statistics/${scholarship.id}`)} className="ui-list-row">
                        <span className="ui-list-main">
                          <span className="ui-list-title content-clamp-2">{scholarship.title}</span>
                          <span className="ui-list-desc">{scholarship.provider}</span>
                          <span className="ui-list-desc">{[scholarship.country, scholarship.education_level].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="content-aside">
                          <span className="ui-list-desc">{t('deadline')}</span>
                          <span className="ui-list-value--quiet">{new Date(scholarship.deadline).toLocaleDateString()}</span>
                        </span>
                        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                      </button>
                    ))}
                  </nav>
                </section>
              ))}
            </div>
          )}
          <DirectoryFooter {...directory} />
        </div>
      </div>
    </div>
  );
}
