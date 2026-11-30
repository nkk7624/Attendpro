import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatHoursLabel, formatShortDate, formatTime12Ist, SHIFT_DEFINITIONS } from '../../utils/shiftEngine';

export const AdminQrPage: React.FC = () => {
  const { qrStations, addQrStation, deleteQrStation, liveScans, orgSettings, addToast } = useApp();
  const [selectedStationId, setSelectedStationId] = useState(qrStations[0]?.id || '');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newLocation, setNewLocation] = useState('');

  const selectedStation = qrStations.find((s) => s.id === selectedStationId) ?? qrStations[0];

  useEffect(() => {
    if (qrStations.length > 0 && !qrStations.some((s) => s.id === selectedStationId)) {
      setSelectedStationId(qrStations[0].id);
    }
  }, [qrStations, selectedStationId]);

  useEffect(() => {
    if (!selectedStation) return;
    let active = true;
    QRCode.toDataURL(selectedStation.code, {
      width: 480,
      margin: 2,
      color: { dark: '#091426', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [selectedStation]);

  const handleCreateStation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    addQrStation(newLabel, newLocation || 'Office Gate');
    setNewLabel('');
    setNewLocation('');
  };

  const handlePrintPoster = () => {
    window.print();
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl || !selectedStation) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${selectedStation.label.replace(/\s+/g, '_')}_QR.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    addToast({ title: 'QR Image Downloaded', description: `${selectedStation.label} PNG saved.`, tone: 'success' });
  };

  const handleDownloadPosterPdf = () => {
    if (!qrDataUrl || !selectedStation) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();

    doc.setFillColor(9, 20, 38);
    doc.rect(0, 0, pageW, 92, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text(orgSettings.companyName, pageW / 2, 42, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(203, 213, 225);
    doc.text('Employee Attendance QR Check-In Poster (IST)', pageW / 2, 68, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(selectedStation.label, pageW / 2, 140, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(71, 85, 105);
    doc.text(selectedStation.location, pageW / 2, 162, { align: 'center' });

    const qrSize = 260;
    doc.addImage(qrDataUrl, 'PNG', (pageW - qrSize) / 2, 190, qrSize, qrSize);

    doc.setFont('courier', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(0, 81, 213);
    doc.text(`Station Code: ${selectedStation.code}`, pageW / 2, 476, { align: 'center' });

    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(64, 510, pageW - 128, 120, 8, 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('How to Clock In / Clock Out:', 84, 536);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85);
    doc.text('1. Open AttendPro and sign in using your Employee ID (e.g. EMP-101).', 84, 560);
    doc.text('2. Tap "Scan QR to Clock In" or "Scan QR to Clock Out" on your dashboard.', 84, 580);
    doc.text('3. Point your camera at this QR code. Your IST time and OT calculate automatically.', 84, 600);

    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Shifts (IST):  Shift A (06:00 AM–02:30 PM · 8h 30m)   |   Shift B (02:30 PM–11:00 PM · 8h 30m)   |   Shift C (11:00 PM–06:00 AM · 7h 00m)`,
      pageW / 2,
      670,
      { align: 'center' }
    );

    doc.save(`AttendPro_QR_Poster_${selectedStation.label.replace(/\s+/g, '_')}.pdf`);
    addToast({ title: 'Printable QR PDF Ready', description: 'Open the PDF and print on A4 paper.', tone: 'success' });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header (hidden when printing poster) */}
      <div className="print:hidden flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">
            QR Check-In Poster &amp; Real-Time Scans
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Print or download the office QR code for employees to scan with their inbuilt dashboard scanner. Scans appear below in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">image</span>
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPosterPdf}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base text-rose-600">picture_as_pdf</span>
            <span>Download Poster PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPoster}
            className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">print</span>
            <span>Print QR Poster</span>
          </button>
        </div>
      </div>

      {/* Main Split: Printable QR Poster + Real-Time Scan Monitor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Printable Poster Area */}
        <div className="xl:col-span-6 flex flex-col gap-4">
          {/* Station Selector (hidden on print) */}
          <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Select Office QR Station</span>
              <span className="text-xs text-slate-500">{qrStations.length} stations</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {qrStations.map((st) => (
                <div key={st.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedStationId(st.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      selectedStation?.id === st.id
                        ? 'bg-primary text-white border-primary'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                  {qrStations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteQrStation(st.id)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      aria-label={`Remove ${st.label}`}
                    >
                      <span className="material-symbols-outlined text-sm">close</span>
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateStation} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="New station (e.g. Gate 2)"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              />
              <input
                type="text"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder="Location (e.g. Floor 2)"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                + Add QR Station
              </button>
            </form>
          </div>

          {/* Printable Poster Card */}
          {selectedStation && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print:border-2 print:border-slate-800 print:shadow-none">
              <div className="bg-primary text-white px-6 py-5 text-center">
                <div className="text-lg font-display font-bold">{orgSettings.companyName}</div>
                <div className="text-xs text-slate-300 mt-0.5">
                  Attendance QR Check-In Station (Indian Standard Time · IST)
                </div>
              </div>

              <div className="p-6 sm:p-8 flex flex-col items-center text-center gap-4">
                <div>
                  <h3 className="font-display font-bold text-xl text-slate-900">{selectedStation.label}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedStation.location}</p>
                </div>

                <div className="p-4 bg-white border border-slate-200 rounded-xl">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR Code for ${selectedStation.label}`}
                      className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                    />
                  ) : (
                    <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-400">
                      Generating QR...
                    </div>
                  )}
                </div>

                <div className="text-xs font-mono font-semibold text-secondary bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-200">
                  {selectedStation.code}
                </div>

                <div className="w-full text-left bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex flex-col gap-1.5">
                  <div className="font-bold text-slate-900">Employee Scan Instructions:</div>
                  <div>1. Open AttendPro and log in with your Employee ID (e.g. EMP-101).</div>
                  <div>2. Tap &ldquo;Scan QR to Clock In&rdquo; or &ldquo;Clock Out&rdquo; on your dashboard.</div>
                  <div>3. Scan this code — your IST time, work hours, and OT update live.</div>
                </div>

                <div className="text-[11px] text-slate-500 leading-relaxed">
                  {(['Shift A', 'Shift B', 'Shift C'] as const).map((code, i) => (
                    <span key={code}>
                      {i > 0 ? ' · ' : ''}
                      <strong className="text-slate-700">{code}:</strong> {SHIFT_DEFINITIONS[code].timeLabelIst}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Real-Time Scan Monitor + Setup Steps */}
        <div className="print:hidden xl:col-span-6 flex flex-col gap-5">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Real-Time Attendance Scans
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Updates instantly whenever an employee scans In or Out
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-secondary tabular-nums">
                {liveScans.length} events
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {liveScans.map((ev) => (
                <div key={ev.id} className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 truncate">{ev.empName}</span>
                      <span className="text-xs font-mono text-slate-500">{ev.empCode}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {ev.shift} · {ev.stationLabel} · {formatShortDate(ev.date)}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="flex items-center justify-end gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${
                          ev.action === 'Clock In'
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            : 'text-slate-800 bg-slate-100 border-slate-200'
                        }`}
                      >
                        {ev.action} · {formatTime12Ist(ev.time24Ist)}
                      </span>
                      {ev.statusResult && ev.action === 'Clock Out' && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                            ev.statusResult === 'Present'
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : ev.statusResult === 'Half Day'
                              ? 'text-amber-700 bg-amber-50 border-amber-200'
                              : 'text-rose-700 bg-rose-50 border-rose-200'
                          }`}
                        >
                          {ev.statusResult}
                        </span>
                      )}
                    </div>
                    {ev.workedHours !== undefined && (
                      <div className="text-[11px] font-mono text-slate-600 mt-1 tabular-nums">
                        Worked {formatHoursLabel(ev.workedHours)}
                        {ev.otHours && ev.otHours > 0 ? ` · OT +${formatHoursLabel(ev.otHours)}` : ''}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {liveScans.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-500">No scans recorded yet.</div>
              )}
            </div>
          </div>

          {/* Built-in Workflow Setup Guide */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
            <h3 className="font-display font-bold text-base text-slate-900">
              How to Set Up This Workflow Without Errors
            </h3>
            <ol className="text-xs text-slate-700 flex flex-col gap-2 list-decimal pl-4 leading-relaxed">
              <li>
                <strong>Add Employees &amp; Shifts:</strong> Go to <em>Employees &amp; Shifts</em>, create each employee with a unique Employee ID (e.g. <span className="font-mono">EMP-101</span>), pick Shift A/B/C (IST), and set their custom daily work hours &amp; week off days.
              </li>
              <li>
                <strong>Print or Download the QR Poster:</strong> Click <em>Print QR Poster</em> or <em>Download Poster PDF</em> above and place it at your office entrance.
              </li>
              <li>
                <strong>Employee Login &amp; Scan:</strong> Employees open the app, choose <em>Employee ID View</em>, enter their Employee ID, and tap <em>Scan QR to Clock In / Clock Out</em>. Allow camera permission when prompted (or use <em>Scan QR Image</em> / station code if testing on a desktop without a camera).
              </li>
              <li>
                <strong>Real-Time Updates &amp; Reports:</strong> Every scan updates the employee&apos;s calendar, worked hours, OT time, and the Admin Real-Time Scan feed immediately. Export monthly totals anytime from <em>Reports &amp; Export</em> (PDF or Excel).
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
};
