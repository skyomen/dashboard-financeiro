'use client';

/**
 * Mini-mapa de caixas eletrônicos da tela de Cartões.
 *
 * Especificação (2026-12-09): mini-mapa embutido na página, mapa
 * escuro, pinos pretos com ícone branco de caixa, faixa inferior com
 * gradiente + blur, sem página separada/lista/filtros, localização
 * real + dados abertos (OpenStreetMap via Overpass), limites honestos
 * sobre os dados comunitários.
 *
 * Diagnóstico de 2026-12-11 (rodada 3, entrega 3, tarefa 15) — por que
 * "não carregava nada": os tiles escuros do ArcGIS e a geolocalização
 * funcionavam (provado no Chromium: 6/6 tiles, CSP/Permissions-Policy
 * corretos); o que quebrava era a busca de caixas. Eram 3 POSTs em
 * paralelo aos 3 espelhos do Overpass, raio de 5 km com node+way —
 * consulta pesada que tomava 429 dos espelhos e timeout/banimento do
 * principal; com todos falhando, o estado de erro cobria o mapa com
 * um véu e nenhum pino aparecia. Para piorar, um bug de guarda
 * (`drawnRef` inicial igual ao "sem itens") impedia até o ponto verde
 * da própria posição de ser desenhado.
 *
 * Correção (gratuita, dentro do uso justo dos serviços):
 * - espelhos consultados em sequência (não em paralelo), com timeout
 *   curto por tentativa; raio de 2 km primeiro e 5 km só se vier vazio;
 * - resultado em cache local por 24 h (chave = posição arredondada),
 *   para reabrir Cartões não repetir a consulta;
 * - ponto da posição desenhado assim que a localização chega;
 * - com mapa na tela, erro/vazio viram uma pílula no topo — o mapa
 *   nunca fica escondido atrás de um véu nem quebrado em silêncio;
 * - atribuição visível: © OpenStreetMap · © Esri (tiles).
 *
 * Estados honestos: carregando, pronto, nenhum caixa cadastrado por
 * perto (dados comunitários podem faltar caixas), localização
 * negada/indisponível e erro de rede — os dois últimos com
 * "Tentar de novo". Geolocalização só aqui, ao abrir Cartões; o
 * Permissions-Policy libera `geolocation=(self)` (next.config.mjs).
 *
 * Carregado sob demanda via `next/dynamic` com `ssr: false`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type AtmState = 'loading' | 'ready' | 'empty' | 'denied' | 'error';

interface AtmPoint {
  lat: number;
  lon: number;
  dist: number;
}

/** Espelhos públicos do Overpass, tentados em sequência. */
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

/** Tiles escuros do ArcGIS (o CSP do app permite `server.arcgisonline.com`). */
const TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';

const CACHE_TTL_MS = 24 * 3600 * 1000;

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

function cacheKey(lat: number, lon: number): string {
  return `settle-atm:v1:${lat.toFixed(3)},${lon.toFixed(3)}`;
}

function readCache(lat: number, lon: number): AtmPoint[] | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(lat, lon));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; items: AtmPoint[] };
    if (!Array.isArray(parsed.items) || Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCache(lat: number, lon: number, items: AtmPoint[]): void {
  try {
    window.localStorage.setItem(cacheKey(lat, lon), JSON.stringify({ ts: Date.now(), items }));
  } catch {
    /* cache é otimização; sem ele a busca simplesmente repete */
  }
}

export default function AtmMap() {
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const drawnKeyRef = useRef<string>('');
  const iconRef = useRef<L.DivIcon | null>(null);
  const aliveRef = useRef(true);
  const [state, setState] = useState<AtmState>('loading');
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [items, setItems] = useState<AtmPoint[] | null>(null);
  const [hasMap, setHasMap] = useState(false);
  const [attempt, setAttempt] = useState(0);

  /* ── Localização ── */
  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setState('denied');
      return;
    }
    setState('loading');
    let settled = false;
    const watchdog = window.setTimeout(() => {
      if (settled || !aliveRef.current) return;
      settled = true;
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
        setState('denied');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    locate();
    return () => {
      aliveRef.current = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
        drawnKeyRef.current = '';
      }
    };
  }, [locate]);

  /* ── Busca de caixas: cache → espelhos em sequência, 2 km → 5 km ── */
  useEffect(() => {
    if (!pos) return;
    let cancelled = false;
    const controllers: AbortController[] = [];

    if (attempt === 0) {
      const cached = readCache(pos.lat, pos.lon);
      if (cached) {
        setItems(cached);
        setState(cached.length ? 'ready' : 'empty');
        return;
      }
    }
    setState('loading');

    const query = async (radius: number): Promise<AtmPoint[]> => {
      const q =
        `[out:json][timeout:12];(node["amenity"="atm"](around:${radius},${pos.lat},${pos.lon});` +
        `way["amenity"="atm"](around:${radius},${pos.lat},${pos.lon}););out center 60;`;
      let lastError: unknown = null;
      for (const ep of OVERPASS) {
        if (cancelled) throw new Error('cancelado');
        const ctrl = new AbortController();
        controllers.push(ctrl);
        const timer = window.setTimeout(() => ctrl.abort(), 14000);
        try {
          const r = await fetch(ep, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: `data=${encodeURIComponent(q)}`,
            signal: ctrl.signal,
          });
          if (!r.ok) throw new Error(`overpass ${r.status}`);
          const data = (await r.json()) as { error?: string; elements?: unknown[] };
          if (!data || data.error || !Array.isArray(data.elements)) {
            throw new Error('overpass inválido');
          }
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
          return found;
        } catch (err) {
          lastError = err;
        } finally {
          window.clearTimeout(timer);
        }
      }
      throw lastError ?? new Error('overpass indisponível');
    };

    void (async () => {
      try {
        let found = await query(2000);
        if (found.length === 0 && !cancelled) found = await query(5000);
        if (cancelled || !aliveRef.current) return;
        writeCache(pos.lat, pos.lon, found);
        setItems(found);
        setState(found.length ? 'ready' : 'empty');
      } catch {
        if (cancelled || !aliveRef.current) return;
        setState('error');
      }
    })();

    return () => {
      cancelled = true;
      controllers.forEach((c) => c.abort());
    };
  }, [pos, attempt]);

  /* ── Desenho do mapa ── */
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
        // O overlay abre com zoom: revalida o tamanho ao assentar.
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
    const key = `${pos.lat.toFixed(5)},${pos.lon.toFixed(5)}:${items ? items.length : 'x'}`;
    if (drawnKeyRef.current === key) return;
    drawnKeyRef.current = key;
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

  const retry = () => {
    drawnKeyRef.current = '';
    setItems(null);
    if (pos) {
      // Já temos posição: repete só a busca, sem cache.
      setAttempt((a) => a + 1);
    } else {
      locate();
    }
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
        {state === 'empty' && (
          <>Nenhum caixa eletrônico cadastrado perto de você nos dados abertos do mapa.</>
        )}
      </div>
    </div>
  );
}
