import jsQR from 'jsqr';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { DailyAttendanceEntry } from '../../types/attendpro';
import {
  detectShiftFromCheckInOut,
  findActiveShiftEntry,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getEffectiveShiftForDate,
  getIstTime24,
  getIstTodayIso,
  resolveShiftForQrClockIn,
} from '../../utils/shiftEngine';

interface QrScannerModalProps {
  open: boolean;
  empCode: string;
  empName: string;
  suggestedAction: 'Clock In' | 'Clock Out';
  todayEntry?: DailyAttendanceEntry;
  onRedirectToTodayTimes?: () => void;
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  empCode,
  empName,
  suggestedAction,
  todayEntry,
  onRedirectToTodayTimes,
  onClose,
}) => {
  const { recordQrScan, qrStations, employees, attendance, addToast } = useApp();
  const [todayIso, setTodayIso] = useState(() => getIstTodayIso());
  const [now24, setNow24] = useState(() => getIstTime24());

  useEffect(() => {
    if (!open) return;
    setTodayIso(getIstTodayIso());
    setNow24(getIstTime24());
    const t = window.setInterval(() => {
      setTodayIso(getIstTodayIso());
      setNow24(getIstTime24());
    }, 15000);
    return () => window.clearInterval(t);
  }, [open]);

  const empProfile = employees.find((e) => e.empCode.toUpperCase() === empCode.toUpperCase());

  const activeTodayEntry = useMemo(() => {
    if (todayEntry) return todayEntry;
    const empEntries = attendance.filter(
      (a) =>
        a.empCode.toUpperCase() === empCode.toUpperCase() &&
        (!empProfile?.ownerAdminId || a.ownerAdminId === empProfile.ownerAdminId)
    );
    return findActiveShiftEntry(empEntries, todayIso, now24).entry;
  }, [attendance, empCode, empProfile?.ownerAdminId, now24, todayEntry, todayIso]);

  const hasIn = Boolean(activeTodayEntry?.checkIn);
  const hasOut = Boolean(activeTodayEntry?.checkOut);
  const bothDone = hasIn && hasOut;
  const isOvernightEntry = Boolean(activeTodayEntry && activeTodayEntry.date !== todayIso);
  const dayRefLabel = isOvernightEntry
    ? `your overnight shift (${formatShortDate(activeTodayEntry!.date)})`
    : 'today';

  const qrClockInShift = empProfile
    ? resolveShiftForQrClockIn(empProfile, todayIso, now24)
    : null;
  const qrClockOutShift = useMemo(() => {
    if (!empProfile) return null;
    const checkInDate = activeTodayEntry?.date || todayIso;
    const scheduled = getEffectiveShiftForDate(empProfile, checkInDate);
    if (empProfile.autoShiftOnQr === false) {
      return {
        shift: activeTodayEntry?.shift ?? scheduled.shift,
        shiftStart: scheduled.shiftStart,
        shiftEnd: scheduled.shiftEnd,
        targetHours: activeTodayEntry?.targetHours ?? scheduled.customWorkHours,
      };
    }
    const detected = detectShiftFromCheckInOut(activeTodayEntry?.checkIn || now24, now24, empProfile);
    return {
      ...detected,
      targetHours:
        activeTodayEntry?.shift === detected.shift && activeTodayEntry.targetHours > 0
          ? activeTodayEntry.targetHours
          : scheduled.shift === detected.shift
          ? scheduled.customWorkHours
          : detected.targetHours,
    };
  }, [activeTodayEntry?.checkIn, activeTodayEntry?.date, activeTodayEntry?.shift, activeTodayEntry?.targetHours, empProfile, now24, todayIso]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const handledScanRef = useRef(false);
  const prevOpenRef = useRef(false);

  const [actionMode, setActionMode] = useState<'Clock In' | 'Clock Out'>(suggestedAction);
  const [scanCompleted, setScanCompleted] = useState(false);
  const [cameraState, setCameraState] = useState<
    'starting' | 'active' | 'error' | 'locked' | 'completed'
  >('starting');
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [manualCode, setManualCode] = useState(qrStations[0]?.code || '');
  const [scanResult, setScanResult] = useState<{
    ok: boolean;
    infoOnly?: boolean;
    message: string;
  } | null>(null);

  const alreadyRecordedForMode =
    !scanCompleted &&
    (bothDone ||
      (actionMode === 'Clock In' && hasIn) ||
      (actionMode === 'Clock Out' && hasOut));

  const clearRedirectTimer = useCallback(() => {
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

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

  const triggerRedirectToTimes = useCallback(() => {
    clearRedirectTimer();
    clearCloseTimer();
    stopCamera();
    onClose();
    onRedirectToTodayTimes?.();
  }, [clearCloseTimer, clearRedirectTimer, onClose, onRedirectToTodayTimes, stopCamera]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (justOpened) {
      setActionMode(suggestedAction);
      setScanCompleted(false);
      setScanResult(null);
      handledScanRef.current = false;
    }
  }, [suggestedAction, open]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      clearRedirectTimer();
    };
  }, [clearCloseTimer, clearRedirectTimer]);

  useEffect(() => {
    if (qrStations.length > 0 && !qrStations.some((s) => s.code === manualCode)) {
      setManualCode(qrStations[0].code);
    }
  }, [manualCode, qrStations]);

  const handleDecodedPayload = useCallback(
    (rawPayload: string) => {
      if (handledScanRef.current || scanCompleted) return;
      handledScanRef.current = true;
      const res = recordQrScan(empCode, rawPayload, actionMode);
      setScanResult({
        ok: res.ok,
        infoOnly: Boolean(res.alreadyRecorded),
        message: res.message,
      });

      if (res.ok) {
        setScanCompleted(true);
        setCameraState('completed');
        stopCamera();
        clearRedirectTimer();
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
          onClose();
        }, 1250);
      } else if (res.alreadyRecorded) {
        setScanCompleted(true);
        stopCamera();
        clearRedirectTimer();
        clearCloseTimer();
        redirectTimerRef.current = window.setTimeout(() => {
          onClose();
          onRedirectToTodayTimes?.();
        }, 1600);
      } else {
        // Allow retry after invalid QR
        window.setTimeout(() => {
          handledScanRef.current = false;
        }, 1200);
      }
    },
    [
      actionMode,
      clearCloseTimer,
      clearRedirectTimer,
      empCode,
      onClose,
      onRedirectToTodayTimes,
      recordQrScan,
      scanCompleted,
      stopCamera,
    ]
  );

  useEffect(() => {
    if (!open) {
      clearRedirectTimer();
      clearCloseTimer();
      stopCamera();
      setScanCompleted(false);
      setScanResult(null);
      handledScanRef.current = false;
      return;
    }

    if (scanCompleted) {
      stopCamera();
      return;
    }

    clearRedirectTimer();
    let cancelled = false;
    handledScanRef.current = false;
    setScanResult(null);

    if (alreadyRecordedForMode) {
      stopCamera();
      setCameraState('locked');
      setCameraError('');

      const inIst = activeTodayEntry?.checkIn
        ? `${formatTime12Ist(activeTodayEntry.checkIn)} IST`
        : '';
      const outIst = activeTodayEntry?.checkOut
        ? `${formatTime12Ist(activeTodayEntry.checkOut)} IST`
        : '';

      const respectfulMsg = bothDone
        ? `Thank you, ${empName}. You have already added your In Time (${inIst}) and Out Time (${outIst}) for ${dayRefLabel}. Redirecting you to your In & Out Time summary.`
        : actionMode === 'Clock In'
        ? `Thank you, ${empName}. You have already added your In Time (${inIst}) for ${dayRefLabel}. You can switch to Clock Out when ready, or view your In & Out Time section.`
        : `Thank you, ${empName}. You have already added your Out Time (${outIst}) for ${dayRefLabel}. Redirecting you to your In & Out Time summary.`;

      setScanResult({
        ok: false,
        infoOnly: true,
        message: respectfulMsg,
      });

      if (bothDone || (actionMode === 'Clock Out' && hasOut)) {
        addToast({
          title: bothDone ? 'In & Out Time Already Recorded' : 'Out Time Already Added',
          description: respectfulMsg,
          tone: 'info',
        });
        redirectTimerRef.current = window.setTimeout(() => {
          if (!cancelled) {
            onClose();
            onRedirectToTodayTimes?.();
          }
        }, 1900);
      }

      return () => {
        cancelled = true;
        clearRedirectTimer();
        stopCamera();
      };
    }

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
          if (
            !handledScanRef.current &&
            video &&
            canvas &&
            video.readyState === video.HAVE_ENOUGH_DATA
          ) {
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
                  if (!streamRef.current) return;
                }
              }
            }
          }
          if (!cancelled && streamRef.current) {
            rafRef.current = requestAnimationFrame(scanFrame);
          }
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
      clearRedirectTimer();
      stopCamera();
    };
  }, [
    actionMode,
    activeTodayEntry?.checkIn,
    activeTodayEntry?.checkOut,
    addToast,
    alreadyRecordedForMode,
    bothDone,
    clearCloseTimer,
    clearRedirectTimer,
    dayRefLabel,
    empName,
    facingMode,
    handleDecodedPayload,
    hasOut,
    onClose,
    onRedirectToTodayTimes,
    open,
    scanCompleted,
    stopCamera,
  ]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || scanCompleted) return;
    if (alreadyRecordedForMode) {
      handledScanRef.current = false;
      handleDecodedPayload(manualCode || 'ALREADY_RECORDED');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      setScanResult({
        ok: false,
        message: 'Could not read that image file. Please try another QR photo.',
      });
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        setScanResult({
          ok: false,
          message: 'Unsupported image format. Please upload a PNG, JPG, or WebP QR photo.',
        });
      };
      img.onload = () => {
        const maxSide = 1000;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        const decoded = jsQR(data.data, w, h);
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
              clearRedirectTimer();
              clearCloseTimer();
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
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              {(['Clock In', 'Clock Out'] as const).map((mode) => {
                const modeSaved = (mode === 'Clock In' && hasIn) || (mode === 'Clock Out' && hasOut);
                const modeDisabled = scanCompleted || (mode === 'Clock Out' && !hasIn);
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={modeDisabled}
                    title={mode === 'Clock Out' && !hasIn ? 'Scan QR to Clock In first' : undefined}
                    onClick={() => setActionMode(mode)}
                    className={`py-2 rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                      actionMode === mode
                        ? mode === 'Clock In'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-primary text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{mode} (IST)</span>
                    {modeSaved && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          actionMode === mode
                            ? 'bg-white/20 text-white'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        Saved
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {!hasIn && (
              <div className="text-[11px] text-slate-500 text-center">
                1st scan saves In Time only · Scan QR a 2nd time later to save Out Time
              </div>
            )}
          </div>

          {empProfile && qrClockInShift && qrClockOutShift && (
            <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span>
                  {actionMode === 'Clock In' ? (
                    <>
                      <strong className="text-indigo-800">{qrClockInShift.shift}</strong> (
                      {formatTime12Ist(qrClockInShift.shiftStart)}–
                      {formatTime12Ist(qrClockInShift.shiftEnd)}) · Target:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {formatHoursLabel(qrClockInShift.customWorkHours)}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong className="text-indigo-800">{qrClockOutShift.shift}</strong> (
                      {formatTime12Ist(qrClockOutShift.shiftStart)}–
                      {formatTime12Ist(qrClockOutShift.shiftEnd)}) · Target:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {formatHoursLabel(qrClockOutShift.targetHours)}
                      </span>
                    </>
                  )}
                </span>
                <span className="font-mono">
                  &lt;4h: Absent · 4h–Target: Half Day · &ge;Target: Present + OT
                </span>
              </div>
              <div className="text-[11px] text-indigo-700 font-medium">
                {actionMode === 'Clock In'
                  ? empProfile.autoShiftOnQr === false
                    ? `Using fixed assigned shift (${qrClockInShift.shift})`
                    : `Shift auto-detected from current Clock-In time (${formatTime12Ist(now24)} IST)`
                  : isOvernightEntry
                  ? `Overnight shift from ${formatShortDate(activeTodayEntry!.date)} · Out saves to check-in date`
                  : empProfile.autoShiftOnQr === false
                  ? `Using fixed assigned shift (${qrClockOutShift.shift})`
                  : `Shift updated dynamically from In & Out punch times`}
              </div>
            </div>
          )}

          {/* Camera Viewfinder or Locked Respectful Notice */}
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

            {cameraState === 'locked' && (
              <div className="text-center text-slate-100 px-6 max-w-sm flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                  <span className="material-symbols-outlined text-2xl">event_available</span>
                </div>
                <div>
                  <div className="text-sm font-bold text-white">
                    {bothDone
                      ? isOvernightEntry
                        ? `Overnight Shift (${formatShortDate(activeTodayEntry!.date)}) Already Recorded`
                        : 'Today’s In & Out Time Already Recorded'
                      : actionMode === 'Clock In'
                      ? isOvernightEntry
                        ? `In Time Already Added (${formatShortDate(activeTodayEntry!.date)})`
                        : 'In Time Already Added Today'
                      : isOvernightEntry
                      ? `Out Time Already Added (${formatShortDate(activeTodayEntry!.date)})`
                      : 'Out Time Already Added Today'}
                  </div>
                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                    Scanning is paused so your saved attendance is not overwritten.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                  {!bothDone && actionMode === 'Clock In' && !hasOut && (
                    <button
                      type="button"
                      onClick={() => setActionMode('Clock Out')}
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Switch to Clock Out
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={triggerRedirectToTimes}
                    className="px-3.5 py-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-semibold"
                  >
                    View In &amp; Out Time
                  </button>
                </div>
              </div>
            )}

            {cameraState === 'completed' && (
              <div className="text-center text-slate-100 px-6 max-w-sm flex flex-col items-center gap-2.5">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-300">
                  <span className="material-symbols-outlined text-2xl">check_circle</span>
                </div>
                <div className="text-sm font-bold text-white">
                  {actionMode} Recorded Successfully
                </div>
                <p className="text-xs text-slate-300">
                  {actionMode === 'Clock In'
                    ? 'In Time saved only — scan again at shift end to record Out Time.'
                    : 'Out Time saved and daily attendance finalized. Closing scanner...'}
                </p>
              </div>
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
              className={`p-3 rounded-lg text-xs font-semibold flex items-start gap-2 ${
                scanResult.ok
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : scanResult.infoOnly
                  ? 'bg-amber-50 text-amber-900 border border-amber-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              <span className="material-symbols-outlined text-base shrink-0 mt-0.5">
                {scanResult.ok ? 'check_circle' : scanResult.infoOnly ? 'info' : 'error'}
              </span>
              <div className="flex-1 flex flex-col gap-1.5">
                <span>{scanResult.message}</span>
                {scanResult.infoOnly && (
                  <button
                    type="button"
                    onClick={triggerRedirectToTimes}
                    className="w-fit text-[11px] font-bold underline text-amber-950 hover:text-amber-800"
                  >
                    Go to In &amp; Out Time Section Now
                  </button>
                )}
              </div>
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
                if (scanCompleted) return;
                if (alreadyRecordedForMode) {
                  triggerRedirectToTimes();
                  return;
                }
                if (!manualCode) return;
                handledScanRef.current = false;
                handleDecodedPayload(manualCode);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <select
                value={manualCode}
                disabled={scanCompleted || qrStations.length === 0}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800 disabled:opacity-60"
              >
                {qrStations.length === 0 ? (
                  <option value="">No QR stations configured</option>
                ) : (
                  qrStations.map((st) => (
                    <option key={st.id} value={st.code}>
                      {st.label} ({st.code})
                    </option>
                  ))
                )}
              </select>
              <button
                type="submit"
                disabled={scanCompleted || (!alreadyRecordedForMode && !manualCode)}
                className="h-9 px-4 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
              >
                {alreadyRecordedForMode ? 'View Saved Time' : `Verify ${actionMode}`}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

