// Assistente do professor: perguntas em linguagem natural sobre as turmas,
// os quizzes aplicados e os alunos. As respostas vêm da edge function
// assistente-professor, que só consulta dados deste professor.

import { useEffect, useRef, useState } from "react";
import {
  conversaSalva,
  limparConversa,
  perguntarAssistente,
  salvarConversa,
} from "../lib/assistente";
import { blocosMarkdown, trechosNegrito } from "../lib/markdownSimples";
import GraficoAssistente from "../components/assistente/GraficoAssistente";
import TabelaAssistente from "../components/assistente/TabelaAssistente";

const SUGESTOES = [
  "Como foi minha última turma?",
  "Quais alunos precisam de atenção?",
  "Gráfico dos assuntos que a turma mais erra",
  "Gráfico da evolução da turma por quiz",
  "Planilha com as respostas do último quiz",
  "Quem não terminou ou não jogou os quizzes?",
  "O que significa a chance de acerto?",
];

const NOMES_CONSULTA = {
  visao_geral: "turmas e quizzes",
  listar_alunos: "alunos",
  desempenho_por_topico: "assuntos",
  historico_aluno: "histórico do aluno",
  perguntas_mais_erradas: "perguntas",
  evolucao: "evolução",
  engajamento: "engajamento",
  comparar_turmas: "turmas",
  distribuicao_notas: "distribuição das notas",
  respostas_detalhadas: "respostas",
  buscar_ajuda: "base de ajuda",
};

function Linha({ texto }) {
  return trechosNegrito(texto).map((t, i) =>
    typeof t === "string" ? <span key={i}>{t}</span> : <strong key={i}>{t.negrito}</strong>
  );
}

function TextoMarkdown({ texto }) {
  return blocosMarkdown(texto).map((b, i) => {
    if (b.tipo === "h") return <h6 key={i} className="fw-bold mt-2 mb-1"><Linha texto={b.texto} /></h6>;
    if (b.tipo === "ul" || b.tipo === "ol") {
      const Lista = b.tipo;
      return (
        <Lista key={i} className="mb-2 ps-4">
          {b.itens.map((item, j) => <li key={j}><Linha texto={item} /></li>)}
        </Lista>
      );
    }
    return <p key={i} className="mb-2"><Linha texto={b.texto} /></p>;
  });
}

export default function AssistenteProfessorPage() {
  const [mensagens, setMensagens] = useState(conversaSalva);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState("");
  const fimRef = useRef(null);

  useEffect(() => {
    salvarConversa(mensagens);
    fimRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [mensagens, pensando]);

  async function enviar(pergunta) {
    const conteudo = pergunta.trim();
    if (!conteudo || pensando) return;
    const nova = [...mensagens, { role: "user", content: conteudo }];
    setMensagens(nova);
    setTexto("");
    setErro("");
    setPensando(true);
    try {
      const { resposta, consultas, anexos } = await perguntarAssistente(nova);
      setMensagens([...nova, { role: "assistant", content: resposta, consultas, anexos }]);
    } catch (err) {
      setErro(err.message || "Falha ao falar com o assistente.");
    } finally {
      setPensando(false);
    }
  }

  function novaConversa() {
    limparConversa();
    setMensagens([]);
    setErro("");
  }

  return (
    <div className="container-fluid aberto-secao" style={{ maxWidth: 900 }}>
      <div className="d-flex justify-content-between align-items-start mb-3 gap-3">
        <div>
          <h1 className="display-6 fw-bold text-white mb-1">Assistente 🤖</h1>
          <p className="text-light mb-0">
            Pergunte sobre suas turmas, quizzes e alunos. Ele consulta só os seus dados e
            não altera nada.
          </p>
        </div>
        {mensagens.length > 0 && (
          <button type="button" className="btn btn-sm btn-outline-light" onClick={novaConversa}>
            Nova conversa
          </button>
        )}
      </div>

      <div
        className="rounded-4 p-3 mb-3"
        style={{
          background: "rgba(255,255,255,.03)",
          border: "1px solid rgba(255,255,255,.12)",
          minHeight: 320,
        }}
      >
        {mensagens.length === 0 && !pensando && (
          <div className="text-light">
            <p className="mb-2">Experimente:</p>
            <div className="d-flex flex-wrap gap-2">
              {SUGESTOES.map((s) => (
                <button key={s} type="button" className="btn btn-sm btn-outline-info" onClick={() => enviar(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {mensagens.map((m, i) => (
          <div key={i} className={`d-flex mb-3 ${m.role === "user" ? "justify-content-end" : ""}`}>
            <div
              className="rounded-3 px-3 py-2 text-white"
              style={{
                maxWidth: m.anexos?.length ? "100%" : "85%",
                width: m.anexos?.length ? "100%" : undefined,
                background: m.role === "user" ? "rgba(124,58,237,.35)" : "rgba(255,255,255,.07)",
              }}
            >
              {m.role === "user" ? <p className="mb-0">{m.content}</p> : <TextoMarkdown texto={m.content} />}
              {m.anexos?.map((a, j) =>
                a.tipo === "grafico" ? (
                  <GraficoAssistente key={j} anexo={a} />
                ) : a.tipo === "tabela" ? (
                  <TabelaAssistente key={j} anexo={a} />
                ) : null
              )}
              {m.role === "assistant" && m.consultas?.length > 0 && (
                <small className="d-block text-secondary mt-1">
                  Consultou: {[...new Set(m.consultas.map((c) => NOMES_CONSULTA[c] ?? c))].join(", ")}
                </small>
              )}
            </div>
          </div>
        ))}

        {pensando && (
          <div className="text-light d-flex align-items-center gap-2" role="status">
            <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            Consultando seus dados…
          </div>
        )}
        <div ref={fimRef} />
      </div>

      {erro && <div className="alert alert-warning">{erro}</div>}

      <form
        className="d-flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
      >
        <input
          className="form-control"
          placeholder="Ex.: quem foi pior no último quiz de redes?"
          value={texto}
          maxLength={2000}
          onChange={(e) => setTexto(e.target.value)}
          disabled={pensando}
          aria-label="Pergunta para o assistente"
        />
        <button type="submit" className="btn btn-primary" disabled={pensando || !texto.trim()}>
          Enviar
        </button>
      </form>
      <small className="text-secondary d-block mt-2">
        As respostas usam nomes reais dos alunos. Confira números importantes no relatório da sala.
      </small>
    </div>
  );
}
