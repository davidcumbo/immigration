import React, { useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { uploadToR2, uploadToSupabaseStorage } from '../lib/storage';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { useImageCropper } from './useImageCropper';
import { ImageCropPresetName } from '../lib/imageCropPresets';
import { useLanguage } from '../lib/LanguageContext';
import { mediaSrc } from '../lib/platform';

interface ImageUploadProps {
  onUpload: (url: string) => void;
  bucket: string;
  currentUrl?: string;
  label?: string;
  isCircular?: boolean;
  // The shape this image will be displayed in, which is the shape the cropper frames to.
  // Defaults to the two the component has always implied: square for a circular avatar,
  // 16:9 for everything else.
  preset?: ImageCropPresetName;
  // Opt-in only — every existing caller keeps going through R2/the Worker unchanged.
  // Set for the one bucket that has to live in Supabase Storage specifically (News Centre
  // covers) rather than the platform's usual upload path.
  useSupabaseStorage?: boolean;
}

export function ImageUpload({ onUpload, bucket, currentUrl, label, isCircular, preset, useSupabaseStorage }: ImageUploadProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(currentUrl || null);
  const { requestCrop, cropper } = useImageCropper();

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const cropped = await requestCrop(file, preset ?? (isCircular ? 'avatar' : 'cover'));
    if (cropped) handleUpload(cropped);
  };

  const handleUpload = async (file: File) => {
    try {
      setUploading(true);

      // Create preview
      const reader = new FileReader();
      reader.onloadend = () => {
        setPreview(reader.result as string);
      };
      reader.readAsDataURL(file);

      const { url } = useSupabaseStorage ? await uploadToSupabaseStorage(bucket, file) : await uploadToR2(bucket, file);
      onUpload(url);
    } catch (error) {
      console.error('Error uploading image:', error);
      addToast('Error uploading image!', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      {label && <label className="text-xs font-bold text-muted-foreground ml-1">{label}</label>}
      <div className="relative group">
        <div className={cn(
          "w-full h-40 bg-secondary/50 border border-white/10 overflow-hidden flex items-center justify-center relative",
          isCircular ? "rounded-full aspect-square w-40 h-40 mx-auto" : "rounded-md"
        )}>
          {preview ? (
            <>
              <img src={mediaSrc(preview)} alt={t('previewAlt')} className="w-full h-full object-cover" />
              <button 
                onClick={() => { setPreview(null); onUpload(''); }}
                className="absolute top-2 right-2 p-1 bg-black/60 rounded-full text-white opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X size={16} />
              </button>
            </>
          ) : (
            <div className="text-center">
              <Camera className="mx-auto text-muted-foreground mb-2" size={32} />
              <p className="text-xs text-muted-foreground">{t('clickToUploadImage')}</p>
            </div>
          )}
          
          {uploading && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <Loader2 className="animate-spin text-foreground" size={32} />
            </div>
          )}
          
          <input 
            type="file" 
            accept="image/*"
            onChange={handleFileSelect}
            disabled={uploading}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
        </div>
      </div>

      {cropper}
    </div>
  );
}
