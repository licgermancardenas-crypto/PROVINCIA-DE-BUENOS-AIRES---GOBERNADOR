// Tipos, carga de datos y escalas de color del Atlas PBA.

export type Espacio = { k: string; n: string; c: string };
export type Eleccion = {
  id: string;
  anio: number;
  tipo: string;
  cargo: string;
  rotulo: string;
  circuito: boolean;
  municipios: number;
  circuitos: number;
};
export type Catalogo = { espacios: Espacio[]; elecciones: Eleccion[] };
/** [electores, votantes, votos espacio 1..n] */
export type Fila = number[];
export type Resultados = {
  c: Record<string, Fila>; m: Record<string, Fila>; s?: Record<string, Fila>;
  /** por ventana de circuitos estables ("2011", "2015", "2019", "2023") -> ce_id -> fila */
  e?: Record<string, Record<string, Fila>>;
};
export type Municipio = { n: string; s: number; cu: boolean; b: [number, number, number, number] };
export type Circuito = { m: string; c: string; cab: string | null; b: [number, number, number, number]; ce?: Record<string, string> };
export type Territorio = { municipios: Record<string, Municipio>; circuitos: Record<string, Circuito> };
export type Indicador = { k: string; n: string; f: "n" | "%" | "x100"; g?: string };
/** Detalle del censo (p12): edad por quinquenio, rama de los ocupados, tipo de hogar, salud y [mujeres, varones]. */
export type DetalleCenso = { e: number[]; r: number[]; h: number[]; s: number[]; v: [number, number] };
export type CensoDetalle = { edades: string[]; ramas: string[]; hogares: string[]; salud: string[];
  m: Record<string, DetalleCenso>; c: Record<string, DetalleCenso> };
export type Censo = { indicadores: Indicador[]; c: Record<string, (number | null)[]>; m: Record<string, (number | null)[]> };
export type CensoRadio = { r: Record<string, (number | null)[]>; cir: Record<string, string> };
export type Intendencia = {
  intendente: string | null; fuerza_intendente: string | null; intendente_partido: string | null;
  intendente_situacion: string | null; intendente_desde: string | null; electo_2023: string | null;
  electo_partido_2023: string | null; reelecto_2023: boolean | null; wikipedia_url: string | null;
  escenario_excel: string | null; regla_derivada: string | null; estado_verificacion: string | null;
};
export type Intendencias = { version: string; m: Record<string, Intendencia> };

/** Ventana de circuitos estables más fina que contiene a la elección anterior. */
export function ventana(anioAnterior: number): string | null {
  for (const v of ["2023", "2019", "2015", "2011"]) if (+v <= anioAnterior) return v;
  return null;
}

export type Nivel = "s" | "m" | "c" | "r";
export const NIVELES: Record<Nivel, string> = { s: "Sección electoral", m: "Municipio", c: "Circuito electoral", r: "Radio censal" };
export const SECCIONES: Record<string, string> = {
  "1": "Primera sección", "2": "Segunda sección", "3": "Tercera sección", "4": "Cuarta sección",
  "5": "Quinta sección", "6": "Sexta sección", "7": "Séptima sección", "8": "Sección Capital",
};

const cache = new Map<string, Promise<unknown>>();
export function cargar<T>(ruta: string): Promise<T> {
  if (!cache.has(ruta)) {
    cache.set(ruta, fetch(`/data/${ruta}`).then((r) => {
      if (!r.ok) throw new Error(`No se pudo cargar ${ruta}`);
      return r.json();
    }));
  }
  return cache.get(ruta) as Promise<T>;
}
export const cargarResultados = (id: string) => cargar<Resultados>(`res/${id}.json`);

// ------------------------------------------------------------------ cálculos
export type Lectura = {
  electores: number;
  votantes: number;
  positivos: number;
  participacion: number;
  pct: number[]; // % sobre positivos, en el orden de los espacios
  votos: number[];
  ganador: number; // índice del espacio
  segundo: number;
  margen: number; // puntos entre 1.º y 2.º
};

export function leer(f: Fila | undefined): Lectura | null {
  if (!f) return null;
  const [electores, votantes, ...votos] = f;
  const positivos = votos.reduce((a, b) => a + b, 0);
  if (!positivos) return null;
  const pct = votos.map((v) => (100 * v) / positivos);
  const orden = pct.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  return {
    electores, votantes, positivos, votos, pct,
    participacion: electores ? (100 * votantes) / electores : NaN,
    ganador: orden[0][1], segundo: orden[1]?.[1] ?? -1,
    margen: orden[0][0] - (orden[1]?.[0] ?? 0),
  };
}

export function sumar(filas: Fila[]): Fila | undefined {
  if (!filas.length) return undefined;
  const out = new Array(filas[0].length).fill(0);
  for (const f of filas) f.forEach((v, i) => (out[i] += v));
  return out;
}

/** La elección anterior del mismo cargo y tipo (para corrimientos). */
export function anterior(cat: Eleccion[], e: Eleccion): Eleccion | undefined {
  return cat.filter((x) => x.cargo === e.cargo && x.tipo === e.tipo && x.anio < e.anio)
    .sort((a, b) => b.anio - a.anio)[0];
}

// ------------------------------------------------------------------ formato
export const fmtN = (n: number) => Math.round(n).toLocaleString("es-AR");
export const fmtP = (n: number, d = 1) => (Number.isFinite(n) ? `${n.toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d })}%` : "—");
export const fmtD = (n: number) => (Number.isFinite(n) ? `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pts` : "—");

// ------------------------------------------------------------------ color
const hex2rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c: number[]) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export function mezclar(a: string, b: string, t: number) {
  const x = hex2rgb(a), y = hex2rgb(b);
  return rgb2hex(x.map((v, i) => v + (y[i] - v) * t));
}
export function rampa(colores: string[], t: number) {
  const u = Math.max(0, Math.min(1, t)) * (colores.length - 1);
  const i = Math.min(Math.floor(u), colores.length - 2);
  return mezclar(colores[i], colores[i + 1], u - i);
}

export const TINTA = "#1D1631";
export const VIOLETA = "#5B3F99";
export const ORO = "#E0A526";
export const RAMPA_VIOLETA = ["#F4F1F9", "#C9BCE3", "#9A82CC", "#6B4BAE", "#3E2577", "#1D1631"];
export const RAMPA_DIVERGENTE = ["#B2182B", "#EF8A62", "#F7F4F9", "#67A9CF", "#2166AC"];

/** Clases por cuantiles (5) con cortes redondeados, para leyendas legibles. */
export function cortes(valores: number[], n = 5): number[] {
  const v = valores.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return [];
  const out: number[] = [];
  for (let i = 1; i < n; i++) out.push(v[Math.floor((i * v.length) / n)]);
  return [...new Set(out.map((x) => Math.round(x * 10) / 10))];
}
export function clase(v: number, c: number[]) {
  let i = 0;
  while (i < c.length && v >= c[i]) i++;
  return i;
}

// ------------------------------------------------------------------ simulador
/** Bloques del simulador, por clave de espacio. */
export const BLOQUES = {
  per: ["PERONISMO"],
  der: ["LLA", "LLA_PRO", "PRO_JXC"],
  ter: ["CENTRO_UCR", "TERCERA_VIA"],
} as const;
export type Ajuste = { per: number; der: number; ter: number };

/**
 * Corrimiento uniforme: cada bloque que se mueve suma `d` puntos (repartidos en proporción entre sus
 * espacios); todo lo demás, incluidos los bloques que no se tocan, se ajusta en proporción para sumar 100.
 */
export function simular(pct: number[], claves: string[], d: Ajuste): number[] {
  const out = [...pct];
  const fijos = new Set<number>();
  let fijo = 0;
  for (const b of Object.keys(BLOQUES) as (keyof Ajuste)[]) {
    if (!d[b]) continue;
    const idx = BLOQUES[b].map((k) => claves.indexOf(k)).filter((i) => i >= 0);
    const tot = idx.reduce((a, i) => a + pct[i], 0);
    const meta = Math.min(100, Math.max(0, tot + d[b]));
    if (tot > 0) idx.forEach((i) => (out[i] = (pct[i] * meta) / tot));
    else if (idx.length) out[idx[0]] = meta;
    idx.forEach((i) => fijos.add(i));
    fijo += meta;
  }
  const resto = pct.reduce((a, v, i) => (fijos.has(i) ? a : a + v), 0);
  const lugar = Math.max(0, 100 - fijo);
  pct.forEach((v, i) => { if (!fijos.has(i)) out[i] = resto > 0 ? (v * lugar) / resto : 0; });
  const s = out.reduce((a, b) => a + b, 0) || 1;
  return out.map((v) => (100 * v) / s);
}

/** Bloque peronismo menos bloque derecha (LLA + PRO), en puntos. */
export function margenBloques(pct: number[], claves: string[]): number {
  const s = (ks: readonly string[]) => ks.reduce((a, k) => a + (pct[claves.indexOf(k)] ?? 0), 0);
  return s(BLOQUES.per) - s(BLOQUES.der);
}
