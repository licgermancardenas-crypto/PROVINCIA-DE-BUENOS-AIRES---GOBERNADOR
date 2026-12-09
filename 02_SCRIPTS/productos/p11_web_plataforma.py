r"""Datos de la plataforma web (perfiles, concejo, pronóstico 2027 y sala privada).

Fuentes (sólo lectura):
  - E:\INTENDENTES 2027 PBA\generador\datos\*.json  (perfiles, MAPA DEL PODER, concejo 2025)
  - E:\INTENDENTES 2027 PBA\SUPER_EXCEL_Intendencias_PBA_2027_ATLAS.xlsx  (PROSPECTOS y NOTICIAS con
    los estados y notas que se cargan a mano en el CRM)
  - 03_OUTPUTS\powerbi\datos_2027  (motor de pronóstico 2027 de este repo)

Salidas:
  - 10_PRODUCTOS\web\public\data\plataforma.json   -> pública
  - 10_PRODUCTOS\web\privado\sala.json              -> NO pública: la lee sólo el servidor, con contraseña.
    Está en .gitignore: tiene datos de personas (CRM) y notas internas.

Uso:  python 02_SCRIPTS/productos/p11_web_plataforma.py
"""
from __future__ import annotations

import json
import sys
import unicodedata
from datetime import datetime
from pathlib import Path

import pandas as pd

RAIZ = Path(__file__).resolve().parents[2]
INT = Path(r"E:\INTENDENTES 2027 PBA")
DATOS = INT / "generador" / "datos"
EXCEL = INT / "SUPER_EXCEL_Intendencias_PBA_2027_ATLAS.xlsx"
PB = RAIZ / "03_OUTPUTS" / "powerbi" / "datos_2027"
WEB = RAIZ / "10_PRODUCTOS" / "web"
PUB = WEB / "public" / "data" / "plataforma.json"
PRIV = WEB / "privado" / "sala.json"


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", str(s)).encode("ascii", "ignore").decode().lower()
    return " ".join(s.replace(".", " ").split())


def leer(nombre: str):
    return json.loads((DATOS / nombre).read_text(encoding="utf-8"))


def limpio(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def main() -> None:
    sup = leer("super.json")
    codigos: dict[str, str] = sup["codes"]                    # nombre -> cod_indec
    por_norm = {norm(n): c for n, c in codigos.items()}

    def cod(nombre: str) -> str | None:
        return codigos.get(nombre) or por_norm.get(norm(nombre))

    perfil = leer("perfil.json")
    poder = leer("poder.json")
    r2025 = leer("r2025.json")
    r2023 = leer("r2023.json")

    m: dict[str, dict] = {}
    priv_m: dict[str, dict] = {}
    for nombre, c in codigos.items():
        p = perfil.get(nombre, {})
        q = poder.get(nombre, {})
        x: dict = {}
        if p:
            x["perfil"] = {k: p.get(k) for k in ("edad", "formacion", "bio", "desde", "reel_txt", "vecinos", "area", "dens")}
        if q:
            x["poder"] = {k: q.get(k) for k in ("partido", "rol", "nota", "otros", "gabinete", "concejo", "concejales", "periodos")}
        r25 = r2025.get(nombre.upper()) or next((v for k, v in r2025.items() if norm(k) == norm(nombre)), None)
        if r25:
            x["concejo25"] = {"bancas": [[a, int(b)] for a, b in r25.get("seats", [])],
                              "cabezas": r25.get("heads", []), "listas": r25.get("lists", [])}
        r23 = r2023.get(nombre)
        if r23:
            x["r23"] = {"c": r23.get("c", []), "pct": r23.get("pct")}
        m[c] = x
        if p:
            priv_m[c] = {k: p.get(k) for k in ("score", "nivel", "lectura", "servicios", "sucesores")}

    # columnas de oposición de la hoja MUNICIPIOS (super.json 'mun')
    for fila in sup["mun"]:
        c = cod(fila[1])
        if c:
            priv_m.setdefault(c, {}).update({"oposicion": fila[13], "opositores": fila[14], "tamanio": fila[3]})

    # ------------------------------------------------------------ pronóstico 2027 (motor de este repo)
    motor = pd.read_csv(PB / "fact_motor_2027.csv", dtype={"cod_indec": str})
    escenarios_mun = list(dict.fromkeys(motor["escenario"]))
    for (c, esc), g in motor.groupby(["cod_indec", "escenario"]):
        r = g.iloc[0]
        m.setdefault(c, {}).setdefault("motor", {})[esc] = [round(float(r.pct_peronismo), 2), round(float(r.p_gana_peronismo), 3), r.rango_p]
    prov = pd.read_csv(PB / "escenarios_2027.csv")
    escenarios_prov = [
        {"n": r.escenario, "g": r.grupo, "p10": r.margen_p10, "m": r.margen, "p90": r.margen_p90,
         "p": r.p_gana_peronismo, "mun": int(r.municipios_peronistas)}
        for r in prov.itertuples()
    ]

    # ------------------------------------------------------------ CRM desde el Excel (estados cargados a mano)
    prospectos, noticias = [], []
    if EXCEL.exists():
        import openpyxl
        wb = openpyxl.load_workbook(EXCEL, read_only=True, data_only=True)
        def tabla(hoja: str, encabezado: str):
            filas = list(wb[hoja].iter_rows(values_only=True))
            i = next(j for j, f in enumerate(filas) if f and f[0] == encabezado)
            cab = [limpio(h) for h in filas[i]]
            return [{cab[k]: limpio(v) for k, v in enumerate(f) if k < len(cab) and cab[k]} for f in filas[i + 1:] if f and f[0]]
        for r in tabla("PROSPECTOS", "Municipio"):
            r["cod"] = cod(r["Municipio"])
            prospectos.append(r)
        for r in tabla("NOTICIAS", "Municipio"):
            r["cod"] = cod(r["Municipio"])
            noticias.append(r)
        wb.close()
    else:
        print("AVISO: no está el Super Excel; la sala queda sin CRM", file=sys.stderr)

    version = datetime.now().strftime("%Y%m%d%H%M")
    PUB.write_text(json.dumps({"version": version, "escenarios_mun": escenarios_mun, "escenarios": escenarios_prov, "m": m},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    PRIV.parent.mkdir(exist_ok=True)
    PRIV.write_text(json.dumps({"version": version, "m": priv_m, "prospectos": prospectos, "noticias": noticias},
                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sin = [n for n in codigos if not m.get(codigos[n], {}).get("concejo25")]
    print(f"plataforma.json: {len(m)} municipios ({PUB.stat().st_size // 1024} KB); sin concejo 2025: {len(sin)} {sin[:5]}")
    print(f"sala.json: {len(prospectos)} prospectos, {len(noticias)} noticias ({PRIV.stat().st_size // 1024} KB)")
    print("prospectos sin código:", sum(1 for r in prospectos if not r["cod"]), "| noticias sin código:", sum(1 for r in noticias if not r["cod"]))


if __name__ == "__main__":
    main()
