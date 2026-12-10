// src/pages/CriarQuizPage.jsx

import { AVISO_APOIO, faltaApoio } from "../lib/apoioQuestao";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import UploadPdf from "../components/UploadPdf";
import CampoImagem from "../components/ui/CampoImagem";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import {
  carregarQuizParaEdicao,
  salvarEdicaoQuiz,
} from "../lib/quizEdicao";
import { MATERIAS, catalogoCategorias } from "../lib/ranking";
import {
  subcategoriasDaCategoria,
  unirCategorias,
} from "../components/ui/formato";

// Maximo de perguntas por quiz (manual + importadas do PDF). O banco
// (criar_quiz_completo) nao limita; o teto e do formulario.
const LIMITE_PERGUNTAS = 30;

// Um <datalist> so: as sugestoes mudam com a materia escolhida, e todas as
// perguntas do quiz pertencem a mesma materia.
const LISTA_SUBCATEGORIAS = "sugestoes-subcategoria";

// A, B, C, D, E. O banco guarda alternativas como linhas, então o número
// aqui é só o teto do formulário; as que ficarem em branco são descartadas
// na hora de salvar.
const MAX_ALTERNATIVAS = 5;

const LETRAS = ["A", "B", "C", "D", "E"];

// Verdadeiro ou Falso é uma múltipla escolha de 2 alternativas fixas: o
// banco corrige igual. O tipo só muda o desenho do formulário e do jogo.
const TIPOS = [
  { valor: "multipla", rotulo: "Múltipla escolha" },
  { valor: "vf", rotulo: "Verdadeiro ou Falso" },
];
const ALTERNATIVAS_VF = ["Verdadeiro", "Falso"];

// Sempre MAX_ALTERNATIVAS posições, como as alternativas de texto.
function completarLista(lista) {
  return Array.from({ length: MAX_ALTERNATIVAS }, (_, i) => lista?.[i] ?? "");
}

// `valor` é exatamente o que o CHECK do banco aceita e o que a IA
// devolve — sem acento. `rotulo` é o que o professor lê. Manter os dois
// no mesmo objeto evita o clássico de duas listas paralelas saírem de
// sincronia quando alguém reordena uma delas.
const NIVEIS = [
  { valor: "Facil", rotulo: "Fácil" },
  { valor: "Medio", rotulo: "Médio" },
  { valor: "Dificil", rotulo: "Difícil" },
];

function perguntaEmBranco() {
  return {
    pergunta: "",
    // `correta` começa nula de propósito: marcar a letra A por padrão faria
    // um quiz salvar com gabarito errado quando o professor esquecesse de
    // escolher. Sem resposta, o salvamento avisa em vez de aceitar calado.
    alternativas: Array(MAX_ALTERNATIVAS).fill(""),
    correta: null,
    tipo: "multipla",
    // URLs devolvidas pela function enviar-imagem ("" = sem imagem).
    imagemUrl: "",
    imagensAlternativas: Array(MAX_ALTERNATIVAS).fill(""),
    // Vazias = a pergunta herda a subcategoria e a dificuldade do quiz.
    subcategoria: "",
    dificuldade: "",
    // Só para a tela: marca que estes dois campos vieram da IA e merecem
    // uma conferida. Não é enviado ao banco.
    sugeridoPelaIa: false,
    // Conteúdo marcado pela IA para a ordem do quiz (modelo v4). Null =
    // a classificação de pendentes preenche depois.
    conceito: null,
    dificuldadeIa: null,
  };
}

const QUIZ_EM_BRANCO = {
  titulo: "",
  categoria: "",
  subcategoria: "",
  descricao: "",
  dificuldade: "Fácil",
  tempo: 30,
  visibilidade: "privado",
};

// Limite do salvamento: o banco grava em milissegundos; passar disso e rede
// ou sessao travada, e o professor precisa de uma resposta em vez de uma
// tela parada.
const TEMPO_LIMITE_SALVAR_MS = 30_000;

// ---------------------------------------------------------------------
// Rascunho: o formulario e salvo no navegador enquanto o professor digita.
// Sem isso, trocar de aba (o navegador pode descartar a aba parada) ou uma
// recarga apagava tudo. Fica so nesta maquina, por usuario, e some quando
// o quiz e salvo ou o professor descarta.
// ---------------------------------------------------------------------
const VERSAO_RASCUNHO = 1;

function chaveRascunho(usuarioId) {
  return usuarioId ? `universus:rascunho-quiz:${usuarioId}` : null;
}

function lerRascunho(chave) {
  if (!chave) return null;

  try {
    const bruto = window.localStorage.getItem(chave);
    if (!bruto) return null;

    const dados = JSON.parse(bruto);

    if (
      dados?.v !== VERSAO_RASCUNHO ||
      typeof dados.quiz !== "object" ||
      !Array.isArray(dados.perguntas) ||
      dados.perguntas.length === 0
    ) {
      return null;
    }

    return {
      salvoEm: dados.salvoEm,
      quiz: { ...QUIZ_EM_BRANCO, ...dados.quiz },
      perguntas: dados.perguntas.slice(0, LIMITE_PERGUNTAS).map((p) => ({
        ...perguntaEmBranco(),
        ...p,
        alternativas: completarLista(p?.alternativas),
        imagensAlternativas: completarLista(p?.imagensAlternativas),
      })),
    };
  } catch {
    return null;
  }
}

function formularioVazio(quiz, perguntas) {
  const quizVazio = Object.keys(QUIZ_EM_BRANCO).every(
    (campo) => quiz[campo] === QUIZ_EM_BRANCO[campo]
  );

  const perguntasVazias = perguntas.every(
    (p) =>
      !p.pergunta.trim() &&
      p.alternativas.every((alt) => !alt.trim()) &&
      !p.imagemUrl &&
      !(p.imagensAlternativas ?? []).some(Boolean) &&
      !p.subcategoria &&
      !p.dificuldade
  );

  return quizVazio && perguntasVazias;
}

function gravarRascunho(chave, quiz, perguntas) {
  if (!chave) return;

  try {
    if (formularioVazio(quiz, perguntas)) {
      window.localStorage.removeItem(chave);
      return;
    }

    window.localStorage.setItem(
      chave,
      JSON.stringify({
        v: VERSAO_RASCUNHO,
        salvoEm: new Date().toISOString(),
        quiz,
        perguntas,
      })
    );
  } catch {
    // Armazenamento cheio ou bloqueado: o formulario continua funcionando,
    // so sem rascunho.
  }
}

// Completa as alternativas vindas do banco ate o teto do formulario: o
// formulario sempre mostra 5 campos e descarta os vazios ao salvar.
function paraFormulario(pergunta) {
  return {
    ...perguntaEmBranco(),
    ...pergunta,
    alternativas: completarLista(pergunta.alternativas),
    imagensAlternativas: completarLista(pergunta.imagensAlternativas),
  };
}

// `quizId` presente = modo edicao (rota /dashboard/jogos/:quizId/editar).
// Sem ele, e a criacao de sempre, com rascunho no navegador.
function CriarQuizPage({ quizId = null }) {
  const editando = Boolean(quizId);
  const { usuario } = usePerfil();
  // Na edicao nao ha rascunho local: a fonte da verdade e o banco, e um
  // rascunho velho por cima de um quiz salvo confundiria mais que ajudaria.
  const chave = editando ? null : chaveRascunho(usuario?.id);

  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState(null);
  const [salvando, setSalvando] = useState(false);

  // Estado so da edicao.
  const [carregandoEdicao, setCarregandoEdicao] = useState(editando);
  const [erroCarga, setErroCarga] = useState("");
  const [travado, setTravado] = useState(false);
  const [infoEdicao, setInfoEdicao] = useState(null);

  // Lido uma vez, na montagem: a RotaProtegida so monta esta pagina com o
  // usuario ja carregado.
  const [rascunho] = useState(() => lerRascunho(chave));
  const [avisoRascunho, setAvisoRascunho] = useState(Boolean(rascunho));

  const [quiz, setQuiz] = useState(() => rascunho?.quiz ?? QUIZ_EM_BRANCO);

  const [perguntas, setPerguntas] = useState(
    () => rascunho?.perguntas ?? [perguntaEmBranco()]
  );

  // Topo da pagina, onde ficam as mensagens: o botao Salvar fica no fim de
  // um formulario longo, e o aviso de sucesso aparecia fora da tela.
  const topoRef = useRef(null);

  // Salva o rascunho com um pequeno atraso a cada mudanca...
  useEffect(() => {
    const temporizador = setTimeout(
      () => gravarRascunho(chave, quiz, perguntas),
      400
    );

    return () => clearTimeout(temporizador);
  }, [chave, quiz, perguntas]);

  // ...e na hora, quando a aba some (troca de janela, celular bloqueado,
  // navegador descartando a aba), sem esperar o atraso.
  const estadoAtual = useRef({ chave, quiz, perguntas });

  useEffect(() => {
    estadoAtual.current = { chave, quiz, perguntas };
  }, [chave, quiz, perguntas]);

  useEffect(() => {
    function salvarAgora() {
      const atual = estadoAtual.current;
      gravarRascunho(atual.chave, atual.quiz, atual.perguntas);
    }

    function aoMudarVisibilidade() {
      if (document.visibilityState === "hidden") salvarAgora();
    }

    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    window.addEventListener("pagehide", salvarAgora);

    return () => {
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      window.removeEventListener("pagehide", salvarAgora);
    };
  }, []);

  // Edicao: busca o quiz no banco. Chamado na montagem e depois de salvar,
  // para as perguntas novas ganharem o id e um segundo "Salvar" nao tentar
  // inseri-las de novo.
  const aplicarCarga = useCallback((dados) => {
    setQuiz(dados.quiz);
    setPerguntas(
      dados.perguntas.length > 0
        ? dados.perguntas.map(paraFormulario)
        : [perguntaEmBranco()]
    );
    setTravado(dados.travado);
    setInfoEdicao({ codigo: dados.codigo, jogadores: dados.jogadores });
    setErroCarga("");
  }, []);

  useEffect(() => {
    if (!quizId) return;

    let ativo = true;

    carregarQuizParaEdicao(quizId)
      .then((dados) => ativo && aplicarCarga(dados))
      .catch((err) => ativo && setErroCarga(err.message))
      .finally(() => ativo && setCarregandoEdicao(false));

    return () => {
      ativo = false;
    };
  }, [quizId, aplicarCarga]);

  const mostrarMensagens = useCallback(() => {
    topoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  useEffect(() => {
    if (erro || sucesso) mostrarMensagens();
  }, [erro, sucesso, mostrarMensagens]);

  function descartarRascunho() {
    if (chave) window.localStorage.removeItem(chave);
    setQuiz(QUIZ_EM_BRANCO);
    setPerguntas([perguntaEmBranco()]);
    setAvisoRascunho(false);
  }

  // Catalogo do que ja existe no sistema, para sugerir subcategorias que
  // outros professores usaram em vez de cada um inventar a sua.
  const [catalogo, setCatalogo] = useState([]);

  useEffect(() => {
    let ativo = true;

    catalogoCategorias()
      .then((dados) => {
        if (ativo) setCatalogo(dados ?? []);
      })
      .catch(() => {
        // Sem catalogo o formulário continua funcionando com as sugestões
        // fixas de MATERIAS: não vale travar a tela por causa disso.
        if (ativo) setCatalogo([]);
      });

    return () => {
      ativo = false;
    };
  }, []);

  const categorias = unirCategorias(catalogo, MATERIAS);

  const sugestoesSubcategoria = subcategoriasDaCategoria(
    quiz.categoria,
    catalogo,
    MATERIAS
  );

  function atualizarPergunta(index, valor) {
    const lista = [...perguntas];
    lista[index].pergunta = valor;
    setPerguntas(lista);
  }

  // Mexer num dos dois campos sugeridos já é a conferida que o selo pede,
  // então ele sai — não faz sentido continuar avisando sobre um valor que
  // o professor acabou de escolher.
  function atualizarCampoDaPergunta(index, campo, valor) {
    const lista = [...perguntas];
    lista[index] = { ...lista[index], [campo]: valor, sugeridoPelaIa: false };
    setPerguntas(lista);
  }

  function atualizarAlternativa(pergunta, alternativa, valor) {
    const lista = [...perguntas];
    lista[pergunta].alternativas[alternativa] = valor;
    setPerguntas(lista);
  }

  function atualizarImagemPergunta(index, url) {
    const lista = [...perguntas];
    lista[index] = { ...lista[index], imagemUrl: url };
    setPerguntas(lista);
  }

  function atualizarImagemAlternativa(pergunta, alternativa, url) {
    const lista = [...perguntas];
    const imagens = completarLista(lista[pergunta].imagensAlternativas);
    imagens[alternativa] = url;
    lista[pergunta] = { ...lista[pergunta], imagensAlternativas: imagens };
    setPerguntas(lista);
  }

  // Ao virar V/F, as alternativas viram "Verdadeiro" e "Falso" e o gabarito
  // só se mantém se já apontava para uma das duas primeiras.
  function definirTipo(index, tipo) {
    const lista = [...perguntas];
    const atual = lista[index];

    if (tipo === "vf") {
      lista[index] = {
        ...atual,
        tipo,
        alternativas: completarLista(ALTERNATIVAS_VF),
        imagensAlternativas: Array(MAX_ALTERNATIVAS).fill(""),
        correta: atual.correta === 0 || atual.correta === 1 ? atual.correta : null,
      };
    } else {
      lista[index] = { ...atual, tipo };
    }

    setPerguntas(lista);
  }

  function definirCorreta(pergunta, alternativa) {
    const lista = [...perguntas];
    lista[pergunta].correta = alternativa;
    setPerguntas(lista);
  }

  function perguntaVazia(item) {
    return (
      !item.pergunta.trim() &&
      !item.imagemUrl &&
      item.alternativas.every((alt) => !alt.trim()) &&
      !(item.imagensAlternativas ?? []).some(Boolean)
    );
  }

  // Deixa as perguntas prontas para o banco: descarta alternativas em branco
  // (o formulário sempre mostra 5 campos, mas a questão pode usar só 3) e
  // recalcula o índice da correta, que muda quando um campo do meio some.
  function prepararPerguntas(lista) {
    const prontas = [];
    const erros = [];

    lista.forEach((item, indice) => {
      const numero = indice + 1;
      const alternativas = [];

      let correta = -1;

      const vf = item.tipo === "vf";

      item.alternativas.forEach((alt, i) => {
        if (vf && i >= ALTERNATIVAS_VF.length) return;

        const texto = vf ? ALTERNATIVAS_VF[i] : alt.trim();
        const imagem = vf ? "" : item.imagensAlternativas?.[i] || "";

        // Alternativa só com imagem vale (ex.: "qual destes gráficos...").
        if (!texto && !imagem) return;

        if (i === item.correta) {
          correta = alternativas.length;
        }

        alternativas.push({ texto, imagem_url: imagem || null });
      });

      if (!item.pergunta.trim()) {
        erros.push(`Pergunta ${numero}: falta o enunciado.`);
        return;
      }

      if (alternativas.length < 2) {
        erros.push(`Pergunta ${numero}: preencha pelo menos 2 alternativas.`);
        return;
      }

      if (correta === -1) {
        erros.push(`Pergunta ${numero}: marque qual alternativa é a correta.`);
        return;
      }

      prontas.push({
        // Na edicao, o id diz ao banco que a pergunta ja existe (atualiza
        // em vez de criar outra). Na criacao fica de fora.
        ...(item.id ? { id: item.id } : {}),
        pergunta: item.pergunta.trim(),
        tipo: item.tipo === "vf" ? "vf" : "multipla",
        imagem_url: item.imagemUrl || null,
        alternativas,
        correta,
        // Sem valor próprio, o back-end herda o do quiz. `sugeridoPelaIa`
        // fica de fora: é marca de tela, não dado da pergunta.
        subcategoria: item.subcategoria?.trim() || null,
        dificuldade: item.dificuldade?.trim() || null,
        conceito: item.conceito || null,
        dificuldade_ia: Number.isInteger(item.dificuldadeIa) ? item.dificuldadeIa : null,
      });
    });

    return { prontas, erros };
  }

  // Recebe as perguntas vindas do PDF. Se o formulário ainda estiver em
  // branco, substitui; caso contrário, acrescenta ao que já foi digitado.
  // Devolve quantas couberam dentro do limite de perguntas.
  function aplicarQuestoesGeradas(questoes) {
    const atuais = perguntas.every(perguntaVazia) ? [] : perguntas;
    const vagas = LIMITE_PERGUNTAS - atuais.length;
    const novas = questoes.slice(0, vagas);

    setPerguntas([
      ...atuais,
      ...novas.map((questao) => {
        // O PDF pode trazer menos de 5 alternativas; o restante fica em
        // branco para o professor completar ou deixar de fora.
        const alternativas = Array(MAX_ALTERNATIVAS).fill("");

        questao.alternativas
          .slice(0, MAX_ALTERNATIVAS)
          .forEach((texto, i) => {
            alternativas[i] = texto;
          });

        const subcategoria = questao.subcategoria ?? "";
        const dificuldade = questao.dificuldade ?? "";

        return {
          ...perguntaEmBranco(),
          pergunta: questao.pergunta,
          alternativas,
          correta: questao.correta,
          // Figura recortada do PDF e já enviada (UploadPdf, os dois modos).
          imagemUrl: questao.imagemUrl ?? "",
          subcategoria,
          dificuldade,
          conceito: questao.conceito ?? null,
          dificuldadeIa: questao.dificuldadeIa ?? null,
          // Só marca quando a IA de fato preencheu alguma coisa: no modo
          // importar sem rede os dois vêm vazios e não há o que conferir.
          // `figura` só existe quando foi a IA que escolheu a imagem; no
          // modo importar ela vem da posição no PDF.
          sugeridoPelaIa: Boolean(
            subcategoria || dificuldade || (questao.figura && questao.imagemUrl)
          ),
        };
      }),
    ]);

    return novas.length;
  }

  function adicionarPergunta() {
    if (perguntas.length >= LIMITE_PERGUNTAS) {
      alert(`Limite máximo de ${LIMITE_PERGUNTAS} perguntas.`);
      return;
    }

    setPerguntas([...perguntas, perguntaEmBranco()]);
  }

  function removerPergunta(index) {
    if (perguntas.length === 1) return;

    const lista = perguntas.filter((_, i) => i !== index);
    setPerguntas(lista);
  }

  async function salvarQuiz(e) {
    e.preventDefault();

    setErro("");
    setSucesso(null);

    const preenchidas = perguntas.filter((item) => !perguntaVazia(item));

    if (preenchidas.length === 0) {
      setErro("Adicione pelo menos uma pergunta.");
      return;
    }

    const { prontas, erros } = prepararPerguntas(preenchidas);

    // Salvar pela metade deixaria o quiz com perguntas sem gabarito, que
    // quebram a partida na hora de pontuar. Melhor recusar e apontar onde.
    if (erros.length > 0) {
      setErro(erros.join(" "));
      return;
    }

    if (!usuario) {
      setErro("Sua sessão expirou. Entre novamente para salvar o quiz.");
      return;
    }

    if (editando) {
      try {
        setSalvando(true);

        await salvarEdicaoQuiz(
          quizId,
          quiz,
          prontas,
          AbortSignal.timeout(TEMPO_LIMITE_SALVAR_MS)
        );

        // Recarrega para as perguntas novas ganharem id (e para refletir a
        // trava, caso um aluno tenha entrado enquanto o professor editava).
        aplicarCarga(await carregarQuizParaEdicao(quizId));

        setSucesso({
          editado: true,
          titulo: quiz.titulo.trim(),
          codigo: infoEdicao?.codigo ?? "-",
          perguntas: prontas.length,
        });
      } catch (err) {
        setErro(err.message);
      } finally {
        setSalvando(false);
      }

      return;
    }

    try {
      setSalvando(true);

      // Sem supabase.auth.getUser() antes: era uma ida extra ao servidor de
      // Auth que podia ficar presa logo apos a renovacao da sessao (a tela
      // ficava em "Salvando..." sem resposta). Quem confere o login e o
      // proprio banco, pelo token da chamada (auth.uid() na funcao).
      //
      // A função criar_quiz_completo grava quiz, perguntas, alternativas e o
      // vínculo entre eles numa única transação — se algo falhar, nada é salvo.
      const { data, error } = await supabase.rpc("criar_quiz_completo", {
        p_titulo: quiz.titulo,
        p_categoria: quiz.categoria,
        p_dificuldade: quiz.dificuldade,
        p_tempo: quiz.tempo,
        p_perguntas: prontas,
        // Descricao e subcategoria sao campos diferentes: antes a
        // subcategoria era enviada como descricao e sequestrava o campo.
        p_descricao: quiz.descricao.trim() || null,
        p_visibilidade: quiz.visibilidade,
        p_subcategoria: quiz.subcategoria.trim() || null,
      }).abortSignal(AbortSignal.timeout(TEMPO_LIMITE_SALVAR_MS));

      if (error) throw error;

      const criado = Array.isArray(data) ? data[0] : data;

      setSucesso({
        titulo: quiz.titulo.trim(),
        codigo: criado?.access_code ?? "-",
        perguntas: prontas.length,
      });

      if (chave) window.localStorage.removeItem(chave);
      setAvisoRascunho(false);

      setQuiz(QUIZ_EM_BRANCO);

      setPerguntas([perguntaEmBranco()]);
    } catch (err) {
      const tempoEsgotado =
        err?.name === "AbortError" ||
        err?.name === "TimeoutError" ||
        /abort|timed? ?out/i.test(err?.message ?? "");

      // O formulario (e o rascunho) ficam como estao: nada se perde.
      setErro(
        tempoEsgotado
          ? "O servidor demorou para responder. Suas perguntas continuam aqui. Antes de salvar de novo, confira em Meus Jogos se o quiz já não foi criado."
          : err.message
      );
    } finally {
      setSalvando(false);
    }
  }

  if (editando && carregandoEdicao) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Carregando o quiz...</p>
      </div>
    );
  }

  if (editando && erroCarga) {
    return (
      <div className="u-panel u-empty-state">
        <div className="u-empty-state-icon">⚠️</div>
        <h4>Não foi possível abrir este quiz</h4>
        <p>{erroCarga}</p>
        <Link
          to="/dashboard/jogos"
          className="btn-universus btn-universus-primary mt-2"
        >
          <i className="fas fa-arrow-left" />
          Voltar para Meus Jogos
        </Link>
      </div>
    );
  }

  // Com aluno ja tendo jogado, so texto muda: estrutura, gabarito e
  // classificacao ficam desabilitados (o banco recusaria de todo jeito).
  const bloqueado = editando && travado;

  return (
    <div
      className="container-fluid"
      style={{
        paddingBottom: "120px",
      }}
    >
      <div className="row justify-content-center">
        <div className="col-12 col-xl-10">
          <div
            className="u-panel p-4 p-md-5"
            style={{
              overflow: "visible",
            }}
          >
            <div ref={topoRef} style={{ scrollMarginTop: "90px" }}>
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-5">
                <div>
                  <h2 className="fw-bold mb-1 text-white">
                    {editando ? "✏️ Editar Quiz" : "🚀 Criar Quiz"}
                  </h2>

                  <p className="text-light mb-0">
                    {editando ? (
                      <>
                        Código de acesso{" "}
                        <strong className="text-gold">
                          {infoEdicao?.codigo}
                        </strong>{" "}
                        — continua o mesmo depois de salvar.
                      </>
                    ) : (
                      "Configure seu quiz e adicione as perguntas."
                    )}
                  </p>
                </div>

                <div className="d-flex flex-wrap gap-2">
                  {editando && (
                    <Link
                      to="/dashboard/jogos"
                      className="btn-universus btn-universus-glass btn-universus-sm"
                    >
                      <i className="fas fa-arrow-left" />
                      Meus Jogos
                    </Link>
                  )}

                  <Link
                    to="/dashboard/criar-quiz/guia"
                    className="btn-universus btn-universus-glass btn-universus-sm"
                  >
                    <i className="fas fa-book-open" />
                    Guia: como criar um quiz
                  </Link>
                </div>
              </div>

              {bloqueado && (
                <div className="alert alert-warning" role="status">
                  <strong>🔒 Edição limitada.</strong>{" "}
                  {infoEdicao?.jogadores > 0
                    ? `${infoEdicao.jogadores} ${
                        infoEdicao.jogadores === 1
                          ? "aluno já jogou"
                          : "alunos já jogaram"
                      } este quiz`
                    : "Este quiz já tem partidas registradas"}
                  . Para não alterar notas, ranking e relatórios de quem já
                  respondeu, só dá para mudar <strong>título</strong>,{" "}
                  <strong>descrição</strong>, <strong>visibilidade</strong> e
                  corrigir o <strong>texto</strong> das perguntas e
                  alternativas. Para mudar gabarito ou perguntas, crie um quiz
                  novo.{" "}
                  <Link to="/dashboard/criar-quiz/guia#editar" className="alert-link">
                    Entenda a regra
                  </Link>
                </div>
              )}

              {erro && (
                <div className="alert alert-danger" role="alert">
                  {erro}
                </div>
              )}

              {sucesso?.editado && (
                <div className="alert alert-success" role="status">
                  <strong>✅ Alterações salvas!</strong>{" "}
                  {sucesso.titulo && <>“{sucesso.titulo}”, </>}
                  {sucesso.perguntas}{" "}
                  {sucesso.perguntas === 1 ? "pergunta" : "perguntas"}. O código{" "}
                  <strong>{sucesso.codigo}</strong> não mudou.{" "}
                  <Link to="/dashboard/jogos" className="alert-link">
                    Voltar para Meus Jogos
                  </Link>
                </div>
              )}

              {sucesso && !sucesso.editado && (
                <div className="alert alert-success" role="status">
                  <strong>✅ Quiz salvo!</strong>{" "}
                  {sucesso.titulo && <>“{sucesso.titulo}”, </>}
                  {sucesso.perguntas}{" "}
                  {sucesso.perguntas === 1 ? "pergunta" : "perguntas"}. Código
                  de acesso: <strong>{sucesso.codigo}</strong>.{" "}
                  <Link to="/dashboard/jogos" className="alert-link">
                    Ver em Meus Jogos
                  </Link>
                </div>
              )}

              {avisoRascunho && (
                <div
                  className="alert alert-info d-flex flex-wrap justify-content-between align-items-center gap-2"
                  role="status"
                >
                  <span>
                    📝 Recuperamos o rascunho que você estava preenchendo
                    {rascunho?.salvoEm
                      ? ` (${new Date(rascunho.salvoEm).toLocaleString("pt-BR")})`
                      : ""}
                    .
                  </span>

                  <span className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-dark"
                      onClick={() => setAvisoRascunho(false)}
                    >
                      Continuar
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      onClick={descartarRascunho}
                    >
                      Descartar e começar do zero
                    </button>
                  </span>
                </div>
              )}

              <form onSubmit={salvarQuiz}>
                <div className="row g-3 mb-5">
                  <div className="col-md-6">
                    <label className="form-label">
                      Título
                    </label>

                    <input
                      className="form-control"
                      value={quiz.titulo}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          titulo: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="col-md-6">
                    <label className="form-label">
                      Categoria
                    </label>

                    <select
                      className="form-select"
                      style={{
                        position: "relative",
                        zIndex: 9999,
                      }}
                      value={quiz.categoria}
                      disabled={bloqueado}
                      onChange={(e) =>
                        // Trocar a matéria limpa a subcategoria: senão sobra
                        // um par impossível, tipo "História · Potenciação".
                        setQuiz({
                          ...quiz,
                          categoria: e.target.value,
                          subcategoria: "",
                        })
                      }
                    >
                      <option value="">
                        Selecione
                      </option>

                      {categorias.map((nome) => (
                        <option key={nome} value={nome}>
                          {nome}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-md-6">
                    <label className="form-label" htmlFor="quiz-subcategoria">
                      Subcategoria
                    </label>

                    {/* input + datalist: sugere o que já existe, mas deixa o
                        professor cadastrar um assunto novo. */}
                    <input
                      id="quiz-subcategoria"
                      className="form-control"
                      list={LISTA_SUBCATEGORIAS}
                      placeholder={
                        quiz.categoria
                          ? "Ex.: Potenciação"
                          : "Escolha a categoria primeiro"
                      }
                      disabled={!quiz.categoria || bloqueado}
                      value={quiz.subcategoria}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          subcategoria: e.target.value,
                        })
                      }
                    />

                    <datalist id={LISTA_SUBCATEGORIAS}>
                      {sugestoesSubcategoria.map((nome) => (
                        <option key={nome} value={nome} />
                      ))}
                    </datalist>

                    <div className="form-text text-light">
                      O assunto dentro da matéria. É por ele que o ranking e os
                      relatórios separam o desempenho.
                    </div>
                  </div>

                  <div className="col-12">
                    <label className="form-label" htmlFor="quiz-descricao">
                      Descrição <span className="text-light">(opcional)</span>
                    </label>

                    <textarea
                      id="quiz-descricao"
                      className="form-control"
                      rows={2}
                      placeholder="Uma linha explicando do que se trata o quiz."
                      value={quiz.descricao}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          descricao: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="col-md-3">
                    <label className="form-label">
                      Dificuldade
                    </label>

                    <select
                      className="form-select"
                      style={{
                        position: "relative",
                        zIndex: 9999,
                      }}
                      value={quiz.dificuldade}
                      disabled={bloqueado}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          dificuldade: e.target.value,
                        })
                      }
                    >
                      <option>Fácil</option>
                      <option>Médio</option>
                      <option>Difícil</option>
                    </select>
                  </div>

                  <div className="col-md-3">
                    <label className="form-label">
                      Tempo
                    </label>

                    <select
                      className="form-select"
                      style={{
                        position: "relative",
                        zIndex: 9999,
                      }}
                      value={quiz.tempo}
                      disabled={bloqueado}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          tempo: Number(e.target.value),
                        })
                      }
                    >
                      <option value={15}>15 s</option>
                      <option value={30}>30 s</option>
                      <option value={45}>45 s</option>
                      <option value={60}>60 s</option>
                    </select>
                  </div>

                  <div className="col-md-6">
                    <label className="form-label">
                      Visibilidade
                    </label>

                    <select
                      className="form-select"
                      style={{
                        position: "relative",
                        zIndex: 9999,
                      }}
                      value={quiz.visibilidade}
                      onChange={(e) =>
                        setQuiz({
                          ...quiz,
                          visibilidade: e.target.value,
                        })
                      }
                    >
                      <option value="privado">
                        Privado (só por código)
                      </option>

                      <option value="publico">
                        Público (aparece na pesquisa)
                      </option>
                    </select>
                  </div>
                </div>

                {!bloqueado && (
                <UploadPdf
                  dificuldade={quiz.dificuldade}
                  categoria={quiz.categoria}
                  // Guia para a IA reusar um assunto que já existe em vez
                  // de inventar um rótulo novo a cada PDF.
                  subcategoriasSugeridas={sugestoesSubcategoria}
                  onQuestoesGeradas={aplicarQuestoesGeradas}
                  limite={LIMITE_PERGUNTAS}
                  vagas={
                    perguntas.every(perguntaVazia)
                      ? LIMITE_PERGUNTAS
                      : LIMITE_PERGUNTAS - perguntas.length
                  }
                />
                )}

                {perguntas.map((item, indice) => (
                  <div
                    key={indice}
                    className="u-panel mb-4 p-4"
                    style={{
                      background: "rgba(255, 255, 255, 0.03)",
                      border: "1px solid rgba(255, 255, 255, 0.12)",
                    }}
                  >
                    <div>
                      <div className="d-flex justify-content-between align-items-center mb-3">
                        <h4 className="mb-0 text-white">
                          Pergunta {indice + 1}
                        </h4>

                        <div className="d-flex align-items-center gap-2">
                          {/* Sem isto o professor não sabe o que revisar —
                              e a conferência humana, que é a camada que
                              corrige a IA, simplesmente não acontece. */}
                          {item.sugeridoPelaIa && (
                            <span
                              className="badge"
                              style={{
                                background: "rgba(124,58,237,.25)",
                                border: "1px solid rgba(167,139,250,.5)",
                                color: "#C4B5FD",
                                fontWeight: 500,
                              }}
                            >
                              ✨ sugerido pela IA — confira
                            </span>
                          )}

                          {faltaApoio(item.pergunta, Boolean(item.imagemUrl)) && (
                            <span
                              className="badge"
                              title={AVISO_APOIO[faltaApoio(item.pergunta, Boolean(item.imagemUrl))]}
                              style={{
                                background: "rgba(245,158,11,.2)",
                                border: "1px solid rgba(245,158,11,.6)",
                                color: "#FCD34D",
                                fontWeight: 500,
                              }}
                            >
                              ⚠️ {faltaApoio(item.pergunta, Boolean(item.imagemUrl)) === "imagem"
                                ? "cita imagem que não veio"
                                : "cita texto que não veio"}
                            </span>
                          )}

                          {perguntas.length > 1 && !bloqueado && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() =>
                                removerPergunta(indice)
                              }
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      </div>

                      <div
                        className="btn-group btn-group-sm mb-2"
                        role="group"
                        aria-label={`Tipo da pergunta ${indice + 1}`}
                      >
                        {TIPOS.map((tipo) => (
                          <button
                            key={tipo.valor}
                            type="button"
                            className={`btn ${
                              (item.tipo ?? "multipla") === tipo.valor
                                ? "btn-light"
                                : "btn-outline-light"
                            }`}
                            aria-pressed={(item.tipo ?? "multipla") === tipo.valor}
                            // Travado: o banco recusa trocar o tipo.
                            disabled={bloqueado}
                            onClick={() => definirTipo(indice, tipo.valor)}
                          >
                            {tipo.rotulo}
                          </button>
                        ))}
                      </div>

                      <input
                        className="form-control mb-2"
                        placeholder={
                          item.tipo === "vf"
                            ? "Digite a afirmação (o aluno diz se é verdadeira ou falsa)"
                            : "Digite a pergunta"
                        }
                        value={item.pergunta}
                        onChange={(e) =>
                          atualizarPergunta(
                            indice,
                            e.target.value
                          )
                        }
                      />

                      <CampoImagem
                        rotulo={`Imagem da pergunta ${indice + 1}`}
                        url={item.imagemUrl}
                        onChange={(url) => atualizarImagemPergunta(indice, url)}
                      />

                      {/* Um quiz de Matemática pode misturar assuntos e
                          níveis: aqui cada pergunta pode ter o seu. Em
                          branco, herda o do quiz. */}
                      <div className="row g-2 mb-3">
                        <div className="col-md-8">
                          <input
                            className="form-control form-control-sm"
                            list={LISTA_SUBCATEGORIAS}
                            aria-label={`Subcategoria da pergunta ${indice + 1}`}
                            placeholder={
                              quiz.subcategoria
                                ? `Subcategoria (opcional — herda "${quiz.subcategoria}")`
                                : "Subcategoria da pergunta (opcional)"
                            }
                            value={item.subcategoria}
                            disabled={bloqueado}
                            onChange={(e) =>
                              atualizarCampoDaPergunta(
                                indice,
                                "subcategoria",
                                e.target.value
                              )
                            }
                          />
                        </div>

                        <div className="col-md-4">
                          <select
                            className="form-select form-select-sm"
                            style={{ position: "relative", zIndex: 9999 }}
                            aria-label={`Dificuldade da pergunta ${indice + 1}`}
                            value={item.dificuldade}
                            disabled={bloqueado}
                            onChange={(e) =>
                              atualizarCampoDaPergunta(
                                indice,
                                "dificuldade",
                                e.target.value
                              )
                            }
                          >
                            <option value="">
                              Herda do quiz ({quiz.dificuldade})
                            </option>

                            {NIVEIS.map((nivel) => (
                              <option key={nivel.valor} value={nivel.valor}>
                                {nivel.rotulo}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {item.alternativas.map((alt, i) => (
                        item.tipo === "vf" && i >= ALTERNATIVAS_VF.length ? null : (
                        <div
                          key={i}
                          className="input-group mb-3"
                        >
                          <div
                            className="input-group-text"
                            style={{
                              minWidth: "140px",
                              background:
                                item.correta === i
                                  ? "rgba(34,197,94,.2)"
                                  : "rgba(255,255,255,.08)",
                              color: "#fff",
                            }}
                          >
                            <label
                              className="d-flex align-items-center gap-2 mb-0"
                              style={{ cursor: "pointer" }}
                            >
                              <input
                                type="radio"
                                name={`correta-${indice}`}
                                checked={item.correta === i}
                                disabled={bloqueado}
                                onChange={() =>
                                  definirCorreta(indice, i)
                                }
                              />

                              <strong>{LETRAS[i]}</strong>

                              {item.correta === i
                                ? "✅ Correta"
                                : "⬜ Marcar"}
                            </label>
                          </div>

                          <input
                            className="form-control"
                            placeholder={`Alternativa ${LETRAS[i]}${
                              i >= 2 ? " (opcional)" : ""
                            } — texto, imagem ou os dois`}
                            value={item.tipo === "vf" ? ALTERNATIVAS_VF[i] : alt}
                            readOnly={item.tipo === "vf"}
                            // Travado: o numero de alternativas nao muda,
                            // entao campo vazio continua vazio.
                            disabled={
                              bloqueado &&
                              !alt.trim() &&
                              !item.imagensAlternativas?.[i] &&
                              item.correta !== i
                            }
                            onChange={(e) =>
                              atualizarAlternativa(
                                indice,
                                i,
                                e.target.value
                              )
                            }
                          />

                          {item.tipo !== "vf" && (
                            <span
                              className="input-group-text"
                              style={{ background: "rgba(255,255,255,.08)" }}
                            >
                              <CampoImagem
                                compacto
                                rotulo={`Imagem da alternativa ${LETRAS[i]}`}
                                url={item.imagensAlternativas?.[i] || ""}
                                disabled={
                                  bloqueado &&
                                  !alt.trim() &&
                                  !item.imagensAlternativas?.[i]
                                }
                                onChange={(url) =>
                                  atualizarImagemAlternativa(indice, i, url)
                                }
                              />
                            </span>
                          )}
                        </div>
                        )
                      ))}
                    </div>
                  </div>
                ))}

                {!bloqueado && (
                <div className="mb-4">
                  <button
                    type="button"
                    className="btn btn-outline-light"
                    onClick={adicionarPergunta}
                    disabled={perguntas.length >= LIMITE_PERGUNTAS}
                  >
                    ➕ Adicionar Pergunta (
                    {perguntas.length}/{LIMITE_PERGUNTAS})
                  </button>
                </div>
                )}

                <div className="text-end">
                  <button
                    type="submit"
                    className="btn-universus btn-universus-primary btn-universus-lg"
                    disabled={salvando}
                  >
                    {salvando
                      ? "Salvando..."
                      : editando
                        ? "💾 Salvar alterações"
                        : "🚀 Salvar Quiz"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CriarQuizPage;