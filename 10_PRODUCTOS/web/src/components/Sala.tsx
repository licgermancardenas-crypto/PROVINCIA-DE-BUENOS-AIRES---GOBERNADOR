"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Sala as Datos } from "@/lib/plataforma";
import Asistente from "./Asistente";

type Vista = "prospectos" | "noticias" | "oportunidad";
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Sala() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [estado, setEstado] = useState<"cargando" | "login" | "listo">("cargando");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>("prospectos");
  const [q, setQ] = useState("");
  const [prioridad, setPrioridad] = useState("");
  const [chat, setChat] = useState(false);

  const cargar = useCallback(async () => {
    const r = await fetch("/api/sala/datos", { cache: "no-store" });
    if (r.ok) { setDatos(await r.json()); setEstado("listo"); } else setEstado("login");
  }, []);
  useEffect(() => {
    let vivo = true;
    fetch("/api/sala/datos", { cache: "no-store" }).then(async (r) => {
      if (!vivo) return;
      if (r.ok) { setDatos(await r.json()); setEstado("listo"); } else setEstado("login");
    });
    return () => { vivo = false; };
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const r = await fetch("/api/sala/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave }) });
    if (r.ok) { setClave(""); cargar(); } else setError((await r.json().catch(() => ({}))).error ?? "No se pudo entrar");
  }
  async function salir() {
    await fetch("/api/sala/salir", { method: "POST" });
    setDatos(null); setEstado("login");
  }

  const prospectos = useMemo(() => (datos?.prospectos ?? []).filter((r) =>
    (!q || norm(Object.values(r).join(" ")).includes(norm(q))) && (!prioridad || r.Prioridad === prioridad)), [datos, q, prioridad]);
  const noticias = useMemo(() => (datos?.noticias ?? []).filter((r) => !q || norm(`${r.Municipio} ${r.Titular} ${r.Medio}`).includes(norm(q))), [datos, q]);
  const oport = useMemo(() => Object.entries(datos?.m ?? {}).map(([k, v]) => ({ k, mun: datos?.prospectos.find((p) => p.cod === k)?.Municipio ?? k, ...v }))
    .filter((r) => !q || norm(`${r.mun} ${r.lectura} ${r.opositores}`).includes(norm(q))).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), [datos, q]);

  if (estado === "cargando") return <div className="grid min-h-screen place-items-center bg-[#1D1631] text-white/70">Cargando…</div>;

  if (estado === "login") return (
    <div className="grid min-h-screen place-items-center bg-[#1D1631] p-4">
      <form onSubmit={entrar} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#5B3F99]">Atlas PBA</div>
        <h1 className="mt-1 text-xl font-semibold">Sala privada</h1>
        <p className="mt-1 text-[13px] text-[#6B6480]">Prospectos, seguimiento de contactos y noticias por municipio. Acceso con contraseña.</p>
        <input type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="Contraseña"
          className="mt-4 w-full rounded-xl border border-[#E4DFEE] px-3 py-2.5 text-sm outline-none focus:border-[#5B3F99]" />
        {error && <p className="mt-2 text-[12.5px] text-rose-700">{error}</p>}
        <button className="mt-4 w-full rounded-xl bg-[#1D1631] py-2.5 text-sm font-semibold text-white">Entrar</button>
        <Link href="/" className="mt-3 block text-center text-[12px] text-[#5B3F99] hover:underline">← Volver al mapa</Link>
      </form>
    </div>
  );

  const prioridades = [...new Set((datos?.prospectos ?? []).map((r) => String(r.Prioridad ?? "")).filter(Boolean))];
  return (
    <div className="min-h-screen bg-[#F4F1F9] text-[#1D1631]">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-[#1D1631] px-5 py-3 text-white">
        <Link href="/" className="text-[15px] font-semibold">Atlas PBA <span className="font-normal text-white/60">· Sala privada</span></Link>
        <div className="ml-4 flex gap-1 rounded-lg bg-white/10 p-1">
          {([["prospectos", `Prospectos (${datos?.prospectos.length})`], ["noticias", `Noticias (${datos?.noticias.length})`], ["oportunidad", "Oportunidades"]] as [Vista, string][]).map(([v, t]) => (
            <button key={v} onClick={() => setVista(v)} className={`rounded-md px-3 py-1 text-[13px] ${vista === v ? "bg-white text-[#1D1631]" : "text-white/80 hover:text-white"}`}>{t}</button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar municipio, nombre, fuerza…"
          className="min-w-[220px] flex-1 rounded-lg bg-white/95 px-3 py-1.5 text-sm text-[#1D1631] outline-none" />
        {vista === "prospectos" && (
          <select value={prioridad} onChange={(e) => setPrioridad(e.target.value)} className="rounded-lg bg-white/95 px-2 py-1.5 text-sm text-[#1D1631]">
            <option value="">Toda prioridad</option>{prioridades.map((p) => <option key={p}>{p}</option>)}
          </select>
        )}
        <button onClick={() => setChat((v) => !v)} className="rounded-lg bg-[#E0A526] px-3 py-1.5 text-sm font-semibold text-[#1D1631]">✦ Asistente</button>
        <button onClick={salir} className="text-[12.5px] text-white/70 hover:text-white">Salir</button>
      </header>
      <p className="px-5 pt-3 text-[11.5px] text-[#6B6480]">Datos internos del CRM (Super Excel Intendencias, base {datos?.version}). Las menciones 2027 y los titulares son especulación periodística sin verificar. No compartir fuera del equipo.</p>
      <main className="p-5">
        {vista === "prospectos" && (
          <Tabla filas={prospectos} cols={["Municipio", "Nombre", "Espacio / fuerza", "Rol", "Prioridad", "Por qué está", "Estado contacto", "Próximo paso", "Fecha próximo paso", "Notas"]} />
        )}
        {vista === "noticias" && (
          <div className="space-y-1.5">
            {noticias.slice(0, 300).map((n, i) => (
              <div key={i} className="flex gap-3 rounded-lg bg-white px-3 py-2 text-[13px]">
                <span className="w-36 shrink-0 font-medium">{n.Municipio}</span>
                <span className="w-24 shrink-0 tabular-nums text-[#6B6480]">{n.Fecha}</span>
                {n.Link ? <a href={n.Link} target="_blank" rel="noreferrer noopener" className="flex-1 hover:underline">{n.Titular}</a> : <span className="flex-1">{n.Titular}</span>}
                <span className="shrink-0 text-[#6B6480]">{n.Medio}</span>
              </div>
            ))}
            {noticias.length > 300 && <p className="text-[12px] text-[#6B6480]">Mostrando 300 de {noticias.length}; afiná la búsqueda.</p>}
          </div>
        )}
        {vista === "oportunidad" && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {oport.map((o) => (
              <div key={o.k} className="rounded-xl bg-white p-4 text-[12.5px] shadow-sm">
                <div className="flex items-baseline justify-between"><span className="text-[15px] font-semibold">{o.mun}</span>
                  <span className="rounded-full bg-[#F4F1F9] px-2 py-0.5 text-[11px] font-semibold">{o.nivel} · {o.score}</span></div>
                <div className="text-[11px] text-[#6B6480]">{o.tamanio}</div>
                {o.lectura && <p className="mt-2 leading-snug">{o.lectura}</p>}
                {o.oposicion && <p className="mt-2 leading-snug text-[#4A4360]"><b>Oposición esperable:</b> {o.oposicion}</p>}
                {o.opositores && <p className="mt-1 leading-snug text-[#4A4360]"><b>Nombres:</b> {o.opositores}</p>}
                {o.servicios && <p className="mt-1 leading-snug text-[#6B6480]">{o.servicios}</p>}
              </div>
            ))}
          </div>
        )}
      </main>
      {chat && (
        <div className="fixed bottom-4 right-4 top-16 z-20 flex w-[420px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl max-sm:left-4 max-sm:w-auto">
          <Asistente onCerrar={() => setChat(false)} />
        </div>
      )}
    </div>
  );
}

function Tabla({ filas, cols }: { filas: Record<string, unknown>[]; cols: string[] }) {
  const [n, setN] = useState(100);
  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
      <table className="w-full text-[12.5px]">
        <thead className="bg-[#F4F1F9] text-left text-[11px] uppercase tracking-wide text-[#6B6480]">
          <tr>{cols.map((c) => <th key={c} className="px-3 py-2 font-semibold">{c}</th>)}</tr>
        </thead>
        <tbody>
          {filas.slice(0, n).map((f, i) => (
            <tr key={i} className="border-t border-[#E4DFEE] align-top">
              {cols.map((c) => <td key={c} className="max-w-[320px] px-3 py-1.5">{String(f[c] ?? "")}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between px-3 py-2 text-[12px] text-[#6B6480]">
        <span>{Math.min(n, filas.length)} de {filas.length}</span>
        {n < filas.length && <button onClick={() => setN(n + 200)} className="font-medium text-[#5B3F99] hover:underline">Ver más</button>}
      </div>
    </div>
  );
}
