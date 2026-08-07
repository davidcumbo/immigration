import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

interface QrScannerProps {
  onDecode: (text: string) => void;
  onClose: () => void;
}

const CONTAINER_ID = 'qr-scanner-region';

export function QrScanner({ onDecode, onClose }: QrScannerProps) {
  const { t } = useLanguage();
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const scanner = new Html5Qrcode(CONTAINER_ID);
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 250 },
        (decodedText) => onDecode(decodedText),
        () => { /* per-frame decode misses while aiming are expected, ignore */ }
      )
      .catch(() => setError(t('cameraAccessError') || 'Não foi possível aceder à câmara.'));

    return () => {
      scanner.stop().then(() => scanner.clear()).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-[100] bg-black/90 flex flex-col items-center justify-center p-4">
      <button
        onClick={onClose}
        className="absolute top-6 right-6 p-3 bg-surface-2 border border-border rounded-sm text-foreground hover:bg-surface transition-all"
      >
        <X size={20} />
      </button>
      <div id={CONTAINER_ID} className="w-full max-w-sm rounded-sm overflow-hidden border border-border" />
      {error && <p className="text-danger text-sm mt-4 text-center max-w-sm">{error}</p>}
    </div>
  );
}
