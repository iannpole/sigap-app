"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Navigation, Phone } from "lucide-react";
import { pilihNomorHubungi } from "@/lib/rute";
import PetunjukArahModal from "./PetunjukArahModal";

interface Props {
  tujuan: { lat: number; lng: number; alamat?: string | null };
  asal?: { lat: number; lng: number; label?: string } | null;
  nama: string;
  telepon?: string | null;
  teleponDarurat?: string | null;
  ringkas?: boolean;
}

/** Tombol rute yang membuka modal petunjuk arah. Modal dirender ke body agar tidak terkurung popup peta. */
export default function TombolRute({ tujuan, asal, nama, telepon, teleponDarurat, ringkas = false }: Props) {
  const [bukaModal, setBukaModal] = useState(false);
  const tel = pilihNomorHubungi(telepon, teleponDarurat);

  return (
    <>
      <div className={ringkas ? "flex w-full flex-col gap-1.5" : "flex flex-wrap items-center gap-2"}>
        <button
          type="button"
          onClick={() => setBukaModal(true)}
          className={`inline-flex items-center justify-center gap-2 bg-[#005F50] font-bold text-white shadow-sm transition hover:bg-[#004A3E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] ${
            ringkas ? "min-h-9 w-full rounded-lg px-3 py-1.5 text-xs" : "min-h-12 flex-1 rounded-xl px-5 py-3 text-sm"
          }`}
        >
          <Navigation size={ringkas ? 14 : 17} aria-hidden="true" />
          Petunjuk arah<span className="sr-only"> ke {nama}</span>
        </button>

        {tel && (
          <a
            href={`tel:${tel}`}
            className={`inline-flex items-center justify-center gap-2 border border-black/10 bg-[var(--panel)] font-bold text-[var(--tinta)]! hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] dark:border-white/15 ${
              ringkas ? "min-h-9 w-full rounded-lg px-3 py-1.5 text-xs" : "min-h-12 rounded-xl px-5 py-3 text-sm"
            }`}
          >
            <Phone size={ringkas ? 14 : 17} aria-hidden="true" /> Hubungi
          </a>
        )}
      </div>

      {bukaModal &&
        createPortal(
          <PetunjukArahModal
            buka
            onTutup={() => setBukaModal(false)}
            tujuan={tujuan}
            asal={asal}
            nama={nama}
          />,
          document.body
        )}
    </>
  );
}
