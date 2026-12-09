"use client";

import { useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; content: string };

const SUGERENCIAS = [
  "¿Dónde creció más La Libertad Avanza entre 2023 y 2025?",
  "¿Cuáles son los municipios más competitivos para 2027?",
  "Armame un resumen de La Matanza",
  "¿Qué intendentes no pueden reelegir en la tercera sección?",
];

export default function Asistente({ onCerrar, contexto }: { onCerrar: () => void; contexto?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [txt, setTxt] = useState("");
  const [espera, setEspera] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => { fin.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, espera]);

  async function enviar(q: string) {
    const pregunta = q.trim();
    if (!pregunta || espera) return;
    const nuevos: Msg[] = [...msgs, { role: "user", content: pregunta }];
    setMsgs(nuevos); setTxt(""); setEspera(true); setError(null);
    try {
      const r = await fetch("/api/asistente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mensajes: nuevos }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Error");
      setMsgs([...nuevos, { role: "assistant", content: j.texto }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude responder");
      setMsgs(msgs);
      setTxt(pregunta);
    } finally {
      setEspera(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[#E4DFEE] px-5 py-3">
        <div>
          <div className="text-[15px] font-semibold">✦ Preguntale al Atlas</div>
          <div className="text-[11px] text-[#6B6480]">Responde con los datos de la plataforma · IA (Claude)</div>
        </div>
        <button onClick={onCerrar} aria-label="Cerrar" className="rounded-full p-1.5 text-[#6B6480] hover:bg-[#F4F1F9]">✕</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {!msgs.length && (
          <div className="space-y-2">
            <p className="text-[13px] text-[#4A4360]">Preguntá sobre resultados 2005-2025, municipios, intendentes, Censo 2022 o el pronóstico 2027.</p>
            {[...(contexto ? [`Armame un resumen de ${contexto}`] : []), ...SUGERENCIAS].slice(0, 4).map((s) => (
              <button key={s} onClick={() => enviar(s)} className="block w-full rounded-xl border border-[#E4DFEE] px-3 py-2 text-left text-[12.5px] hover:border-[#5B3F99]">{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            <div className={m.role === "user" ? "max-w-[85%] rounded-2xl rounded-br-sm bg-[#5B3F99] px-3.5 py-2 text-[13px] text-white" : "text-[13px] leading-relaxed text-[#1D1631]"}>
              {m.role === "user" ? m.content : <Markdown texto={m.content} />}
            </div>
          </div>
        ))}
        {espera && <div className="text-[12.5px] text-[#6B6480]"><span className="inline-block animate-pulse">Consultando los datos…</span></div>}
        {error && <div className="rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-800">{error}</div>}
        <div ref={fin} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); enviar(txt); }} className="border-t border-[#E4DFEE] p-3">
        <div className="flex gap-2">
          <input value={txt} onChange={(e) => setTxt(e.target.value)} maxLength={2000} placeholder="Escribí tu pregunta…"
            className="flex-1 rounded-xl border border-[#E4DFEE] px-3 py-2 text-sm outline-none focus:border-[#5B3F99]" />
          <button disabled={espera || !txt.trim()} className="rounded-xl bg-[#1D1631] px-4 text-sm font-semibold text-white disabled:opacity-40">Enviar</button>
        </div>
        <p className="mt-1.5 text-[10.5px] text-[#6B6480]">La IA puede equivocarse: verificá los datos importantes en el mapa.</p>
      </form>
    </div>
  );
}

/** Markdown mínimo: títulos, viñetas, tablas y negritas. */
function Markdown({ texto }: { texto: string }) {
  const lineas = texto.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (/^\s*\|/.test(l)) {
      const filas: string[][] = [];
      while (i < lineas.length && /^\s*\|/.test(lineas[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lineas[i])) filas.push(lineas[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(
        <div key={i} className="my-2 overflow-x-auto"><table className="w-full text-[12px]"><tbody>
          {filas.map((f, j) => <tr key={j} className={j === 0 ? "font-semibold" : "border-t border-[#E4DFEE]"}>{f.map((c, k) => <td key={k} className="px-1.5 py-1">{inline(c)}</td>)}</tr>)}
        </tbody></table></div>);
    } else if (/^\s*[-*•] /.test(l)) {
      out.push(<div key={i} className="flex gap-2 pl-1"><span className="text-[#5B3F99]">•</span><span>{inline(l.replace(/^\s*[-*•] /, ""))}</span></div>);
    } else if (/^#{1,4} /.test(l)) {
      out.push(<div key={i} className="mt-2 font-semibold">{inline(l.replace(/^#+ /, ""))}</div>);
    } else if (l.trim()) {
      out.push(<p key={i} className="my-1">{inline(l)}</p>);
    }
  }
  return <>{out}</>;
}

function inline(s: string): React.ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p));
}
