// Gráfico anexado pelo assistente: barras horizontais (comparar itens) ou
// linha (evolução). SVG próprio, sem biblioteca. Dados vêm do servidor,
// montados do resultado real da consulta.
//
// Acessibilidade: legenda quando há 2+ séries, dica ao passar o mouse ou
// focar, e "Ver como tabela" com os mesmos números.

import { useRef, useState } from "react";
import { CORES_SERIES, formatarNumero, tetoDoEixo } from "../../lib/anexosAssistente";

const TEXTO = "rgba(255,255,255,.92)";
const TEXTO_2 = "rgba(255,255,255,.65)";
const GRADE = "rgba(255,255,255,.12)";

function Legenda({ series }) {
  if (series.length < 2) return null;
  return (
    <div className="d-flex flex-wrap gap-3 mb-2" style={{ fontSize: 13, color: TEXTO_2 }}>
      {series.map((s, i) => (
        <span key={s.nome} className="d-inline-flex align-items-center gap-1">
          <span style={{ width: 10, height: 10, borderRadius: 2, background: CORES_SERIES[i] }} aria-hidden="true" />
          {s.nome}
        </span>
      ))}
    </div>
  );
}

// x, y e largura em pixels do container (não do viewBox do SVG).
function Dica({ x, y, titulo, linhas, unidade, largura }) {
  // Fica dentro da área do gráfico: vira para a esquerda perto da borda.
  const esquerda = x > largura - 180;
  return (
    <div
      role="tooltip"
      style={{
        position: "absolute",
        left: esquerda ? undefined : x + 12,
        right: esquerda ? largura - x + 12 : undefined,
        top: Math.max(0, y - 10),
        background: "#1b1b2f",
        border: "1px solid rgba(255,255,255,.2)",
        borderRadius: 6,
        padding: "6px 8px",
        fontSize: 12,
        color: TEXTO,
        pointerEvents: "none",
        whiteSpace: "nowrap",
        zIndex: 2,
      }}
    >
      <div className="fw-semibold mb-1">{titulo}</div>
      {linhas.map((l) => (
        <div key={l.nome} className="d-flex align-items-center gap-2">
          <span style={{ width: 8, height: 8, borderRadius: 2, background: l.cor }} aria-hidden="true" />
          <span style={{ color: TEXTO_2 }}>{l.nome}</span>
          <span className="ms-auto fw-semibold">{formatarNumero(l.valor, unidade)}</span>
        </div>
      ))}
    </div>
  );
}

// Posição em pixels relativa ao container, a partir do mouse ou do foco.
function posicao(caixaRef, e) {
  const caixa = caixaRef.current?.getBoundingClientRect();
  if (!caixa) return { x: 0, y: 0, largura: 0 };
  if (e.clientX !== undefined) return { x: e.clientX - caixa.left, y: e.clientY - caixa.top, largura: caixa.width };
  const alvo = e.currentTarget.getBoundingClientRect();
  return { x: Math.min(caixa.width / 3, 160), y: alvo.top - caixa.top, largura: caixa.width };
}

function Barras({ anexo }) {
  const { rotulos, series, unidade } = anexo;
  const [ativo, setAtivo] = useState(null);
  const [pos, setPos] = useState({ x: 0, y: 0, largura: 0 });
  const caixaRef = useRef(null);
  const teto = tetoDoEixo(series, unidade);
  const grossura = series.length === 1 ? 14 : 8;
  const altLinha = series.length * (grossura + 2) + 10;
  const largura = 640;
  const margemEsq = 150;
  const util = largura - margemEsq - 56;
  const altura = rotulos.length * altLinha + 22;
  const mostrarValores = series.length === 1 && rotulos.length <= 15;

  return (
    <div ref={caixaRef} style={{ position: "relative" }} onMouseLeave={() => setAtivo(null)}>
      <svg viewBox={`0 0 ${largura} ${altura}`} width="100%" role="img" aria-label={anexo.titulo}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={margemEsq + f * util} x2={margemEsq + f * util} y1={0} y2={altura - 18} stroke={GRADE} />
            <text x={margemEsq + f * util} y={altura - 4} fill={TEXTO_2} fontSize="11" textAnchor="middle">
              {formatarNumero(teto * f, unidade)}
            </text>
          </g>
        ))}
        {rotulos.map((rotulo, i) => {
          const y0 = i * altLinha + 5;
          return (
            <g
              key={i}
              tabIndex={0}
              onMouseMove={(e) => {
                setAtivo(i);
                setPos(posicao(caixaRef, e));
              }}
              onFocus={(e) => {
                setAtivo(i);
                setPos(posicao(caixaRef, e));
              }}
              onBlur={() => setAtivo(null)}
              style={{ outline: "none", cursor: "default" }}
            >
              {/* Área de toque maior que a barra. */}
              <rect x={0} y={y0 - 4} width={largura} height={altLinha} fill={ativo === i ? "rgba(255,255,255,.05)" : "transparent"} />
              <text x={margemEsq - 8} y={y0 + (altLinha - 10) / 2 + 4} fill={TEXTO} fontSize="12" textAnchor="end">
                {rotulo.length > 22 ? `${rotulo.slice(0, 21)}…` : rotulo}
              </text>
              {series.map((s, j) => {
                const v = s.valores[i];
                const w = typeof v === "number" ? Math.max(0, (v / teto) * util) : 0;
                const y = y0 + j * (grossura + 2);
                return (
                  <g key={s.nome}>
                    {w > 0 && (
                      <path
                        d={`M${margemEsq},${y} h${Math.max(0, w - 4)} a4,4 0 0 1 4,4 v${grossura - 8} a4,4 0 0 1 -4,4 h${-Math.max(0, w - 4)} z`}
                        fill={CORES_SERIES[j]}
                      />
                    )}
                    {mostrarValores && (
                      <text x={margemEsq + w + 6} y={y + grossura - 3} fill={TEXTO_2} fontSize="11">
                        {formatarNumero(v, unidade)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      {ativo !== null && (
        <Dica
          x={pos.x}
          y={pos.y}
          largura={pos.largura}
          titulo={rotulos[ativo]}
          unidade={unidade}
          linhas={series.map((s, j) => ({ nome: s.nome, valor: s.valores[ativo], cor: CORES_SERIES[j] }))}
        />
      )}
    </div>
  );
}

function Linha({ anexo }) {
  const { rotulos, series, unidade } = anexo;
  const [ativo, setAtivo] = useState(null);
  const [pos, setPos] = useState({ x: 0, y: 0, largura: 0 });
  const caixaRef = useRef(null);
  const largura = 640;
  const altura = 240;
  const m = { esq: 44, dir: 16, topo: 12, base: 34 };
  const util = { w: largura - m.esq - m.dir, h: altura - m.topo - m.base };
  const teto = tetoDoEixo(series, unidade);
  const n = rotulos.length;
  const x = (i) => m.esq + (n === 1 ? util.w / 2 : (i / (n - 1)) * util.w);
  const y = (v) => m.topo + util.h - (v / teto) * util.h;
  const passoRotulo = Math.max(1, Math.ceil(n / 6));

  function aoMover(e) {
    const caixa = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - caixa.left) / caixa.width) * largura;
    const i = n === 1 ? 0 : Math.round(((px - m.esq) / util.w) * (n - 1));
    setAtivo(Math.min(n - 1, Math.max(0, i)));
    setPos(posicao(caixaRef, e));
  }

  return (
    <div ref={caixaRef} style={{ position: "relative" }}>
      <svg
        viewBox={`0 0 ${largura} ${altura}`}
        width="100%"
        role="img"
        aria-label={anexo.titulo}
        onMouseMove={aoMover}
        onMouseLeave={() => setAtivo(null)}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={m.esq} x2={largura - m.dir} y1={y(teto * f)} y2={y(teto * f)} stroke={GRADE} />
            <text x={m.esq - 6} y={y(teto * f) + 4} fill={TEXTO_2} fontSize="11" textAnchor="end">
              {formatarNumero(teto * f, unidade)}
            </text>
          </g>
        ))}
        {rotulos.map((r, i) =>
          i % passoRotulo === 0 || i === n - 1 ? (
            <text
              key={i}
              x={x(i)}
              y={altura - 12}
              fill={TEXTO_2}
              fontSize="11"
              // Pontas alinhadas para dentro: o rótulo não sai do gráfico.
              textAnchor={n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "middle"}
            >
              {r.length > 14 ? `${r.slice(0, 13)}…` : r}
            </text>
          ) : null
        )}
        {ativo !== null && <line x1={x(ativo)} x2={x(ativo)} y1={m.topo} y2={m.topo + util.h} stroke="rgba(255,255,255,.35)" />}
        {series.map((s, j) => {
          const pontos = s.valores.map((v, i) => (typeof v === "number" ? [x(i), y(v)] : null));
          const d = pontos.reduce((acc, p, i) => (p ? `${acc}${acc && pontos[i - 1] ? "L" : "M"}${p[0]},${p[1]}` : acc), "");
          return (
            <g key={s.nome}>
              <path d={d} fill="none" stroke={CORES_SERIES[j]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {pontos.map((p, i) =>
                p && (n <= 20 || ativo === i) ? (
                  <circle key={i} cx={p[0]} cy={p[1]} r={ativo === i ? 5 : 4} fill={CORES_SERIES[j]} stroke="#0c0c16" strokeWidth="2" />
                ) : null
              )}
            </g>
          );
        })}
      </svg>
      {ativo !== null && (
        <Dica
          x={pos.x}
          y={pos.y}
          largura={pos.largura}
          titulo={rotulos[ativo]}
          unidade={unidade}
          linhas={series.map((s, j) => ({ nome: s.nome, valor: s.valores[ativo], cor: CORES_SERIES[j] }))}
        />
      )}
    </div>
  );
}

export default function GraficoAssistente({ anexo }) {
  const [verTabela, setVerTabela] = useState(false);
  return (
    <figure className="rounded-3 p-3 my-2" style={{ background: "rgba(0,0,0,.25)", border: "1px solid rgba(255,255,255,.1)" }}>
      <figcaption className="fw-semibold mb-2" style={{ color: TEXTO }}>{anexo.titulo}</figcaption>
      <Legenda series={anexo.series} />
      {anexo.grafico === "linha" ? <Linha anexo={anexo} /> : <Barras anexo={anexo} />}
      <button type="button" className="btn btn-link btn-sm p-0 mt-1" style={{ color: TEXTO_2 }} onClick={() => setVerTabela((v) => !v)}>
        {verTabela ? "Esconder tabela" : "Ver como tabela"}
      </button>
      {verTabela && (
        <div className="table-responsive mt-2">
          <table className="table table-sm table-dark mb-0">
            <thead>
              <tr>
                <th scope="col"></th>
                {anexo.series.map((s) => <th key={s.nome} scope="col" className="text-end">{s.nome}</th>)}
              </tr>
            </thead>
            <tbody>
              {anexo.rotulos.map((r, i) => (
                <tr key={i}>
                  <th scope="row" className="fw-normal">{r}</th>
                  {anexo.series.map((s) => <td key={s.nome} className="text-end">{formatarNumero(s.valores[i], anexo.unidade)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
