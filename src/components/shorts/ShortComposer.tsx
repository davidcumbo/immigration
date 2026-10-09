import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Upload, X } from 'lucide-react';
import { useToast } from '../../lib/ToastContext';
import { useLanguage } from '../../lib/LanguageContext';
import { SHORTS_FORMAT, formatShortDuration } from '../../lib/shortsConfig';
import type { ShortsConfig, ShortsPublishablePage } from '../../lib/shortsConfig';
import { publishShort, shortsErrorMessage } from '../../lib/shortsClient';
import {
  ShortUploadError, abortUpload, capturePosterFrame, inspectVideoFile, startUpload, uploadPoster,
} from '../../lib/shortsUpload';
import type { UploadProgress } from '../../lib/shortsUpload';
import { ShortCompressionCancelled, prepareShortForUpload } from '../../lib/shortsCompression';
import type { PreparedShort } from '../../lib/shortsCompression';
import { cn } from '../../lib/utils';
import { ContentTagFields } from '../paths/ContentTagFields';
import { cleanRoutePhrase, hashtagsError, parseHashtags, routePhraseError } from '../../lib/paths/contentTags';

interface ShortComposerProps {
  config: ShortsConfig;
  onClose: () => void;
  onPublished: () => void;
}

type Stage = 'pick' | 'details' | 'uploading' | 'published';

/**
 * Publish flow for a business page.
 *
 * The rule this screen exists to make visible: publication is never faked. The success
 * state only appears after the server has assembled the object, re-measured the real
 * bytes and accepted the row — and even then it says whether the Short is live or waiting
 * on moderation, because those are different things and the creator needs to know which.
 */
export function ShortComposer({ config, onClose, onPublished }: ShortComposerProps) {
  const { addToast } = useToast();
  const { t } = useLanguage();

  const pages = useMemo(
    () => config.publishable_pages.filter((page) => !page.suspended),
    [config.publishable_pages]
  );
  const [pageId, setPageId] = useState<string>(pages[0]?.id ?? '');
  const [stage, setStage] = useState<Stage>('pick');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ durationSeconds: number; width: number; height: number } | null>(null);
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('');
  // The two required Paths fields (owner, 2026-10-06). Errors appear only after a first
  // attempt to publish, so an empty form does not open shouting.
  const [hashtags, setHashtags] = useState('');
  const [routePhrase, setRoutePhrase] = useState('');
  const [tagsTouched, setTagsTouched] = useState(false);
  const tagsValid = !hashtagsError(hashtags) && !routePhraseError(routePhrase);
  // "private" was removed from the product on 2026-10-09 (owner: "remova privado no codigo"). The
  // database column still accepts it and one Short published before the removal still carries it:
  // that Short stays visible only to its author and to moderators, which is the correct behaviour
  // and is why nothing was migrated away. Nothing can create a new one.
  const [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  // 0..1 while the video is being compressed on this device, null otherwise.
  const [compressing, setCompressing] = useState<number | null>(null);
  // The compressed file, kept against the source it came from, so retrying a failed upload
  // of the SAME video resumes with the same bytes instead of encoding it all over again
  // (which would also change the bytes under a resumable session that already holds parts).
  const preparedRef = useRef<{ source: File; prepared: PreparedShort } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ status: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const uploadIdRef = useRef<string | null>(null);
  // Stable across retries of the SAME video, so a retry resumes rather than starting a
  // second short. Regenerated only when a different file is chosen.
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const limits = config.limits;

  const handleFile = useCallback(async (picked: File | null) => {
    if (!picked) return;
    setError(null);

    if (!SHORTS_FORMAT.acceptedMimeTypes.includes(picked.type as 'video/mp4' | 'video/quicktime')) {
      setError('Formato não suportado. Envia um vídeo MP4 (H.264).');
      return;
    }
    // The camera original — it is compressed before upload, and the configured limit is
    // applied to that result in handlePublish, not to what was picked.
    if (picked.size > SHORTS_FORMAT.maxPickBytes) {
      setError(`O vídeo excede o tamanho máximo (${Math.round(SHORTS_FORMAT.maxPickBytes / 1024 / 1024)} MB).`);
      return;
    }

    try {
      // Local pre-flight only — the server re-measures everything after assembly. This is
      // here so a 4-minute clip fails in a second instead of after a 90 MB upload.
      const inspected = await inspectVideoFile(picked);
      if (inspected.durationSeconds > limits.max_duration_seconds) {
        setError(`O vídeo é demasiado longo (máx. ${formatShortDuration(limits.max_duration_seconds)}).`);
        return;
      }
      if (inspected.durationSeconds <= 0) {
        setError('Não foi possível ler a duração deste vídeo.');
        return;
      }
      setMeta(inspected);
      setFile(picked);
      idempotencyKeyRef.current = crypto.randomUUID();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(picked));
      setStage('details');
    } catch (err) {
      setError(err instanceof ShortUploadError ? err.message : 'Não foi possível ler este vídeo.');
    }
  }, [limits, previewUrl]);

  const handlePublish = useCallback(async () => {
    if (!file || !pageId) return;
    // Checked BEFORE the upload: a Short that cannot be published must not cost the creator
    // a compression pass and an upload first.
    setTagsTouched(true);
    if (!tagsValid) return;
    setError(null);
    setStage('uploading');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // Compressed HERE, before a single byte is sent: the upload is smaller for the
      // creator and the result is the one format the feed plays instantly. The server
      // re-measures whatever arrives and refuses anything outside the delivery profile, so
      // this step is a convenience — it is never what keeps a heavy file out.
      let prepared = preparedRef.current?.source === file ? preparedRef.current.prepared : null;
      if (!prepared) {
        setCompressing(0);
        prepared = await prepareShortForUpload(file, {
          onProgress: setCompressing,
          signal: controller.signal,
        });
        preparedRef.current = { source: file, prepared };
      }
      setCompressing(null);
      const upload = prepared.file;
      if (upload.size > limits.max_source_bytes) {
        throw new ShortUploadError(
          `Mesmo comprimido, o vídeo excede o tamanho máximo (${Math.round(limits.max_source_bytes / 1024 / 1024)} MB). Envia um vídeo mais curto.`
        );
      }

      const uploaded = await startUpload({
        file: upload,
        businessPageId: pageId,
        idempotencyKey: idempotencyKeyRef.current,
        onProgress: setProgress,
        signal: controller.signal,
      });
      uploadIdRef.current = uploaded.uploadId;

      // Poster is best-effort: a missing one degrades to the first video frame rather
      // than failing a publish the creator already waited through an upload for.
      const poster = await capturePosterFrame(upload);
      if (poster) await uploadPoster(uploaded.shortId, poster);

      const published = await publishShort({
        shortId: uploaded.shortId,
        caption: caption.trim() || null,
        category: category.trim() || null,
        countryId: null,
        visibility,
        language: null,
        hashtags: parseHashtags(hashtags).tags,
        routePhrase: cleanRoutePhrase(routePhrase),
      });

      setResult({ status: published.status });
      setStage('published');
      onPublished();
    } catch (err) {
      setCompressing(null);
      if (err instanceof ShortCompressionCancelled) return;
      const message = err instanceof ShortUploadError ? err.message : shortsErrorMessage(err);
      setError(message);
      setStage('details');
      if (uploadIdRef.current) {
        // Release the reserved R2 multipart upload rather than leaving it to expire.
        void abortUpload(uploadIdRef.current);
        uploadIdRef.current = null;
      }
    } finally {
      abortRef.current = null;
    }
  }, [file, pageId, caption, category, visibility, onPublished, tagsValid, hashtags, routePhrase]);

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
    if (uploadIdRef.current) {
      void abortUpload(uploadIdRef.current);
      uploadIdRef.current = null;
    }
    onClose();
  }, [onClose]);

  if (pages.length === 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
        <div className="ui-liquid-dialog w-full max-w-md p-8">
          <h2 className="text-base font-semibold text-foreground">Publicar Shorts</h2>
          <p className="mt-2 text-sm font-semibold leading-relaxed text-muted-foreground">
            Só páginas de negócio aprovadas podem publicar Shorts. Se tens uma página ativa e
            continuas a ver esta mensagem, a publicação pode estar suspensa para essa página.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-6 w-full rounded-sm border border-cta bg-cta px-4 py-3 text-xs font-semibold text-cta-foreground transition-all active:scale-95 hover:opacity-90"
          >
            {t('close')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center">
      <div className="ui-liquid-dialog ui-liquid-dialog--sheet flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-border p-4">
          <h2 className="ui-section-label">Novo Short</h2>
          <button
            type="button"
            onClick={handleCancel}
            aria-label={t('close')}
            className="flex h-8 w-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-sm border border-error bg-surface-2 p-3"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-error" />
              <p className="text-sm font-semibold text-error">{error}</p>
            </div>
          )}

          {stage === 'pick' && (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-border bg-surface-2 p-12 text-center transition-colors hover:border-accent/40">
              <Upload size={28} className="text-accent" />
              <span className="text-sm font-semibold text-foreground">Escolher vídeo</span>
              <span className="text-xs font-bold text-muted-foreground">
                MP4 vertical · até {formatShortDuration(limits.max_duration_seconds)} · comprimido automaticamente
              </span>
              <span className="text-xs font-bold text-muted-foreground">
                Recomendado: 9:16, {SHORTS_FORMAT.recommendedMinSeconds}–{SHORTS_FORMAT.recommendedMaxSeconds}s
              </span>
              <input
                type="file"
                accept={SHORTS_FORMAT.acceptAttribute}
                className="hidden"
                onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
              />
            </label>
          )}

          {(stage === 'details' || stage === 'uploading') && previewUrl && (
            <div className="flex flex-col gap-4">
              <div className="flex gap-4">
                <video
                  src={previewUrl}
                  className="h-40 w-24 shrink-0 rounded-sm border border-border bg-black object-cover"
                  muted
                  playsInline
                  controls={false}
                />
                <div className="min-w-0 flex-1 text-sm font-semibold text-muted-foreground">
                  <p className="truncate text-foreground">{file?.name}</p>
                  {meta && (
                    <p className="mt-1 text-xs font-bold">
                      {formatShortDuration(meta.durationSeconds)} · {meta.width}×{meta.height}
                    </p>
                  )}
                  <p className="mt-1 text-xs font-bold">
                    {file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : ''}
                  </p>
                  {meta && meta.width > meta.height && (
                    <p className="mt-2 text-xs font-bold text-muted-foreground">
                      Este vídeo é horizontal. Vai aparecer com barras laterais — nunca é
                      esticado nem cortado sem o teu consentimento.
                    </p>
                  )}
                </div>
              </div>

              {pages.length > 1 && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-foreground">Publicar como</span>
                  <select
                    value={pageId}
                    onChange={(event) => setPageId(event.target.value)}
                    disabled={stage === 'uploading'}
                    className="rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground"
                  >
                    {pages.map((page: ShortsPublishablePage) => (
                      <option key={page.id} value={page.id}>{page.name ?? 'Página'}</option>
                    ))}
                  </select>
                </label>
              )}

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-foreground">Legenda</span>
                <textarea
                  value={caption}
                  onChange={(event) => setCaption(event.target.value.slice(0, limits.caption_max_chars))}
                  disabled={stage === 'uploading'}
                  rows={3}
                  placeholder="Escreve uma legenda…"
                  className="resize-none rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground placeholder:text-muted-foreground"
                />
                <span className="text-xs font-bold text-muted-foreground">
                  {caption.length}/{limits.caption_max_chars}
                </span>
              </label>

              <ContentTagFields
                hashtags={hashtags}
                onHashtagsChange={setHashtags}
                route={routePhrase}
                onRouteChange={setRoutePhrase}
                disabled={stage === 'uploading'}
                showErrors={tagsTouched}
                inputClassName="w-full rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground placeholder:text-muted-foreground"
              />

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-foreground">Categoria (opcional)</span>
                <input
                  value={category}
                  onChange={(event) => setCategory(event.target.value.slice(0, 100))}
                  disabled={stage === 'uploading'}
                  placeholder="ex.: vistos, trabalho, habitação"
                  className="rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground placeholder:text-muted-foreground"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-foreground">Visibilidade</span>
                <select
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value as typeof visibility)}
                  disabled={stage === 'uploading'}
                  className="rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground"
                >
                  <option value="public">Público</option>
                  <option value="followers">Só seguidores</option>
                </select>
              </label>

              {stage === 'uploading' && compressing !== null && (
                <div className="flex flex-col gap-2" aria-live="polite">
                  <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                    <span>A otimizar o vídeo…</span>
                    <span>{Math.round(compressing * 100)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-2">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${Math.round(compressing * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {stage === 'uploading' && compressing === null && progress && (
                <div className="flex flex-col gap-2" aria-live="polite">
                  <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                    <span>
                      {progress.phase === 'finalizing'
                        ? 'A validar o vídeo…'
                        : progress.phase === 'preparing'
                          ? 'A preparar…'
                          : `A enviar ${progress.partsCompleted}/${progress.partsTotal}`}
                    </span>
                    <span>{Math.round(progress.progress * 100)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-2">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${Math.round(progress.progress * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {stage === 'published' && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <CheckCircle2 size={32} className="text-accent" />
              <p className="text-base font-semibold text-foreground">
                {result?.status === 'published' ? 'Short publicado' : 'Short enviado para revisão'}
              </p>
              <p className="max-w-sm text-sm font-semibold leading-relaxed text-muted-foreground">
                {result?.status === 'published'
                  ? 'O teu Short já está visível na plataforma.'
                  : 'A equipa vai rever o teu Short antes de ficar visível. Recebes uma notificação com a decisão.'}
              </p>
            </div>
          )}
        </div>

        <div className="border-t border-border p-4">
          {stage === 'details' && (
            <button
              type="button"
              onClick={handlePublish}
              disabled={!pageId}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-3 text-xs font-semibold text-cta-foreground transition-all active:scale-95 hover:opacity-90 disabled:opacity-60"
            >
              Publicar
            </button>
          )}
          {stage === 'uploading' && (
            <button
              type="button"
              onClick={handleCancel}
              className={cn(
                'flex w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface-2 px-4 py-3 text-xs font-semibold text-foreground transition-all active:scale-95'
              )}
            >
              <Loader2 size={14} className="animate-spin" />
              Cancelar envio
            </button>
          )}
          {stage === 'published' && (
            <button
              type="button"
              onClick={onClose}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-3 text-xs font-semibold text-cta-foreground transition-all active:scale-95 hover:opacity-90"
            >
              Concluído
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ShortComposer;
