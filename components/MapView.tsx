"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Feature, FeatureCollection } from "geojson";
import { Circle, GeoJSON, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { Check, Layers, LocateFixed, Maximize2, Minus, Plus } from "lucide-react";
import FacilityVisual from "@/components/FacilityVisual";
import TombolRute from "@/components/TombolRute";
import { teksDiAtasKategori } from "@/lib/category-color";
import type { LokasiView } from "@/lib/types";

const OSM_ODBL_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors (<a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener noreferrer">ODbL</a>)';

const BASES = {
  standar: {
    name: "OpenStreetMap",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attr: OSM_ODBL_ATTR,
  },
  terang: {
    name: "Peta Terang",
    url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    attr: `${OSM_ODBL_ATTR} &copy; CARTO`,
  },
} as const;
const TEMA_GELAP = BASES.standar;
type BaseKey = keyof typeof BASES;

interface Props {
  facilities: LokasiView[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  user: { lat: number; lng: number; label: string };
  locationActive?: boolean;
  radiusKm: number | null;
  showUserIndicator?: boolean;
  focus: { lat: number; lng: number; n: number } | null;
  onFullscreen: () => void;
  colors: Record<number, string>;
}

function makePin(color: string, selected: boolean) {
  const html = `<div class="pin${selected ? " sel" : ""}" style="--c:${color}"><span aria-hidden="true"></span></div>`;
  return L.divIcon({ html, className: "", iconSize: [34, 38], iconAnchor: [17, 38], popupAnchor: [0, -38] });
}

function makeClusterIcon(count: number, color: string, textColor: string) {
  const tier = count >= 50 ? "lg" : count >= 10 ? "md" : "sm";
  const size = tier === "lg" ? 48 : tier === "md" ? 42 : 36;
  const html = `<div class="cluster-pin cluster-pin-${tier}" style="--c:${color};--tc:${textColor}"><span>${count}</span></div>`;
  return L.divIcon({ html, className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

const userIcon = L.divIcon({ html: '<div class="user-dot"></div>', className: "", iconSize: [18, 18], iconAnchor: [9, 9] });

function Fit({ facilities }: { facilities: LokasiView[] }) {
  const map = useMap();
  const key = useMemo(
    () => facilities.map((f) => f.id).sort((a, b) => a - b).join("|"),
    [facilities]
  );
  useEffect(() => {
    if (!facilities.length) return;
    map.fitBounds(L.latLngBounds(facilities.map((f) => [f.lat, f.lng] as [number, number])), {
      paddingTopLeft: [60, 60], paddingBottomRight: [60, 60], maxZoom: 15,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

function Focus({ focus }: { focus: Props["focus"] }) {
  const map = useMap();
  useEffect(() => {
    if (focus) map.flyTo([focus.lat, focus.lng], Math.max(map.getZoom(), 16), { duration: 0.8 });
  }, [focus, map]);
  return null;
}

function FacilityMarker({ f, selected, onSelect, color, user }: { f: LokasiView; selected: boolean; onSelect: (id: number) => void; color: string; user: Props["user"] | null }) {
  const ref = useRef<L.Marker>(null);
  const icon = useMemo(() => makePin(color, selected), [color, selected]);
  const detail = f.detailFasilitas;

  useEffect(() => {
    const el = ref.current?.getElement();
    if (el) {
      el.setAttribute("aria-label", `${f.nama}, ${f.kategori}`);
      el.setAttribute("title", f.nama);
    }
  }, [f.nama, f.kategori, icon]);

  useEffect(() => {
    if (selected && ref.current) {
      const marker = ref.current;
      if (!marker.isPopupOpen()) {
        marker.openPopup();
      }
    }
  }, [selected]);

  return (
    <Marker
      ref={ref}
      position={[f.lat, f.lng]}
      icon={icon}
      zIndexOffset={selected ? 1000 : 0}
      eventHandlers={{
        click: () => {
          onSelect(f.id);
          ref.current?.openPopup();
        },
      }}
    >
      <Popup closeButton={true} minWidth={264} maxWidth={284} autoPan={true} autoPanPadding={[20, 20]} className="sehat-popup">
        <div className="space-y-2">
          <FacilityVisual nama={f.nama} kategori={f.kategori} fotoUrl={f.fotoUrl} className="h-20 w-full rounded-lg overflow-hidden" />
          <div className="space-y-1.5 px-0.5 pb-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-block rounded-md px-2 py-0.5 text-[10px] font-bold" style={{ background: color, color: teksDiAtasKategori(f.kategori) }}>
                {f.sub}
              </span>
              {detail?.terverifikasi && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#DDF5EA] px-2 py-0.5 text-[10px] font-extrabold text-[#005144] dark:bg-[#163A32] dark:text-[#7CE8C4]">
                  ✓ Terverifikasi
                </span>
              )}
              {detail?.statusOperasional && (
                <span className="inline-block rounded-md bg-[#EFF4FF] px-2 py-0.5 text-[10px] font-bold text-[#1F5FD1] dark:bg-[#223659] dark:text-[#93B8FF]">
                  {detail.statusOperasional}
                </span>
              )}
            </div>

            <h3 className="text-[15px] font-extrabold leading-tight text-[var(--tinta)]">{f.nama}</h3>
            <p className="text-[11px] text-[var(--abu)]">{f.kategori} · {f.wilayah}</p>

            {f.deskripsi && <p className="text-xs leading-relaxed text-[var(--tinta)] line-clamp-2">{f.deskripsi}</p>}

            <dl className="space-y-1.5 border-t border-[#DFE5F1]/60 pt-2 text-[11px] dark:border-white/15">
              {f.alamat && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[var(--abu)]">Alamat</dt>
                  <dd className="min-w-0 text-[var(--tinta)] line-clamp-2">{f.alamat}</dd>
                </div>
              )}
              {f.noKontak && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[var(--abu)]">Kontak</dt>
                  <dd className="min-w-0 text-[var(--tinta)] font-semibold">{f.noKontak}</dd>
                </div>
              )}
              {f.jamOperasional && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[var(--abu)]">Jam</dt>
                  <dd className="min-w-0 text-[var(--tinta)]">{f.jamOperasional}</dd>
                </div>
              )}
              {detail?.tempatTidurTersedia != null && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[var(--abu)]">Kapasitas</dt>
                  <dd className="min-w-0 font-bold text-[#005F50] dark:text-[#6EE7B7]">
                    {detail.tempatTidurTersedia} {detail.kapasitasTempatTidur ? `/ ${detail.kapasitasTempatTidur}` : ""} tempat tidur
                  </dd>
                </div>
              )}
              {detail?.jumlahDokterJaga != null && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[var(--abu)]">Dokter</dt>
                  <dd className="min-w-0 text-[var(--tinta)]">{detail.jumlahDokterJaga} dokter jaga</dd>
                </div>
              )}
              {detail?.hotlineDarurat && (
                <div className="flex gap-2">
                  <dt className="w-14 shrink-0 font-bold text-[#C8261E] dark:text-[#FF8A82]">Darurat</dt>
                  <dd className="min-w-0 font-bold text-[#C8261E] dark:text-[#FF8A82]">{detail.hotlineDarurat}</dd>
                </div>
              )}
            </dl>

              {detail?.layananUtama && detail.layananUtama.length > 0 && (
              <div className="pt-0.5">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--abu)]">Layanan Utama</p>
                <ul className="flex flex-wrap gap-1">
                  {detail.layananUtama.slice(0, 3).map((item) => (
                    <li key={item} className="rounded bg-[#E7EEFF] px-1.5 py-0.5 text-[10px] font-bold text-[#1F5FD1] dark:bg-[#223659] dark:text-[#93B8FF]">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col gap-1.5 pt-1">
              <TombolRute tujuan={{ lat: f.lat, lng: f.lng, alamat: f.alamat }} asal={user} nama={f.nama} telepon={f.noKontak} teleponDarurat={detail?.hotlineDarurat} ringkas />
              <Link
                href={`/layanan/${f.id}`}
                className="inline-flex min-h-9 w-full items-center justify-center rounded-lg border border-black/10 bg-[var(--mist)] px-3 py-1.5 text-xs font-bold text-[var(--tinta)]! shadow-sm hover:bg-[#E7ECF5] focus-visible:outline-2 focus-visible:outline-[#1F5FD1] dark:border-white/15 dark:hover:bg-[#2D3C57]"
              >
                Detail lengkap
              </Link>
            </div>
          </div>
        </div>
      </Popup>
    </Marker>
  );
}

interface ClusterBucket {
  key: string;
  lat: number;
  lng: number;
  px: number;
  py: number;
  items: LokasiView[];
}

function ClusterMarker({
  cluster,
  colors,
}: {
  cluster: ClusterBucket;
  colors: Record<number, string>;
}) {
  const map = useMap();
  const ref = useRef<L.Marker>(null);

  const { domKatId, domKatNama } = useMemo(() => {
    const counts = new Map<number, { n: number; nama: string }>();
    for (const item of cluster.items) {
      const cur = counts.get(item.kategoriId) ?? { n: 0, nama: item.kategori };
      cur.n += 1;
      counts.set(item.kategoriId, cur);
    }
    let bestId = cluster.items[0].kategoriId;
    let bestNama = cluster.items[0].kategori;
    let max = -1;
    for (const [id, info] of counts.entries()) {
      if (info.n > max) {
        max = info.n;
        bestId = id;
        bestNama = info.nama;
      }
    }
    return { domKatId: bestId, domKatNama: bestNama };
  }, [cluster.items]);

  const color = colors[domKatId] ?? "#005144";
  const textColor = teksDiAtasKategori(domKatNama);
  const icon = useMemo(
    () => makeClusterIcon(cluster.items.length, color, textColor),
    [cluster.items.length, color, textColor]
  );

  const expand = useCallback(() => {
    const bounds = L.latLngBounds(cluster.items.map((i) => [i.lat, i.lng] as [number, number]));
    const span =
      Math.abs(bounds.getNorth() - bounds.getSouth()) +
      Math.abs(bounds.getEast() - bounds.getWest());
    if (span < 0.0004) {
      map.flyTo([cluster.lat, cluster.lng], Math.min(18, map.getZoom() + 3), { duration: 0.5 });
    } else {
      map.flyToBounds(bounds, { padding: [56, 56], maxZoom: 17, duration: 0.55 });
    }
  }, [cluster, map]);

  useEffect(() => {
    const el = ref.current?.getElement();
    if (!el) return;
    const label = `Klaster ${cluster.items.length} fasilitas layanan, klik untuk memperbesar`;
    el.setAttribute("aria-label", label);
    el.setAttribute("title", label);
  }, [cluster.items.length, icon]);

  return (
    <Marker
      ref={ref}
      position={[cluster.lat, cluster.lng]}
      icon={icon}
      eventHandlers={{
        click: expand,
        keydown: (e) => {
          if (e.originalEvent.key === "Enter" || e.originalEvent.key === " ") {
            e.originalEvent.preventDefault();
            expand();
          }
        },
      }}
    />
  );
}

function ClusteredMarkers({
  facilities,
  selectedId,
  onSelect,
  colors,
  user,
}: {
  facilities: LokasiView[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  colors: Record<number, string>;
  user: Props["user"] | null;
}) {
  const map = useMap();
  const [view, setView] = useState(() => ({
    zoom: Math.round(map.getZoom()),
    bounds: map.getBounds().pad(0.35),
  }));

  const refreshView = useCallback(() => {
    setView({
      zoom: Math.round(map.getZoom()),
      bounds: map.getBounds().pad(0.35),
    });
  }, [map]);

  useMapEvents({
    zoomend: refreshView,
    moveend: refreshView,
    resize: refreshView,
  });

  const { singles, clusters } = useMemo(() => {
    const z = view.zoom;
    const b = view.bounds;
    const selectedItem = selectedId !== null ? facilities.find((f) => f.id === selectedId) ?? null : null;
    const inViewport = facilities.filter((f) => f.id !== selectedId && b.contains([f.lat, f.lng]));

    // Di level jalan (zoom >= 16), tampilkan semua pin individu di viewport tanpa klaster
    if (z >= 16 || inViewport.length <= 20) {
      return {
        singles: selectedItem ? [selectedItem, ...inViewport] : inViewport,
        clusters: [] as ClusterBucket[],
      };
    }

    const cellSize = z <= 11 ? 68 : z <= 13 ? 56 : 46;
    const grid = new Map<string, ClusterBucket>();

    for (const f of inViewport) {
      const pt = L.CRS.EPSG3857.latLngToPoint(L.latLng(f.lat, f.lng), z);
      const gx = Math.floor(pt.x / cellSize);
      const gy = Math.floor(pt.y / cellSize);
      const gk = `${gx}:${gy}`;
      const cur = grid.get(gk);
      if (!cur) {
        grid.set(gk, { key: gk, lat: f.lat, lng: f.lng, px: pt.x, py: pt.y, items: [f] });
      } else {
        const n = cur.items.length;
        cur.lat = (cur.lat * n + f.lat) / (n + 1);
        cur.lng = (cur.lng * n + f.lng) / (n + 1);
        cur.px = (cur.px * n + pt.x) / (n + 1);
        cur.py = (cur.py * n + pt.y) / (n + 1);
        cur.items.push(f);
      }
    }

    // Gabungkan sel bertetangga yang pusat pikselnya terlalu berdekatan di batas grid
    const rawBuckets = [...grid.values()];
    const merged: ClusterBucket[] = [];
    const minDist = cellSize * 0.72;

    for (const bkt of rawBuckets) {
      const target = merged.find((m) => Math.hypot(m.px - bkt.px, m.py - bkt.py) < minDist);
      if (target) {
        const n1 = target.items.length;
        const n2 = bkt.items.length;
        const tot = n1 + n2;
        target.lat = (target.lat * n1 + bkt.lat * n2) / tot;
        target.lng = (target.lng * n1 + bkt.lng * n2) / tot;
        target.px = (target.px * n1 + bkt.px * n2) / tot;
        target.py = (target.py * n1 + bkt.py * n2) / tot;
        target.items.push(...bkt.items);
      } else {
        merged.push(bkt);
      }
    }

    const outSingles: LokasiView[] = selectedItem ? [selectedItem] : [];
    const outClusters: ClusterBucket[] = [];

    for (const m of merged) {
      if (m.items.length === 1) {
        outSingles.push(m.items[0]);
      } else {
        outClusters.push({
          ...m,
          key: `cl-${z}-${m.items[0].id}-${m.items.length}`,
        });
      }
    }

    return { singles: outSingles, clusters: outClusters };
  }, [facilities, selectedId, view]);

  return (
    <>
      {clusters.map((cl) => (
        <ClusterMarker key={cl.key} cluster={cl} colors={colors} />
      ))}
      {singles.map((f) => (
        <FacilityMarker
          key={f.id}
          f={f}
          selected={selectedId === f.id}
          onSelect={onSelect}
          color={colors[f.kategoriId] ?? "#005144"}
          user={user}
        />
      ))}
    </>
  );
}

function UserMarker({ user }: { user: Props["user"] }) {
  const ref = useRef<L.Marker>(null);
  useEffect(() => {
    const el = ref.current?.getElement();
    if (!el) return;
    // Titik acuan bersifat informatif, bukan kontrol.
    el.removeAttribute("tabindex");
    el.removeAttribute("role");
    el.setAttribute("aria-hidden", "true");
    el.setAttribute("title", user.label);
  }, [user.label]);
  return <Marker ref={ref} position={[user.lat, user.lng]} icon={userIcon} interactive={false} />;
}

function BatasBogorLayer({ data, gelap }: { data: FeatureCollection | null; gelap: boolean }) {
  if (!data) return null;
  const warnaKab = gelap ? "#5EEAD4" : "#005144";
  const warnaKota = gelap ? "#6E9BFF" : "#1F5FD1";

  const style = (feature?: Feature): L.PathOptions => {
    const isKota = feature?.properties?.wilayah === "Kota Bogor";
    return isKota
      ? { color: warnaKota, weight: 2.5, opacity: 0.95, fillColor: warnaKota, fillOpacity: gelap ? 0.08 : 0.06 }
      : { color: warnaKab, weight: 2.2, opacity: 0.85, dashArray: "7 5", fillColor: warnaKab, fillOpacity: gelap ? 0.05 : 0.04 };
  };

  return <GeoJSON key={gelap ? "batas-dark" : "batas-light"} data={data} style={style} interactive={false} />;
}

export default function MapView({ facilities, selectedId, onSelect, user, locationActive = false, radiusKm, showUserIndicator = false, focus, onFullscreen, colors }: Props) {
  const [map, setMap] = useState<L.Map | null>(null);
  const [base, setBase] = useState<BaseKey>("standar");
  const [showRadius, setShowRadius] = useState(true);
  const [showBatas, setShowBatas] = useState(true);
  const [batasBogor, setBatasBogor] = useState<FeatureCollection | null>(null);
  const [menu, setMenu] = useState(false);
  const [gelap, setGelap] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    fetch("/batas-bogor.geojson", { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: FeatureCollection | null) => {
        if (json?.type === "FeatureCollection") setBatasBogor(json);
      })
      .catch(() => {});
    return () => ac.abort();
  }, []);
  useEffect(() => {
    const sync = () => setGelap(document.documentElement.classList.contains("dark"));
    sync();
    const pengamat = new MutationObserver(sync);
    pengamat.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => pengamat.disconnect();
  }, []);
  const peta = gelap ? TEMA_GELAP : BASES[base];
  const hasIndicator = Boolean(showUserIndicator && radiusKm !== null);
  const btn = "grid h-10 w-10 place-items-center rounded-xl bg-[var(--panel)] text-[var(--tinta)] shadow-card transition hover:bg-[var(--mist)]";

  return (
    <div className="relative h-full w-full">
      <MapContainer ref={setMap} center={[user.lat, user.lng]} zoom={14} zoomControl={false} className="h-full w-full">
        <TileLayer key={`${base}-${gelap}`} url={peta.url} attribution={peta.attr} />
        {showBatas && <BatasBogorLayer data={batasBogor} gelap={gelap} />}
        {hasIndicator && showRadius && radiusKm !== null && (
          <Circle center={[user.lat, user.lng]} radius={radiusKm * 1000} pathOptions={{ color: "#005144", weight: 1.5, fillColor: "#005144", fillOpacity: 0.07 }} />
        )}
        {hasIndicator && <UserMarker user={user} />}
        <ClusteredMarkers
          facilities={facilities}
          selectedId={selectedId}
          onSelect={onSelect}
          colors={colors}
          user={locationActive ? user : null}
        />
        <Fit facilities={facilities} /><Focus focus={focus} />
      </MapContainer>
      {showBatas && batasBogor && (
        <div
          aria-label="Legenda batas wilayah Bogor"
          className="pointer-events-none absolute left-3 top-3 z-[1000] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[var(--panel)]/95 px-3 py-2 text-[11px] font-bold text-[var(--tinta)] shadow-card"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-[#005144] dark:border-[#5EEAD4]" aria-hidden="true" />
            Kab. Bogor
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-[#1F5FD1] dark:border-[#6E9BFF]" aria-hidden="true" />
            Kota Bogor
          </span>
        </div>
      )}
      {map && (
        <>
          <div className="absolute right-3 top-3 z-[1000]">
            <button type="button" aria-label="Layar penuh" className={btn} onClick={onFullscreen}>
              <Maximize2 size={18} />
            </button>
          </div>
          <div className="absolute bottom-20 right-3 z-[1000] flex flex-col items-end gap-2 lg:bottom-3">
            {menu && <div className="w-56 rounded-2xl bg-[var(--panel)] p-3 text-xs text-[var(--tinta)] shadow-soft">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--abu)]">Peta Dasar</p>
              {(Object.keys(BASES) as BaseKey[]).map((k) => <button type="button" key={k} onClick={() => setBase(k)} className="flex w-full items-center justify-between rounded-lg px-2 py-2 font-bold hover:bg-[var(--mist)]">{BASES[k].name}{base === k && <Check size={14} className="text-brand dark:text-[#5EEAD4]" />}</button>)}
              <p className="mb-2 mt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--abu)]">Lapisan</p>
              <label className="flex items-center justify-between rounded-lg px-2 py-2 font-bold">Batas wilayah Bogor<input type="checkbox" checked={showBatas} onChange={() => setShowBatas((v) => !v)} /></label>
              {hasIndicator && radiusKm !== null && (
                <label className="flex items-center justify-between rounded-lg px-2 py-2 font-bold">Radius {radiusKm} km<input type="checkbox" checked={showRadius} onChange={() => setShowRadius((v) => !v)} /></label>
              )}
            </div>}
            <button type="button" aria-label="Pusatkan titik acuan" className={btn} onClick={() => map.flyTo([user.lat, user.lng], 15, { duration: 0.8 })}><LocateFixed size={18} /></button>
            <button type="button" aria-label="Atur lapisan peta" aria-expanded={menu} className={btn} onClick={() => setMenu((v) => !v)}><Layers size={18} /></button>
            <div className="flex flex-col overflow-hidden rounded-xl bg-[var(--panel)] text-[var(--tinta)] shadow-card"><button type="button" aria-label="Perbesar" className="grid h-10 w-10 place-items-center hover:bg-[var(--mist)]" onClick={() => map.zoomIn()}><Plus size={18} /></button><button type="button" aria-label="Perkecil" className="grid h-10 w-10 place-items-center border-t border-black/5 hover:bg-[var(--mist)] dark:border-white/10" onClick={() => map.zoomOut()}><Minus size={18} /></button></div>
          </div>
        </>
      )}
    </div>
  );
}
