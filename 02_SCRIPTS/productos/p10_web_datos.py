r"""
p10 · Datos de la web interactiva del Atlas PBA (10_PRODUCTOS/web).

Salidas en 10_PRODUCTOS/web/public/data/:

- atlas.pmtiles        teselas vectoriales (MVT, gzip) z4-z12 con cuatro capas:
                         secciones · partidos · circuitos · escuelas (puntos)
                       La geometría se simplifica por zoom a 0,5 px de tesela (a z12, ~1 m),
                       así que al acercar se ve el trazado tal como viene en la capa fuente.
                       El cliente sobre-amplía z12 hasta nivel cuadra.
- elecciones.json      catálogo de elecciones y espacios (orden, nombre, color).
- res/<id>.json        resultados por circuito (c), municipio (m) y sección (s):
                         [electores, votantes, votos espacio 1, ..., votos espacio n]
                       en el orden de `espacios` de elecciones.json.
- territorio.json      municipios y circuitos: nombre, sección, conurbano, encuadre (bbox).
- censo.json           indicadores del Censo 2022 por circuito y municipio.
- censo_radio.json     los mismos indicadores por radio censal (23.880 radios) y el circuito de cada radio.
- intendencias.json    intendente en ejercicio, fuerza, situación y escenario 2027 por municipio, leídos del
                       warehouse del proyecto Intendencias (E:\INTENDENTES 2027 PBA, sólo lectura).

Circuitos estables: además de `c`, cada res/<id>.json trae `e` = resultados por circuito estable
en cada ventana de equivalencias (2011, 2015, 2019, 2023 → 2025) que incluye esa elección. Sirve
para los corrimientos: dos elecciones se comparan en la ventana más fina que contiene a ambas,
aunque el circuito haya cambiado de código en el medio.

Las teselas llevan sólo la clave de cada polígono (`k`): los colores se pintan en el navegador
con feature-state a partir de los JSON, así una tesela sirve para todas las elecciones.
"""
from __future__ import annotations

import gzip
import json
import math
import time
from pathlib import Path

import geopandas as gpd
import mapbox_vector_tile as mvt
import numpy as np
import pandas as pd
import shapely
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely.affinity import affine_transform

RAIZ = Path(__file__).resolve().parents[2]
PROC = RAIZ / "01_DATOS" / "processed"
GEO = PROC / "geo"
OUT = RAIZ / "10_PRODUCTOS" / "web" / "public" / "data"

EXTENT = 4096
BUFFER = 64            # px de tesela, para que los bordes no se corten a la vista
TOL_PX = 0.5           # simplificación en px de tesela
R = 6378137.0
MUNDO = 2 * math.pi * R
ORIGEN = math.pi * R

ESPACIOS = [  # clave, nombre, color (paleta ATLAS)
    ("PERONISMO", "Peronismo", "#2F80ED"),
    ("LLA", "La Libertad Avanza", "#6A1B9A"),
    ("LLA_PRO", "LLA + PRO", "#A04BB5"),
    ("PRO_JXC", "PRO / Juntos por el Cambio", "#F2B705"),
    ("CENTRO_UCR", "UCR / centro", "#2E9C8F"),
    ("TERCERA_VIA", "Tercera vía", "#F2994A"),
    ("IZQUIERDA", "Izquierda", "#C62828"),
    ("VECINAL", "Vecinalismo", "#43A047"),
    ("OTROS", "Otros", "#9A93AD"),
]
CLAVES = [e[0] for e in ESPACIOS]

CARGOS = {  # cargo del panel -> (sigla, nombre a mostrar)
    "PRESIDENTE": ("P", "Presidente"),
    "GOBERNADOR": ("G", "Gobernador"),
    "INTENDENTE": ("I", "Intendente"),
    "DIPUTADOS NACIONALES": ("DN", "Diputados nacionales"),
    "SENADORES NACIONALES": ("SN", "Senadores nacionales"),
    "DIPUTADOS PROVINCIALES": ("DP", "Diputados provinciales"),
    "SENADORES PROVINCIALES": ("SP", "Senadores provinciales"),
    "CONCEJALES": ("C", "Concejales"),
    "CONCEJAL": ("C", "Concejales"),
}
TIPOS = {"GENERALES": ("", "generales"), "PASO": ("PASO", "PASO"), "BALLOTAGE": ("B", "segunda vuelta"),
         "SEGUNDA VUELTA": ("B", "segunda vuelta"), "PROVINCIAL": ("", "provincial (septiembre)")}
PRIORIDAD_FUENTE = ["jep_definitivo", "gba_definitivo", "dine_mesa"]


# ------------------------------------------------------------------ resultados
def id_eleccion(anio, tipo, cargo):
    s, _ = CARGOS[cargo]
    t, _ = TIPOS[tipo]
    return f"{anio}-{s}{('-' + t) if t else ''}{'-SEP' if tipo == 'PROVINCIAL' else ''}"


def rotulo(anio, tipo, cargo):
    _, n = CARGOS[cargo]
    _, t = TIPOS[tipo]
    return f"{n} {anio}" + ("" if tipo == "GENERALES" else f" · {t}")


def filas(df, clave):
    """df con columnas clave, espacio, votos, electores, votantes -> {clave: [el, vot, v...]}"""
    base = df.groupby(clave, observed=True).agg(electores=("electores", "first"), votantes=("votantes", "first"))
    piv = (df[df.espacio.isin(CLAVES)].pivot_table(index=clave, columns="espacio", values="votos", aggfunc="sum",
                                                    fill_value=0, observed=True)
           .reindex(columns=CLAVES, fill_value=0))
    t = base.join(piv, how="left").fillna(0).astype("int64")
    return {str(k): v.tolist() for k, v in zip(t.index, t.values)}


VENTANAS = ["2011", "2015", "2019", "2023"]  # año de inicio de cada ventana de circuitos estables (→ 2025)


def equivalencias():
    e = pd.read_csv(PROC / "circuitos_equivalencias.csv", dtype=str)
    e["k"] = e.cod_indec + "_" + e.circuito
    e["v"] = e.ventana.str[:4]
    return {v: d.set_index("k").ce_id.to_dict() for v, d in e.groupby("v")}


def filas_ce(dc, mapa):
    """Resultados de los circuitos sumados a circuito estable (padrón por circuito, después la suma)."""
    d = dc[dc.k.isin(mapa)].copy()
    if not len(d):
        return {}
    d["ce"] = d.k.map(mapa)
    pad = d.drop_duplicates("k").groupby("ce")[["electores", "votantes"]].sum()
    vs = (d[d.espacio.isin(CLAVES)].groupby(["ce", "espacio"]).votos.sum().unstack(fill_value=0)
          .reindex(columns=CLAVES, fill_value=0))
    t = pad.join(vs, how="left").fillna(0).astype("int64")
    return {str(k): v.tolist() for k, v in zip(t.index, t.values)}


def resultados():
    eq = equivalencias()
    pc = pd.read_parquet(PROC / "panel_circuito.parquet")
    pc = pc[pc.cargo.isin(CARGOS) & pc.tipo.isin(TIPOS)].copy()
    pc["k"] = pc.cod_indec + "_" + pc.circuito
    pc["electores"] = pc.electores_nativos.fillna(0) + pc.electores_extranjeros.fillna(0)
    pc["votantes"] = pc.votantes_nativos.fillna(0) + pc.votantes_extranjeros.fillna(0)
    pc["cargo"] = pc.cargo.replace({"CONCEJAL": "CONCEJALES"})

    pm = pd.read_parquet(PROC / "panel_municipio.parquet")
    pm = pm[pm.cargo.isin(CARGOS) & pm.tipo.isin(TIPOS)].copy()
    pm["cargo"] = pm.cargo.replace({"CONCEJAL": "CONCEJALES"})
    pm["prio"] = pm.fuente.map({f: i for i, f in enumerate(PRIORIDAD_FUENTE)}).fillna(9)
    # una fuente por municipio y elección: la de mayor prioridad
    mejor = pm.groupby(["anio", "tipo", "cargo", "cod_indec"]).prio.transform("min")
    pm = pm[pm.prio == mejor]

    catalogo = []
    (OUT / "res").mkdir(parents=True, exist_ok=True)
    claves = sorted(set(map(tuple, pm[["anio", "tipo", "cargo"]].drop_duplicates().values.tolist())) |
                    set(map(tuple, pc[["anio", "tipo", "cargo"]].drop_duplicates().values.tolist())))
    for anio, tipo, cargo in claves:
        anio = int(anio)
        eid = id_eleccion(anio, tipo, cargo)
        dc = pc[(pc.anio == anio) & (pc.tipo == tipo) & (pc.cargo == cargo)]
        dm = pm[(pm.anio == anio) & (pm.tipo == tipo) & (pm.cargo == cargo)]
        doc = {"c": filas(dc, "k") if len(dc) else {}, "m": filas(dm, "cod_indec") if len(dm) else {}}
        if len(dc):
            doc["e"] = {v: filas_ce(dc, eq[v]) for v in VENTANAS if int(v) <= anio}
        if len(dm):
            ds = dm.copy()
            el = ds.groupby("cod_indec").agg(e=("electores", "first"), v=("votantes", "first"),
                                             s=("seccion_electoral", "first"))
            sec = el.groupby("s")[["e", "v"]].sum()
            vs = (ds[ds.espacio.isin(CLAVES)].groupby(["seccion_electoral", "espacio"]).votos.sum()
                  .unstack(fill_value=0).reindex(columns=CLAVES, fill_value=0))
            t = sec.join(vs, how="left").fillna(0).astype("int64")
            doc["s"] = {str(k): v.tolist() for k, v in zip(t.index, t.values)}
        if not doc["c"] and not doc["m"]:
            continue
        (OUT / "res" / f"{eid}.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        catalogo.append({"id": eid, "anio": anio, "tipo": tipo, "cargo": CARGOS[cargo][1],
                         "rotulo": rotulo(anio, tipo, cargo),
                         "circuito": bool(doc["c"]), "municipios": len(doc["m"]), "circuitos": len(doc["c"])})
    orden_cargo = ["Gobernador", "Presidente", "Intendente", "Diputados nacionales", "Senadores nacionales",
                   "Diputados provinciales", "Senadores provinciales", "Concejales"]
    catalogo.sort(key=lambda e: (-e["anio"], orden_cargo.index(e["cargo"]), e["tipo"] != "GENERALES"))
    (OUT / "elecciones.json").write_text(json.dumps(
        {"espacios": [{"k": k, "n": n, "c": c} for k, n, c in ESPACIOS], "elecciones": catalogo},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  {len(catalogo)} elecciones")


# ------------------------------------------------------------------ territorio y censo
def territorio(part, circ):
    eq = equivalencias()
    mun = {}
    for r in part.itertuples():
        mun[r.cod_indec] = {"n": r.municipio_nombre, "s": int(r.seccion_electoral), "cu": bool(r.conurbano),
                            "b": [round(x, 5) for x in r.geometry.bounds]}
    cir = {}
    for r in circ.itertuples():
        cir[r.k] = {"m": r.cod_indec, "c": r.circuito, "cab": None if pd.isna(r.cabecera) else str(r.cabecera),
                    "b": [round(x, 5) for x in r.geometry.bounds],
                    "ce": {v: eq[v][r.k] for v in VENTANAS if r.k in eq[v]}}
    (OUT / "territorio.json").write_text(json.dumps({"municipios": mun, "circuitos": cir}, ensure_ascii=False,
                                                    separators=(",", ":")), encoding="utf-8")


INDICADORES = [  # clave, nombre, numerador, denominador, formato
    ("pob", "Población 2022", "pob", None, "n"),
    ("nbi", "Hogares con NBI", "hog_nbi", "hogares", "%"),
    ("univ", "Universitario completo (25+)", "mni_univ_completo", "mni_validos", "%"),
    ("sec_inc", "Hasta secundario incompleto", "mni_hasta_sec_incompleto", "mni_validos", "%"),
    ("sin_os", "Sin obra social ni prepaga", "salud_sin_obra_social", "salud_total", "%"),
    ("desoc", "Desocupación", "act_desocupados", ["act_ocupados", "act_desocupados"], "%"),
    ("jov", "Población 18-29", "e18_29", "pob", "%"),
    ("may", "Población 65+", "e65_mas", "pob", "%"),
    ("agua", "Hogares con agua de red", "hog_agua_red", "hog_agua_total", "%"),
    ("migr", "Nacidos en otro país", "nac_otro_pais", "nac_total", "%"),
    ("cloaca", "Hogares con cloaca", "hog_cloaca", "hog_desague_total", "%"),
    ("gas", "Hogares con gas de red", "hog_gas_red", "hog_comb_total", "%"),
    ("inet", "Hogares con internet", "hog_internet", "hog_inet_total", "%"),
    ("alq", "Hogares que alquilan", "hog_alquila", "hog_ten_total", "%"),
    ("hacin", "Hacinamiento (más de 2 por cuarto)", "hog_hacin_mas2", "hog_hacin_total", "%"),
    ("ipmh", "Hogares con alguna privación (IPMH)", "hog_ipmh_alguna", "hog_ipmh_total", "%"),
    ("cprop", "Trabajadores por cuenta propia", "cat_cuenta_propia", "cat_total", "%"),
]


def censo():
    c = pd.read_csv(PROC / "censo2022_circuito.csv", dtype={"circuito": str, "cod_indec": str})
    c["k"] = c.cod_indec + "_" + c.circuito
    cols = sorted({x for _, _, n, d, _ in INDICADORES for x in ([n] + (d if isinstance(d, list) else [d] if d else []))})
    m = c.groupby("cod_indec")[cols].sum()

    def calc(df):
        out = {}
        for k, _, n, d, _ in INDICADORES:
            if d is None:
                out[k] = df[n].round(0)
            else:
                den = df[d].sum(axis=1) if isinstance(d, list) else df[d]
                out[k] = (df[n] / den.replace(0, np.nan) * 100).round(1)
        return pd.DataFrame(out)

    ci, mu = calc(c.set_index("k")), calc(m)
    a = lambda t: {k: [None if pd.isna(x) else float(x) for x in v] for k, v in zip(t.index, t.values)}
    (OUT / "censo.json").write_text(json.dumps(
        {"indicadores": [{"k": k, "n": n, "f": f} for k, n, _, _, f in INDICADORES], "c": a(ci), "m": a(mu)},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # por radio censal: los indicadores y el circuito al que pertenece (el de mayor peso)
    r = pd.read_csv(PROC / "censo2022_radio.csv", dtype={"codigo": str}).set_index("codigo")
    rc = pd.read_csv(PROC / "radio_circuito_2022.csv", dtype={"codigo": str, "circuito": str, "cod_indec": str})
    rc = rc.sort_values("peso", ascending=False).drop_duplicates("codigo")
    cir = dict(zip(rc.codigo, rc.cod_indec + "_" + rc.circuito))
    (OUT / "censo_radio.json").write_text(json.dumps({"r": a(calc(r)), "cir": cir}, separators=(",", ":")),
                                          encoding="utf-8")


# ------------------------------------------------------------------ teselas
def merc(g):
    return g.to_crs(3857)


def rango(bounds, z):
    n = 2 ** z
    t = MUNDO / n
    x0 = int((bounds[0] + ORIGEN) // t)
    x1 = int((bounds[2] + ORIGEN) // t)
    y0 = int((ORIGEN - bounds[3]) // t)
    y1 = int((ORIGEN - bounds[1]) // t)
    return range(max(x0, 0), min(x1, n - 1) + 1), range(max(y0, 0), min(y1, n - 1) + 1)


def tesela(z, x, y):
    t = MUNDO / 2 ** z
    minx = -ORIGEN + x * t
    maxy = ORIGEN - y * t
    return minx, maxy - t, minx + t, maxy, t


def poligonal(geom):
    """Sólo las partes de área (el recorte y make_valid pueden dejar líneas o colecciones)."""
    if geom.is_empty:
        return None
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        return geom
    partes = [p for p in shapely.get_parts(geom) if p.geom_type in ("Polygon", "MultiPolygon") and p.area > 0]
    if not partes:
        return None
    return shapely.union_all(partes) if len(partes) > 1 else partes[0]


def capas_teselas(part, secc, circ, radios, esc):
    capas = [  # nombre, gdf (3857), zmin, zmax, propiedades
        ("secciones", merc(secc), 4, 12, ["k"]),
        ("partidos", merc(part), 4, 12, ["k", "n"]),
        ("circuitos", merc(circ), 6, 12, ["k", "m"]),
        ("radios", merc(radios), 10, 12, ["k"]),
        ("escuelas", merc(esc), 10, 12, ["k", "n", "niv", "mat", "amb", "sec"]),
    ]
    tiles: dict[int, dict] = {}
    for nombre, g, zmin, zmax, props in capas:
        t0 = time.time()
        g = g[~g.geometry.is_empty & g.geometry.notna()].reset_index(drop=True)
        # propiedades armadas una sola vez (leerlas fila por fila en cada tesela era lo que tardaba)
        filas_p = [{p: (v.item() if hasattr(v, "item") else v) for p, v in zip(props, vals) if not pd.isna(v)}
                   for vals in g[props].itertuples(index=False, name=None)]
        n_tiles = 0
        for z in range(zmin, zmax + 1):
            tam = MUNDO / 2 ** z
            if g.geom_type.iloc[0] == "Point":
                gz = g.geometry.values
            else:
                gz = shapely.make_valid(shapely.simplify(g.geometry.values, TOL_PX * tam / EXTENT,
                                                         preserve_topology=True))
            arbol = shapely.STRtree(gz)
            xs, ys = rango(g.total_bounds, z)
            buf = BUFFER * tam / EXTENT
            for x in xs:
                for y in ys:
                    minx, miny, maxx, maxy, t = tesela(z, x, y)
                    idx = arbol.query(shapely.box(minx - buf, miny - buf, maxx + buf, maxy + buf))
                    if not len(idx):
                        continue
                    feats = []
                    esc_ = EXTENT / t
                    for i in idx:
                        geom = gz[i]
                        if geom.geom_type != "Point":
                            geom = poligonal(shapely.clip_by_rect(geom, minx - buf, miny - buf, maxx + buf, maxy + buf))
                            if geom is None:
                                continue
                        geom = affine_transform(geom, [esc_, 0, 0, -esc_, -minx * esc_, maxy * esc_])
                        feats.append({"geometry": geom, "id": int(i) + 1, "properties": filas_p[i]})
                    if not feats:
                        continue
                    tid = zxy_to_tileid(z, x, y)
                    tiles.setdefault(tid, {})[nombre] = feats
                    n_tiles += 1
        print(f"  capa {nombre}: {len(g)} objetos, {n_tiles} teselas, {time.time() - t0:.0f}s")

    OUT.mkdir(parents=True, exist_ok=True)
    lon0, lat0, lon1, lat1 = part.total_bounds
    with open(OUT / "atlas.pmtiles", "wb") as f:
        w = Writer(f)
        for tid in sorted(tiles):
            capas_t = [{"name": n, "features": fs} for n, fs in tiles[tid].items()]
            data = mvt.encode(capas_t, default_options={"extents": EXTENT, "y_coord_down": True,
                                                        "on_invalid_geometry": mvt.encoder.on_invalid_geometry_make_valid})
            w.write_tile(tid, gzip.compress(data))
        w.finalize(
            {"tile_type": TileType.MVT, "tile_compression": Compression.GZIP,
             "min_zoom": 4, "max_zoom": 12, "min_lon_e7": int(lon0 * 1e7), "min_lat_e7": int(lat0 * 1e7),
             "max_lon_e7": int(lon1 * 1e7), "max_lat_e7": int(lat1 * 1e7),
             "center_zoom": 7, "center_lon_e7": int((lon0 + lon1) / 2 * 1e7), "center_lat_e7": int((lat0 + lat1) / 2 * 1e7)},
            {"name": "Atlas PBA", "attribution": "ATLAS Analytics · DINE · INDEC · DGCyE",
             "vector_layers": [{"id": n, "fields": {p: "String" for p in pr}, "minzoom": a, "maxzoom": b}
                               for n, _, a, b, pr in capas]})
    print(f"  atlas.pmtiles: {(OUT / 'atlas.pmtiles').stat().st_size / 1e6:.1f} MB, {len(tiles)} teselas")


INTENDENCIAS_DB = Path(r"E:\INTENDENTES 2027 PBA\atlas\data\atlas.duckdb")


def intendencias():
    """Intendente en ejercicio y escenario 2027 por municipio, del warehouse del proyecto Intendencias.
    Sólo datos públicos y de autoridad: prospectos y noticias no se publican en la web."""
    import duckdb
    if not INTENDENCIAS_DB.exists():
        print("  (sin warehouse de Intendencias: se omite)")
        return
    con = duckdb.connect(str(INTENDENCIAS_DB), read_only=True)
    d = con.execute("""
        select m.cod_indec, m.intendente, m.fuerza_intendente, m.intendente_partido, m.intendente_situacion,
               m.intendente_desde, m.electo_2023, m.electo_partido_2023, m.reelecto_2023, m.wikipedia_url,
               e.escenario_excel, e.regla_derivada, e.estado_verificacion
        from dim_mayor m left join fact_eligibility e using (cod_indec)""").fetchdf()
    version = con.execute("select version from meta_build").fetchone()[0]
    con.close()
    limpio = lambda x: None if x is None or (isinstance(x, float) and np.isnan(x)) or pd.isna(x) else (
        x.item() if hasattr(x, "item") else str(x))
    out = {r["cod_indec"]: {k: limpio(v) for k, v in r.items() if k != "cod_indec"} for r in d.to_dict("records")}
    (OUT / "intendencias.json").write_text(json.dumps({"version": version, "m": out}, ensure_ascii=False,
                                                      separators=(",", ":"), default=str), encoding="utf-8")
    print(f"  {len(out)} municipios · warehouse {version}")


def escuelas():
    e = pd.read_csv(PROC / "escuelas_puntos.csv", dtype={"cod_indec": str, "circuito": str, "cue": str},
                    low_memory=False)
    e = e.dropna(subset=["latitud", "longitud"])
    e = e[e.latitud.between(-42, -32) & e.longitud.between(-64, -56)]
    e["k"] = e.cue.astype(str) + "-" + e["anexo"].astype(str)
    e = e.drop_duplicates("k")
    g = gpd.GeoDataFrame({"k": e.k, "n": e.establecimiento_nombre.str.title(), "niv": e.nivel, "mat": e.matricula,
                          "amb": e.ambito, "sec": e.sector},
                         geometry=gpd.points_from_xy(e.longitud, e.latitud), crs=4326)
    return g


def main():
    t0 = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    part = gpd.read_file(GEO / "partidos.gpkg")
    secc = gpd.read_file(GEO / "secciones.gpkg")
    circ = gpd.read_file(GEO / "circuitos.gpkg")
    circ["k"] = circ.cod_indec + "_" + circ.circuito
    circ["m"] = circ.cod_indec
    part["k"], part["n"] = part.cod_indec, part.municipio_nombre
    secc["k"] = secc.seccion_electoral.astype(str)
    esc = escuelas()

    print("resultados…")
    resultados()
    print("territorio y censo…")
    territorio(part, circ)
    censo()
    print("teselas…")
    radios = gpd.read_file(f"zip://{RAIZ / '01_DATOS' / 'raw' / 'geo' / 'radios_2022_pba.zip'}!radios-censales.geojson")
    radios = radios.rename(columns={"LINK": "k"})[["k", "geometry"]]
    print("intendencias…")
    intendencias()
    capas_teselas(part[["k", "n", "geometry"]], secc[["k", "geometry"]], circ[["k", "m", "geometry"]], radios, esc)
    print(f"listo en {time.time() - t0:.0f}s -> {OUT}")


if __name__ == "__main__":
    main()
