// src/components/resultados/ChanceAcerto.jsx
//
// ADR 0007. Chance de acerto de cada aluno em cada pergunta, SO para o
// professor (dono ou com quem a sala foi compartilhada). Os numeros vem
// do snapshot gravado quando o aluno abriu a tentativa
// (public.probabilidade_acerto_sala) - nunca sao recalculados depois.
//
// E uma estimativa estatistica, nao nota nem avaliacao do aluno: por isso
// a faixa sempre vem com texto e icone (nao so cor), o selo diz de onde
// veio o numero e o percentual so aparece quando a calibracao com alunos
// reais e boa (exibir_percentual); senao fica so a faixa.

import { CORES } from "../ui/formato";
import { formatarChance, previstoVsReal } from "../../lib/chanceAcerto";

export const AVISO_CHANCE =
  "Estimativa estatística a partir do histórico do aluno e da pergunta; não é nota.";

const FAIXAS = {
  baixa: { icone: "▼", texto: "baixa", cor: CORES.vermelho },
  media: { icone: "■", texto: "média", cor: "#f59e0b" },
  alta: { icone: "▲", texto: "alta", cor: CORES.verde },
};

export function SeloOrigem({ origem }) {
  if (origem === "v2-experimental") {
    return (
      <span className="badge" style={{ background: "rgba(245,158,11,.25)", color: "#fff" }}>
        🧪 v2 em validação
      </span>
    );
  }

  return (
    <span className="badge" style={{ background: "rgba(148,163,184,.25)", color: "#fff" }}>
      {origem === "v2" ? "estimativa v2" : "estimativa v1"}
    </span>
  );
}

export function FaixaChance({ linha }) {
  const faixa = FAIXAS[linha.faixa] ?? FAIXAS.media;
  const valor = linha.exibir_percentual && linha.p_acerto != null
    ? `${Math.round(Number(linha.p_acerto) * 100)}%`
    : null;

  return (
    <span className="small fw-semibold" style={{ color: faixa.cor }}>
      {faixa.icone} {faixa.texto}
      {valor && <span className="ms-1">({valor})</span>}
    </span>
  );
}

function rotuloResultado(resultado) {
  return {
    acertou: "✅ acertou",
    errou: "❌ errou",
    pulou: "⏭️ pulou",
    nao_iniciou: "ainda não começou",
  }[resultado] ?? "aguardando";
}

// Painel de uma pergunta. `estado`: "carregando" | "erro" | "ok".
export function PainelChanceAcerto({ linhas = [], estado = "ok" }) {
  if (estado === "carregando") {
    return <p className="small text-light mb-0 mt-3">Carregando a chance de acerto…</p>;
  }

  if (estado === "erro") {
    return (
      <p className="small mb-0 mt-3" style={{ color: CORES.apagado }}>
        Não foi possível carregar a chance de acerto agora. O restante da sala continua válido.
      </p>
    );
  }

  if (linhas.length === 0) {
    return (
      <p className="small mb-0 mt-3" style={{ color: CORES.apagado }}>
        Ainda não há estimativa para esta pergunta: a sala não tem turma nem alunos.
      </p>
    );
  }

  const ordenadas = [...linhas].sort((a, b) => Number(a.p_acerto) - Number(b.p_acerto));
  const exibirPercentual = ordenadas.every((l) => l.exibir_percentual);
  // Média de quem está na lista (antes e depois juntos).
  const media = ordenadas.reduce((t, l) => t + Number(l.p_acerto), 0) / ordenadas.length;
  const temPrevia = ordenadas.some((l) => l.previa);
  const temFoto = ordenadas.some((l) => !l.previa);
  const comparacao = previstoVsReal(ordenadas);

  return (
    <section className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,.08)" }}
             aria-label="Chance de acerto">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <span className="text-white small fw-semibold" title={AVISO_CHANCE}>
          Chance de acerto ⓘ
        </span>
        <SeloOrigem origem={ordenadas[0].origem} />
        <span className="small text-light">
          Média esperada da turma: {formatarChance(media, exibirPercentual)}
        </span>
      </div>

      {comparacao && (
        <p className="small mb-2" style={{ color: comparacao.grande ? "#f59e0b" : CORES.apagado }}>
          {comparacao.grande && "⚠️ "}
          Previsto × real ({comparacao.n} {comparacao.n === 1 ? "resposta" : "respostas"}):{" "}
          {formatarChance(comparacao.previsto, exibirPercentual)} × {Math.round(comparacao.real * 100)}% de acerto
          {comparacao.grande && " — diferença grande"}
        </p>
      )}

      <ul className="list-unstyled mb-1 small">
        {ordenadas.map((linha) => (
          <li key={`${linha.aluno_id}-${linha.pergunta_id}`}
              className="d-flex flex-wrap align-items-center gap-2 py-1">
            <span className="text-white" style={{ minWidth: "140px" }}>{linha.nome}</span>
            <FaixaChance linha={linha} />
            {linha.previa && (
              <span className="badge" style={{ background: "rgba(59,130,246,.25)", color: "#fff" }}
                    title="Calculada agora com o histórico do aluno. Quando ele começar a tentativa, vale a foto tirada nesse momento.">
                prévia
              </span>
            )}
            {linha.cold_start && (
              <span className="badge" style={{ background: "rgba(148,163,184,.2)", color: "#fff" }}
                    title="O aluno ainda não tinha respostas: a estimativa partiu da média da turma.">
                sem histórico
              </span>
            )}
            <span style={{ color: CORES.apagado }}>{rotuloResultado(linha.resultado)}</span>
          </li>
        ))}
      </ul>

      {temPrevia && temFoto && (
        <p className="mb-1" style={{ color: CORES.apagado, fontSize: ".75rem" }}>
          Antes de começar: prévia calculada agora. Depois de começar: a chance registrada no início
          da tentativa, com o resultado ao lado.
        </p>
      )}
      <p className="mb-0" style={{ color: CORES.apagado, fontSize: ".75rem" }}>{AVISO_CHANCE}</p>
    </section>
  );
}

// Fonte da estimativa na sala (so o dono troca). A v2 promovida nao
// aparece aqui: a troca para ela e configuracao no banco (ADR 0007).
export function SeletorFonteChance({ origem, onTrocar, desabilitado }) {
  const experimental = origem === "v2-experimental";

  return (
    <label className="d-flex align-items-center gap-2 small text-light mb-0">
      <input
        type="checkbox"
        className="form-check-input mt-0"
        checked={experimental}
        disabled={desabilitado || origem === "v2"}
        onChange={(e) => onTrocar(e.target.checked ? "v2_experimental" : "v1")}
      />
      Exibir v2 (experimental) na chance de acerto
    </label>
  );
}
