// src/components/UploadPdf.jsx
//
// Dois jeitos de tirar perguntas de um PDF, na mesma tela:
//
//   "importar" — o PDF já traz as questões prontas (prova, lista de
//     exercícios). O arquivo é lido no próprio navegador com o pdf.js e
//     não sai da máquina; só as figuras que ficam junto de uma questão sobem
//     para o Storage, como imagem da pergunta. Se o professor marcar
//     "Classificar com IA", o **texto** das questões lidas vai para a IA
//     sugerir dificuldade e subcategoria.
//
//   "ia" — o PDF é material de estudo e as questões são escritas pela IA
//     na Edge Function `gerar-questoes`. Aqui o arquivo inteiro é enviado
//     para o Supabase.
//
// Os dois caminhos entregam o mesmo formato para o formulário do quiz.

import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  extrairQuestoesDoPdf,
  validarPdf as validarPdfLocal,
} from "../lib/questoesPdf";
import {
  gerarQuestoesDoPdf,
  validarPdf as validarPdfIa,
} from "../lib/gerarQuestoes";
import { classificarQuestoes } from "../lib/classificarQuestoes";
import { conferirAssinaturaPdf } from "../lib/arquivoPdf";
import {
  extrairFigurasDoPdf,
  figurasPorQuestao,
  lerFigurasDoPdf,
} from "../lib/figurasPdf";
import { enviarImagem } from "../lib/imagens";

const MODOS = {
  importar: {
    titulo: "Questões prontas no PDF",
    ajuda:
      "O arquivo já tem as perguntas e alternativas. Figuras junto de uma questão viram a imagem dela.",
    limite: "até 20 MB",
    validar: validarPdfLocal,
    botao: ["Importar", "Lendo..."],
  },
  ia: {
    titulo: "Gerar com IA",
    ajuda:
      "O arquivo é material de estudo; a IA escreve as perguntas. Fotos, mapas e gráficos do PDF podem virar a imagem da pergunta.",
    limite: "até 10 MB",
    validar: validarPdfIa,
    botao: ["Gerar", "Gerando..."],
  },
};

function UploadPdf({
  dificuldade,
  categoria,
  subcategoriasSugeridas = [],
  onQuestoesGeradas,
  vagas = 30,
  limite = 30,
}) {
  const inputRef = useRef(null);

  const [modo, setModo] = useState("importar");
  // Desligado por padrão: importar não deve depender de rede nem de IA.
  const [classificarComIa, setClassificarComIa] = useState(false);
  const [arquivo, setArquivo] = useState(null);
  const [quantidade, setQuantidade] = useState(5);
  const [erro, setErro] = useState("");
  const [resumo, setResumo] = useState("");
  const [avisos, setAvisos] = useState([]);
  const [carregando, setCarregando] = useState(false);
  // Qual etapa está rodando. O modo importar tem duas (ler o PDF e
  // classificar) e elas demoram coisas bem diferentes — sem isso a tela
  // fica dizendo "Lendo o PDF..." enquanto espera a rede.
  const [etapa, setEtapa] = useState("");

  const config = MODOS[modo];

  function limparMensagens() {
    setErro("");
    setResumo("");
    setAvisos([]);
  }

  // Duas etapas: primeiro o que se sabe na hora (tipo e tamanho), depois a
  // assinatura, que exige ler o início do arquivo. A segunda só roda se a
  // primeira passar — não adianta ler um arquivo já recusado pelo tamanho.
  async function revalidar(escolhido, chaveModo) {
    const problema = MODOS[chaveModo].validar(escolhido);

    if (problema) {
      return problema;
    }

    return conferirAssinaturaPdf(escolhido);
  }

  async function trocarModo(novo) {
    setModo(novo);
    limparMensagens();

    // Os limites de tamanho diferem entre os modos: um arquivo aceito num
    // pode não passar no outro, então revalida o que já está selecionado.
    if (arquivo) {
      setErro(await revalidar(arquivo, novo));
    }
  }

  async function selecionarArquivo(e) {
    const escolhido = e.target.files?.[0] ?? null;

    limparMensagens();
    setArquivo(escolhido);
    setErro(await revalidar(escolhido, modo));
  }

  function limparArquivo() {
    setArquivo(null);

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  // Parte comum aos dois modos: joga as questões no formulário e monta o
  // texto do resumo.
  function aplicar(questoes, verbo) {
    const aproveitadas = onQuestoesGeradas(questoes);

    limparArquivo();

    setResumo(
      aproveitadas < questoes.length
        ? `${aproveitadas} de ${questoes.length} questões ${verbo} (o quiz aceita no máximo ${limite}).`
        : `${aproveitadas} ${
            aproveitadas === 1 ? "questão" : "questões"
          } ${verbo}.`
    );
  }

  // Sobe as figuras usadas, uma vez cada. Falha numa figura não derruba a
  // importação: a pergunta fica sem imagem e o professor é avisado.
  async function anexarFiguras(ids, figuras) {
    const urls = {};
    const falhas = [];

    for (const [i, id] of ids.entries()) {
      setEtapa(`Anexando figuras às perguntas (${i + 1}/${ids.length})...`);
      const figura = figuras.find((f) => f.id === id);

      try {
        if (figura) urls[id] = await enviarImagem(figura.imagem);
      } catch (err) {
        falhas.push(`Figura da página ${figura?.pagina ?? "?"}: ${err.message}`);
      }
    }

    if (falhas.length > 0) {
      falhas.push(
        "As perguntas dessas figuras ficaram sem imagem; anexe pelo botão 📷 se quiser."
      );
    }

    return { urls, falhas };
  }

  function comFigura(quantas) {
    return quantas > 0 ? ` (${quantas} com figura do PDF)` : "";
  }

  async function executar() {
    limparMensagens();

    try {
      setCarregando(true);

      if (modo === "importar") {
        setEtapa("Lendo o PDF...");

        const { questoes: lidas, avisos: lidos } = await extrairQuestoesDoPdf(
          arquivo
        );

        if (lidas.length === 0) {
          setAvisos(lidos);
          setErro("Nenhuma questão pôde ser importada deste PDF.");
          return;
        }

        // Figura de cada questão pela posição no PDF. Extra: se a leitura
        // falhar, as questões entram do mesmo jeito, sem imagem.
        setEtapa("Procurando figuras no PDF...");

        const { figuras, linhas } = await lerFigurasDoPdf(arquivo).catch(() => ({
          figuras: [],
          linhas: [],
        }));
        const figuraDa = figurasPorQuestao(
          lidas.map((q) => q.numero),
          linhas,
          figuras
        );
        const { urls, falhas } = await anexarFiguras(
          [...new Set(figuraDa.values())],
          figuras
        );
        const questoes = lidas.map((q) => ({
          ...q,
          imagemUrl: urls[figuraDa.get(q.numero)] ?? "",
        }));
        const encontrados = [...lidos, ...falhas];
        const verbo = `importadas do PDF${comFigura(Object.keys(urls).length)}`;

        if (!classificarComIa) {
          setAvisos(encontrados);
          aplicar(questoes, verbo);
          return;
        }

        setEtapa("Classificando as questões com IA...");

        // `classificarQuestoes` não lança: se a rede falhar, devolve as
        // questões como vieram e um aviso. A importação em si já deu
        // certo neste ponto e não pode ser desfeita por causa disso.
        const { questoes: classificadas, aviso } = await classificarQuestoes({
          questoes,
          categoria,
          subcategoriasSugeridas,
        });

        setAvisos(aviso ? [...encontrados, aviso] : encontrados);

        aplicar(classificadas, verbo);
        return;
      }

      // Figuras são um extra: se a leitura falhar (PDF estranho, navegador
      // sem canvas), as perguntas saem do mesmo jeito, só sem imagem.
      setEtapa("Procurando figuras no PDF...");

      const figuras = await extrairFigurasDoPdf(arquivo).catch(() => []);

      setEtapa(
        figuras.length > 0
          ? `Enviando o PDF e ${figuras.length} ${figuras.length === 1 ? "figura" : "figuras"} e criando as perguntas...`
          : "Enviando o PDF e criando as perguntas..."
      );

      const questoes = await gerarQuestoesDoPdf({
        arquivo,
        quantidade,
        alternativas: 5,
        dificuldade,
        categoria,
        subcategoriasSugeridas,
        figuras,
      });

      // Só sobem as figuras que alguma questão usa, uma vez cada.
      const { urls, falhas } = await anexarFiguras(
        [...new Set(questoes.map((q) => q.figura).filter(Boolean))],
        figuras
      );

      if (falhas.length > 0) setAvisos(falhas);

      aplicar(
        questoes.map((q) => ({ ...q, imagemUrl: urls[q.figura] ?? "" })),
        `geradas pela IA${comFigura(Object.keys(urls).length)}`
      );
    } catch (err) {
      setErro(err.message);
    } finally {
      setCarregando(false);
      setEtapa("");
    }
  }

  const semVagas = vagas <= 0;
  const [rotulo, rotuloCarregando] = config.botao;

  return (
    <div
      className="u-panel p-4 mb-5"
      style={{
        background: "rgba(124, 58, 237, 0.12)",
        border: "1px solid rgba(167, 139, 250, 0.25)",
      }}
    >
      <div>
        <h4 className="mb-1 text-white">📄 Perguntas a partir de um PDF</h4>

        <p className="text-light mb-3">
          Escolha o que o seu arquivo é.{" "}
          <Link
            to="/dashboard/criar-quiz/guia#qual-usar"
            style={{ color: "#C4B5FD" }}
          >
            Não sabe qual? Veja a diferença
          </Link>
        </p>

        <div className="d-flex flex-wrap gap-2 mb-4">
          {Object.entries(MODOS).map(([chave, item]) => (
            <button
              key={chave}
              type="button"
              className="btn text-start"
              style={{
                background:
                  modo === chave ? "#7C3AED" : "rgba(255,255,255,.06)",
                color: "#fff",
                border:
                  modo === chave
                    ? "1px solid #7C3AED"
                    : "1px solid rgba(255,255,255,.15)",
                borderRadius: "12px",
                flex: "1 1 240px",
              }}
              onClick={() => trocarModo(chave)}
              disabled={carregando}
            >
              <strong className="d-block">{item.titulo}</strong>

              <small style={{ opacity: 0.85 }}>{item.ajuda}</small>
            </button>
          ))}
        </div>

        {modo === "importar" && (
          <>
            <p className="text-light mb-2">
              As questões precisam estar numeradas (1., 2., ...) com
              alternativas de <strong>a)</strong> a <strong>e)</strong>. A
              resposta correta é reconhecida como <em>“Resposta: C”</em> abaixo
              da questão, num bloco <em>GABARITO</em> no fim do arquivo, ou com{" "}
              <strong>*</strong> na alternativa certa.
            </p>

            {/* O professor precisa saber disso ANTES de clicar: o PDF fica
                na máquina dele, mas o texto lido não. */}
            <div className="form-check mb-2">
              <input
                id="classificar-com-ia"
                type="checkbox"
                className="form-check-input"
                checked={classificarComIa}
                onChange={(e) => setClassificarComIa(e.target.checked)}
                disabled={carregando}
              />
              <label className="form-check-label text-light" htmlFor="classificar-com-ia">
                Classificar dificuldade e assunto com IA (opcional)
              </label>
            </div>

            <p className="text-light mb-4">
              <small>
                O PDF é lido aqui no seu navegador e não é enviado a lugar
                nenhum.{" "}
                {classificarComIa ? (
                  <>
                    Depois da leitura, o <strong>texto das questões</strong>{" "}
                    vai para a IA sugerir a dificuldade e o assunto de cada uma.
                    Se a IA falhar, as questões entram mesmo assim, com os
                    valores do quiz.
                  </>
                ) : (
                  <>
                    As questões entram com a dificuldade e a subcategoria do
                    quiz; você pode ajustar cada uma depois.
                  </>
                )}
              </small>
            </p>
          </>
        )}

        {erro && <div className="alert alert-danger">{erro}</div>}

        {resumo && <div className="alert alert-success">{resumo}</div>}

        {avisos.length > 0 && (
          <div className="alert alert-warning">
            <strong>Confira estes pontos:</strong>

            <ul className="mb-0 mt-2">
              {avisos.map((aviso, i) => (
                <li key={i}>{aviso}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="row g-3 align-items-end">
          <div className={modo === "ia" ? "col-md-7" : "col-md-9"}>
            <label className="form-label">
              Arquivo PDF ({config.limite})
            </label>

            {/*
              O `.pdf` acompanha o MIME porque nem todo sistema mapeia a
              extensão para "application/pdf" — sem ele, em algumas máquinas o
              PDF simplesmente não aparece no diálogo de seleção.
            */}
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="form-control"
              onChange={selecionarArquivo}
              disabled={carregando || semVagas}
            />
          </div>

          {modo === "ia" && (
            <div className="col-md-2">
              <label className="form-label">Quantidade</label>

              <select
                className="form-select"
                style={{ position: "relative", zIndex: 9999 }}
                value={quantidade}
                onChange={(e) => setQuantidade(Number(e.target.value))}
                disabled={carregando || semVagas}
              >
                {[5, 10, 15, 20, 25, 30].map((valor) => (
                  <option key={valor} value={valor}>
                    {valor} perguntas
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="col-md-3 d-grid">
            <button
              type="button"
              className="btn"
              style={{
                background: "#7C3AED",
                color: "#fff",
                border: "none",
              }}
              onClick={executar}
              disabled={!arquivo || !!erro || carregando || semVagas}
            >
              {carregando ? rotuloCarregando : rotulo}
            </button>
          </div>
        </div>

        {semVagas && (
          <p className="text-light mt-3 mb-0">
            O quiz já está com {limite} perguntas. Remova alguma para adicionar
            novas.
          </p>
        )}

        {carregando && (
          <p className="text-light mt-3 mb-0">
            {etapa} Isso pode levar alguns segundos...
          </p>
        )}
      </div>
    </div>
  );
}

export default UploadPdf;
