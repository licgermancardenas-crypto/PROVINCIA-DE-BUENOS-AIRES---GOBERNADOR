"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Nivel } from "@/lib/atlas";

export type Fondo = "calles" | "claro" | "satelite";
export type Hover = { nivel: Nivel | "e"; k: string; x: number; y: number; props?: Record<string, unknown> } | null;

const ESTILOS: Record<Exclude<Fondo, "satelite">, string> = {
  calles: "https://tiles.openfreemap.org/styles/liberty",
  claro: "https://tiles.openfreemap.org/styles/positron",
};
const CAPA: Record<Nivel, string> = { s: "secciones", m: "partidos", c: "circuitos", r: "radios" };
const FILL: Record<Nivel, string> = { s: "f-secc", m: "f-mun", c: "f-circ", r: "f-radio" };
const PBA: [number, number, number, number] = [-63.39, -41.04, -56.66, -33.26];

let protocolo = false;

type Props = {
  fondo: Fondo;
  nivel: Nivel;
  colores: Record<string, string>; // clave del territorio -> color, para el nivel activo
  seleccion: { nivel: Nivel; k: string } | null;
  escuelas: boolean;
  tresD: boolean;     // inclina el mapa y levanta los edificios (desde zoom 14)
  limites: boolean;   // límites de circuitos y radios censales siempre a la vista
  encuadre: { b: [number, number, number, number]; t: number } | null;
  onHover: (h: Hover) => void;
  onClick: (nivel: Nivel, k: string) => void;
  onZoom: (z: number) => void;
};

export default function Mapa(p: Props) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const [listo, setListo] = useState(0); // se incrementa cada vez que el estilo queda armado
  const cb = useRef(p);
  useEffect(() => { cb.current = p; });
  const hover = useRef<{ nivel: Nivel; k: string } | null>(null);

  // ------------------------------------------------------------ creación y cambio de fondo
  useEffect(() => {
    if (!protocolo) {
      const pm = new Protocol();
      maplibregl.addProtocol("pmtiles", pm.tile);
      maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
      protocolo = true;
    }
    let cancelado = false;
    const url = ESTILOS[p.fondo === "satelite" ? "calles" : p.fondo];
    fetch(url).then((r) => r.json()).then((estilo: maplibregl.StyleSpecification) => {
      if (cancelado || !div.current) return;
      const armado = armarEstilo(estilo, p.fondo);
      if (!mapa.current) {
        const m = new maplibregl.Map({
          container: div.current,
          style: armado,
          bounds: PBA,
          fitBoundsOptions: { padding: { top: 40, bottom: 40, left: 380, right: 40 } },
          maxBounds: [[-70, -45], [-50, -29]],
          minZoom: 4.5,
          maxZoom: 19,
          attributionControl: false,
          hash: true,
        });
        m.addControl(new maplibregl.AttributionControl({ compact: true,
          customAttribution: "Datos: DINE · Junta Electoral PBA · INDEC · DGCyE · ATLAS Analytics" }), "bottom-right");
        m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
        m.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 140 }), "bottom-left");
        m.addControl(new maplibregl.FullscreenControl(), "bottom-right");
        m.addControl(new maplibregl.GeolocateControl({}), "bottom-right");
        eventos(m, cb, hover);
        m.on("style.load", () => setListo((n) => n + 1));
        cb.current.onZoom(m.getZoom()); // zoom inicial (p. ej. desde el enlace)
        m.once("idle", () => cb.current.onZoom(m.getZoom()));
        mapa.current = m;
      } else {
        mapa.current.setStyle(armado);
      }
    });
    return () => { cancelado = true; };
  }, [p.fondo]);

  useEffect(() => () => { mapa.current?.remove(); mapa.current = null; }, []);

  // ------------------------------------------------------------ nivel visible
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo) return;
    (Object.keys(FILL) as Nivel[]).forEach((n) => {
      const vis = n === p.nivel ? "visible" : "none";
      m.setLayoutProperty(FILL[n], "visibility", vis);
      m.setLayoutProperty(`h-${FILL[n]}`, "visibility", vis);
    });
    m.setLayoutProperty("l-circ", "visibility", p.limites || p.nivel === "c" || p.nivel === "r" ? "visible" : "none");
    m.setLayoutProperty("l-radio", "visibility", p.limites || p.nivel === "r" ? "visible" : "none");
  }, [p.nivel, p.limites, listo]);

  // ------------------------------------------------------------ 3D: inclinación y edificios
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo) return;
    if (m.getLayer("building-3d")) m.setLayoutProperty("building-3d", "visibility", p.tresD || p.fondo !== "satelite" ? "visible" : "none");
    m.easeTo({ pitch: p.tresD ? 60 : 0, bearing: p.tresD ? m.getBearing() || -17 : 0, duration: 900 });
  }, [p.tresD, listo, p.fondo]);

  // ------------------------------------------------------------ colores (feature-state)
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo) return;
    const capa = CAPA[p.nivel];
    m.removeFeatureState({ source: "atlas", sourceLayer: capa });
    for (const [k, c] of Object.entries(p.colores)) m.setFeatureState({ source: "atlas", sourceLayer: capa, id: k }, { c });
    if (p.seleccion && p.seleccion.nivel === p.nivel)
      m.setFeatureState({ source: "atlas", sourceLayer: capa, id: p.seleccion.k }, { sel: true });
  }, [p.colores, p.nivel, listo, p.seleccion]);

  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo) return;
    m.setLayoutProperty("esc", "visibility", p.escuelas ? "visible" : "none");
  }, [p.escuelas, listo]);

  useEffect(() => {
    const m = mapa.current;
    if (!m || !p.encuadre) return;
    m.fitBounds(p.encuadre.b, { padding: { top: 80, bottom: 80, left: 400, right: 420 }, maxZoom: 15, duration: 1400 });
  }, [p.encuadre]);

  return (
    <div className="absolute inset-0">
      <div ref={div} className="h-full w-full" />
    </div>
  );
}

function eventos(m: maplibregl.Map, cb: { current: Props }, hover: { current: { nivel: Nivel; k: string } | null }) {
  m.on("moveend", () => cb.current.onZoom(m.getZoom()));
  m.on("mousemove", (e) => {
    const capas = [...(Object.values(FILL)), "esc"].filter((id) => m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none");
    const f = m.queryRenderedFeatures(e.point, { layers: capas });
    const esc = f.find((x) => x.layer.id === "esc");
    const t = f.find((x) => x.layer.id !== "esc");
    marcarHover(m, hover, t ? { nivel: nivelDe(t.layer.id), k: String(t.properties.k) } : null);
    m.getCanvas().style.cursor = f.length ? "pointer" : "";
    if (esc) cb.current.onHover({ nivel: "e", k: String(esc.properties.k), x: e.point.x, y: e.point.y, props: esc.properties });
    else if (t) cb.current.onHover({ nivel: nivelDe(t.layer.id), k: String(t.properties.k), x: e.point.x, y: e.point.y });
    else cb.current.onHover(null);
  });
  m.on("mouseout", () => { marcarHover(m, hover, null); cb.current.onHover(null); });
  m.on("click", (e) => {
    const capas = Object.values(FILL).filter((id) => m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none");
    const t = m.queryRenderedFeatures(e.point, { layers: capas })[0];
    if (t) cb.current.onClick(nivelDe(t.layer.id), String(t.properties.k));
  });
}

function marcarHover(m: maplibregl.Map, hover: { current: { nivel: Nivel; k: string } | null }, h: { nivel: Nivel; k: string } | null) {
  const prev = hover.current;
  if (prev && (!h || prev.k !== h.k || prev.nivel !== h.nivel))
    m.setFeatureState({ source: "atlas", sourceLayer: CAPA[prev.nivel], id: prev.k }, { h: false });
  if (h) m.setFeatureState({ source: "atlas", sourceLayer: CAPA[h.nivel], id: h.k }, { h: true });
  hover.current = h;
}

const nivelDe = (id: string): Nivel => (id.includes("secc") ? "s" : id.includes("mun") ? "m" : id.includes("radio") ? "r" : "c");

// ------------------------------------------------------------------ estilo
function armarEstilo(base: maplibregl.StyleSpecification, fondo: Fondo): maplibregl.StyleSpecification {
  const e: maplibregl.StyleSpecification = JSON.parse(JSON.stringify(base));
  const sat = fondo === "satelite";
  e.sources.atlas = {
    type: "vector",
    url: `pmtiles://${location.origin}/data/atlas.pmtiles`,
    promoteId: { secciones: "k", partidos: "k", circuitos: "k", radios: "k", escuelas: "k" },
  };
  if (sat) {
    e.sources.sat = {
      type: "raster", tileSize: 256, maxzoom: 19,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      attribution: "Imágenes © Esri, Maxar, Earthstar Geographics",
    };
    // híbrido: la imagen abajo, calles y nombres arriba, sin rellenos del mapa base
    e.layers = e.layers.filter((l) => l.type !== "fill" && (l.type !== "fill-extrusion" || l.id === "building-3d") && l.type !== "background" && l.type !== "raster" && l.type !== "hillshade");
    e.layers.unshift({ id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.15, "raster-contrast": 0.05 } });
  }
  // los resultados van debajo de calles y nombres: se lee el territorio real encima del dato
  const iCalles = e.layers.findIndex((l) => "source-layer" in l && (l["source-layer"] === "transportation" || l["source-layer"] === "aeroway" || l["source-layer"] === "building"));
  const iNombres = e.layers.findIndex((l) => l.type === "symbol");
  const color: maplibregl.ExpressionSpecification = ["to-color", ["coalesce", ["feature-state", "c"], "rgba(0,0,0,0)"]];
  const opac: maplibregl.DataDrivenPropertyValueSpecification<number> = sat
    ? ["interpolate", ["linear"], ["zoom"], 5, 0.8, 11, 0.6, 15, 0.42]
    : ["interpolate", ["linear"], ["zoom"], 5, 0.9, 10, 0.75, 13, 0.6, 16, 0.45];
  const rellenos: maplibregl.LayerSpecification[] = (["s", "m", "c", "r"] as Nivel[]).map((n) => ({
    id: FILL[n], type: "fill", source: "atlas", "source-layer": CAPA[n],
    layout: { visibility: n === "m" ? "visible" : "none" },
    paint: { "fill-color": color, "fill-opacity": opac, "fill-antialias": true },
  }));
  const borde = sat ? "#FFFFFF" : "#FFFFFF";
  const lineas: maplibregl.LayerSpecification[] = [
    { id: "l-circ", type: "line", source: "atlas", "source-layer": "circuitos", minzoom: 8, layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": borde, "line-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.35, 12, 0.85], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.3, 12, 1, 16, 2] } },
    { id: "l-mun", type: "line", source: "atlas", "source-layer": "partidos", layout: { "line-join": "round" },
      paint: { "line-color": sat ? "#FFFFFF" : "#1D1631", "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.35, 10, 0.7], "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 9, 1.1, 14, 2.6] } },
    { id: "l-secc", type: "line", source: "atlas", "source-layer": "secciones", layout: { "line-join": "round" },
      paint: { "line-color": sat ? "#FFFFFF" : "#1D1631", "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 10, 0.4], "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.4, 10, 2.6] } },
    { id: "l-radio", type: "line", source: "atlas", "source-layer": "radios", minzoom: 10, layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.25, 14, 0.7], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.2, 14, 0.8, 17, 1.5] } },
    ...(["s", "m", "c", "r"] as Nivel[]).map((n): maplibregl.LayerSpecification => ({
      id: `h-${FILL[n]}`, type: "line", source: "atlas", "source-layer": CAPA[n],
      layout: { visibility: n === "m" ? "visible" : "none", "line-join": "round" },
      paint: {
        "line-color": ["case", ["boolean", ["feature-state", "sel"], false], "#E0A526", "#1D1631"],
        "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 3.5, ["boolean", ["feature-state", "h"], false], 2.5, 0],
      },
    })),
    { id: "esc", type: "circle", source: "atlas", "source-layer": "escuelas", minzoom: 10, layout: { visibility: "none" },
      paint: { "circle-color": "#FFFFFF", "circle-stroke-color": "#1D1631", "circle-stroke-width": 1.2,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 1.8, 14, 4.5, 17, 7] } },
  ];
  const at = (i: number) => (i < 0 ? e.layers.length : i);
  const iN = at(iNombres);
  const iC = Math.min(at(iCalles), iN);
  e.layers = [...e.layers.slice(0, iC), ...rellenos, ...e.layers.slice(iC, iN), ...lineas, ...e.layers.slice(iN)];
  return e;
}
