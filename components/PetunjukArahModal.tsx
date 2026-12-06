"use client";

import { useEffect, useState } from "react";
import { Bus, Car, ExternalLink, Footprints, LocateFixed, MapPin, Motorbike, Navigation, X } from "lucide-react";
import { ruteGoogle, ruteOsm, type Moda } from "@/lib/rute";
import { distanceKm, formatKm } from "@/lib/geo";

type Asal = { lat: number; lng: number; label?: string };

interface Props {
  buka: boolean;
  onTutup: () => void;
  tujuan: { lat: number; lng: number; alamat?: string | null };
  asal?: Asal | null;
  nama: string;
}

const STORAGE_KEY = "sigap-user-origin";

const MODA_LIST: { id: Moda; label: string; icon: typeof Car; desc: string }[] = [
  { id: "driving", label: "Berkendara", icon: Car, desc: "Mobil / Taksi" },
  { id: "two-wheeler", label: "Motor", icon: Motorbike, desc: "Roda dua" },
  { id: "transit", label: "Angkutan Umum", icon: Bus, desc: "Biskita / Angkot" },
  { id: "walking", label: "Jalan Kaki", icon: Footprints, desc: "Rute pejalan" },
];

export default function PetunjukArahModal({ buka, onTutup, tujuan, asal, nama }: Props) {
  const [moda, setModa] = useState<Moda>("driving");
  const [detectedAsal, setDetectedAsal] = useState<Asal | null>(() => {
    if (asal !== undefined || typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<Asal>;
      if (typeof parsed.lat === "number" && typeof parsed.lng === "number") {
        return { lat: parsed.lat, lng: parsed.lng, label: parsed.label ?? "Lokasi Anda" };
      }
    } catch {}
    return null;
  });
  const [detectStatus, setDetectStatus] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onTutup();
    };
    if (buka) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", onKey);
    }
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [buka, onTutup]);

  if (!buka) return null;

  const effectiveAsal = asal ?? detectedAsal;
  const urlGoogle = ruteGoogle(tujuan, effectiveAsal, moda);
  const urlOsm = ruteOsm(tujuan, effectiveAsal);
  const jarak = effectiveAsal ? distanceKm(effectiveAsal.lat, effectiveAsal.lng, tujuan.lat, tujuan.lng) : null;

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setDetectStatus("error");
      return;
    }
    setDetectStatus("loading");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next: Asal = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: "Lokasi Anda",
        };
        setDetectedAsal(next);
        setDetectStatus("idle");
        try {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {}
      },
      () => setDetectStatus("error"),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="judul-petunjuk-arah"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onTutup}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl border border-[#DFE5F1] bg-[var(--panel)] p-6 text-[var(--tinta)] shadow-2xl dark:border-white/15 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#EFEEE6] pb-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#005F50] text-white">
              <Navigation size={20} aria-hidden="true" />
            </div>
            <div>
              <h2 id="judul-petunjuk-arah" className="text-lg font-extrabold text-[var(--tinta)]">
                Petunjuk Arah
              </h2>
              <p className="text-xs text-[var(--abu)]">Navigasi ke fasilitas layanan publik Bogor</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onTutup}
            aria-label="Tutup petunjuk arah"
            className="grid h-9 w-9 place-items-center rounded-full text-[var(--abu)] hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-[#1F5FD1]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Titik rute */}
        <div className="mt-4 space-y-3 rounded-2xl bg-[var(--mist)] p-4 text-xs">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#1F5FD1] text-white">
              <span className="text-[10px] font-bold">A</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[var(--tinta)]">Titik Keberangkatan</p>
              {effectiveAsal ? (
                <p className="truncate text-[var(--abu)]">
                  {effectiveAsal.label ?? "Lokasi Anda"} ({effectiveAsal.lat.toFixed(5)}, {effectiveAsal.lng.toFixed(5)})
                </p>
              ) : (
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <p className="text-[var(--abu)]">
                    {detectStatus === "error"
                      ? "Gagal membaca lokasi browser. Google Maps akan memakai deteksi otomatis."
                      : "Lokasi belum dikunci — pakai lokasi akurat atau deteksi otomatis Google Maps."}
                  </p>
                  <button
                    type="button"
                    onClick={detectLocation}
                    disabled={detectStatus === "loading"}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1F5FD1] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1A50B4] disabled:opacity-60"
                  >
                    <LocateFixed size={12} aria-hidden="true" />
                    {detectStatus === "loading" ? "Mencari..." : "Gunakan lokasi saya"}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="ml-3 h-4 border-l-2 border-dashed border-[#C3CADA] dark:border-white/20" />
          <div className="flex items-start gap-3">
            <div className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#C8261E] text-white">
              <MapPin size={13} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-[var(--tinta)]">{nama}</p>
              <p className="text-[var(--abu)]">{tujuan.alamat ?? `${tujuan.lat.toFixed(4)}, ${tujuan.lng.toFixed(4)}`}</p>
            </div>
          </div>
          {jarak != null && (
            <p className="border-t border-[#DFE5F1] pt-2 text-[11px] font-bold text-[#005F50] dark:border-white/10 dark:text-[#6EE7B7]">
              Perkiraan jarak garis lurus: {formatKm(jarak)}
            </p>
          )}
        </div>

        {/* Pemilihan moda */}
        <div className="mt-5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--abu)]">Pilih Moda Transportasi</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Moda transportasi">
            {MODA_LIST.map(({ id, label, icon: Icon, desc }) => {
              const aktif = moda === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={aktif}
                  onClick={() => setModa(id)}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition ${
                    aktif
                      ? "border-[#1F5FD1] bg-[#EFF4FF] text-[#1F5FD1] shadow-sm dark:border-[#6E9BFF] dark:bg-[#223659] dark:text-[#93B8FF]"
                      : "border-[#DFE5F1] bg-[var(--panel)] text-[var(--abu)] hover:border-[#C3CADA] hover:bg-[var(--mist)] dark:border-white/15"
                  }`}
                >
                  <Icon size={22} aria-hidden="true" />
                  <span className="text-xs font-bold text-[var(--tinta)]">{label}</span>
                  <span className="text-[10px] text-[var(--abu)]">{desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tindakan */}
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <a
            href={urlGoogle}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#005F50] px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-[#004A3E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1]"
          >
            <Navigation size={18} aria-hidden="true" />
            Buka di Google Maps
          </a>
          <a
            href={urlOsm}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#DFE5F1] bg-[var(--panel)] px-4 py-3 text-xs font-bold text-[var(--tinta)] hover:bg-[var(--mist)] dark:border-white/15"
          >
            <ExternalLink size={14} aria-hidden="true" />
            OpenStreetMap
          </a>
        </div>
      </div>
    </div>
  );
}
