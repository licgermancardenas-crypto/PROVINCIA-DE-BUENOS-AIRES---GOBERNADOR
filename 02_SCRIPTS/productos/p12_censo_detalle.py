r"""
p12 · Censo 2022 en detalle para la web: edad por quinquenios, rama de actividad, cobertura de salud
y tipo de hogar, por radio censal, circuito y municipio.

El INDEC publica cada variable por radio por separado (no hay cruces edad × sexo), así que la
"pirámide" es la distribución por edad del total, con mujeres y varones aparte.

Entradas: 01_DATOS/interim/censo2022/*.csv (las tablas del censo ya extraídas por etl/06) y
01_DATOS/processed/radio_circuito_2022.csv (reparto radio -> circuito con su peso).

Salidas:
- 01_DATOS/processed/censo2022_detalle_radio.parquet   conteos por radio (también los usa p10).
- 10_PRODUCTOS/web/public/data/censo_detalle.json       por municipio (m) y circuito (c).
- 10_PRODUCTOS/web/public/data/censo_detalle_radio.json por radio (r); la web lo carga sólo al elegir un radio.

Después correr `p10_web_datos.py --solo-censo` para que los indicadores nuevos lleguen al mapa.
"""
from __future__ import annotations

import json
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

RAIZ = Path(__file__).resolve().parents[2]
INTERIM = RAIZ / "01_DATOS" / "interim" / "censo2022"
PROC = RAIZ / "01_DATOS" / "processed"
OUT = RAIZ / "10_PRODUCTOS" / "web" / "public" / "data"

# quinquenios del INDEC (cod 1 = 0-4 … 17 = 80-84 …); de 80 en adelante va junto
EDADES = [f"{a}-{a + 4}" for a in range(0, 80, 5)] + ["80+"]
RAMAS = [  # nombre, letras del INDEC (cod_categoria de PERSONA_LETRA)
    ("Agro y minería", [1, 2]),
    ("Industria", [3]),
    ("Electricidad, gas y agua", [4, 5]),
    ("Construcción", [6]),
    ("Comercio", [7]),
    ("Transporte y comunicaciones", [8, 10]),
    ("Gastronomía y hotelería", [9]),
    ("Finanzas, inmobiliarias y profesionales", [11, 12, 13, 14]),
    ("Administración pública y seguridad", [15]),
    ("Enseñanza", [16]),
    ("Salud y servicios sociales", [17]),
    ("Servicio doméstico", [20]),
    ("Otros servicios", [18, 19, 21]),
]
HOGARES = [  # tipo de hogar (HOGAR_TIPHOGAR)
    ("Unipersonal", [1]),
    ("Pareja sola", [2, 5, 9]),
    ("Pareja con hijos", [3, 6, 10]),
    ("Monoparental", [4, 7, 11]),
    ("Otros (sin núcleo)", [8, 12, 13]),
]
SALUD = [("Obra social o prepaga", [1]), ("Sólo plan estatal", [2]), ("Sin cobertura", [3])]
VARIABLES = ["PERSONA_EDADQUI", "PERSONA_P02", "PERSONA_LETRA", "PERSONA_P19", "HOGAR_TIPHOGAR"]


def conteos() -> pd.DataFrame:
    destino = PROC / "censo2022_detalle_radio.parquet"
    archivos = [str(p).replace("\\", "/") for p in sorted(INTERIM.glob("*.csv"))]
    assert archivos, f"faltan las tablas del censo en {INTERIM}: correr etl/06 primero"
    lista = ", ".join(f"'{v}'" for v in VARIABLES)
    con = duckdb.connect()
    con.execute("SET memory_limit='1500MB'")
    c = con.execute(f"""
        SELECT codigo, cod_variable, CAST(cod_categoria AS INTEGER) AS cat, SUM(cantidad)::BIGINT AS n
        FROM read_csv({archivos}, header=true, union_by_name=true,
                      types={{'codigo':'VARCHAR','cod_categoria':'VARCHAR','cantidad':'BIGINT'}})
        WHERE cod_variable IN ({lista})
        GROUP BY ALL
    """).df()
    faltan = set(VARIABLES) - set(c.cod_variable)
    assert not faltan, f"variables que no aparecen: {faltan}"

    w = c.assign(col=c.cod_variable + "__" + c.cat.astype(str)).pivot_table(
        index="codigo", columns="col", values="n", aggfunc="sum", fill_value=0)
    col = lambda v, cats: w[[f"{v}__{x}" for x in cats if f"{v}__{x}" in w.columns]].sum(axis=1)  # noqa: E731
    d = pd.DataFrame(index=w.index)
    for i, e in enumerate(EDADES):
        d[f"edad_{i:02d}"] = col("PERSONA_EDADQUI", [i + 1] if i < 16 else range(17, 23))
    d["mujeres_d"] = col("PERSONA_P02", [1])
    d["varones_d"] = col("PERSONA_P02", [2])
    for i, (_, cats) in enumerate(RAMAS):
        d[f"rama_{i:02d}"] = col("PERSONA_LETRA", cats)
    for i, (_, cats) in enumerate(HOGARES):
        d[f"hog_{i:02d}"] = col("HOGAR_TIPHOGAR", cats)
    for i, (_, cats) in enumerate(SALUD):
        d[f"salud_{i:02d}"] = col("PERSONA_P19", cats)
    d = d.astype("int64").reset_index()
    d.to_parquet(destino, index=False)
    print(f"  {len(d):,} radios · población {d[[c for c in d if c.startswith('edad_')]].sum().sum():,}")
    return d


def agregar(d: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    rc = pd.read_csv(PROC / "radio_circuito_2022.csv", dtype={"codigo": str, "circuito": str, "cod_indec": str})
    num = [c for c in d.columns if c != "codigo"]
    x = rc.merge(d, on="codigo")
    x[num] = x[num].mul(x.peso, axis=0)
    x["k"] = x.cod_indec + "_" + x.circuito
    circ = x.groupby("k")[num].sum()
    mun = x.groupby("cod_indec")[num].sum()
    return circ, mun


def a_json(t: pd.DataFrame) -> dict:
    grupos = {"e": "edad_", "r": "rama_", "h": "hog_", "s": "salud_"}
    out = {}
    for k, fila in t.round(0).astype("int64").iterrows():
        o = {g: [int(fila[c]) for c in t.columns if c.startswith(p)] for g, p in grupos.items()}
        o["v"] = [int(fila.mujeres_d), int(fila.varones_d)]
        out[k] = o
    return out


def main() -> None:
    d = conteos()
    circ, mun = agregar(d)
    meta = {"edades": EDADES, "ramas": [n for n, _ in RAMAS], "hogares": [n for n, _ in HOGARES],
            "salud": [n for n, _ in SALUD]}
    sep = (",", ":")
    (OUT / "censo_detalle.json").write_text(json.dumps(
        {**meta, "m": a_json(mun), "c": a_json(circ)}, ensure_ascii=False, separators=sep), encoding="utf-8")
    (OUT / "censo_detalle_radio.json").write_text(json.dumps(
        {"r": a_json(d.set_index("codigo"))}, separators=sep), encoding="utf-8")
    # control: la población por edad tiene que coincidir con la de sexo
    e = mun[[c for c in mun if c.startswith("edad_")]].sum(axis=1)
    dif = (e - mun.mujeres_d - mun.varones_d).abs().max()
    print(f"  municipios {len(mun)} · circuitos {len(circ)} · máx. diferencia edad vs. sexo: {dif:.0f}")
    print(f"  provincia: {e.sum():,.0f} personas · 65+ {mun[['edad_13', 'edad_14', 'edad_15', 'edad_16']].sum().sum() / e.sum():.1%}")
    for f in ("censo_detalle.json", "censo_detalle_radio.json"):
        print(f"  {f}: {(OUT / f).stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    np.seterr(all="ignore")
    main()
