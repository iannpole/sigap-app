"use client";

import IkonBrick from "@/components/beranda/IkonBrick";
import { teksDiAtasKategori, warnaKategori, warnaKategoriGelap } from "@/lib/category-color";
import type { Counts, Filter, Kategori } from "@/lib/types";

interface Props {
  kategori: Kategori[];
  colors: Record<number, string>;
  filter: Filter;
  counts: Counts;
  onKategori: (id: number | null) => void;
  onSub: (id: number | null) => void;
}

const chip = (on: boolean) =>
  `flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] ${
    on
      ? "border-transparent bg-brand text-white"
      : "border-black/10 bg-[var(--panel)] text-[var(--tinta)] hover:bg-[var(--mist)] dark:border-white/10"
  }`;

const ikonKategori = (nama: string) => {
  const key = nama.toLowerCase();
  return ["kesehatan", "keamanan", "keselamatan", "olahraga", "hiburan"].includes(key) ? key : "kategori";
};

export default function CategoryTabs({ kategori, colors, filter, counts, onKategori, onSub }: Props) {
  const active = kategori.find((k) => k.id === filter.kategoriId) ?? null;
  const subs = active?.subKategori.filter((s) => (counts.sub[s.id] ?? 0) > 0) ?? [];

  return (
    <section className="space-y-4" aria-label="Kategori layanan">
      <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        <button type="button" aria-pressed={filter.kategoriId === null} onClick={() => onKategori(null)} className={chip(filter.kategoriId === null)}>
          Semua
          <span className="text-xs opacity-80">{counts.all}</span>
        </button>
        {kategori.map((k) => {
          const aktif = filter.kategoriId === k.id;
          return (
            <button
              key={k.id}
              type="button"
              aria-pressed={aktif}
              onClick={() => onKategori(k.id)}
              className={chip(aktif)}
              style={aktif ? { backgroundColor: colors[k.id], color: teksDiAtasKategori(k.namaKategori) } : undefined}
            >
              <span
                className={`grid h-6 w-6 place-items-center rounded border border-current ${aktif ? "" : "kategori-label"}`}
                style={
                  aktif
                    ? { color: "currentColor" }
                    : ({ "--kategori": warnaKategori(k.namaKategori), "--kategori-gelap": warnaKategoriGelap(k.namaKategori) } as React.CSSProperties)
                }
                aria-hidden="true"
              >
                <IkonBrick ikon={ikonKategori(k.namaKategori)} size={15} />
              </span>
              {k.namaKategori}
              <span className="text-xs opacity-80">{counts.kategori[k.id] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {subs.length > 0 && (
        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          <span className="shrink-0 pr-2 text-xs font-bold text-[var(--abu)]">Subkategori</span>
          <button
            type="button"
            aria-pressed={filter.subKategoriId === null}
            onClick={() => onSub(null)}
            className={`min-h-11 shrink-0 rounded-lg border px-4 py-2 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] ${
              filter.subKategoriId === null
                ? "border-transparent bg-mint text-ink"
                : "border-black/10 bg-[var(--panel)] text-[var(--tinta)] hover:bg-[var(--mist)] dark:border-white/10"
            }`}
          >
            Semua
          </button>
          {subs.map((s) => {
            const aktifSub = filter.subKategoriId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={aktifSub}
                onClick={() => onSub(s.id)}
                className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-4 py-2 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] ${
                  aktifSub
                    ? "border-transparent bg-mint text-ink"
                    : "border-black/10 bg-[var(--panel)] text-[var(--tinta)] hover:bg-[var(--mist)] dark:border-white/10"
                }`}
              >
                {s.namaSubKategori}
                <span className={`text-[11px] font-semibold ${aktifSub ? "text-ink/75" : "text-[var(--abu)]"}`}>
                  {counts.sub[s.id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
