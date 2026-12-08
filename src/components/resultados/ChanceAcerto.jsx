// src/components/resultados/ChanceAcerto.jsx
//
// ADR 0007. Chance de acerto de cada aluno em cada pergunta, SO para o
// professor (dono ou com quem a sala foi compartilhada). O aluno nunca ve.
//
// Leitura em duas colunas, sempre em %:
//   ANTES  = chance prevista antes de o aluno responder (foto do inicio da
//            tentativa; ou previa calculada agora, se ele nao comecou);
//   DEPOIS = o que aconteceu (acertou / errou / pulou / ainda nao).
// Em cima, a media prevista da turma contra o acerto real da pergunta.
// E uma estimativa estatistica, nao nota: a cor vem sempre com o numero.

import { CORES } from "../ui/formato";
import { PESO_SUAVIZACAO, formatarChance, leituraDiferenca, previstoVsReal, resumoPorAluno } from "../../lib/chanceAcerto";

export const AVISO_CHANCE =
  "Estimativa a partir do histórico do aluno e da pergunta; não é nota.";

const AMARELO = "#f59e0b";

function corDaChance(p) {
  return p < 0.4 ? CORES.vermelho : p < 0.7 ? AMARELO : CORES.verde;
}

export function SeloOrigem({ origem }) {
  const texto = {
    "v2-experimental": "modelo de ML (em validação)",
    v2: "modelo de ML",
  }[origem] ?? "pelo nível de cada aluno";

  return (
    <span className="badge" style={{ background: "rgba(139,92,246,.3)", color: "#fff", fontSize: ".8rem" }}>
      {texto}
    </span>
  );
}

function BarraChance({ p }) {
  const cor = corDaChance(p);

  return (
    <div className="d-flex align-items-center gap-2">
      <div style={{ width: "110px", height: "10px", borderRadius: "5px", background: "rgba(255,255,255,.12)" }}
           aria-hidden="true">
        <div style={{ width: `${Math.round(p * 100)}%`, height: "100%", borderRadius: "5px", background: cor }} />
      </div>
      <span className="fw-bold" style={{ color: cor, fontSize: "1.05rem", minWidth: "3.2rem" }}>
        {formatarChance(p)}
      </span>
    </div>
  );
}

const RESULTADOS = {
  acertou: { texto: "✅ Acertou", cor: CORES.verde },
  errou: { texto: "❌ Errou", cor: CORES.vermelho },
  pulou: { texto: "⏭️ Pulou", cor: "#cbd5e1" },
  nao_iniciou: { texto: "⏳ Ainda não começou", cor: "#cbd5e1" },
};

// Dica (title) com o numero suavizado, para quem quiser o detalhe.
function dicaDiferenca(diferenca) {
  const pp = Math.round(diferenca * 100);
  return `Diferença suavizada: ${pp > 0 ? "+" : ""}${pp} p.p. Com poucas respostas o valor fica perto de zero (conta como se houvesse mais ${PESO_SUAVIZACAO} respostas no ritmo previsto).`;
}

// Marcador discreto da diferenca: mesma cor neutra e tamanho pequeno em
// todos os niveis, para nao chamar atencao no telao. O texto fica na dica.
const COR_DISCRETA = "#94a3b8";

function MarcadorDiferenca({ diferenca }) {
  const leitura = leituraDiferenca(diferenca);
  if (!leitura) return <span style={{ color: COR_DISCRETA }} aria-hidden="true">·</span>;

  const dica = `${leitura.texto}. ${dicaDiferenca(diferenca)}`;
  return (
    <span style={{ color: COR_DISCRETA, fontSize: ".85rem" }} title={dica} aria-label={leitura.texto}>
      {leitura.simbolo}
    </span>
  );
}

function Resultado({ resultado }) {
  const r = RESULTADOS[resultado] ?? { texto: "⏳ Ainda não respondeu", cor: "#cbd5e1" };
  return <span className="fw-semibold" style={{ color: r.cor }}>{r.texto}</span>;
}

// Painel de uma pergunta. `estado`: "carregando" | "erro" | "ok".
export function PainelChanceAcerto({ linhas = [], estado = "ok" }) {
  if (estado === "carregando") {
    return <p className="text-light mb-0 mt-3">Carregando a chance de acerto…</p>;
  }

  if (estado === "erro") {
    return (
      <p className="text-light mb-0 mt-3">
        Não foi possível carregar a chance de acerto agora. O restante da sala continua válido.
      </p>
    );
  }

  if (linhas.length === 0) {
    return (
      <p className="text-light mb-0 mt-3">
        Ainda não há estimativa para esta pergunta: a sala não tem turma nem alunos.
      </p>
    );
  }

  const ordenadas = [...linhas].sort((a, b) => Number(a.p_acerto) - Number(b.p_acerto));
  const media = ordenadas.reduce((t, l) => t + Number(l.p_acerto), 0) / ordenadas.length;
  const comparacao = previstoVsReal(ordenadas);

  return (
    <section className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,.12)" }}
             aria-label="Chance de acerto">
      <div className="d-flex flex-wrap align-items-baseline gap-3 mb-2">
        <span className="text-white fw-bold" title={AVISO_CHANCE}>Chance de acerto</span>
        <span className="text-white">
          Prevista: <strong style={{ color: corDaChance(media) }}>{formatarChance(media)}</strong>
        </span>
        {comparacao && (
          <span className="text-white">
            Real: <strong style={{ color: corDaChance(comparacao.real) }}>{formatarChance(comparacao.real)}</strong>
            {" "}de acerto
          </span>
        )}
        {comparacao && <MarcadorDiferenca diferenca={comparacao.diferenca} />}
      </div>

      <div className="table-responsive">
        <table className="table table-sm table-borderless align-middle mb-0"
               style={{ "--bs-table-bg": "transparent", color: "#fff" }}>
          <thead>
            <tr style={{ color: "#cbd5e1", fontSize: ".8rem", textTransform: "uppercase" }}>
              <th className="fw-semibold" style={{ color: "inherit" }}>Aluno</th>
              <th className="fw-semibold" style={{ color: "inherit" }}>Antes · chance prevista</th>
              <th className="fw-semibold" style={{ color: "inherit" }}>Depois · resultado</th>
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((linha) => (
              <tr key={`${linha.aluno_id}-${linha.pergunta_id}`}>
                <td className="text-white">
                  {linha.nome}
                  {linha.cold_start && (
                    <span className="ms-2 small" style={{ color: "#cbd5e1" }}
                          title="O aluno ainda não tinha respostas: a estimativa partiu da média da turma.">
                      (sem histórico)
                    </span>
                  )}
                </td>
                <td><BarraChance p={Number(linha.p_acerto)} /></td>
                <td><Resultado resultado={linha.resultado} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Quiz inteiro, por aluno: chance prevista (antes) x acerto real (depois).
export function ComparativoAlunos({ linhas = [], estado = "ok" }) {
  if (estado !== "ok" || linhas.length === 0) return null;

  const alunos = resumoPorAluno(linhas);

  return (
    <div className="table-responsive mt-2">
      <table className="table table-sm table-borderless align-middle mb-0"
             style={{ "--bs-table-bg": "transparent", color: "#fff" }}
             aria-label="Comparativo por aluno">
        <thead>
          <tr style={{ color: "#cbd5e1", fontSize: ".8rem", textTransform: "uppercase" }}>
            <th className="fw-semibold" style={{ color: "inherit" }}>Aluno</th>
            <th className="fw-semibold" style={{ color: "inherit" }}>Antes · chance prevista no quiz</th>
            <th className="fw-semibold" style={{ color: "inherit" }}>Depois · acerto real</th>
            <th className="fw-semibold" style={{ color: "inherit" }}
                title="Seta discreta: ≈ dentro do previsto; ↑/↓ um pouco acima/abaixo; ↑↑/↓↓ acima/abaixo. Passe o mouse para o detalhe.">
              <span aria-hidden="true">±</span><span className="visually-hidden">Comparação com o previsto</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {alunos.map((a) => {
            return (
              <tr key={a.aluno_id}>
                <td className="text-white fw-semibold">{a.nome}</td>
                <td><BarraChance p={a.previsto} /></td>
                <td>
                  {a.real == null ? (
                    <span className="fw-semibold" style={{ color: "#cbd5e1" }}>
                      {a.previa ? "⏳ Ainda não começou" : "⏳ Ainda não respondeu"}
                    </span>
                  ) : (
                    <span>
                      <strong style={{ color: corDaChance(a.real), fontSize: "1.05rem" }}>{formatarChance(a.real)}</strong>
                      <span className="ms-2 small" style={{ color: "#cbd5e1" }}>
                        ({Math.round(a.real * a.respondidas)} de {a.respondidas})
                      </span>
                    </span>
                  )}
                </td>
                <td><MarcadorDiferenca diferenca={a.diferenca} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Fonte da estimativa na sala (so o dono troca). Padrao: o modelo de ML
// ativo (v2, 20261211140000); desmarcando, volta para a estimativa pelo
// nivel do aluno (v1).
export function SeletorFonteChance({ origem, onTrocar, desabilitado }) {
  const modelo = origem !== "v1";

  return (
    <label className="d-flex align-items-center gap-2 small text-light mb-0">
      <input
        type="checkbox"
        className="form-check-input mt-0"
        checked={modelo}
        disabled={desabilitado}
        onChange={(e) => onTrocar(e.target.checked ? "v2" : "v1")}
      />
      Chance pelo modelo de ML
    </label>
  );
}
