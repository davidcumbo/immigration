import React, { useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { ImageCropperModal } from './ImageCropperModal';

interface ImageUploadProps {
  onUpload: (url: string) => void;
  bucket: string;
  currentUrl?: string;
  label?: string;
  isCircular?: boolean;
}

export function ImageUpload({ onUpload, bucket, currentUrl, label, isCircular }: ImageUploadProps) {
  const { addToast } = useToast();
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(currentUrl || null);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingCropFile(file);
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

      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from(bucket)
        .getPublicUrl(filePath);

      onUpload(publicUrl);
    } catch (error) {
      console.error('Error uploading image:', error);
      addToast('Error uploading image!', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      {label && <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground ml-1">{label}</label>}
      <div className="relative group">
        <div className={cn(
          "w-full h-40 bg-secondary/50 border border-white/10 overflow-hidden flex items-center justify-center relative",
          isCircular ? "rounded-full aspect-square w-40 h-40 mx-auto" : "rounded-md"
        )}>
          {preview ? (
            <>
              <img src={preview} alt="Preview" className="w-full h-full object-cover" />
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
              <p className="text-xs text-muted-foreground">Click to upload image</p>
            </div>
          )}
          
          {uploading && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <Loader2 className="animate-spin text-white" size={32} />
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

      {pendingCropFile && (
        <ImageCropperModal
          imageFile={pendingCropFile}
          aspectRatio={isCircular ? 1 : 16/9}
          targetWidth={isCircular ? 500 : 1200}
          targetHeight={isCircular ? 500 : 675}
          onCrop={(croppedFile) => {
            handleUpload(croppedFile);
            setPendingCropFile(null);
          }}
          onCancel={() => {
            setPendingCropFile(null);
          }}
        />
      )}
    </div>
  );
}
