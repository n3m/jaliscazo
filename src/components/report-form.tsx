"use client";

import { useState, useEffect } from "react";
import type { Report, ReportType } from "@/types";
import { getFingerprint } from "@/lib/fingerprint";

interface ReportFormProps {
  latitude: number;
  longitude: number;
  onClose: () => void;
  onCreated: (report: Report) => void;
}

export function ReportForm({
  latitude,
  longitude,
  onClose,
  onCreated,
}: ReportFormProps) {
  const [type, setType] = useState<ReportType | null>(null);
  const [description, setDescription] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=16&addressdetails=1`,
      {
        signal: controller.signal,
        headers: { "Accept-Language": "es" },
      }
    )
      .then((res) => res.json())
      .then((data) => {
        if (data.display_name) {
          setAddress(data.display_name.split(",").slice(0, 3).join(","));
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [latitude, longitude]);

  const handleClose = () => {
    setVisible(false);
    setTimeout(onClose, 200);
  };

  const handleSubmit = async () => {
    if (!type) return;
    setSubmitting(true);
    setError(null);

    try {
      // Accept links typed without a scheme (e.g. "x.com/...")
      const link = sourceUrl.trim();
      const normalizedLink =
        link && !/^https?:\/\//i.test(link) ? `https://${link}` : link;
      const fingerprint = await getFingerprint();
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          latitude,
          longitude,
          description: description || undefined,
          source_url: normalizedLink || undefined,
          creator_fingerprint: fingerprint,
        }),
      });

      if (res.ok) {
        const report = await res.json();
        setVisible(false);
        setTimeout(() => onCreated(report), 200);
      } else if (res.status === 429) {
        setError("Demasiados reportes. Espera unos minutos e intenta de nuevo.");
      } else {
        setError("No se pudo enviar el reporte. Intenta de nuevo.");
      }
    } catch {
      setError("No se pudo enviar el reporte. Revisa tu conexión.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className={`absolute inset-0 z-[1001] bg-black/20 transition-opacity duration-200 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
        onClick={handleClose}
      />

      {/* Bottom sheet */}
      <div
        className={`absolute bottom-0 left-0 right-0 z-[1002] transition-transform duration-300 ease-out ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
        onClick={handleClose}
      >
        <div
          className="bg-white dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 rounded-t-2xl p-5 pb-8 max-w-lg mx-auto shadow-[0_-4px_30px_rgba(0,0,0,0.1)] max-h-[85vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Handle bar + close button */}
          <div className="flex items-center justify-between mb-4">
            <div className="w-10" />
            <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <button
              onClick={handleClose}
              className="flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all"
              aria-label="Cerrar"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Location */}
          <div className="mb-5">
            <p className="font-mono text-xs text-zinc-400 dark:text-zinc-500 tracking-widest uppercase mb-1">
              Ubicaci&oacute;n
            </p>
            <p className="font-mono text-sm text-zinc-700 dark:text-zinc-300 truncate">
              {address || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`}
            </p>
          </div>

          {/* Type selection */}
          <div className="mb-5">
            <p className="font-mono text-xs text-zinc-400 dark:text-zinc-500 tracking-widest uppercase mb-3">
              Tipo de reporte
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setType("armed_confrontation")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "armed_confrontation"
                    ? "border-red-500 bg-red-50 shadow-[0_0_20px_rgba(239,68,68,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">💥</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "armed_confrontation"
                      ? "text-red-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Balacera
                </span>
              </button>

              <button
                onClick={() => setType("road_blockade")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "road_blockade"
                    ? "border-amber-500 bg-amber-50 shadow-[0_0_20px_rgba(245,158,11,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">🚧</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "road_blockade"
                      ? "text-amber-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Narcobloqueo
                </span>
              </button>

              <button
                onClick={() => setType("cartel_activity")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "cartel_activity"
                    ? "border-violet-500 bg-violet-50 shadow-[0_0_20px_rgba(139,92,246,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">🔫</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "cartel_activity"
                      ? "text-violet-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Cartel
                </span>
              </button>

              <button
                onClick={() => setType("building_fire")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "building_fire"
                    ? "border-orange-500 bg-orange-50 shadow-[0_0_20px_rgba(249,115,22,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">🔥</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "building_fire"
                      ? "text-orange-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Quema
                </span>
              </button>

              <button
                onClick={() => setType("looting")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "looting"
                    ? "border-pink-500 bg-pink-50 shadow-[0_0_20px_rgba(236,72,153,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">🚨</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "looting"
                      ? "text-pink-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Rapiña
                </span>
              </button>

              <button
                onClick={() => setType("general_danger")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "general_danger"
                    ? "border-slate-500 bg-slate-50 shadow-[0_0_20px_rgba(100,116,139,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">⚠️</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "general_danger"
                      ? "text-slate-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Peligro
                </span>
              </button>

              <button
                onClick={() => setType("criminal_activity")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all min-h-[80px] active:scale-95 ${
                  type === "criminal_activity"
                    ? "border-emerald-600 bg-emerald-50 shadow-[0_0_20px_rgba(5,150,105,0.12)]"
                    : "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600"
                }`}
              >
                <span className="text-3xl">👹</span>
                <span
                  className={`font-display text-base font-bold tracking-wide uppercase ${
                    type === "criminal_activity"
                      ? "text-emerald-600"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  Criminal
                </span>
              </button>
            </div>
          </div>

          {/* Description */}
          <div className="mb-4">
            <label className="font-mono text-xs text-zinc-400 dark:text-zinc-500 tracking-widest uppercase block mb-2">
              Descripci&oacute;n (opcional)
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="&iquest;Qu&eacute; est&aacute; pasando?"
              rows={2}
              maxLength={1000}
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 font-mono text-base text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500 resize-none"
            />
          </div>

          {/* Source URL */}
          <div className="mb-6">
            <label className="font-mono text-xs text-zinc-400 dark:text-zinc-500 tracking-widest uppercase block mb-2">
              Enlace fuente (opcional)
            </label>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://twitter.com/..."
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 font-mono text-base text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
            />
          </div>

          {error && (
            <p role="alert" className="font-mono text-sm text-red-600 dark:text-red-400 mb-3">
              {error}
            </p>
          )}

          {/* Submit */}
          <button
            onClick={handleSubmit}
            disabled={!type || submitting}
            className={`w-full py-3.5 rounded-xl font-display font-bold text-base tracking-widest uppercase transition-all active:scale-[0.98] ${
              !type || submitting
                ? "bg-zinc-200 dark:bg-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed"
                : type === "armed_confrontation"
                  ? "bg-red-600 text-white shadow-[0_4px_20px_rgba(239,68,68,0.3)] hover:bg-red-500"
                  : type === "cartel_activity"
                    ? "bg-violet-600 text-white shadow-[0_4px_20px_rgba(139,92,246,0.3)] hover:bg-violet-500"
                    : type === "building_fire"
                      ? "bg-orange-500 text-white shadow-[0_4px_20px_rgba(249,115,22,0.3)] hover:bg-orange-400"
                      : type === "looting"
                        ? "bg-pink-500 text-white shadow-[0_4px_20px_rgba(236,72,153,0.3)] hover:bg-pink-400"
                        : type === "general_danger"
                          ? "bg-slate-500 text-white shadow-[0_4px_20px_rgba(100,116,139,0.3)] hover:bg-slate-400"
                          : type === "criminal_activity"
                            ? "bg-emerald-600 text-white shadow-[0_4px_20px_rgba(5,150,105,0.3)] hover:bg-emerald-500"
                            : "bg-amber-500 text-white shadow-[0_4px_20px_rgba(245,158,11,0.3)] hover:bg-amber-400"
            }`}
          >
            {submitting ? "Enviando..." : "Reportar"}
          </button>
        </div>
      </div>
    </>
  );
}
