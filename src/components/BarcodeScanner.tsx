import { useEffect, useRef, useState } from 'react';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

let wasmConfigured = false;
function ensureWasmPath() {
  if (wasmConfigured) return;
  wasmConfigured = true;
  prepareZXingModule({
    overrides: {
      locateFile: (file: string, prefix: string) =>
        file.endsWith('.wasm') ? '/zxing_reader.wasm' : prefix + file,
    },
  });
}

interface BarcodeScannerProps {
  onDetected: (barcode: string) => void;
}

export function BarcodeScanner({ onDetected }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    ensureWasmPath();
    let active = true;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;
    let busy = false;

    const scanFrame = async () => {
      if (!active || detectedRef.current || busy) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return;

      busy = true;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const cropW = Math.round(vw * 0.85);
        const cropH = Math.round(vh * 0.45);
        const sx = Math.round((vw - cropW) / 2);
        const sy = Math.round((vh - cropH) / 2);

        const targetW = Math.min(cropW, 960);
        const targetH = Math.max(1, Math.round((cropH / cropW) * targetW));
        canvas.width = targetW;
        canvas.height = targetH;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
        const imgData = ctx.getImageData(0, 0, targetW, targetH);

        const results = await readBarcodes(imgData, {
          formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128'],
          tryRotate: true,
          tryInvert: true,
          tryHarder: true,
          maxNumberOfSymbols: 1,
        });

        const code = results[0]?.text?.trim();
        if (code && active && !detectedRef.current) {
          detectedRef.current = true;
          if (typeof navigator.vibrate === 'function') {
            navigator.vibrate(40);
          }
          onDetectedRef.current(code);
        }
      } catch {
        // кадр не распознан — пробуем следующий
      } finally {
        busy = false;
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Камера недоступна. Введи цифры штрихкода вручную ниже.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        timerId = window.setInterval(() => {
          void scanFrame();
        }, 250);
      } catch {
        setCameraError('Нет доступа к камере. Разреши камеру или введи штрихкод вручную.');
      }
    };

    void startCamera();

    return () => {
      active = false;
      if (timerId !== null) window.clearInterval(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const submitManual = () => {
    const clean = manualCode.replace(/\s+/g, '');
    if (clean.length >= 6) {
      detectedRef.current = true;
      onDetected(clean);
    }
  };

  return (
    <div className="space-y-3">
      {cameraError ? (
        <div className="rounded-2xl border border-border bg-surface-2 p-4 text-sm text-muted">
          {cameraError}
        </div>
      ) : (
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] border border-border">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[82%] h-[42%] rounded-xl border-2 border-accent" />
          </div>
          <p className="absolute bottom-2 inset-x-0 text-center text-xs text-white/85">
            Наведи рамку на штрихкод
          </p>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />

      <div className="flex gap-2">
        <input
          className="field tabular-nums"
          inputMode="numeric"
          placeholder="Или введи цифры штрихкода"
          value={manualCode}
          onChange={(e) => setManualCode(e.target.value)}
        />
        <button
          type="button"
          className="btn-secondary shrink-0"
          disabled={manualCode.trim().length < 6}
          onClick={submitManual}
        >
          Найти
        </button>
      </div>
    </div>
  );
}
