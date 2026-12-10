'use client';

/**
 * Mini-mapa de ATMs da tela de Cartões — Fase 3 do porto.
 *
 * Port do `atmMini*` da prévia (dashboard-financeiro-segunda-view):
 * mapa escuro não-interativo (Leaflet, tiles escuros do ArcGIS),
 * ponto verde da sua posição + pinos pretos com ícone branco de ATM
 * (até 14, os mais próximos), faixa inferior com gradiente + blur.
 * A busca vai aos 3 espelhos públicos do Overpass em paralelo e vale a
 * primeira resposta válida; se não houver caixa num raio de 5 km, tenta
 * 10 km antes de dizer que não há nenhum.
 *
 * Estados honestos (nunca um mapa fingido): carregando localização,
 * localização negada/indisponível (com "Tentar de novo"), erro de rede
 * ou do Leaflet, nenhum caixa por perto, e pronto. Geolocalização só
 * aqui, por iniciativa do usuário ao abrir a tela de Cartões — o
 * Permissions-Policy do app libera `geolocation=(self)` (ver
 * next.config.mjs). Sem localização não há mapa: os dados do Overpass
 * são comunitários e podem faltar caixas.
 *
 * Carregado sob demanda via `next/dynamic` com `ssr: false` (o Leaflet
 * não roda no servidor) — o chunk só baixa quando a tela de Cartões
 * abre. O mapa é destruído ao desmontar.
 */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type AtmState = 'loading' | 'ready' | 'empty' | 'denied' | 'error';

interface AtmPoint {
  lat: number;
  lon: number;
  dist: number;
}

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

/** Tiles escuros do ArcGIS (o CSP do app já permite `server.arcgisonline.com`). */
const TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';

function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function atmIcon(): L.DivIcon {
  return L.divIcon({
    className: 'atm-cc-wrap',
    iconSize: [36, 40],
    iconAnchor: [18, 36],
    html:
      '<span class="atm-cc"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.2"/><rect x="8.2" y="6.6" width="4.6" height="3.8" rx="1"/><path d="M16.6 6.8v.2M16.6 9.6v.2"/><path d="M8.2 15.2h7.6"/><path d="M8.2 17.8h4.4"/></svg></span>',
  });
}

export default function AtmMap() {
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const drawnRef = useRef<number>(-1);
  const iconRef = useRef<L.DivIcon | null>(null);
  const [state, setState] = useState<AtmState>('loading');
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [items, setItems] = useState<AtmPoint[] | null>(null);
  const [hasMap, setHasMap] = useState(false);
  // Guardas do ciclo de vida (o componente desmonta ao fechar a tela).
  const aliveRef = useRef(true);
  const busyRef = useRef(false);

  /* ── Desenho do mapa (só com o contêiner visível e medido) ── */
  useEffect(() => {
    if (!pos || !mapEl.current) return;
    const el = mapEl.current;
    if (!el.clientWidth || !el.clientHeight) return;
    if (!mapRef.current) {
      try {
        const map = L.map(el, {
          zoomControl: false,
          dragging: false,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          boxZoom: false,
          keyboard: false,
          tap: false,
        });
        L.tileLayer(TILE_URL, {
          maxZoom: 16,
          attribution: '© OpenStreetMap · © Esri',
        }).addTo(map);
        if (map.attributionControl) map.attributionControl.setPosition('topright');
        mapRef.current = map;
        layerRef.current = L.layerGroup().addTo(map);
        map.setView([pos.lat, pos.lon], 14);
        setHasMap(true);
        // O overlay abre com zoom (scale 0.07 → 1 em ~0,58s): o Leaflet
        // mede o contêiner no momento da criação, então revalida quando
        // a animação termina.
        window.setTimeout(() => {
          if (aliveRef.current) map.invalidateSize();
        }, 700);
      } catch {
        setState((s) => (s === 'ready' || s === 'empty' ? 'error' : s));
        return;
      }
    } else {
      mapRef.current.invalidateSize();
    }
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!layer) return;
    const n = items ? items.length : -1;
    if (drawnRef.current === n) return;
    drawnRef.current = n;
    layer.clearLayers();
    L.circleMarker([pos.lat, pos.lon], {
      radius: 7,
      color: '#fff',
      weight: 2,
      fillColor: '#2ee6a8',
      fillOpacity: 1,
      interactive: false,
    }).addTo(layer);
    if (items && items.length) {
      if (!iconRef.current) iconRef.current = atmIcon();
      const bounds: [number, number][] = [[pos.lat, pos.lon]];
      items.slice(0, 14).forEach((it) => {
        bounds.push([it.lat, it.lon]);
        L.marker([it.lat, it.lon], { icon: iconRef.current as L.DivIcon, interactive: false }).addTo(
          layer,
        );
      });
      map.fitBounds(bounds, { padding: [26, 26], maxZoom: 15 });
    } else {
      map.setView([pos.lat, pos.lon], 14);
    }
  }, [pos, items]);

  /* ── Busca no Overpass (3 espelhos em paralelo, vale a 1ª válida) ── */
  useEffect(() => {
    if (!pos) return;
    let cancelled = false;
    const controllers: AbortController[] = [];

    const fetchRadius = (radius: number, expanded: boolean) => {
      const q =
        `[out:json][timeout:25];(node["amenity"="atm"](around:${radius},${pos.lat},${pos.lon});` +
        `way["amenity"="atm"](around:${radius},${pos.lat},${pos.lon}););out center 120;`;
      let pending = OVERPASS.length;
      let done = false;
      OVERPASS.forEach((ep) => {
        const ctrl = new AbortController();
        controllers.push(ctrl);
        const timer = window.setTimeout(() => ctrl.abort(), 35000);
        fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: `data=${encodeURIComponent(q)}`,
          signal: ctrl.signal,
        })
          .then((r) => {
            if (!r.ok) throw new Error(`overpass ${r.status}`);
            return r.json() as Promise<{ error?: string; elements?: unknown[] }>;
          })
          .then((data) => {
            window.clearTimeout(timer);
            if (done || cancelled) return;
            if (!data || data.error || !Array.isArray(data.elements)) {
              throw new Error('overpass inválido');
            }
            done = true;
            const seen = new Set<string>();
            const found: AtmPoint[] = [];
            for (const el of data.elements as {
              lat?: number;
              lon?: number;
              center?: { lat: number; lon: number };
            }[]) {
              const la = el.lat ?? el.center?.lat;
              const lo = el.lon ?? el.center?.lon;
              if (la == null || lo == null) continue;
              const key = `${la.toFixed(5)},${lo.toFixed(5)}`;
              if (seen.has(key)) continue;
              seen.add(key);
              found.push({ lat: la, lon: lo, dist: distM(pos.lat, pos.lon, la, lo) });
            }
            found.sort((a, b) => a.dist - b.dist);
            if (found.length === 0 && !expanded) {
              fetchRadius(10000, true);
              return;
            }
            busyRef.current = false;
            setItems(found);
            setState(found.length ? 'ready' : 'empty');
          })
          .catch(() => {
            window.clearTimeout(timer);
            if (done || cancelled) return;
            pending -= 1;
            if (pending <= 0) {
              busyRef.current = false;
              setState('error');
            }
          });
      });
    };

    fetchRadius(5000, false);
    return () => {
      cancelled = true;
      controllers.forEach((c) => c.abort());
    };
  }, [pos]);

  /* ── Localização (uma vez, ao montar; vigia de 15s) ── */
  useEffect(() => {
    aliveRef.current = true;
    if (!('geolocation' in navigator)) {
      setState('denied');
      return;
    }
    busyRef.current = true;
    let settled = false;
    const watchdog = window.setTimeout(() => {
      if (settled || !aliveRef.current) return;
      settled = true;
      busyRef.current = false;
      setState('denied');
    }, 15000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (settled || !aliveRef.current) return;
        settled = true;
        window.clearTimeout(watchdog);
        setPos({ lat: p.coords.latitude, lon: p.coords.longitude });
      },
      () => {
        if (settled || !aliveRef.current) return;
        settled = true;
        window.clearTimeout(watchdog);
        busyRef.current = false;
        setState('denied');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
    return () => {
      aliveRef.current = false;
      window.clearTimeout(watchdog);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
        drawnRef.current = -1;
      }
    };
  }, []);

  const retry = () => {
    // Remonta o fluxo: limpa o estado e pede a localização de novo.
    if (busyRef.current) return;
    drawnRef.current = -1;
    setItems(null);
    setPos(null);
    setState('loading');
    if (!('geolocation' in navigator)) {
      setState('denied');
      return;
    }
    busyRef.current = true;
    let settled = false;
    const watchdog = window.setTimeout(() => {
      if (settled || !aliveRef.current) return;
      settled = true;
      busyRef.current = false;
      setState('denied');
    }, 15000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (settled || !aliveRef.current) return;
        settled = true;
        window.clearTimeout(watchdog);
        setPos({ lat: p.coords.latitude, lon: p.coords.longitude });
      },
      () => {
        if (settled || !aliveRef.current) return;
        settled = true;
        window.clearTimeout(watchdog);
        busyRef.current = false;
        setState('denied');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  return (
    <div
      className={`mini-atm${hasMap ? ' has-map' : ''}`}
      role="img"
      aria-label="Mini mapa com os caixas eletrônicos próximos"
    >
      <div className="atm-mini-map" ref={mapEl} />
      <div className="atm-mini-strip" aria-hidden="true">
        <span className="t">Encontrar caixas eletrônicos próximos</span>
        <span className="arr">›</span>
      </div>
      <div className="atm-mini-msg">
        {state === 'loading' && (
          <>
            <span className="atm-spin" aria-hidden="true" />
            Buscando os caixas perto de você…
          </>
        )}
        {state === 'denied' && (
          <>
            Permita a localização para ver os caixas próximos no mapa.
            <button type="button" onClick={retry}>
              Tentar de novo
            </button>
          </>
        )}
        {state === 'error' && (
          <>
            Não foi possível carregar os caixas agora.
            <button type="button" onClick={retry}>
              Tentar de novo
            </button>
          </>
        )}
        {state === 'empty' && <>Nenhum caixa eletrônico cadastrado perto de você.</>}
      </div>
    </div>
  );
}
