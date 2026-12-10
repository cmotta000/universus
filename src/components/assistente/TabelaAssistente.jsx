// Planilha anexada pelo assistente: prévia das primeiras linhas e botão
// para baixar o CSV completo (abre no Excel e no Google Planilhas).

import { baixarCsv, formatarNumero } from "../../lib/anexosAssistente";

const PREVIA = 15;

export default function TabelaAssistente({ anexo }) {
  const { titulo, colunas, linhas, total, arquivo } = anexo;
  const cortada = total > linhas.length;
  // Coluna numérica (todos os valores preenchidos são números): alinha à direita.
  const numerica = colunas.map((_, j) => {
    const vals = linhas.map((l) => l[j]).filter((v) => v !== null && v !== undefined);
    return vals.length > 0 && vals.every((v) => typeof v === "number");
  });
  return (
    <figure className="rounded-3 p-3 my-2" style={{ background: "rgba(0,0,0,.25)", border: "1px solid rgba(255,255,255,.1)" }}>
      <div className="d-flex justify-content-between align-items-center gap-2 mb-2 flex-wrap">
        <figcaption className="fw-semibold text-white mb-0">
          {titulo} <small className="fw-normal" style={{ color: "rgba(255,255,255,.65)" }}>({linhas.length} linhas)</small>
        </figcaption>
        <button type="button" className="btn btn-sm btn-success" onClick={() => baixarCsv(arquivo, colunas, linhas)}>
          <i className="fas fa-file-csv me-1" aria-hidden="true"></i>
          Baixar planilha (CSV)
        </button>
      </div>
      <div className="table-responsive">
        <table className="table table-sm table-dark table-striped mb-0" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              {colunas.map((c, j) => (
                <th key={c.campo} scope="col" className={numerica[j] ? "text-end" : ""}>{c.nome}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.slice(0, PREVIA).map((l, i) => (
              <tr key={i}>
                {l.map((v, j) => (
                  <td key={j} className={numerica[j] ? "text-end" : ""}>
                    {typeof v === "number" ? formatarNumero(v) : v === null ? "—" : String(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(linhas.length > PREVIA || cortada) && (
        <small className="d-block mt-1" style={{ color: "rgba(255,255,255,.65)" }}>
          Mostrando {Math.min(PREVIA, linhas.length)} de {total} linhas. A planilha baixada traz {linhas.length}.
        </small>
      )}
    </figure>
  );
}
