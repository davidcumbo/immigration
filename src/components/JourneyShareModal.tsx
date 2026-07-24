import React, { useState, useEffect, useRef } from 'react';
import { Copy, Share2, Download, X, QrCode, Image as ImageIcon, Check, Loader2, Globe } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import QRCode from 'qrcode';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { TurismoJourney, TurismoJourneyStep } from '../types/turismo';
import { Avatar } from './Avatar';

import { supabase } from '../lib/supabase';

interface JourneyShareModalProps {
  journey: TurismoJourney;
  steps?: TurismoJourneyStep[];
  onClose: () => void;
}

type AspectRatio = '9:16' | '4:5' | '1:1';

export function JourneyShareModal({ journey, steps = [], onClose }: JourneyShareModalProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [activeRatio, setActiveRatio] = useState<AspectRatio>('9:16');
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewQrLoaded, setPreviewQrLoaded] = useState(false);
  const [localSteps, setLocalSteps] = useState<TurismoJourneyStep[]>(steps);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Load steps if not provided
  useEffect(() => {
    if (steps && steps.length > 0) {
      setLocalSteps(steps);
    } else {
      const fetchSteps = async () => {
        try {
          const { data, error } = await supabase
            .from('turismo_journey_steps')
            .select('*, turismo_journey_sub_steps(*)')
            .eq('journey_id', journey.id)
            .order('created_at', { ascending: true });
          
          if (!error && data) {
            setLocalSteps(data);
          }
        } catch (err) {
          console.error('Error fetching steps in modal:', err);
        }
      };
      fetchSteps();
    }
  }, [journey.id, steps]);

  // Generate public link
  const publicUrl = `${window.location.origin}/turismo?journey=${journey.id}`;

  // Process journey routes and stats
  const totalMoments = localSteps.length;
  
  // Calculate date range
  const dateRangeText = React.useMemo(() => {
    const validSteps = localSteps.filter(s => s.step_date && s.step_date.trim() !== '');
    if (validSteps.length === 0) return 'Período em aberto';
    if (validSteps.length === 1) return validSteps[0].step_date;
    return `${validSteps[0].step_date} - ${validSteps[validSteps.length - 1].step_date}`;
  }, [localSteps]);

  // Extract origin and destination locations
  const routeText = React.useMemo(() => {
    const validLocations = localSteps
      .filter(s => s.location && s.location.trim() !== '')
      .map(s => s.location.trim());
    
    if (validLocations.length === 0) return null;
    if (validLocations.length === 1) return { origin: validLocations[0], destination: '' };
    
    return {
      origin: validLocations[0],
      destination: validLocations[validLocations.length - 1]
    };
  }, [localSteps]);

  // Generate QR Code on mount
  useEffect(() => {
    QRCode.toDataURL(publicUrl, {
      margin: 1,
      width: 400,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    })
      .then(url => {
        setQrCodeUrl(url);
        setPreviewQrLoaded(true);
      })
      .catch(err => {
        console.error('Error generating QR code:', err);
      });
  }, [publicUrl]);

  // Copy link to clipboard
  const handleCopyLink = () => {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    addToast('Link de partilha copiado!', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  // Native share dialog
  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `EDX Immigration - Jornada: ${journey.title}`,
          text: journey.objective || journey.description || 'Acompanhe a minha jornada de imigração!',
          url: publicUrl,
        });
      } catch (err) {
        console.error('Error sharing natively:', err);
      }
    } else {
      handleCopyLink();
    }
  };

  // Helper to load image safely (handling CORS fallback)
  const loadImage = (src: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        // Fallback to retry without CORS in case of strict header failure
        const fallbackImg = new Image();
        fallbackImg.onload = () => resolve(fallbackImg);
        fallbackImg.onerror = () => reject(new Error(`Failed to load image: ${src}`));
        fallbackImg.src = src;
      };
      img.src = src;
    });
  };

  // Draw the high resolution sharing card on a canvas and download it
  const handleDownloadCard = async () => {
    if (isGenerating) return;
    setIsGenerating(true);

    try {
      // Define canvas sizes
      let width = 1080;
      let height = 1080;

      if (activeRatio === '9:16') {
        height = 1920;
      } else if (activeRatio === '4:5') {
        height = 1350;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not create 2D context');

      // 1. Draw Background (Premium dark slate gradient with red accents)
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, '#0a0b0e');
      gradient.addColorStop(0.5, '#050506');
      gradient.addColorStop(1, '#0e1015');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);

      // Add a subtle glowing red light at the top-right
      const radialGrad = ctx.createRadialGradient(width, 0, 50, width, 0, 600);
      radialGrad.addColorStop(0, 'rgba(29, 155, 240, 0.15)');
      radialGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = radialGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Draw Cover Image (Top half/quarter with smooth gradient overlay)
      let imageCoverHeight = height * 0.45;
      if (activeRatio === '4:5') imageCoverHeight = height * 0.42;
      if (activeRatio === '1:1') imageCoverHeight = height * 0.40;

      if (journey.media_url) {
        try {
          const img = await loadImage(journey.media_url);
          
          // Crop and scale cover image (object-fit cover equivalent)
          const imgRatio = img.width / img.height;
          const canvasImgRatio = width / imageCoverHeight;
          let sWidth = img.width;
          let sHeight = img.height;
          let sx = 0;
          let sy = 0;

          if (imgRatio > canvasImgRatio) {
            sWidth = img.height * canvasImgRatio;
            sx = (img.width - sWidth) / 2;
          } else {
            sHeight = img.width / canvasImgRatio;
            sy = (img.height - sHeight) / 2;
          }

          ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, width, imageCoverHeight);
          
          // Draw a cinematic overlay gradient on the cover image to transition smoothly into the dark content area
          const overlayGrad = ctx.createLinearGradient(0, 0, 0, imageCoverHeight);
          overlayGrad.addColorStop(0, 'rgba(10, 11, 14, 0.2)');
          overlayGrad.addColorStop(0.7, 'rgba(10, 11, 14, 0.5)');
          overlayGrad.addColorStop(1, '#0a0b0e');
          ctx.fillStyle = overlayGrad;
          ctx.fillRect(0, 0, width, imageCoverHeight);
        } catch (imgError) {
          console.warn('Could not draw cover image due to CORS/load error, using beautiful placeholder instead:', imgError);
          // Draw elegant fallback placeholder
          ctx.fillStyle = '#111216';
          ctx.fillRect(0, 0, width, imageCoverHeight);
          
          ctx.strokeStyle = 'rgba(29, 155, 240, 0.2)';
          ctx.lineWidth = 2;
          ctx.strokeRect(40, 40, width - 80, imageCoverHeight - 40);
        }
      } else {
        // Simple elegant design-first layout background
        ctx.fillStyle = '#111216';
        ctx.fillRect(0, 0, width, imageCoverHeight);
      }

      // Add camera recording HUD overlay over image
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(50, 40, 95, 38);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1;
      ctx.strokeRect(50, 40, 95, 38);
      
      ctx.fillStyle = '#1d9bf0';
      ctx.beginPath();
      ctx.arc(68, 59, 5, 0, 2 * Math.PI);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 13px sans-serif';
      ctx.fillText('REC', 84, 63);

      // 4K Badge on the right
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(width - 150, 40, 100, 38);
      ctx.strokeRect(width - 150, 40, 100, 38);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.font = '800 12px sans-serif';
      ctx.fillText('4K UHD', width - 130, 63);

      // 3. Draw Content Area Text
      let startY = imageCoverHeight + 70;
      
      // JORNADA INTERATIVA Subtitle
      ctx.fillStyle = '#1d9bf0';
      ctx.font = 'italic 900 18px sans-serif';
      ctx.letterSpacing = '5px';
      ctx.fillText('JORNADA INTERATIVA', 60, startY);
      ctx.letterSpacing = '0px'; // reset
      
      startY += 55;

      // Title of the journey (wrapped if needed)
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 48px sans-serif';
      
      // Wrap Title Text
      const titleWords = journey.title.toUpperCase().split(' ');
      let currentLine = '';
      let titleLines = [];
      const maxTitleWidth = width - 120;

      for (let i = 0; i < titleWords.length; i++) {
        let testLine = currentLine + titleWords[i] + ' ';
        let metrics = ctx.measureText(testLine);
        if (metrics.width > maxTitleWidth && i > 0) {
          titleLines.push(currentLine);
          currentLine = titleWords[i] + ' ';
        } else {
          currentLine = testLine;
        }
      }
      titleLines.push(currentLine);

      // Draw wrapped title lines
      titleLines.slice(0, 2).forEach((line) => {
        ctx.fillText(line.trim(), 60, startY);
        startY += 55;
      });

      startY += 10;

      // Objective/Short Description
      const objectiveText = journey.objective || journey.description || '';
      if (objectiveText) {
        ctx.fillStyle = '#c8cbcf';
        ctx.font = 'italic 500 24px sans-serif';
        
        const descWords = `"${objectiveText}"`.split(' ');
        let descLine = '';
        let descLines = [];
        const maxDescWidth = width - 140;

        for (let i = 0; i < descWords.length; i++) {
          let testLine = descLine + descWords[i] + ' ';
          let metrics = ctx.measureText(testLine);
          if (metrics.width > maxDescWidth && i > 0) {
            descLines.push(descLine);
            descLine = descWords[i] + ' ';
          } else {
            descLine = testLine;
          }
        }
        descLines.push(descLine);

        // Draw left boundary bar
        ctx.fillStyle = '#1d9bf0';
        ctx.fillRect(60, startY - 18, 4, descLines.slice(0, 2).length * 36 - 10);

        ctx.fillStyle = '#c8cbcf';
        descLines.slice(0, 2).forEach((line) => {
          ctx.fillText(line.trim(), 80, startY);
          startY += 36;
        });
      }

      startY += 30;

      // Draw Route Banner (Origin ➔ Destination)
      if (routeText) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.fillRect(60, startY - 30, width - 120, 110);
        ctx.strokeRect(60, startY - 30, width - 120, 110);

        // Draw red node markers
        ctx.fillStyle = '#1d9bf0';
        ctx.beginPath();
        ctx.arc(100, startY + 25, 8, 0, 2 * Math.PI);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 24px sans-serif';
        ctx.fillText(routeText.origin.toUpperCase(), 130, startY + 33);

        if (routeText.destination) {
          // Connection arrow
          ctx.fillStyle = '#1d9bf0';
          ctx.font = 'bold 24px sans-serif';
          ctx.fillText('➔', width / 2 - 15, startY + 33);

          ctx.fillStyle = '#1d9bf0';
          ctx.beginPath();
          ctx.arc(width / 2 + 100, startY + 25, 8, 0, 2 * Math.PI);
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.font = '900 24px sans-serif';
          ctx.fillText(routeText.destination.toUpperCase(), width / 2 + 130, startY + 33);
        }

        startY += 120;
      }

      // Draw Creator and Journey Metrics
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fillRect(60, startY - 10, width - 120, 2);

      startY += 30;

      // Creator Avatar placeholder or simple drawing & name
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px sans-serif';
      const cleanName = (journey.user_name || 'Membro').replace(/\s+/g, '');
      const handleName = `u/${cleanName.charAt(0).toUpperCase() + cleanName.slice(1).toLowerCase()}`;
      ctx.fillText(`CRIADOR: ${handleName.toUpperCase()}`, 60, startY);

      startY += 38;

      // Period & Moments
      ctx.fillStyle = '#94a3b8';
      ctx.font = '800 20px sans-serif';
      ctx.fillText(`PERÍODO: ${dateRangeText.toUpperCase()}  ·  ${totalMoments} MOMENTOS`, 60, startY);

      // 4. Draw QR Code section at the bottom
      let qrSize = 180;
      let qrY = height - qrSize - 80;
      let qrX = width - qrSize - 60;

      if (activeRatio === '1:1') {
        qrSize = 140;
        qrY = height - qrSize - 60;
        qrX = width - qrSize - 60;
      }

      if (qrCodeUrl) {
        try {
          const qrImg = await loadImage(qrCodeUrl);
          
          // Draw container box for QR Code
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
          ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

          // Call to action text next to QR Code
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 18px sans-serif';
          ctx.fillText('ESCANEIA PARA ACOMPANHAR', 60, qrY + qrSize / 2 - 10);
          ctx.fillStyle = '#94a3b8';
          ctx.font = 'bold 15px sans-serif';
          ctx.fillText('A JORNADA COMPLETA NA PLATAFORMA', 60, qrY + qrSize / 2 + 15);
        } catch (qrErr) {
          console.error('Error drawing QR code onto canvas:', qrErr);
        }
      }

      // 5. Draw BRANDING (EDX IMMIGRATION) at the very bottom
      ctx.fillStyle = '#1d9bf0';
      ctx.font = 'italic 900 20px sans-serif';
      ctx.letterSpacing = '6px';
      ctx.fillText('EDX IMMIGRATION', 60, height - 40);
      ctx.letterSpacing = '0px';

      // Convert canvas to blob and download
      canvas.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `edx_journey_${journey.id}_${activeRatio.replace(':', '_')}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          addToast('Cartão de partilha exportado!', 'success');
        }
        setIsGenerating(false);
      }, 'image/png');

    } catch (err) {
      console.error('Error rendering sharing card:', err);
      addToast('Erro ao exportar cartão.', 'error');
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
      {/* Background Overlay */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/85 backdrop-blur-md"
      />

      {/* Modal Container */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-4xl bg-[#090a0d] border border-zinc-800/80 rounded-lg overflow-hidden shadow-2xl flex flex-col md:flex-row h-[90vh] md:h-auto md:max-h-[85vh] z-10"
      >
        {/* LEFT SIDE: Preview Area */}
        <div className="flex-1 bg-[#050506] p-6 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-zinc-800/80 overflow-y-auto max-h-[45vh] md:max-h-none select-none">
          <span className="text-[9px] text-zinc-500 font-black uppercase tracking-widest italic mb-4 self-start">
            Visualização Prévia do Cartão
          </span>

          {/* Device Mockup with Custom Aspect Ratio Frame */}
          <div 
            className={`relative bg-[#070708] border border-zinc-800 rounded-md overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.8)] flex flex-col justify-between transition-all duration-300 max-w-full ${
              activeRatio === '9:16' ? 'aspect-[9/16] h-[340px] md:h-[480px]' :
              activeRatio === '4:5' ? 'aspect-[4/5] h-[340px] md:h-[420px]' :
              'aspect-square h-[300px] md:h-[380px]'
            }`}
          >
            {/* Header / Cover Image */}
            {journey.media_url ? (
              <div className="relative w-full overflow-hidden shrink-0" style={{ height: '40%' }}>
                <img 
                  src={journey.media_url} 
                  alt="Cover" 
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#070708] via-transparent to-transparent" />
                
                {/* Blinking REC Overlay Badge */}
                <div className="absolute top-3 left-3 bg-black/75 px-1.5 py-0.5 rounded-sm flex items-center gap-1 border border-[#1d9bf0]/20 backdrop-blur-sm">
                  <span className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-full animate-pulse" />
                  <span className="text-[7px] text-[#1d9bf0] font-extrabold tracking-widest uppercase">REC</span>
                </div>
              </div>
            ) : (
              <div className="w-full bg-zinc-900 border-b border-zinc-800 flex items-center justify-center shrink-0" style={{ height: '40%' }}>
                <Globe className="text-[#1d9bf0]/20" size={28} />
              </div>
            )}

            {/* Content Container */}
            <div className="p-4 flex flex-col justify-between flex-1 text-left">
              <div className="space-y-2">
                <span className="text-[7px] text-[#1d9bf0] font-black uppercase tracking-widest italic bg-[#260e0f] px-1.5 py-0.5 rounded-sm border border-[#1d9bf0]/20">
                  Jornada Interativa
                </span>
                
                <h4 className="text-xs font-black text-white uppercase tracking-tight line-clamp-2">
                  {journey.title}
                </h4>

                {routeText && (
                  <div className="flex items-center gap-1.5 text-[8px] font-bold text-zinc-300 bg-white/[0.02] border border-white/[0.04] p-1.5 rounded-sm truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1d9bf0] shrink-0" />
                    <span>{routeText.origin}</span>
                    {routeText.destination && (
                      <>
                        <span className="text-[#1d9bf0]">➔</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#1d9bf0] shrink-0" />
                        <span>{routeText.destination}</span>
                      </>
                    )}
                  </div>
                )}

                {journey.objective && (
                  <p className="text-[9px] text-zinc-400 font-medium italic line-clamp-1 border-l border-zinc-800 pl-1.5">
                    "{journey.objective}"
                  </p>
                )}
              </div>

              {/* Bottom Row inside Mockup */}
              <div className="flex justify-between items-end pt-2 border-t border-zinc-900/80 mt-2 shrink-0">
                <div className="space-y-0.5">
                  <span className="text-[7px] text-zinc-500 font-bold block uppercase">
                    Por u/{(journey.user_name || 'membro').replace(/\s+/g, '').toLowerCase()}
                  </span>
                  <span className="text-[7px] text-zinc-400 font-black block uppercase">
                    {totalMoments} momentos · {dateRangeText}
                  </span>
                </div>

                {previewQrLoaded && qrCodeUrl ? (
                  <div className="bg-white p-0.5 rounded-sm shrink-0 shadow-lg">
                    <img src={qrCodeUrl} alt="QR Preview" className="w-10 h-10" />
                  </div>
                ) : (
                  <div className="w-10 h-10 bg-zinc-900 animate-pulse rounded-sm" />
                )}
              </div>
            </div>

            {/* Platform Brand watermark */}
            <div className="text-[7px] font-black tracking-widest text-[#1d9bf0]/60 italic bg-black/25 px-4 py-1 text-center shrink-0 border-t border-zinc-900">
              EDX IMMIGRATION
            </div>
          </div>
        </div>

        {/* RIGHT SIDE: Control & Actions Panel */}
        <div className="w-full md:w-[380px] p-6 flex flex-col justify-between overflow-y-auto max-h-[45vh] md:max-h-none text-left bg-[#090a0d]">
          {/* Header */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-[#1d9bf0] font-black uppercase tracking-widest italic bg-[#260e0f] px-2 py-0.5 rounded-sm border border-[#1d9bf0]/30">
                Partilha Ativa
              </span>
              <button
                onClick={onClose}
                className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800/80 rounded-md text-zinc-400 hover:text-white transition-all cursor-pointer"
                title="Fechar"
              >
                <X size={14} />
              </button>
            </div>
            <h3 className="text-sm font-black uppercase tracking-widest text-white italic pt-2">
              Partilhar Jornada
            </h3>
            <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider leading-relaxed">
              Compartilhe a sua rota interativa de imigração e turismo com o mundo de forma premium.
            </p>
          </div>

          {/* Format selector */}
          <div className="space-y-2.5 pt-4">
            <span className="text-[9px] text-zinc-500 font-black uppercase tracking-widest italic block">
              1. Escolher Formato do Cartão
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(['9:16', '4:5', '1:1'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  onClick={() => setActiveRatio(ratio)}
                  className={`py-2 text-[9px] font-black uppercase tracking-widest italic rounded-md border text-center transition-all cursor-pointer ${
                    activeRatio === ratio
                      ? 'bg-[#1d9bf0] border-red-600 text-black shadow-md shadow-red-600/10'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  {ratio === '9:16' ? 'Stories (9:16)' :
                   ratio === '4:5' ? 'Feed (4:5)' : 'Quadrado (1:1)'}
                </button>
              ))}
            </div>
          </div>

          {/* Action Button: Exporter */}
          <div className="pt-4 space-y-2">
            <span className="text-[9px] text-zinc-500 font-black uppercase tracking-widest italic block">
              2. Gerar Cartão Premium
            </span>
            <button
              onClick={handleDownloadCard}
              disabled={isGenerating}
              className="w-full py-2.5 bg-[#1d9bf0] hover:bg-[#ef4444] disabled:bg-zinc-800 disabled:text-zinc-500 text-black border border-[#1d9bf0]/20 rounded-md text-[10px] font-black uppercase tracking-widest italic transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-red-600/10"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="animate-spin" size={12} />
                  <span>Gerando Cartão...</span>
                </>
              ) : (
                <>
                  <Download size={12} />
                  <span>Criar Cartão de Partilha</span>
                </>
              )}
            </button>
          </div>

          {/* Other options */}
          <div className="pt-4 border-t border-zinc-800/80 mt-4 space-y-3">
            <span className="text-[9px] text-zinc-500 font-black uppercase tracking-widest italic block">
              3. Opções Rápidas
            </span>

            <div className="grid grid-cols-2 gap-2">
              {/* Copy Link */}
              <button
                onClick={handleCopyLink}
                className="py-2 px-3 bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white rounded-md text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check size={11} className="text-[#1d9bf0]" /> : <Copy size={11} className="text-[#1d9bf0]" />}
                <span>{copied ? 'Copiado' : 'Copiar Link'}</span>
              </button>

              {/* Native share */}
              <button
                onClick={handleNativeShare}
                className="py-2 px-3 bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white rounded-md text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 size={11} className="text-[#1d9bf0]" />
                <span>Partilhar</span>
              </button>
            </div>
          </div>

          {/* QR Code section */}
          <div className="pt-4 border-t border-zinc-800/80 mt-4 flex items-center gap-3">
            {previewQrLoaded && qrCodeUrl ? (
              <div className="bg-white p-1 rounded-sm shadow-md shrink-0">
                <img src={qrCodeUrl} alt="QR" className="w-16 h-16" />
              </div>
            ) : (
              <div className="w-16 h-16 bg-zinc-900 animate-pulse rounded-sm" />
            )}
            <div className="text-left space-y-1 min-w-0">
              <span className="text-[8px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                QR Code Permanente
              </span>
              <p className="text-[9px] text-zinc-400 font-medium leading-relaxed">
                Este QR Code aponta para o link único desta jornada e continuará atualizado sempre que fizer alterações.
              </p>
              {qrCodeUrl && (
                <a
                  href={qrCodeUrl}
                  download={`edx_journey_${journey.id}_qr.png`}
                  className="text-[8px] text-zinc-300 hover:text-white uppercase font-black tracking-wider block underline"
                >
                  Baixar QR Code PNG
                </a>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
