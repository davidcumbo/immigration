import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import { Camera, Loader2, Plus, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from './useImageCropper';
import { captureStoryPosition } from '../lib/turismoStoriesClient';
import { useLanguage } from '../lib/LanguageContext';

interface StoryComposerProps {
  open: boolean;
  onClose: () => void;
  /** Fires after the story is stored, before the composer closes itself. */
  onPosted?: () => void;
  /**
   * How to report an upload failure. Defaults to nothing beyond the console —
   * /turismo passes its own alert so its behaviour is unchanged by the move
   * out of TurismoStories.tsx.
   */
  onError?: (message: string) => void;
}

/**
 * "Post on Turismo" — the story composer, lifted out of TurismoStories.tsx so
 * the feed can open it in place rather than sending people to /turismo to post.
 *
 * Same markup, same upload path and the same row it always wrote: R2 for the
 * image, an optional one-shot position so the story can surface as a pin on the
 * HIMMIH map, then an insert into `turismo_posts`.
 */
export function StoryComposer({ open, onClose, onPosted, onError }: StoryComposerProps) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [media, setMedia] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const { requestCrop, cropper } = useImageCropper();

  const reset = () => {
    setMedia(null);
    setFile(null);
    setDescription('');
  };

  const close = () => {
    reset();
    onClose();
  };

  const uploadMutation = useMutation({
    mutationFn: async ({ file, description }: { file: File; description: string }) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { url: publicUrl } = await uploadToR2('publicity-screens', file);

      // Tags the story so it can surface as an avatar pin on the HIMMIH map.
      // Resolves to null when location is refused or unavailable — the story is
      // still published, it just never appears on the map.
      const position = await captureStoryPosition();

      const { error: insertError } = await supabase
        .from('turismo_posts')
        .insert({
          user_id: user.id,
          media_url: publicUrl,
          description,
          latitude: position?.latitude ?? null,
          longitude: position?.longitude ?? null,
        });

      if (insertError) throw insertError;
    },
    onSuccess: () => {
      // Both surfaces that read stories: the /turismo grid and the feed's strip.
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
      queryClient.invalidateQueries({ queryKey: ['turismo-stories-strip'] });
      onPosted?.();
      close();
    },
    onError: (error) => {
      console.error('Error posting tourism photo:', error);
      onError?.(t('errorPostingTourismPhoto'));
    },
  });

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    // Stories are read on a phone-shaped screen, so they are framed 9:16.
    const selected = await requestCrop(picked, 'story');
    if (!selected) return;
    setFile(selected);
    const reader = new FileReader();
    reader.onloadend = () => setMedia(reader.result as string);
    reader.readAsDataURL(selected);
  };

  return (
    <>
      <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="bg-surface border border-border w-full max-w-md rounded-sm overflow-hidden flex flex-col text-left"
          >
            <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
              <button
                onClick={close}
                className="px-3.5 py-2 bg-surface border border-border hover:bg-surface-2 rounded-sm text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                {t('cancel')}
              </button>
              <h3 className="text-sm font-semibold text-foreground">{t('postOnTurismo')}</h3>
              <button
                onClick={() => { if (file) uploadMutation.mutate({ file, description }); }}
                disabled={!media || uploadMutation.isPending}
                className="px-3.5 py-2 bg-accent border border-accent/20 rounded-sm text-sm font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-30 transition-all flex items-center gap-1.5"
              >
                {uploadMutation.isPending ? <Loader2 size={11} className="animate-spin text-foreground" /> : t('postNow')}
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto max-h-[75vh] custom-scrollbar bg-background text-foreground">
              {media ? (
                <div className="space-y-4">
                  <div className="w-full aspect-[3/4] rounded-sm overflow-hidden relative border border-border">
                    <img src={media} alt={t('previewAlt')} className="w-full h-full object-cover" />
                    <button
                      onClick={() => { setMedia(null); setFile(null); }}
                      className="absolute top-3 right-3 p-2 bg-surface/80 border border-border backdrop-blur-md rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-muted-foreground ml-1">{t('whereIsThisPlace') || 'Onde é este lugar?'}</label>
                    <textarea
                      placeholder={t('whereIsThisPlace')}
                      className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-accent/50 focus:border-accent/50 focus:ring-0 transition-all font-semibold min-h-[100px] resize-none"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-6 py-10 gap-6 text-center">
                  <div className="w-16 h-16 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                    <Camera size={24} />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-foreground mb-2">{t('shareYourMoment')}</h4>
                    <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('photoVisible48h')}</p>
                  </div>
                  <label className="w-full max-w-sm flex items-center justify-center gap-2 py-4 bg-accent border border-accent/20 text-accent-foreground rounded-sm hover:opacity-90 transition-all cursor-pointer text-sm font-semibold active:scale-95">
                    <Plus size={12} />
                    <span>{t('selectPhoto')}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                  </label>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
      {cropper}
    </>
  );
}
