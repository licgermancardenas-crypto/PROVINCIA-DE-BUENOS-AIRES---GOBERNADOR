// Tipos de plataforma.json (público) y sala.json (privado). Ver 02_SCRIPTS/productos/p11_web_plataforma.py.

export type PerfilMun = {
  perfil?: { edad?: string; formacion?: string; bio?: string; desde?: string; reel_txt?: string; vecinos?: string; area?: number; dens?: number };
  poder?: {
    partido?: string; rol?: string; nota?: string; otros?: unknown[]; gabinete?: [string, string][];
    concejo?: Record<string, [string, number][]>; concejales?: number; periodos?: Record<string, number>;
  };
  concejo25?: { bancas: [string, number][]; cabezas: [string, string[]][]; listas: string[] };
  r23?: { c: [string, string][]; pct?: string };
  /** escenario -> [% peronismo, P(gana peronismo), rango] */
  motor?: Record<string, [number, number, string]>;
};
export type EscenarioProv = { n: string; g: string; p10: number; m: number; p90: number; p: number; mun: number };
export type Plataforma = { version: string; escenarios_mun: string[]; escenarios: EscenarioProv[]; m: Record<string, PerfilMun> };

export type Prospecto = Record<string, string | number | null> & { cod: string | null };
export type Noticia = { Municipio: string; Fecha: string | null; Titular: string | null; Medio: string | null; Link: string | null; cod: string | null };
export type Sala = {
  version: string;
  m: Record<string, { score?: number; nivel?: string; lectura?: string; servicios?: string; sucesores?: string; oposicion?: string; opositores?: string; tamanio?: string }>;
  prospectos: Prospecto[];
  noticias: Noticia[];
};
