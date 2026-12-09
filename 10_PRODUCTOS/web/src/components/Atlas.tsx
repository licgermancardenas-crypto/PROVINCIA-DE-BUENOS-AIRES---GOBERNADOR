"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  anterior, cargar, cargarResultados, clase, cortes, fmtD, fmtN, fmtP, leer, margenBloques, mezclar, rampa, simular, sumar, ventana,
  NIVELES, RAMPA_DIVERGENTE, RAMPA_VIOLETA, SECCIONES, type Ajuste,
  type Catalogo, type Censo, type CensoDetalle, type CensoRadio, type DetalleCenso, type Eleccion, type Fila, type Intendencias, type Lectura, type Nivel,
  type Resultados, type Territorio,
} from "@/lib/atlas";
import type { Plataforma, PerfilMun } from "@/lib/plataforma";
import Asistente from "./Asistente";
import type { Fondo, Hover } from "./Mapa";

const Mapa = dynamic(() => import("./Mapa"), { ssr: false });

type Modo = "ganador" | "espacio" | "corrimiento" | "participacion" | "censo" | "intendencias" | "pronostico" | "simulador";
const MODOS: [Modo, string][] = [["ganador", "Quién ganó"], ["espacio", "% de un espacio"], ["corrimiento", "Corrimiento"], ["participacion", "Participación"],
  ["censo", "Censo 2022"], ["intendencias", "Intendencias 2027"], ["pronostico", "Pronóstico 2027"], ["simulador", "Simulador"]];
/** P(gana el peronismo): de violeta (derecha segura) a azul (peronismo seguro). */
const TRAMOS_P = [0.1, 0.4, 0.6, 0.9];
const COLORES_P = ["#5E2C8C", "#B79AD6", "#ECE7F3", "#8DB8EE", "#1F5FBF"];
const NOMBRES_P = ["Derecha segura (menos de 10 %)", "Derecha probable (10-40 %)", "Competitivo (40-60 %)", "Peronismo probable (60-90 %)", "Peronismo seguro (más de 90 %)"];
type VistaInt = "fuerza" | "escenario";
const COLOR_FUERZA: Record<string, string> = { "Fuerza Patria": "#2F80ED", "La Libertad Avanza": "#6A1B9A", PRO: "#F2B705",
  "Somos / Provincias Unidas": "#2E9C8F", UCR: "#D84315", Vecinalismo: "#43A047", Otros: "#9A93AD" };
const COLOR_ESCENARIO: Record<string, string> = { "Reelección posible": "#2E9C8F", "Sucesión abierta": "#E0A526",
  "Zona gris (judicial)": "#C62828" };
type NivelSel = "auto" | Nivel;
type Leyenda =
  | { tipo: "cat"; items: { c: string; n: string; cuenta: number }[]; nota?: string }
  | { tipo: "seq"; items: { c: string; n: string }[]; nota?: string };

const CARGOS = ["Gobernador", "Presidente", "Intendente", "Diputados nacionales", "Senadores nacionales",
  "Diputados provinciales", "Senadores provinciales", "Concejales"];
const TIPO_CORTO: Record<string, string> = { GENERALES: "Generales", PASO: "PASO", BALLOTAGE: "Segunda vuelta",
  "SEGUNDA VUELTA": "Segunda vuelta", PROVINCIAL: "Provincial sep." };

export default function Atlas() {
  const [cat, setCat] = useState<Catalogo | null>(null);
  const [terr, setTerr] = useState<Territorio | null>(null);
  const [censo, setCenso] = useState<Censo | null>(null);
  const [censoRadio, setCensoRadio] = useState<CensoRadio | null>(null);
  const [intend, setIntend] = useState<Intendencias | null>(null);
  const [vistaInt, setVistaInt] = useState<VistaInt>("escenario");
  const [eid, setEid] = useState("2023-G");
  const [res, setRes] = useState<Resultados | null>(null);
  const [ant, setAnt] = useState<{ id: string; r: Resultados } | null>(null);
  const [modo, setModo] = useState<Modo>("ganador");
  const [espacio, setEspacio] = useState(0);
  const [indK, setIndK] = useState("nbi");
  const indicador = Math.max(0, censo?.indicadores.findIndex((x) => x.k === indK) ?? 0);
  const [detalle, setDetalle] = useState<CensoDetalle | null>(null);
  const [detalleRadio, setDetalleRadio] = useState<Record<string, DetalleCenso> | null>(null);
  const [nivelSel, setNivelSel] = useState<NivelSel>("auto");
  const [zoom, setZoom] = useState(6);
  const [fondo, setFondo] = useState<Fondo>("calles");
  const [escuelas, setEscuelas] = useState(false);
  const [tresD, setTresD] = useState(false);
  const [limites, setLimites] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const [sel, setSel] = useState<{ nivel: Nivel; k: string } | null>(null);
  const [encuadre, setEncuadre] = useState<{ b: [number, number, number, number]; t: number } | null>(null);
  const [panel, setPanel] = useState(true);
  const [plat, setPlat] = useState<Plataforma | null>(null);
  const [escMun, setEscMun] = useState("");
  const [ajuste, setAjuste] = useState<Ajuste>({ per: 0, der: 0, ter: 0 });
  const [chat, setChat] = useState(false);

  useEffect(() => {
    cargar<Catalogo>("elecciones.json").then(setCat);
    cargar<Territorio>("territorio.json").then(setTerr);
    cargar<Censo>("censo.json").then(setCenso);
    cargar<Intendencias>("intendencias.json").then(setIntend).catch(() => null);
    cargar<Plataforma>("plataforma.json").then((p) => { setPlat(p); setEscMun(p.escenarios_mun[0] ?? ""); }).catch(() => null);
  }, []);

  const eleccion = cat?.elecciones.find((e) => e.id === eid);
  const previa = cat && eleccion ? anterior(cat.elecciones, eleccion) : undefined;

  useEffect(() => { cargarResultados(eid).then(setRes); }, [eid]);
  const idPrevia = previa?.id;
  useEffect(() => {
    if (idPrevia) cargarResultados(idPrevia).then((r) => setAnt({ id: idPrevia, r }));
  }, [idPrevia]);
  const resAnt = ant && ant.id === idPrevia ? ant.r : null;

  // nivel efectivo
  const nivel: Nivel = useMemo(() => {
    const hayCirc = !!eleccion?.circuito;
    if (modo === "intendencias" || modo === "pronostico") return "m";
    if (modo === "censo") {
      const n: Nivel = nivelSel === "auto" ? (zoom >= 11 ? "r" : zoom >= 9.3 ? "c" : "m") : nivelSel;
      return n === "s" ? "m" : n;
    }
    let n: Nivel = nivelSel === "auto" ? (zoom >= 9.3 && hayCirc ? "c" : "m") : nivelSel;
    if (n === "r") n = "c";
    if (n === "c" && !hayCirc) n = "m";
    return n;
  }, [nivelSel, zoom, eleccion, modo]);

  // los 23.880 radios se bajan sólo cuando hacen falta
  const pideRadios = nivel === "r" || sel?.nivel === "r";
  useEffect(() => {
    if (pideRadios) cargar<CensoRadio>("censo_radio.json").then(setCensoRadio);
  }, [pideRadios]);
  // el perfil del censo (edad, rama, hogar) se baja al elegir un territorio; el de radios, al elegir un radio
  const pideDetalle = !!sel && sel.nivel !== "s";
  const pideDetalleRadio = sel?.nivel === "r";
  useEffect(() => {
    if (pideDetalle) cargar<CensoDetalle>("censo_detalle.json").then(setDetalle);
  }, [pideDetalle]);
  useEffect(() => {
    if (pideDetalleRadio) cargar<{ r: Record<string, DetalleCenso> }>("censo_detalle_radio.json").then((d) => setDetalleRadio(d.r));
  }, [pideDetalleRadio]);

  // ------------------------------------------------------------ colores y leyenda
  const { colores, leyenda } = useMemo((): { colores: Record<string, string>; leyenda: Leyenda | null } => {
    if (!cat) return { colores: {}, leyenda: null };
    const E = cat.espacios;
    const out: Record<string, string> = {};
    if (modo === "censo") {
      if (!censo) return { colores: {}, leyenda: null };
      const tabla = nivel === "r" ? censoRadio?.r ?? {} : nivel === "c" ? censo.c : censo.m;
      const ind = censo.indicadores[indicador];
      const vals = Object.entries(tabla).map(([k, v]) => [k, v[indicador] ?? NaN] as const);
      const c = cortes(vals.map((x) => x[1]));
      const col = (i: number) => rampa(RAMPA_VIOLETA, 0.08 + (0.92 * i) / Math.max(c.length, 1));
      for (const [k, v] of vals) if (Number.isFinite(v)) out[k] = col(clase(v, c));
      const f = (x: number) => (ind.f === "%" ? fmtP(x) : fmtN(x));
      return { colores: out, leyenda: { tipo: "seq", nota: `${ind.n} · Censo 2022 · quintiles`,
        items: [...c, Infinity].map((h, i) => ({ c: col(i), n: i === 0 ? `menos de ${f(h)}` : h === Infinity ? `${f(c[i - 1])} o más` : `${f(c[i - 1])} – ${f(h)}` })) } };
    }
    if (modo === "intendencias") {
      if (!intend) return { colores: {}, leyenda: null };
      const mapa = vistaInt === "fuerza" ? COLOR_FUERZA : COLOR_ESCENARIO;
      const cuenta = new Map<string, number>();
      for (const [k, x] of Object.entries(intend.m)) {
        const v = (vistaInt === "fuerza" ? x.fuerza_intendente : x.escenario_excel) ?? "Sin dato";
        out[k] = mapa[v] ?? "#9A93AD";
        cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
      }
      return { colores: out, leyenda: { tipo: "cat",
        nota: vistaInt === "fuerza" ? "Fuerza del intendente en ejercicio (2026)" : "Escenario 2027 según mandatos; pendiente de verificación jurídica municipio por municipio",
        items: [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => ({ c: mapa[n] ?? "#9A93AD", n, cuenta: c })) } };
    }
    if (modo === "pronostico") {
      if (!plat) return { colores: {}, leyenda: null };
      const cuenta = new Array(COLORES_P.length).fill(0);
      for (const [k, x] of Object.entries(plat.m)) {
        const v = x.motor?.[escMun];
        if (!v) continue;
        const i = clase(v[1], TRAMOS_P);
        out[k] = COLORES_P[i];
        cuenta[i]++;
      }
      return { colores: out, leyenda: { tipo: "cat", nota: `Probabilidad de que gane el peronismo · ${escMun} · motor ATLAS 2027`,
        items: COLORES_P.map((c, i) => ({ c, n: NOMBRES_P[i], cuenta: cuenta[i] })).reverse() } };
    }
    if (!res) return { colores: {}, leyenda: null };
    if (modo === "simulador") {
      const claves = E.map((e) => e.k);
      const cuenta = new Map<number, number>();
      for (const [k, f] of Object.entries((nivel === "c" ? res.c : nivel === "s" ? res.s : res.m) ?? {})) {
        const l = leer(f);
        if (!l) continue;
        const p = simular(l.pct, claves, ajuste);
        const o = p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
        out[k] = mezclar("#FFFFFF", E[o[0][1]].c, 0.38 + 0.62 * Math.min((o[0][0] - o[1][0]) / 25, 1));
        cuenta.set(o[0][1], (cuenta.get(o[0][1]) ?? 0) + 1);
      }
      return { colores: out, leyenda: { tipo: "cat", nota: "Ganador simulado · intensidad: diferencia con el segundo",
        items: [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([i, n]) => ({ c: E[i].c, n: E[i].n, cuenta: n })) } };
    }
    const tabla = (nivel === "c" ? res.c : nivel === "s" ? res.s : res.m) ?? {};
    const lect = Object.entries(tabla).map(([k, f]) => [k, leer(f)] as const).filter((x): x is [string, Lectura] => !!x[1]);
    if (modo === "ganador") {
      const cuenta = new Map<number, number>();
      for (const [k, l] of lect) {
        out[k] = mezclar("#FFFFFF", E[l.ganador].c, 0.38 + 0.62 * Math.min(l.margen / 25, 1));
        cuenta.set(l.ganador, (cuenta.get(l.ganador) ?? 0) + 1);
      }
      return { colores: out, leyenda: { tipo: "cat", nota: "Intensidad: diferencia con el segundo (0 a 25+ pts)",
        items: [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([i, n]) => ({ c: E[i].c, n: E[i].n, cuenta: n })) } };
    }
    if (modo === "participacion") {
      const vals = lect.map(([k, l]) => [k, l.participacion] as const);
      const c = cortes(vals.map((x) => x[1]));
      const col = (i: number) => rampa(RAMPA_VIOLETA, 0.08 + (0.92 * i) / Math.max(c.length, 1));
      for (const [k, v] of vals) if (Number.isFinite(v)) out[k] = col(clase(v, c));
      return { colores: out, leyenda: { tipo: "seq", nota: "Votantes sobre electores · quintiles",
        items: [...c, Infinity].map((h, i) => ({ c: col(i), n: i === 0 ? `menos de ${fmtP(h)}` : h === Infinity ? `${fmtP(c[i - 1])} o más` : `${fmtP(c[i - 1])} – ${fmtP(h)}` })) } };
    }
    if (modo === "espacio") {
      const base = E[espacio].c;
      const tramos = [0, 10, 20, 30, 40, 50, 60];
      const col = (i: number) => mezclar("#F7F5FB", base, 0.1 + (0.9 * i) / (tramos.length - 1));
      for (const [k, l] of lect) out[k] = col(clase(l.pct[espacio], tramos.slice(1)));
      return { colores: out, leyenda: { tipo: "seq", nota: `% de ${E[espacio].n} sobre votos positivos`,
        items: tramos.map((t, i) => ({ c: col(i), n: i === tramos.length - 1 ? `${t}% o más` : `${t}% – ${tramos[i + 1]}%` })) } };
    }
    // corrimiento
    const tramos = [-15, -8, -3, 3, 8, 15];
    const col = (i: number) => rampa(RAMPA_DIVERGENTE, i / tramos.length);
    let n = 0;
    const v = previa ? ventana(previa.anio) : null;
    if (nivel === "c" && v && terr && res.e?.[v] && resAnt?.e?.[v]) {
      // circuitos: se comparan por circuito estable, así no se pierden los que cambiaron de código
      const ahora = res.e[v], antes = resAnt.e[v];
      const delta = new Map<string, number>();
      for (const ce of Object.keys(ahora)) {
        const a = leer(ahora[ce]), b = leer(antes[ce]);
        if (a && b) delta.set(ce, a.pct[espacio] - b.pct[espacio]);
      }
      for (const [k, c] of Object.entries(terr.circuitos)) {
        const d = c.ce?.[v] ? delta.get(c.ce[v]) : undefined;
        if (d !== undefined) { out[k] = col(clase(d, tramos)); n++; }
      }
    } else {
      const tablaAnt = resAnt ? ((nivel === "c" ? resAnt.c : nivel === "s" ? resAnt.s : resAnt.m) ?? {}) : {};
      for (const [k, l] of lect) {
        const a = leer(tablaAnt[k]);
        if (!a) continue;
        out[k] = col(clase(l.pct[espacio] - a.pct[espacio], tramos));
        n++;
      }
    }
    return { colores: out, leyenda: { tipo: "seq",
      nota: previa ? `${E[espacio].n}: cambio en puntos vs ${previa.rotulo}${n ? "" : " (sin datos comparables a este nivel)"}` : "No hay elección anterior del mismo cargo",
      items: [-Infinity, ...tramos].map((t, i) => ({ c: col(i), n: i === 0 ? `cae más de ${-tramos[0]}` : i === tramos.length ? `sube más de ${tramos[i - 1]}` : `${fmtD(tramos[i - 1]).replace(" pts", "")} a ${fmtD(tramos[i]).replace(" pts", "")}` })) } };
  }, [cat, res, resAnt, censo, censoRadio, intend, vistaInt, terr, modo, nivel, espacio, indicador, previa, plat, escMun, ajuste]);

  // ------------------------------------------------------------ simulación provincial y bisagras
  const sim = useMemo(() => {
    if (modo !== "simulador" || !res || !cat) return null;
    const claves = cat.espacios.map((e) => e.k);
    const votos = new Array(claves.length).fill(0);
    const ganados = new Map<number, number>();
    const bisagras: { k: string; m: number; g: number }[] = [];
    for (const [k, f] of Object.entries(res.m)) {
      const l = leer(f);
      if (!l) continue;
      const p = simular(l.pct, claves, ajuste);
      p.forEach((v, i) => (votos[i] += (v / 100) * l.positivos));
      const g = p.indexOf(Math.max(...p));
      ganados.set(g, (ganados.get(g) ?? 0) + 1);
      bisagras.push({ k, m: margenBloques(p, claves), g });
    }
    const tot = votos.reduce((a, b) => a + b, 0) || 1;
    return { pct: votos.map((v) => (100 * v) / tot), ganados, bisagras: bisagras.sort((a, b) => Math.abs(a.m) - Math.abs(b.m)).slice(0, 12) };
  }, [modo, res, cat, ajuste]);

  // ------------------------------------------------------------ nombres
  const nombre = (n: Nivel | "e", k: string): string => {
    if (n === "s") return SECCIONES[k] ?? `Sección ${k}`;
    if (n === "m") return terr?.municipios[k]?.n ?? k;
    if (n === "c") {
      const c = terr?.circuitos[k];
      return c ? `Circuito ${c.c.replace(/^0+/, "")}${c.cab ? ` · ${c.cab}` : ""}` : k;
    }
    if (n === "r") return `Radio censal ${k.slice(2, 5)}-${k.slice(5, 7)}-${k.slice(7)}`;
    return k;
  };
  const tablaDe = (r: Resultados | null, n: Nivel) => (r ? (n === "c" ? r.c : n === "s" ? r.s : r.m) ?? {} : {});

  // ------------------------------------------------------------ ficha
  const provincia = useMemo(() => leer(sumar(Object.values(res?.m ?? {}))), [res]);
  const lecturaSel = sel ? leer(tablaDe(res, sel.nivel)[sel.k]) : provincia;
  // contra la elección anterior; un circuito que cambió de código se compara por circuito estable
  const ceSel = (() => {
    if (sel?.nivel !== "c" || !previa) return null;
    const v = ventana(previa.anio);
    const ce = v ? terr?.circuitos[sel.k]?.ce?.[v] : undefined;
    return v && ce && res?.e?.[v]?.[ce] && resAnt?.e?.[v]?.[ce] ? { v, ce } : null;
  })();
  const directo = sel ? leer(tablaDe(resAnt, sel.nivel)[sel.k]) : leer(sumar(Object.values(resAnt?.m ?? {})));
  const estableDistinto = !!ceSel && (!directo || ceSel.ce.split("-")[1] !== sel!.k.split("_")[1] || Object.values(terr?.circuitos ?? {}).filter((c) => c.ce?.[ceSel.v] === ceSel.ce).length > 1);
  const lecturaAnt = estableDistinto && ceSel ? leer(resAnt!.e![ceSel.v][ceSel.ce]) : directo;
  const lecturaSelComp = estableDistinto && ceSel ? leer(res!.e![ceSel.v][ceSel.ce]) : null;

  function elegir(n: Nivel, k: string) {
    setSel({ nivel: n, k });
    setPanel(true);
    const b = n === "m" ? terr?.municipios[k]?.b : n === "c" ? terr?.circuitos[k]?.b : undefined; // radios: sin encuadre
    if (b) setEncuadre({ b, t: Date.now() });
  }

  if (!cat) return <Cargando />;

  const delCargo = cat.elecciones.filter((e) => e.cargo === eleccion?.cargo);
  const anios = [...new Set(delCargo.map((e) => e.anio))].sort((a, b) => a - b);
  const tipos = delCargo.filter((e) => e.anio === eleccion?.anio);

  const cambiarCargo = (cargo: string) => {
    const xs = cat.elecciones.filter((e) => e.cargo === cargo);
    const mismo = xs.find((e) => e.anio === eleccion?.anio && e.tipo === eleccion?.tipo) ?? xs.find((e) => e.tipo === "GENERALES") ?? xs[0];
    if (mismo) setEid(mismo.id);
  };
  const cambiarAnio = (anio: number) => {
    const xs = delCargo.filter((e) => e.anio === anio);
    const e = xs.find((x) => x.tipo === eleccion?.tipo) ?? xs.find((x) => x.tipo === "GENERALES") ?? xs[0];
    if (e) setEid(e.id);
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#E9E6F0] text-[#1D1631]">
      <Mapa fondo={fondo} nivel={nivel} colores={colores} seleccion={sel} escuelas={escuelas} tresD={tresD} limites={limites} encuadre={encuadre}
        onHover={setHover} onClick={elegir} onZoom={setZoom} />

      {/* encabezado */}
      <header className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex items-start justify-between gap-4 p-4">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-[#1D1631]/95 px-4 py-2.5 text-white shadow-xl backdrop-blur">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#E0A526] text-[13px] font-black tracking-tight text-[#1D1631]">A</div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight">Atlas PBA <span className="font-normal text-white/60">· Provincia de Buenos Aires</span></div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-white/50">Inteligencia electoral 2005–2025 · camino a 2027</div>
          </div>
        </div>
        <div className="pointer-events-auto flex items-start gap-2">
          <button onClick={() => setChat((v) => !v)}
            className={`rounded-2xl px-4 py-3 text-sm font-semibold shadow-xl transition ${chat ? "bg-[#E0A526] text-[#1D1631]" : "bg-[#1D1631]/95 text-white hover:bg-[#2A2147]"}`}>
            ✦ Preguntale al Atlas
          </button>
          <Link href="/sala" className="rounded-2xl bg-white/95 px-4 py-3 text-sm font-medium text-[#1D1631] shadow-xl hover:bg-white max-md:hidden">Sala de situación</Link>
          <Buscador terr={terr} onElegir={elegir} />
        </div>
      </header>

      {/* panel de control */}
      <aside className="absolute bottom-4 left-4 top-[84px] z-10 flex w-[340px] flex-col gap-3 overflow-y-auto rounded-2xl bg-white/95 p-4 shadow-2xl backdrop-blur max-md:hidden">
        <Bloque titulo="Elección">
          <select value={eleccion?.cargo} onChange={(e) => cambiarCargo(e.target.value)}
            className="w-full rounded-lg border border-[#E4DFEE] bg-white px-3 py-2 text-sm font-medium outline-none focus:border-[#5B3F99]">
            {CARGOS.filter((c) => cat.elecciones.some((e) => e.cargo === c)).map((c) => <option key={c}>{c}</option>)}
          </select>
          <div className="mt-2 flex flex-wrap gap-1">
            {anios.map((a) => (
              <Chip key={a} activo={a === eleccion?.anio} onClick={() => cambiarAnio(a)}>{a}</Chip>
            ))}
          </div>
          {tipos.length > 1 && (
            <div className="mt-2 flex gap-1 rounded-lg bg-[#F4F1F9] p-1">
              {tipos.map((t) => (
                <button key={t.id} onClick={() => setEid(t.id)}
                  className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${t.id === eid ? "bg-white shadow text-[#1D1631]" : "text-[#6B6480] hover:text-[#1D1631]"}`}>
                  {TIPO_CORTO[t.tipo] ?? t.tipo}
                </button>
              ))}
            </div>
          )}
          {eleccion && !eleccion.circuito && (
            <p className="mt-2 text-[11px] leading-snug text-[#6B6480]">Esta elección sólo tiene resultado por municipio (fuente: Junta Electoral PBA).</p>
          )}
        </Bloque>

        <Bloque titulo="Qué mostrar">
          <div className="grid grid-cols-2 gap-1">
            {MODOS.map(([m, n]) => (
              <Chip key={m} activo={modo === m} onClick={() => setModo(m)} ancho>{n}</Chip>
            ))}
          </div>
          {modo === "intendencias" && (
            <div className="mt-2 flex gap-1 rounded-lg bg-[#F4F1F9] p-1">
              {([["escenario", "Escenario 2027"], ["fuerza", "Fuerza del intendente"]] as [VistaInt, string][]).map(([v, t]) => (
                <button key={v} onClick={() => setVistaInt(v)}
                  className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${vistaInt === v ? "bg-white shadow text-[#1D1631]" : "text-[#6B6480] hover:text-[#1D1631]"}`}>{t}</button>
              ))}
            </div>
          )}
          {(modo === "espacio" || modo === "corrimiento") && (
            <select value={espacio} onChange={(e) => setEspacio(+e.target.value)}
              className="mt-2 w-full rounded-lg border border-[#E4DFEE] bg-white px-3 py-2 text-sm outline-none focus:border-[#5B3F99]">
              {cat.espacios.map((e, i) => <option key={e.k} value={i}>{e.n}</option>)}
            </select>
          )}
          {modo === "pronostico" && plat && (
            <PanelPronostico plat={plat} esc={escMun} onEsc={setEscMun} />
          )}
          {modo === "simulador" && sim && (
            <PanelSimulador cat={cat} ajuste={ajuste} onAjuste={setAjuste} sim={sim} base={eleccion?.rotulo ?? ""}
              nombre={(k) => terr?.municipios[k]?.n ?? k} onElegir={(k) => elegir("m", k)} />
          )}
          {modo === "censo" && censo && (
            <select value={indK} onChange={(e) => setIndK(e.target.value)}
              className="mt-2 w-full rounded-lg border border-[#E4DFEE] bg-white px-3 py-2 text-sm outline-none focus:border-[#5B3F99]">
              {[...new Set(censo.indicadores.map((x) => x.g ?? ""))].map((g) => (
                <optgroup key={g} label={g}>
                  {censo.indicadores.filter((x) => (x.g ?? "") === g).map((x) => <option key={x.k} value={x.k}>{x.n}</option>)}
                </optgroup>
              ))}
            </select>
          )}
        </Bloque>

        <Bloque titulo={`Nivel · ${NIVELES[nivel]}`}>
          <div className="flex gap-1 rounded-lg bg-[#F4F1F9] p-1">
            {([["auto", "Auto"], ["s", "Sección"], ["m", "Municipio"], ["c", "Circuito"], ...(modo === "censo" ? [["r", "Radio"]] : [])] as [NivelSel, string][]).map(([n, t]) => (
              <button key={n} onClick={() => setNivelSel(n)}
                className={`flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition ${nivelSel === n ? "bg-white shadow text-[#1D1631]" : "text-[#6B6480] hover:text-[#1D1631]"}`}>{t}</button>
            ))}
          </div>
          {nivelSel === "auto" && modo !== "intendencias" && modo !== "pronostico" && <p className="mt-1.5 text-[11px] text-[#6B6480]">
            {modo === "censo" ? "Acercate: municipios → 1.146 circuitos → 23.880 radios censales (desde zoom 11)."
              : `Acercate para pasar de municipios a los ${eleccion?.circuito ? "1.146 circuitos" : "circuitos (no disponible en esta elección)"}.`}</p>}
          {(modo === "intendencias" || modo === "pronostico") && <p className="mt-1.5 text-[11px] text-[#6B6480]">Esta vista es por municipio.</p>}
        </Bloque>

        {leyenda && <LeyendaVista l={leyenda} />}

        <Bloque titulo="Mapa">
          <div className="flex gap-1 rounded-lg bg-[#F4F1F9] p-1">
            {([["calles", "Calles"], ["claro", "Claro"], ["satelite", "Satélite"]] as [Fondo, string][]).map(([f, t]) => (
              <button key={f} onClick={() => setFondo(f)}
                className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${fondo === f ? "bg-white shadow text-[#1D1631]" : "text-[#6B6480] hover:text-[#1D1631]"}`}>{t}</button>
            ))}
          </div>
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={escuelas} onChange={(e) => setEscuelas(e.target.checked)} className="accent-[#5B3F99]" />
            Escuelas (19.852 establecimientos, desde zoom 10)
          </label>
          <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={limites} onChange={(e) => setLimites(e.target.checked)} className="accent-[#5B3F99]" />
            Límites de circuitos y radios censales
          </label>
          <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={tresD} onChange={(e) => setTresD(e.target.checked)} className="accent-[#5B3F99]" />
            Vista 3D con edificios (acercate a zoom 15)
          </label>
        </Bloque>
        <p className="mt-auto text-[10.5px] leading-snug text-[#6B6480]">
          Resultados por mesa de la DINE agregados a circuito, y definitivos de la Junta Electoral PBA por municipio. Espacios armonizados 2005-2025. Censo 2022 (INDEC) por radio censal y llevado a circuito. Intendencias: ATLAS Intendencias PBA 2027{intend ? ` (base ${intend.version.slice(0, 8)})` : ""}.
        </p>
      </aside>

      {/* ficha */}
      {chat && (
        <section className="absolute bottom-4 right-4 top-[84px] z-20 flex w-[420px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl max-sm:left-4 max-sm:w-auto">
          <Asistente onCerrar={() => setChat(false)} contexto={sel?.nivel === "m" ? terr?.municipios[sel.k]?.n : undefined} />
        </section>
      )}
      {panel && !chat && (
        <section className="absolute bottom-4 right-4 top-[84px] z-10 flex w-[380px] flex-col overflow-y-auto rounded-2xl bg-white/95 shadow-2xl backdrop-blur max-lg:hidden">
          <Ficha
            titulo={sel ? nombre(sel.nivel, sel.k) : "Provincia de Buenos Aires"}
            sub={sel ? fichaSub(sel, terr) : `${fmtN(Object.keys(res?.m ?? {}).length)} municipios con resultado`}
            eleccion={eleccion} previa={previa} l={sel?.nivel === "r" ? null : lecturaSel} ant={lecturaAnt} cat={cat}
            comp={lecturaSelComp && lecturaAnt ? { ahora: lecturaSelComp, antes: lecturaAnt } : null}
            censo={censo} censoRadio={censoRadio} sel={sel} onCerrar={sel ? () => setSel(null) : undefined}
            detalle={detalle} det={!sel || sel.nivel === "s" ? null : sel.nivel === "r" ? detalleRadio?.[sel.k] ?? null : detalle?.[sel.nivel][sel.k] ?? null}
            intendencia={sel?.nivel === "m" ? intend?.m[sel.k] : undefined}
            plataforma={sel?.nivel === "m" ? plat?.m[sel.k] : undefined}
            onMunicipio={sel?.nivel === "c" && terr ? () => elegir("m", terr.circuitos[sel.k].m)
              : sel?.nivel === "r" && censoRadio?.cir[sel.k] ? () => elegir("c", censoRadio.cir[sel.k]) : undefined}
            textoSubir={sel?.nivel === "r" ? "Ver el circuito electoral →" : "Ver el municipio completo →"}
          />
          {sel && sel.nivel !== "r" && <Historia cat={cat} eleccion={eleccion} sel={sel} />}
        </section>
      )}

      {/* tooltip */}
      {hover && <Tooltip h={hover} nombre={nombre(hover.nivel, hover.k)} res={res} cat={cat} censo={censo} censoRadio={censoRadio}
        modo={modo} indicador={indicador} intend={intend} pron={modo === "pronostico" && hover.nivel === "m" ? plat?.m[hover.k]?.motor?.[escMun] : undefined} />}
    </div>
  );
}

function fichaSub(sel: { nivel: Nivel; k: string }, terr: Territorio | null) {
  if (!terr) return "";
  if (sel.nivel === "c") {
    const c = terr.circuitos[sel.k];
    const m = terr.municipios[c?.m];
    return `${m?.n ?? ""} · ${SECCIONES[String(m?.s)] ?? ""}`;
  }
  if (sel.nivel === "m") {
    const m = terr.municipios[sel.k];
    return `${SECCIONES[String(m?.s)] ?? ""}${m?.cu ? " · Conurbano" : " · Interior"}`;
  }
  if (sel.nivel === "r") {
    const m = terr.municipios["06" + sel.k.slice(2, 5)];
    return `${m?.n ?? ""} · Censo 2022`;
  }
  return "Sección electoral";
}

// ------------------------------------------------------------------ piezas
function Cargando() {
  return <div className="fixed inset-0 grid place-items-center bg-[#1D1631] text-white/70">Cargando el Atlas…</div>;
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">{titulo}</div>
      {children}
    </div>
  );
}

function Chip({ activo, onClick, children, ancho }: { activo: boolean; onClick: () => void; children: React.ReactNode; ancho?: boolean }) {
  return (
    <button onClick={onClick}
      className={`${ancho ? "w-full" : ""} rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${activo ? "border-[#5B3F99] bg-[#5B3F99] text-white shadow-sm" : "border-[#E4DFEE] bg-white text-[#1D1631] hover:border-[#5B3F99]"}`}>
      {children}
    </button>
  );
}

function LeyendaVista({ l }: { l: Leyenda }) {
  return (
    <Bloque titulo="Leyenda">
      <div className="space-y-1">
        {l.items.map((it) => (
          <div key={it.n} className="flex items-center gap-2 text-[12.5px]">
            <span className="h-3.5 w-5 shrink-0 rounded-sm ring-1 ring-black/10" style={{ background: it.c }} />
            <span className="flex-1">{it.n}</span>
            {"cuenta" in it && <span className="tabular-nums text-[#6B6480]">{fmtN((it as { cuenta: number }).cuenta)}</span>}
          </div>
        ))}
      </div>
      {l.nota && <p className="mt-1.5 text-[11px] leading-snug text-[#6B6480]">{l.nota}</p>}
    </Bloque>
  );
}

function Ficha(p: {
  titulo: string; sub: string; eleccion?: Eleccion; previa?: Eleccion; l: Lectura | null; ant: Lectura | null;
  comp: { ahora: Lectura; antes: Lectura } | null;
  cat: Catalogo; censo: Censo | null; censoRadio: CensoRadio | null; sel: { nivel: Nivel; k: string } | null;
  detalle: CensoDetalle | null; det: DetalleCenso | null;
  intendencia?: Intendencias["m"][string]; plataforma?: PerfilMun; onCerrar?: () => void; onMunicipio?: () => void; textoSubir: string;
}) {
  const E = p.cat.espacios;
  const orden = p.l ? p.l.pct.map((v, i) => [v, i]).filter((x) => x[0] > 0.05).sort((a, b) => b[0] - a[0]) : [];
  const fila = !p.censo || !p.sel || p.sel.nivel === "s" ? null
    : p.sel.nivel === "r" ? p.censoRadio?.r[p.sel.k] ?? null
    : (p.sel.nivel === "c" ? p.censo.c : p.censo.m)[p.sel.k];
  // variación: del mismo territorio, o del circuito estable que lo contiene si cambió de código
  const delta = (i: number) => (p.comp ? p.comp.ahora.pct[i] - p.comp.antes.pct[i] : p.ant && p.l ? p.l.pct[i] - p.ant.pct[i] : NaN);
  return (
    <div className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#5B3F99]">{p.eleccion?.rotulo}</div>
          <h2 className="mt-1 text-[22px] font-semibold leading-tight tracking-tight">{p.titulo}</h2>
          <div className="mt-0.5 text-[13px] text-[#6B6480]">{p.sub}</div>
          {p.onMunicipio && <button onClick={p.onMunicipio} className="mt-1 text-xs font-medium text-[#5B3F99] hover:underline">{p.textoSubir}</button>}
        </div>
        {p.onCerrar && (
          <button onClick={p.onCerrar} aria-label="Cerrar" className="rounded-full p-1.5 text-[#6B6480] hover:bg-[#F4F1F9]">✕</button>
        )}
      </div>

      {p.intendencia && <BloqueIntendencia x={p.intendencia} />}
      {p.plataforma && <BloquePlataforma x={p.plataforma} />}

      {p.sel?.nivel === "r" ? (
        <p className="mt-4 text-[12px] leading-snug text-[#6B6480]">El voto no se publica por radio censal: el resultado más fino es el del circuito electoral que lo contiene.</p>
      ) : !p.l ? (
        <p className="mt-6 text-sm text-[#6B6480]">Sin resultado para esta elección en este territorio (en las categorías legislativas provinciales vota sólo la mitad de las secciones cada vez).</p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Dato n="Electores" v={fmtN(p.l.electores)} />
            <Dato n="Participación" v={fmtP(p.l.participacion)} d={p.comp ? p.comp.ahora.participacion - p.comp.antes.participacion : p.ant ? p.l.participacion - p.ant.participacion : undefined} />
            <Dato n="Diferencia" v={`${p.l.margen.toLocaleString("es-AR", { maximumFractionDigits: 1 })} pts`} />
          </div>
          <div className="mt-5 space-y-2.5">
            {orden.map(([v, i]) => {
              const d = delta(i);
              return (
                <div key={i}>
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="font-medium">{E[i].n}</span>
                    <span className="tabular-nums">
                      <span className="font-semibold">{fmtP(v)}</span>
                      {Number.isFinite(d) && (p.comp ? p.comp.antes : p.ant)!.pct[i] > 0 && (
                        <span className={`ml-2 text-[11px] ${d >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{fmtD(d)}</span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#F4F1F9]">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(v, 100)}%`, background: E[i].c }} />
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[#6B6480]">{fmtN(p.l!.votos[i])} votos</div>
                </div>
              );
            })}
          </div>
          {p.previa && p.ant && <p className="mt-3 text-[11px] text-[#6B6480]">Variaciones contra {p.previa.rotulo}{p.comp ? ", medidas sobre el circuito estable (el circuito cambió de código o se fusionó en el medio)" : ""}.</p>}
        </>
      )}

      {fila && p.censo && (
        <div className="mt-6 border-t border-[#E4DFEE] pt-4">
          <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Censo 2022</div>
          {p.detalle && p.det && <PerfilCenso d={p.detalle} x={p.det} />}
          {[...new Set(p.censo.indicadores.map((x) => x.g ?? ""))].map((g) => (
            <div key={g} className="mt-3">
              {g && <div className="mb-1 text-[11px] font-semibold text-[#1D1631]">{g}</div>}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {p.censo!.indicadores.map((ind, i) => (ind.g ?? "") !== g ? null : (
                  <div key={ind.k} className="flex items-baseline justify-between gap-2 border-b border-dashed border-[#E4DFEE] pb-1 text-[12px]">
                    <span className="text-[#6B6480]">{ind.n}</span>
                    <span className="font-semibold tabular-nums">{fila[i] == null ? "—" : ind.f === "%" ? fmtP(fila[i]!) : fmtN(fila[i]!)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const pct = (v: number, t: number) => (t > 0 ? (100 * v) / t : 0);

function Apilada({ v, t, nombres, col }: { v: number[]; t: number; nombres: string[]; col: string[] }) {
  return (
  <>
    <div className="flex h-2.5 overflow-hidden rounded-full">
      {v.map((n, i) => <div key={i} style={{ width: `${pct(n, t)}%`, background: col[i] }} title={`${nombres[i]}: ${fmtP(pct(n, t))}`} />)}
    </div>
    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#6B6480]">
      {v.map((n, i) => <span key={i}><span className="mr-1 inline-block size-2 rounded-full" style={{ background: col[i] }} />{nombres[i]} {fmtP(pct(n, t))}</span>)}
    </div>
  </>
);
}

/** Perfil del censo: estructura por edad (quinquenios), mujeres/varones, rama de los ocupados, hogares y salud. */
function PerfilCenso({ d, x }: { d: CensoDetalle; x: DetalleCenso }) {
  const tot = x.e.reduce((a, b) => a + b, 0);
  if (!tot) return null;
  const pe = x.e.map((v) => pct(v, tot));
  const max = Math.max(...pe);
  const ocup = x.r.reduce((a, b) => a + b, 0);
  const ramas = x.r.map((v, i) => [pct(v, ocup), i] as const).sort((a, b) => b[0] - a[0]);
  const hog = x.h.reduce((a, b) => a + b, 0);
  const sal = x.s.reduce((a, b) => a + b, 0);
  const COL_H = ["#5B3F99", "#8B74C7", "#2D7FF9", "#E8A33D", "#9A93AD"];
  const COL_S = ["#2D7FF9", "#E8A33D", "#D64545"];
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1 flex items-baseline justify-between text-[11px]">
          <span className="font-semibold text-[#1D1631]">Estructura por edad</span>
          <span className="text-[#6B6480]">{fmtN(tot)} personas</span>
        </div>
        <div className="space-y-[2px]">
          {[...pe.keys()].reverse().map((i) => (
            <div key={i} className="flex items-center gap-2 text-[10.5px] tabular-nums">
              <span className="w-9 shrink-0 text-right text-[#6B6480]">{d.edades[i]}</span>
              <div className="h-2 flex-1 rounded-sm bg-[#F4F1F9]">
                <div className="h-2 rounded-sm" style={{ width: `${(100 * pe[i]) / max}%`, background: i < 3 ? "#8B74C7" : i < 13 ? "#5B3F99" : "#E8A33D" }} />
              </div>
              <span className="w-9 shrink-0 text-right">{fmtP(pe[i])}</span>
            </div>
          ))}
        </div>
        <div className="mt-1.5 text-[11px] text-[#6B6480]">
          <span className="mr-1 inline-block size-2 rounded-full bg-[#8B74C7]" />0-14
          <span className="ml-3 mr-1 inline-block size-2 rounded-full bg-[#5B3F99]" />15-64
          <span className="ml-3 mr-1 inline-block size-2 rounded-full bg-[#E8A33D]" />65+
          <span className="ml-3">· Mujeres {fmtP(pct(x.v[0], x.v[0] + x.v[1]))} · Varones {fmtP(pct(x.v[1], x.v[0] + x.v[1]))}</span>
        </div>
      </div>
      {ocup > 0 && (
        <div>
          <div className="mb-1 flex items-baseline justify-between text-[11px]">
            <span className="font-semibold text-[#1D1631]">¿En qué trabajan? (ocupados por rama)</span>
            <span className="text-[#6B6480]">{fmtN(ocup)}</span>
          </div>
          <div className="space-y-[3px]">
            {ramas.slice(0, 8).map(([v, i]) => (
              <div key={i} className="flex items-center gap-2 text-[10.5px] tabular-nums">
                <span className="w-[132px] shrink-0 truncate text-[#6B6480]" title={d.ramas[i]}>{d.ramas[i]}</span>
                <div className="h-2 flex-1 rounded-sm bg-[#F4F1F9]"><div className="h-2 rounded-sm bg-[#2D7FF9]" style={{ width: `${(100 * v) / ramas[0][0]}%` }} /></div>
                <span className="w-9 shrink-0 text-right">{fmtP(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {hog > 0 && <div><div className="mb-1 text-[11px] font-semibold text-[#1D1631]">Tipo de hogar</div><Apilada v={x.h} t={hog} nombres={d.hogares} col={COL_H} /></div>}
      {sal > 0 && <div><div className="mb-1 text-[11px] font-semibold text-[#1D1631]">Cobertura de salud</div><Apilada v={x.s} t={sal} nombres={d.salud} col={COL_S} /></div>}
    </div>
  );
}

function BloqueIntendencia({ x }: { x: Intendencias["m"][string] }) {
  const esc = x.escenario_excel ?? "Sin dato";
  const col = COLOR_ESCENARIO[esc] ?? "#9A93AD";
  return (
    <div className="mt-4 rounded-xl border border-[#E4DFEE] p-3">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Intendencia</div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <div className="text-[15px] font-semibold">
          {x.wikipedia_url ? <a href={x.wikipedia_url} target="_blank" rel="noreferrer" className="hover:underline">{x.intendente}</a> : x.intendente}
        </div>
        <span className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white" style={{ background: COLOR_FUERZA[x.fuerza_intendente ?? ""] ?? "#9A93AD" }}>{x.fuerza_intendente}</span>
      </div>
      <div className="text-[12px] text-[#6B6480]">
        {x.intendente_situacion === "interino" ? "Interino" : "Titular"}{x.intendente_desde ? ` desde ${x.intendente_desde}` : ""}
        {x.electo_2023 && x.electo_2023 !== x.intendente ? ` · electo 2023: ${x.electo_2023}` : ""}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12.5px]">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: col }} />
        <span className="font-medium">{esc}</span>
      </div>
      {x.regla_derivada && <div className="mt-0.5 text-[11px] leading-snug text-[#6B6480]">{x.regla_derivada} · {x.estado_verificacion}</div>}
    </div>
  );
}

function Dato({ n, v, d }: { n: string; v: string; d?: number }) {
  return (
    <div className="rounded-xl bg-[#F4F1F9] px-3 py-2">
      <div className="text-[10.5px] uppercase tracking-wide text-[#6B6480]">{n}</div>
      <div className="text-[15px] font-semibold tabular-nums">{v}</div>
      {d !== undefined && Number.isFinite(d) && <div className={`text-[10.5px] ${d >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{fmtD(d)}</div>}
    </div>
  );
}

/** Serie del mismo cargo y tipo para el territorio elegido. */
function Historia({ cat, eleccion, sel }: { cat: Catalogo; eleccion?: Eleccion; sel: { nivel: Nivel; k: string } }) {
  const [serie, setSerie] = useState<{ e: Eleccion; l: Lectura }[]>([]);
  useEffect(() => {
    if (!eleccion) return;
    const xs = cat.elecciones.filter((e) => e.cargo === eleccion.cargo && e.tipo === eleccion.tipo && (sel.nivel !== "c" || e.circuito))
      .sort((a, b) => a.anio - b.anio);
    let vivo = true;
    Promise.all(xs.map((e) => cargarResultados(e.id).then((r) => {
      const t = (sel.nivel === "c" ? r.c : sel.nivel === "s" ? r.s : r.m) ?? {};
      const l = leer(t[sel.k] as Fila | undefined);
      return l ? { e, l } : null;
    }))).then((v) => vivo && setSerie(v.filter((x): x is { e: Eleccion; l: Lectura } => !!x)));
    return () => { vivo = false; };
  }, [cat, eleccion, sel]);
  if (serie.length < 2) return null;
  const E = cat.espacios;
  return (
    <div className="border-t border-[#E4DFEE] p-5">
      <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Historia · {eleccion?.cargo}{eleccion?.tipo !== "GENERALES" ? ` (${TIPO_CORTO[eleccion!.tipo]})` : ""}</div>
      <div className="space-y-1.5">
        {serie.map(({ e, l }) => (
          <div key={e.id} className={`flex items-center gap-2 text-[12px] ${e.id === eleccion?.id ? "font-semibold" : ""}`}>
            <span className="w-9 tabular-nums text-[#6B6480]">{e.anio}</span>
            <div className="flex h-3.5 flex-1 overflow-hidden rounded-sm bg-[#F4F1F9]">
              {l.pct.map((v, i) => v > 0.5 && <div key={i} title={`${E[i].n} ${fmtP(v)}`} style={{ width: `${v}%`, background: E[i].c }} />)}
            </div>
            <span className="w-12 text-right tabular-nums">{fmtP(l.pct[l.ganador], 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Tooltip({ h, nombre, res, cat, censo, censoRadio, modo, indicador, intend, pron }: {
  h: NonNullable<Hover>; nombre: string; res: Resultados | null; cat: Catalogo; censo: Censo | null; censoRadio: CensoRadio | null;
  modo: Modo; indicador: number; intend: Intendencias | null; pron?: [number, number, string];
}) {
  let cuerpo: React.ReactNode = null;
  if (h.nivel === "e") {
    const p = h.props ?? {};
    cuerpo = (
      <>
        <div className="font-semibold">{String(p.n ?? "Escuela")}</div>
        <div className="text-white/70">{[p.niv, p.amb, p.sec].filter(Boolean).join(" · ")}</div>
        {p.mat != null && <div className="text-white/70">Matrícula: {fmtN(Number(p.mat))}</div>}
      </>
    );
  } else {
    const t = res ? (h.nivel === "c" ? res.c : h.nivel === "s" ? res.s : res.m) ?? {} : {};
    const l = leer(t[h.k]);
    const cz = modo === "censo" && censo && h.nivel !== "s"
      ? (h.nivel === "r" ? censoRadio?.r[h.k] : (h.nivel === "c" ? censo.c : censo.m)[h.k])?.[indicador] ?? null : null;
    const it = modo === "intendencias" && h.nivel === "m" ? intend?.m[h.k] : undefined;
    cuerpo = (
      <>
        <div className="font-semibold">{nombre}</div>
        {pron && <div className="text-white/85">P(gana el peronismo): <b>{fmtP(pron[1] * 100, 0)}</b><br /><span className="text-white/60">Peronismo estimado {fmtP(pron[0])} · {pron[2]}</span></div>}
        {it && <div className="text-white/85">{it.intendente} · {it.fuerza_intendente}<br /><span className="text-white/60">{it.escenario_excel}</span></div>}
        {cz != null && <div className="text-white/80">{censo!.indicadores[indicador].n}: {censo!.indicadores[indicador].f === "%" ? fmtP(cz) : fmtN(cz)}</div>}
        {it || pron || h.nivel === "r" ? null : l ? (
          <div className="mt-1 space-y-0.5">
            {[l.ganador, l.segundo].filter((i) => i >= 0).map((i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: cat.espacios[i].c }} />
                <span className="flex-1 text-white/85">{cat.espacios[i].n}</span>
                <span className="tabular-nums font-semibold">{fmtP(l.pct[i])}</span>
              </div>
            ))}
            <div className="text-white/60">Participación {fmtP(l.participacion)}</div>
          </div>
        ) : modo !== "censo" && <div className="text-white/60">Sin resultado en esta elección</div>}
      </>
    );
  }
  return (
    <div className="pointer-events-none absolute z-30 min-w-[200px] max-w-[280px] rounded-xl bg-[#1D1631]/95 px-3 py-2 text-[12px] text-white shadow-xl"
      style={{ left: h.x + 16, top: h.y + 16 }}>
      {cuerpo}
    </div>
  );
}

function Buscador({ terr, onElegir }: { terr: Territorio | null; onElegir: (n: Nivel, k: string) => void }) {
  const [q, setQ] = useState("");
  const opciones = useMemo(() => {
    if (!terr || q.trim().length < 2) return [];
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const t = norm(q.trim());
    const mun = Object.entries(terr.municipios).filter(([, m]) => norm(m.n).includes(t))
      .map(([k, m]) => ({ n: "m" as Nivel, k, txt: m.n, sub: SECCIONES[String(m.s)] }));
    const cir = Object.entries(terr.circuitos).filter(([, c]) => (c.cab && norm(c.cab).includes(t)) || c.c.replace(/^0+/, "") === t)
      .map(([k, c]) => ({ n: "c" as Nivel, k, txt: `Circuito ${c.c.replace(/^0+/, "")}${c.cab ? ` · ${c.cab}` : ""}`, sub: terr.municipios[c.m]?.n }));
    return [...mun, ...cir].slice(0, 12);
  }, [q, terr]);
  return (
    <div className="pointer-events-auto relative w-[360px] max-sm:w-[200px]">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar municipio, localidad o circuito…"
        className="w-full rounded-2xl bg-white/95 px-4 py-3 text-sm shadow-xl outline-none ring-[#5B3F99] backdrop-blur placeholder:text-[#6B6480] focus:ring-2" />
      {opciones.length > 0 && (
        <ul className="absolute mt-2 w-full overflow-hidden rounded-xl bg-white shadow-2xl">
          {opciones.map((o) => (
            <li key={o.n + o.k}>
              <button onClick={() => { onElegir(o.n, o.k); setQ(""); }}
                className="flex w-full items-baseline justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-[#F4F1F9]">
                <span className="font-medium">{o.txt}</span>
                <span className="text-[11px] text-[#6B6480]">{o.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


// ------------------------------------------------------------------ plataforma 2027
function PanelPronostico({ plat, esc, onEsc }: { plat: Plataforma; esc: string; onEsc: (e: string) => void }) {
  const [grupo, setGrupo] = useState(plat.escenarios[0]?.g ?? "");
  const grupos = [...new Set(plat.escenarios.map((e) => e.g))];
  const xs = plat.escenarios.filter((e) => e.g === grupo);
  const lo = Math.min(...plat.escenarios.map((e) => e.p10)), hi = Math.max(...plat.escenarios.map((e) => e.p90));
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="mt-2 space-y-3">
      <select value={esc} onChange={(e) => onEsc(e.target.value)}
        className="w-full rounded-lg border border-[#E4DFEE] bg-white px-3 py-2 text-sm outline-none focus:border-[#5B3F99]">
        {plat.escenarios_mun.map((e) => <option key={e}>{e}</option>)}
      </select>
      <div className="rounded-xl border border-[#E4DFEE] p-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Gobernador 2027 · escenarios provinciales</div>
        <div className="mt-2 flex flex-wrap gap-1">
          {grupos.map((g) => <Chip key={g} activo={g === grupo} onClick={() => setGrupo(g)}>{g}</Chip>)}
        </div>
        <div className="mt-2 space-y-2">
          {xs.map((e) => (
            <div key={e.n} className="text-[11.5px]">
              <div className="flex justify-between gap-2"><span className="leading-tight">{e.n}</span>
                <span className={`shrink-0 font-semibold tabular-nums ${e.m >= 0 ? "text-[#1F5FBF]" : "text-[#5E2C8C]"}`}>{fmtD(e.m)}</span></div>
              <div className="relative mt-1 h-2 rounded-full bg-[#F4F1F9]">
                <div className="absolute top-0 h-2 w-px bg-[#1D1631]/40" style={{ left: x(0) }} />
                <div className="absolute top-0 h-2 rounded-full" style={{ left: x(e.p10), width: `calc(${x(e.p90)} - ${x(e.p10)})`, background: e.m >= 0 ? "#8DB8EE" : "#B79AD6" }} />
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#6B6480]">P(gana el peronismo) {fmtP(e.p * 100, 0)} · {e.mun} municipios</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10.5px] leading-snug text-[#6B6480]">Margen peronismo − (LLA + PRO), rango p10–p90. Modelo de escenarios, no una predicción.</p>
      </div>
    </div>
  );
}

function PanelSimulador({ cat, ajuste, onAjuste, sim, base, nombre, onElegir }: {
  cat: Catalogo; ajuste: Ajuste; onAjuste: (a: Ajuste) => void; base: string;
  sim: { pct: number[]; ganados: Map<number, number>; bisagras: { k: string; m: number; g: number }[] };
  nombre: (k: string) => string; onElegir: (k: string) => void;
}) {
  const E = cat.espacios;
  const barra = (k: keyof Ajuste, n: string, c: string) => (
    <label className="block text-[12px]">
      <div className="flex justify-between"><span className="font-medium">{n}</span><span className="tabular-nums" style={{ color: c }}>{fmtD(ajuste[k])}</span></div>
      <input type="range" min={-15} max={15} step={0.5} value={ajuste[k]} onChange={(e) => onAjuste({ ...ajuste, [k]: +e.target.value })}
        className="w-full" style={{ accentColor: c }} />
    </label>
  );
  const orden = sim.pct.map((v, i) => [v, i]).filter((x) => x[0] > 0.5).sort((a, b) => b[0] - a[0]);
  return (
    <div className="mt-2 space-y-3">
      <p className="text-[11px] leading-snug text-[#6B6480]">Base: <b>{base}</b>. Mové un bloque: los puntos se suman igual en todos los territorios y los demás espacios se ajustan en proporción.</p>
      {barra("per", "Peronismo", "#2F80ED")}
      {barra("der", "LLA + PRO", "#6A1B9A")}
      {barra("ter", "UCR y tercera vía", "#2E9C8F")}
      <button onClick={() => onAjuste({ per: 0, der: 0, ter: 0 })} className="text-[11px] font-medium text-[#5B3F99] hover:underline">Volver a la base</button>
      <div className="rounded-xl border border-[#E4DFEE] p-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Resultado provincial simulado</div>
        <div className="mt-2 space-y-1.5">
          {orden.map(([v, i]) => (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: E[i].c }} />
              <span className="flex-1">{E[i].n}</span>
              <span className="tabular-nums font-semibold">{fmtP(v)}</span>
              <span className="w-14 text-right tabular-nums text-[#6B6480]">{sim.ganados.get(i) ?? 0} mun.</span>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded-xl border border-[#E4DFEE] p-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Bisagras · peronismo vs. LLA + PRO</div>
        <div className="mt-2 space-y-1">
          {sim.bisagras.map((b) => (
            <button key={b.k} onClick={() => onElegir(b.k)} className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-[12px] hover:bg-[#F4F1F9]">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: E[b.g].c }} />
              <span className="flex-1">{nombre(b.k)}</span>
              <span className={`tabular-nums ${b.m >= 0 ? "text-[#1F5FBF]" : "text-[#5E2C8C]"}`}>{fmtD(b.m)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function BloquePlataforma({ x }: { x: PerfilMun }) {
  const [abierto, setAbierto] = useState(false);
  const concejo = x.poder?.concejo;
  const motor = x.motor ? Object.entries(x.motor) : [];
  return (
    <div className="mt-3 space-y-3">
      {x.perfil && (
        <div className="rounded-xl border border-[#E4DFEE] p-3 text-[12px]">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Perfil del intendente</div>
          <div className="mt-1 text-[#1D1631]">{[x.perfil.edad, x.perfil.formacion, x.perfil.desde ? `en el cargo desde ${x.perfil.desde}` : null].filter(Boolean).join(" · ")}</div>
          {x.perfil.reel_txt && <div className="mt-0.5 font-medium">{x.perfil.reel_txt}</div>}
          {x.perfil.bio && <p className={`mt-1 leading-snug text-[#4A4360] ${abierto ? "" : "line-clamp-3"}`}>{x.perfil.bio}</p>}
          {x.poder?.gabinete?.length ? (abierto && (
            <div className="mt-2">
              <div className="text-[11px] font-semibold text-[#6B6480]">Gabinete</div>
              {x.poder.gabinete.map(([c, n]) => <div key={c + n} className="flex justify-between gap-2 border-b border-dashed border-[#E4DFEE] py-0.5"><span className="text-[#6B6480]">{c}</span><span>{n}</span></div>)}
            </div>)) : null}
          <button onClick={() => setAbierto((v) => !v)} className="mt-1 text-[11px] font-medium text-[#5B3F99] hover:underline">{abierto ? "Ver menos" : "Ver más y gabinete"}</button>
        </div>
      )}
      {(concejo || x.concejo25) && (
        <div className="rounded-xl border border-[#E4DFEE] p-3 text-[12px]">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Concejo Deliberante</div>
          {concejo?.["2023"] && <Bancas xs={concejo["2023"]} titulo="Ingresaron en 2023" />}
          {concejo?.["2025"] && <Bancas xs={concejo["2025"]} titulo="Ingresaron en 2025" />}
          {x.concejo25?.cabezas?.length ? (
            <div className="mt-2 text-[11px] leading-snug text-[#4A4360]">
              <span className="font-semibold text-[#6B6480]">Primeros de lista 2025: </span>
              {x.concejo25.cabezas.map(([l, ns]) => `${l.replace(/^ALIANZA /, "")}: ${ns.join(", ")}`).join(" · ")}
            </div>) : null}
        </div>
      )}
      {motor.length > 0 && (
        <div className="rounded-xl border border-[#E4DFEE] p-3 text-[12px]">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6B6480]">Pronóstico 2027 · motor ATLAS</div>
          <div className="mt-1.5 space-y-1">
            {motor.map(([e, [, p]]) => (
              <div key={e} className="flex items-center gap-2">
                <span className="flex-1 truncate text-[11.5px]" title={e}>{e}</span>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORES_P[clase(p, TRAMOS_P)] }} />
                <span className="w-12 text-right tabular-nums">{fmtP(p * 100, 0)}</span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[10.5px] text-[#6B6480]">Probabilidad de que gane el peronismo la categoría Gobernador en el municipio.</p>
        </div>
      )}
    </div>
  );
}

function colorLista(n: string) {
  const t = n.toLowerCase();
  return /patria|fuerza|peron|uni[oó]n por/.test(t) ? "#2F80ED" : /libertad|libertario/.test(t) ? "#6A1B9A" : /pro\b|cambio|juntos/.test(t) ? "#F2B705"
    : /ucr|radical|somos|provincias/.test(t) ? "#2E9C8F" : /izquierda|fit/.test(t) ? "#C62828" : "#9A93AD";
}
function Bancas({ xs, titulo }: { xs: [string, number][]; titulo: string }) {
  const tot = xs.reduce((a, b) => a + b[1], 0);
  return (
    <div className="mt-2">
      <div className="text-[11px] text-[#6B6480]">{titulo} · {tot} bancas</div>
      <div className="mt-1 flex h-3 overflow-hidden rounded-sm">
        {xs.map(([n, b]) => <div key={n} title={`${n}: ${b}`} style={{ width: `${(100 * b) / tot}%`, background: colorLista(n) }} className="border-r border-white" />)}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px]">{xs.map(([n, b]) => <span key={n}><span style={{ color: colorLista(n) }}>●</span> {n} {b}</span>)}</div>
    </div>
  );
}
