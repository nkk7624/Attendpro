import jsQR from 'jsqr';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatHoursLabel } from '../../utils/shiftEngine';

interface QrScannerModalProps {
  open: boolean;
  empCode: string;
  empName: string;
  suggestedAction: 'Clock In' | 'Clock Out';
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  empCode,
  empName,
  suggestedAction,
  onClose,
}) => {
  const { recordQrScan, qrStations, employees } = useApp();
  const empProfile = employees.find((e) => e.empCode.toUpperCase() === empCode.toUpperCase());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handledScanRef = useRef(false);

  const [actionMode, setActionMode] = useState<'Clock In' | 'Clock Out'>(suggestedAction);
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [manualCode, setManualCode] = useState(qrStations[0]?.code || '');
  const [scanResult, setScanResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setActionMode(suggestedAction);
  }, [suggestedAction, open]);

  useEffect(() => {
    if (qrStations.length > 0 && !qrStations.some((s) => s.code === manualCode)) {
      setManualCode(qrStations[0].code);
    }
  }, [manualCode, qrStations]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedPayload = useCallback(
    (rawPayload: string) => {
      if (handledScanRef.current) return;
      handledScanRef.current = true;
      const res = recordQrScan(empCode, rawPayload, actionMode);
      setScanResult({ ok: res.ok, message: res.message });
      if (res.ok) {
        stopCamera();
        window.setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        // Allow retry after invalid QR
        window.setTimeout(() => {
          handledScanRef.current = false;
        }, 1200);
      }
    },
    [actionMode, empCode, onClose, recordQrScan, stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      setScanResult(null);
      handledScanRef.current = false;
      return;
    }

    let cancelled = false;
    handledScanRef.current = false;
    setScanResult(null);
    setCameraState('starting');
    setCameraError('');

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('error');
        setCameraError('Camera access requires HTTPS or a supported browser. You can upload the QR image or enter the station code below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraState('active');

        const scanFrame = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            const w = video.videoWidth;
            const h = video.videoHeight;
            if (w > 0 && h > 0) {
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (decoded && decoded.data) {
                  handleDecodedPayload(decoded.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };
        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        setCameraState('error');
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow camera access in your browser, or use QR image upload / station code below.'
            : 'No live camera detected on this device. You can upload the QR image or verify with the printed station code below.';
        setCameraError(msg);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, handleDecodedPayload, stopCamera]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, img.width, img.height);
        const decoded = jsQR(data.data, img.width, img.height);
        if (decoded && decoded.data) {
          handledScanRef.current = false;
          handleDecodedPayload(decoded.data);
        } else {
          setScanResult({
            ok: false,
            message: 'Could not detect a QR code in that image. Make sure the QR code is clear and try again.',
          });
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden my-4">
        <div className="px-5 py-4 bg-primary text-white flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base">Inbuilt QR Attendance Scanner</h3>
            <p className="text-xs text-slate-300 mt-0.5">
              {empName} ({empCode}) · Point camera at Admin QR poster
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
            aria-label="Close scanner"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {/* Action Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            {(['Clock In', 'Clock Out'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setActionMode(mode)}
                className={`py-2 rounded-md text-xs font-semibold transition-colors ${
                  actionMode === mode
                    ? mode === 'Clock In'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-primary text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode} (IST)
              </button>
            ))}
          </div>

          {empProfile && (
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-1">
              <span>
                <strong className="text-slate-800">{empProfile.shift}</strong> Target:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {formatHoursLabel(empProfile.customWorkHours)}
                </span>
              </span>
              <span className="font-mono">
                &lt;4h: Absent · 4h–Target: Half Day · &ge;Target: Present + OT
              </span>
            </div>
          )}

          {/* Camera Viewfinder */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-200">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {cameraState === 'active' && (
              <>
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-48 h-48 border-2 border-white/90 rounded-2xl shadow-[0_0_0_9999px_rgba(9,20,38,0.45)]" />
                </div>
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-slate-900/80 text-white text-xs font-medium flex items-center gap-1.5 hover:bg-slate-900"
                >
                  <span className="material-symbols-outlined text-sm">cameraswitch</span>
                  <span>Flip Camera</span>
                </button>
              </>
            )}

            {cameraState === 'starting' && (
              <div className="text-center text-slate-300 px-6">
                <span className="material-symbols-outlined text-3xl mb-2">photo_camera</span>
                <p className="text-xs">Starting camera scanner...</p>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="text-center text-slate-200 px-6 max-w-sm">
                <span className="material-symbols-outlined text-3xl text-amber-400 mb-2">videocam_off</span>
                <p className="text-xs leading-relaxed text-slate-300">{cameraError}</p>
              </div>
            )}
          </div>

          {scanResult && (
            <div
              className={`p-3 rounded-lg text-xs font-semibold flex items-center gap-2 ${
                scanResult.ok
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              <span className="material-symbols-outlined text-base">
                {scanResult.ok ? 'check_circle' : 'error'}
              </span>
              <span>{scanResult.message}</span>
            </div>
          )}

          {/* Alternative Scan Options: Upload QR Photo or Enter Printed Station Code */}
          <div className="border-t border-slate-200 pt-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">No camera? Upload QR or enter station code</span>
              <label className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5">
                <span className="material-symbols-outlined text-sm">upload_file</span>
                <span>Scan QR Image</span>
                <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handledScanRef.current = false;
                handleDecodedPayload(manualCode);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <select
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800"
              >
                {qrStations.map((st) => (
                  <option key={st.id} value={st.code}>
                    {st.label} ({st.code})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold whitespace-nowrap"
              >
                Verify {actionMode}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
