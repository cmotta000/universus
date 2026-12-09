// src/pages/JogarAbertoPage.jsx
//
// A partida do aluno: ele joga sozinho, no proprio ritmo, enquanto a
// janela do professor estiver aberta. Cada passo e um clique dele — nao
// existe Realtime nem polling aqui, porque ninguem mais participa desta
// partida.

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";
import { useAudioSettings } from "../hooks/useAudioSettings";
import BarraTempo from "../components/partida/BarraTempo";
import CartaoAlternativa from "../components/partida/CartaoAlternativa";
import CartasAjuda from "../components/partida/CartasAjuda";
import EscolherApelido from "../components/partida/EscolherApelido";
import {
  nivelDoXp,
  progressoDoNivel,
  rotuloDificuldade,
  XP_POR_NIVEL,
} from "../lib/pontuacao";
import {
  definirApelido,
  entrarSala,
  finalizarParticipacao,
  perguntaAberta,
  responderAberta,
  congelarTempoAberta,
  usarCartas,
  estadoCartas,
  pularAberta,
  jogarNovamente,
  CRITERIOS_NOTA,
} from "../lib/salaAberta";
import {
  descreverAbertura,
  descreverPrazo,
  formatarDataHora,
} from "../components/ui/prazo";
import { rotuloTema } from "../components/ui/formato";

import "../styles/partida.css";
import "../styles/quizAberto.css";

// Erros de corrida entre o clique e o cronometro: o banco ja registrou a
// resposta, entao a tela so precisa ressincronizar em vez de assustar.
const CORRIDA = /j[áa] respondeu|j[áa] terminou|encerrad/i;

// "Depois eu volto" e o comportamento mais natural do modo assincrono: o
// aluno abre a pergunta, tranca o celular e volta com o cronometro do
// servidor ja estourado — pergunta_aberta devolve o mesmo iniciada_em de
// proposito. Nesse caso a barra nao pode disparar sozinha: queimaria a
// pergunta antes de a tela terminar de pintar.
function tempoJaEstourado(iniciadaEm, tempo) {
  if (!iniciadaEm) return false;

  const inicio = new Date(iniciadaEm).getTime();

  if (Number.isNaN(inicio)) return false;

  return Date.now() - inicio > (tempo ?? 0) * 1000;
}

// Quatro cartas viradas com 0, 1, 2 e 3 em ordem aleatoria: o valor da
// carta escolhida e quantas alternativas erradas o banco elimina.
function embaralharCartas() {
  const valores = [0, 1, 2, 3];

  for (let i = valores.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [valores[i], valores[j]] = [valores[j], valores[i]];
  }

  return valores.map((valor, id) => ({ id, valor }));
}

function JogarAbertoPage() {
  const { codigo } = useParams();
  const { perfil } = usePerfil();
  const { playSfx } = useAudioSettings();

  const [salaId, setSalaId] = useState(null);
  // Antes da 1a pergunta: { salaId, sugerido } enquanto o aluno nao
  // escolheu o apelido desta sala (o cronometro ainda nao comecou).
  const [pedindoApelido, setPedindoApelido] = useState(null);
  const [dados, setDados] = useState(null);
  const [escolhida, setEscolhida] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [xpFinal, setXpFinal] = useState(null);
  const [xpAnimado, setXpAnimado] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  // --- ESTADOS DO CONGELAMENTO ---
  const [poderUsado, setPoderUsado] = useState(false);
  const [congelando, setCongelando] = useState(false);
  const [congelamentoIniciadoEm, setCongelamentoIniciadoEm] = useState(null);
  const [congelamentoAte, setCongelamentoAte] = useState(null);
  // -------------------------------
  // --- ESTADOS DAS CARTAS ---
  const [cartasUsadas, setCartasUsadas] = useState(false);
  const [cartasAtivas, setCartasAtivas] = useState(false);
  const [cartas, setCartas] = useState([]);
  const [cartaEscolhida, setCartaEscolhida] = useState(null);
  const [usandoCartas, setUsandoCartas] = useState(false);
  const [eliminadas, setEliminadas] = useState([]);
  // Onde as cartas foram gastas, como o banco guardou: so reaparecem
  // riscadas se a pergunta na tela ainda for aquela.
  const [cartasSalvas, setCartasSalvas] = useState(null);
  // --------------------------

  // Ligado quando a pergunta chega do servidor com o tempo ja vencido.
  // Fica em estado, e nao em calculo de render, para nao virar sozinho
  // quando o relogio da tela cruzar o limite: aqui so interessa como a
  // pergunta CHEGOU.
  const [vencidaNaAbertura, setVencidaNaAbertura] = useState(false);

  // As acoes do aluno (responder, avancar, encerrar) resolvem fora do
  // ciclo do React: sem esta trava elas escreveriam estado depois que a
  // tela ja saiu.
  const ativoRef = useRef(true);

  useEffect(() => {
    ativoRef.current = true;

    return () => {
      ativoRef.current = false;
    };
  }, []);

  const status = dados?.status;
  const sala = dados?.sala;
  const jogador = dados?.jogador;
  const pergunta = dados?.pergunta;
  const tentativas = dados?.tentativas;
  const finalizado = status === "finalizado";

  const perguntaIndex = pergunta?.index ?? null;

  // Chave da pergunta que esta na tela: vencidaNaAbertura so e recalculada
  // quando chega uma pergunta (ou um tempo) diferente.
  const chavePerguntaRef = useRef(null);

  // Toda resposta de pergunta_aberta passa por aqui. Os estados derivados
  // do payload sao ajustados no mesmo momento em que ele chega, e nao num
  // efeito depois do render.
  const receberPayload = useCallback((payload) => {
    setDados(payload);

    const iniciadaEm = payload?.pergunta?.iniciada_em ?? null;
    const tempo = payload?.pergunta?.tempo ?? null;
    const chave = `${iniciadaEm}|${tempo}`;

    if (chave !== chavePerguntaRef.current) {
      chavePerguntaRef.current = chave;
      setVencidaNaAbertura(tempoJaEstourado(iniciadaEm, tempo));
    }

    // Sincroniza o estado do poder com o que veio do banco de dados.
    // Se o aluno der F5 ou for para a próxima pergunta, isso garante
    // que o botão continuará bloqueado se ele já usou na partida.
    if (payload?.jogador) {
      // Se for true no banco, bloqueia aqui. Se for false/undefined, libera.
      setPoderUsado(Boolean(payload.jogador.congelamento_usado));
    }
  }, []);

  const carregarPergunta = useCallback(async (id) => {
    try {
      setOcupado(true);

      const payload = await perguntaAberta(id);

      if (!ativoRef.current) return;

      receberPayload(payload);
      setEscolhida(null);
      setResultado(null);
      setErro("");
      // Limpa os estados do congelamento para a nova pergunta
      setCongelamentoIniciadoEm(null);
      setCongelamentoAte(null);
      // As cartas valem so para a pergunta em que foram usadas
      setCartasAtivas(false);
      setCartaEscolhida(null);
      setEliminadas([]);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    } finally {
      if (ativoRef.current) {
        setCarregando(false);
        setOcupado(false);
      }
    }
  }, [receberPayload]);

  const pular = async () => {
    if (!salaId || ocupado || finalizado || jogador?.pulo_usado) return;

    try {
      setOcupado(true);
      setErro("");

      const retorno = await pularAberta(salaId, perguntaIndex);
      
      if (!ativoRef.current) return;

      setEscolhida("questao-pulada");
      setResultado(retorno);

      if (retorno.finalizado) {
        setXpFinal({
          ganho: retorno.xp_ganho,
          total: retorno.xp_total,
          nivel: retorno.nivel,
        });
      }
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    } finally {
      if (ativoRef.current) setOcupado(false);
    }
  };

  // pergunta_aberta serve a tela inteira numa chamada so (e e ela que
  // comeca o cronometro da pergunta).
  const abrirSala = useCallback(async (id, ativo = () => ativoRef.current) => {
    const [payload, cartasBanco] = await Promise.all([
      perguntaAberta(id),
      estadoCartas(id),
    ]);

    if (!ativo()) return;

    setSalaId(id);
    receberPayload(payload);
    setCartasUsadas(Boolean(cartasBanco?.usadas));
    setCartasSalvas(cartasBanco);
    setErro("");
  }, [receberPayload]);

  // entrar_sala e a unica porta de entrada por codigo, nos dois modos.
  // Sem apelido nesta sala (e ainda jogando), pede antes da 1a pergunta.
  useEffect(() => {
    let ativo = true;

    async function abrir() {
      try {
        const info = await entrarSala(codigo);

        if (!info.apelido && !info.finalizado) {
          if (ativo) {
            setPedindoApelido({ salaId: info.sala_id, sugerido: info.apelido_sugerido ?? "" });
          }
          return;
        }

        await abrirSala(info.sala_id, () => ativo);
      } catch (err) {
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }
    }

    abrir();

    return () => {
      ativo = false;
    };
  }, [codigo, abrirSala]);

  // Erro aqui volta para o formulario (apelido repetido, invalido...).
  const confirmarApelido = async (apelido) => {
    await definirApelido(pedindoApelido.salaId, apelido);
    await abrirSala(pedindoApelido.salaId);
    if (ativoRef.current) setPedindoApelido(null);
  };

  const ativarCongelamento = async () => {
    if (poderUsado || congelando || escolhida || ocupado || vencidaNaAbertura) return;

    try {
      setCongelando(true);

      // 1. Chama o banco para registrar que usou e ganhar os segundos oficiais
      const retorno = await congelarTempoAberta(salaId);
      console.log(
  "RETORNO RPC",
  JSON.stringify(retorno, null, 2)
);

      if (!ativoRef.current) return;

      // 2. CORREÇÃO DO RELÓGIO: 
      // Em vez de pegar a hora exata do servidor (que pode ter atraso de segundos),
      // pegamos a "duracao" que o banco devolveu (5s) e somamos na hora local da tela!
      const agora = new Date();
      const duracaoEmMilissegundos = (retorno.duracao || 5) * 1000;
      const fim = new Date(agora.getTime() + duracaoEmMilissegundos);

      console.log({
        iniciado: agora.toISOString(),
        fim: fim.toISOString(),
        duracao: duracaoEmMilissegundos,
      });

      setCongelamentoIniciadoEm(agora.toISOString());
      setCongelamentoAte(fim.toISOString());
      setPoderUsado(true);
      playSfx("powerup");
      
    } catch (err) {
      console.error("ERRO REAL DO SUPABASE:", err);
      if (ativoRef.current) setErro("Falha ao congelar: " + err.message);
    } finally {
      if (ativoRef.current) setCongelando(false);
    }
  };

  const abrirCartas = () => {
    if (cartasUsadas || cartasAtivas || escolhida || ocupado || vencidaNaAbertura) return;

    setCartas(embaralharCartas());
    setCartaEscolhida(null);
    setCartasAtivas(true);
  };

  const escolherCarta = async (carta) => {
    if (cartaEscolhida || usandoCartas || escolhida || ocupado) return;

    try {
      setUsandoCartas(true);

      const retorno = await usarCartas(salaId, perguntaIndex, carta.valor);

      if (!ativoRef.current) return;

      setCartaEscolhida(carta);
      setEliminadas(retorno?.eliminadas ?? []);
      setCartasSalvas({
        usadas: true,
        pergunta_index: perguntaIndex,
        eliminadas: retorno?.eliminadas ?? [],
      });
      setCartasUsadas(true);
      playSfx("powerup");
    } catch (err) {
      if (!ativoRef.current) return;

      setErro(err.message);

      // "ja foi utilizada": outra aba gastou antes, so trava o botao.
      if (/j[áa] foi utilizada/i.test(err.message)) {
        setCartasUsadas(true);
        setCartasAtivas(false);
      }
    } finally {
      if (ativoRef.current) setUsandoCartas(false);
    }
  };

  const responder = useCallback(
    async (alternativaId) => {
      if (!salaId || escolhida || ocupado) return;

      try {
        setOcupado(true);
        setEscolhida(alternativaId ?? "tempo-esgotado");

        // O indice vai junto para o banco recusar uma resposta atrasada
        // que cairia gravada na pergunta seguinte.
        const retorno = await responderAberta(salaId, alternativaId, perguntaIndex);

        if (!ativoRef.current) return;

        setResultado(retorno);

        if (retorno.finalizado) {
          setXpFinal({
            ganho: retorno.xp_ganho,
            total: retorno.xp_total,
            nivel: retorno.nivel,
          });
          playSfx("finish");
        } else if (retorno.acertou) {
          playSfx("correct");
        } else {
          playSfx("wrong");
        }
      } catch (err) {
        if (!ativoRef.current) return;

        if (CORRIDA.test(err.message)) {
          // Com o await a tela continua travada ate o refetch terminar:
          // sem ele o `finally` daqui desligaria o `ocupado` que a
          // recarga acabou de ligar.
          await carregarPergunta(salaId);
          return;
        }

        setEscolhida(null);
        setErro(err.message);
      } finally {
        if (ativoRef.current) setOcupado(false);
      }
    },
    [salaId, escolhida, ocupado, perguntaIndex, carregarPergunta, playSfx]
  );

  // O relogio de verdade e o do banco (pergunta_iniciada_em); a barra so
  // avisa quando estourou COM A TELA ABERTA, e a passada em branco vai
  // como resposta nula. Se ja chegou vencida, quem decide e o aluno.
  const tempoEsgotado = useCallback(() => {
    if (escolhida || ocupado || vencidaNaAbertura) return;

    responder(null);
  }, [escolhida, ocupado, vencidaNaAbertura, responder]);

  async function encerrar() {
    if (!salaId || ocupado) return;

    const confirmado = window.confirm(
      "Encerrar e ver seu resultado? As perguntas que faltam contam como não respondidas."
    );

    if (!confirmado) return;

    try {
      setOcupado(true);

      const info = await finalizarParticipacao(salaId);

      if (!ativoRef.current) return;

      setXpFinal({ ganho: info.xp_ganho, total: info.xp_total, nivel: info.nivel });

      await carregarPergunta(salaId);
    } catch (err) {
      if (!ativoRef.current) return;

      setErro(err.message);
      setOcupado(false);
    }
  }

  // Abre a proxima tentativa. Tudo que era "uma vez por partida" volta a
  // valer, entao o estado local das ajudas e do XP zera junto com o banco.
  async function novaTentativa() {
    if (!salaId || ocupado) return;

    try {
      setOcupado(true);
      setErro("");

      await jogarNovamente(salaId);

      if (!ativoRef.current) return;

      setXpFinal(null);
      setXpAnimado(false);
      setPoderUsado(false);
      setCartasUsadas(false);
      setCartasSalvas(null);

      await carregarPergunta(salaId);
    } catch (err) {
      if (!ativoRef.current) return;

      setErro(err.message);
      setOcupado(false);
    }
  }

  // Na volta de quem ja tinha terminado nao existe xp_ganho para animar:
  // o perfil ja carrega o total creditado, e a barra so nao pula.
  const xpTotal = xpFinal?.total ?? perfil?.xp ?? 0;
  const xpGanho = xpFinal?.ganho ?? null;
  const nivel = xpFinal?.nivel ?? perfil?.nivel ?? nivelDoXp(xpTotal);

  // A barra entra no XP de antes da partida e so entao corre ate o total,
  // para o aluno ver o ganho acontecendo.
  useEffect(() => {
    if (!finalizado) return;

    const animacao = setTimeout(() => setXpAnimado(true), 400);

    return () => clearTimeout(animacao);
  }, [finalizado]);

  const xpAntes = xpGanho === null ? xpTotal : Math.max(0, xpTotal - xpGanho);

  // Professor so chega aqui no quiz que ele mesmo publicou (o banco barra
  // os outros em entrar_sala). E um teste: nao conta XP nem ranking, e o
  // banco segura o XP mesmo que o retorno da RPC traga xp_ganho.
  const modoTeste = perfil?.role === "professor";
  const larguraXp = progressoDoNivel(xpAnimado ? xpTotal : xpAntes) * 100;

  if (erro && !dados) {
    return (
      <div className="container-fluid aberto-secao">
        <div className="alert alert-danger">{erro}</div>

        <div className="d-flex flex-wrap gap-3">
          <Link to="/dashboard/quizzes-abertos" className="partida-botao">
            🚪 Ver quizzes abertos
          </Link>

          {!modoTeste && (
            <Link
              to="/dashboard/entrar-sala"
              className="partida-botao partida-botao-claro"
            >
              🔑 Tentar outro código
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (pedindoApelido && !dados) {
    return (
      <div className="container-fluid aberto-secao">
        <EscolherApelido sugerido={pedindoApelido.sugerido} aoConfirmar={confirmarApelido} />
      </div>
    );
  }

  if (carregando || !dados) {
    return <p className="text-light">Abrindo o quiz...</p>;
  }

  const prazo = descreverPrazo(sala?.fecha_em);
  const total = resultado?.total_perguntas ?? sala?.total_perguntas ?? 0;

  // O cabecalho fala da pergunta que esta NA TELA (`pergunta.index`); a
  // barra fala do que ja foi respondido — e logo depois de responder isso
  // e o `proximo_index` do retorno, nao o `jogador` que ficou para tras.
  const indice = perguntaIndex ?? jogador?.pergunta_index ?? 0;
  const respondidas = resultado?.proximo_index ?? indice;
  const progresso = total > 0 ? Math.min(100, (respondidas / total) * 100) : 0;

  // O gabarito so existe depois de responder: CartaoAlternativa espera o
  // campo `correta`, que aqui e derivado do correta_id que o banco devolveu.
  const alternativas = (pergunta?.alternativas ?? []).map((alternativa) => ({
    ...alternativa,
    correta: resultado ? alternativa.id === resultado.correta_id : null,
  }));

  const perdeuOTempo = vencidaNaAbertura && !resultado;
  const questaoPulada = Boolean(resultado?.pulou || escolhida === "questao-pulada");

  // Depois de um F5 o estado local zera; o que o banco guardou vale se a
  // pergunta na tela for a mesma em que as cartas foram usadas.
  const eliminadasNaTela =
    eliminadas.length > 0
      ? eliminadas
      : cartasSalvas?.pergunta_index === perguntaIndex
        ? (cartasSalvas?.eliminadas ?? [])
        : [];

  return (
    <div className="container-fluid aberto-secao">
      {erro && <div className="alert alert-danger">{erro}</div>}

      {modoTeste && (
        <div className="alert alert-info">
          🧪 Modo teste: você está jogando o seu próprio quiz. Não vale XP nem
          ranking.
        </div>
      )}

      {/* ---------------- AINDA NAO ABRIU ---------------- */}
      {status === "agendada" && (
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <div className="partida-painel-forte p-5 text-center">
              <div style={{ fontSize: "3.5rem", lineHeight: 1 }} aria-hidden="true">
                🗓️
              </div>

              <h1 className="h3 fw-bold text-white mt-3 mb-2">
                Esse quiz ainda não abriu
              </h1>

              <p className="text-light mb-1">{sala?.quiz_titulo}</p>

              <p className="text-light mb-4">
                {descreverAbertura(sala?.abre_em) ??
                  "O professor ainda não liberou a entrada"}
                {sala?.abre_em ? ` (${formatarDataHora(sala.abre_em)})` : ""}. Guarde
                o código <strong>{sala?.codigo ?? codigo}</strong> e volte na hora.
              </p>

              <div className="d-flex flex-wrap justify-content-center gap-3">
                <Link to="/dashboard/quizzes-abertos" className="partida-botao">
                  🚪 Ver quizzes abertos
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- JANELA VENCIDA ---------------- */}
      {status === "fechada" && (
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <div className="partida-painel-forte p-5 text-center">
              <div style={{ fontSize: "3.5rem", lineHeight: 1 }} aria-hidden="true">
                🔒
              </div>

              <h1 className="h3 fw-bold text-white mt-3 mb-2">
                Esse quiz foi encerrado
              </h1>

              <p className="text-light mb-1">{sala?.quiz_titulo}</p>

              <p className="text-light mb-4">
                {sala?.fecha_em
                  ? `A janela fechou em ${formatarDataHora(sala.fecha_em)}.`
                  : "O professor encerrou o quiz."}{" "}
                O que você respondeu antes do prazo já foi contabilizado.
              </p>

              <div className="d-flex flex-wrap justify-content-center gap-3">
                <Link
                  to={`/dashboard/resultados/${sala?.id ?? salaId}`}
                  className="partida-botao"
                >
                  📄 Ver minhas respostas
                </Link>

                <Link
                  to="/dashboard/quizzes-abertos"
                  className="partida-botao partida-botao-claro"
                >
                  🚪 Outros quizzes abertos
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Em andamento sem pergunta nao deveria acontecer, mas tela em
          branco nao explica nada a quem esta no meio do quiz. */}
      {status === "em_andamento" && !pergunta && (
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <div className="partida-painel-forte p-5 text-center">
              <h1 className="h4 fw-bold text-white mb-2">
                Não consegui carregar a próxima pergunta
              </h1>

              <p className="text-light mb-4">
                Sua participação está salva. Tente de novo em alguns segundos.
              </p>

              <div className="d-flex flex-wrap justify-content-center gap-3">
                <button
                  type="button"
                  className="partida-botao"
                  disabled={ocupado}
                  onClick={() => carregarPergunta(salaId)}
                >
                  {ocupado ? "Carregando..." : "🔄 Tentar de novo"}
                </button>

                <Link
                  to="/dashboard/quizzes-abertos"
                  className="partida-botao partida-botao-claro"
                >
                  🚪 Outros quizzes abertos
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- PERGUNTA ---------------- */}
      {status === "em_andamento" && pergunta && (
        <div className="row justify-content-center g-4">
          <div className="col-lg-9">
            <div className="partida-painel px-4 py-3 mb-3">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-2">
                <span className="text-light fw-semibold">
                  Pergunta {indice + 1} de {total}
                  {tentativas?.maximo > 1 && (
                    <span className="aberto-meta ms-2">
                      · tentativa {tentativas.atual} de {tentativas.maximo}
                    </span>
                  )}
                </span>

                <div className="d-flex flex-wrap align-items-center gap-3">
                  <span className={`aberto-selo aberto-selo-${prazo.urgencia}`}>
                    ⏳ {prazo.texto}
                  </span>

                  {/* Depois de responder, o placar da faixa ja vem do
                      retorno: nao espera a proxima pergunta para subir. */}
                  <span className="fw-bold text-white" style={{ fontSize: "1.2rem" }}>
                    {resultado?.total_pontos ?? jogador?.pontos ?? 0} pts
                  </span>
                </div>
              </div>

              <div className="aberto-progresso" role="presentation">
                <div
                  className="aberto-progresso-preenchimento"
                  style={{ width: `${progresso}%` }}
                />
              </div>
            </div>

            <div className="partida-painel-forte p-4 mb-4">
              <div className="d-flex flex-wrap align-items-center gap-3">
                <div className="flex-grow-1" style={{ minWidth: "160px" }}>
                  <BarraTempo
                    key={pergunta.pergunta_id}
                    iniciadaEm={pergunta.iniciada_em}
                    tempo={pergunta.tempo}
                    congelado={Boolean(escolhida) || vencidaNaAbertura}
                    congelamentoIniciadoEm={congelamentoIniciadoEm}
                    congelamentoAte={congelamentoAte}
                    aoEsgotar={tempoEsgotado}
                  />
                </div>
                
                {/* Botão de Congelar */}
                <button
                  type="button"
                  onClick={ativarCongelamento}
                  disabled={poderUsado || congelando || Boolean(escolhida) || ocupado || perdeuOTempo}
                  className="partida-ajuda-botao partida-ajuda-congelar"
                >
                  {congelando ? "⏳..." : poderUsado ? "❄️ Usado" : "❄️ Congelar"}
                </button>

                {/* Botão das Cartas */}
                {!cartasAtivas && (
                  <CartasAjuda
                    usadas={cartasUsadas}
                    // Com 2 alternativas não há o que eliminar (o banco
                    // sempre deixa 2): a carta seria gasta à toa.
                    desabilitada={
                      Boolean(escolhida) ||
                      ocupado ||
                      perdeuOTempo ||
                      alternativas.length <= 2
                    }
                    aoAtivar={abrirCartas}
                  />
                )}
              </div>
            </div>

            {cartasAtivas && (
              <CartasAjuda
                usadas={cartasUsadas}
                ativas
                cartas={cartas}
                escolhida={cartaEscolhida}
                desabilitada={usandoCartas || Boolean(escolhida) || ocupado}
                aoEscolher={escolherCarta}
              />
            )}

            {/* Tempo estourado longe da tela: nada e gravado antes de o
                aluno confirmar, e a barra fica congelada em 0. */}
            {perdeuOTempo && (
              <div className="alert alert-warning" role="alert">
                <p className="fw-bold mb-1">
                  ⏰ O tempo desta pergunta acabou enquanto você estava fora
                </p>

                <p className="mb-3">
                  O cronômetro começa quando a pergunta é aberta e não para quando
                  você fecha o app. Esta pergunta vai contar como não respondida —
                  as próximas continuam valendo normalmente.
                </p>

                <button
                  type="button"
                  className="partida-botao"
                  disabled={ocupado}
                  onClick={() => responder(null)}
                >
                  {ocupado ? "Registrando..." : "➡️ Passar para a próxima"}
                </button>
              </div>
            )}

            <div className="partida-painel-forte p-4 mb-4">
              {(pergunta.topico || pergunta.reforco) && (
                <div className="d-flex flex-wrap gap-2 mb-2 small">
                  {pergunta.topico && (
                    <span className="badge rounded-pill text-bg-dark border border-secondary fw-normal">
                      {pergunta.topico}
                    </span>
                  )}
                  {/* ADR 005 v1.1: veio para frente porque o aluno errou
                      outra pergunta deste subtema. */}
                  {pergunta.reforco && (
                    <span
                      className="badge rounded-pill fw-normal"
                      style={{ background: "#F59E0B33", border: "1px solid #F59E0B", color: "#fff" }}
                      title="Você errou uma pergunta deste subtema, então veio mais uma para reforçar."
                    >
                      🔁 Reforço
                    </span>
                  )}
                </div>
              )}

              {pergunta.tipo === "vf" && (
                <span
                  className="badge mb-2"
                  style={{ background: "#6366F133", border: "1px solid #818CF8", color: "#fff" }}
                >
                  Verdadeiro ou Falso
                </span>
              )}

              <h2 className="text-white mb-0">{pergunta.enunciado}</h2>

              {pergunta.imagem_url && (
                <img
                  src={pergunta.imagem_url}
                  alt=""
                  className="mt-3 rounded d-block"
                  style={{ maxHeight: "240px", margin: "0 auto" }}
                />
              )}
            </div>

            <div className="row g-3">
              {alternativas.map((alternativa, posicao) => (
                <div key={alternativa.id} className="col-md-6">
                  <CartaoAlternativa
                    alternativa={alternativa}
                    indice={posicao}
                    escolhida={escolhida === alternativa.id}
                    revelando={Boolean(resultado)}
                    desabilitada={Boolean(escolhida) || ocupado || perdeuOTempo}
                    eliminada={eliminadasNaTela.includes(String(alternativa.id))}
                    aoEscolher={(alvo) => responder(alvo.id)}
                  />
                </div>
              ))}
            </div>

            {/* ---------------- FEEDBACK ---------------- */}
            {resultado && (
              <div
                className="partida-painel p-4 mt-4 partida-pontos-ganhos"
                style={{
                  border: `1px solid ${
                    resultado.correta
                      ? "rgba(16,185,129,.5)"
                      : questaoPulada
                        ? "rgba(245,158,11,.5)"
                        : "rgba(239,68,68,.4)"
                  }`,
                }}
              >
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
                  <div>
                    <h3 className="h4 mb-1">
                      {resultado.correta
                        ? "🎯 Acertou!"
                        : escolhida === "tempo-esgotado"
                          ? "⏰ Tempo esgotado"
                          : questaoPulada
                            ? "⏭️ Vamos para a próxima!"
                            : "❌ Não foi dessa vez"}
                    </h3>

                    {resultado.correta && (
                      <p className="text-light mb-0 small">
                        Pergunta {rotuloDificuldade(resultado.dificuldade)}
                      </p>
                    )}
                  </div>

                  <div
                    className="partida-numerao"
                    style={{
                      color: resultado.correta ? "#10B981" : "rgba(255,255,255,.55)",
                    }}
                  >
                    +{resultado.pontos ?? 0}
                  </div>
                </div>

                {resultado.explicacao && (
                  <p className="text-light mb-0 mt-3">💡 {resultado.explicacao}</p>
                )}

                <button
                  type="button"
                  className="partida-botao w-100 mt-4"
                  disabled={ocupado}
                  onClick={() => carregarPergunta(salaId)}
                >
                  {ocupado
                    ? "Carregando..."
                    : resultado.finalizado
                      ? "🏁 Ver meu resultado"
                      : "➡️ Próxima pergunta"}
                </button>
              </div>
            )}

            {/* Ações secundárias quando a pergunta está aberta */}
            {!resultado && (
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mt-4">
                <div>
                  {!perdeuOTempo && !jogador?.pulo_usado && (
                    <button
                      type="button"
                      className="partida-ajuda-botao partida-ajuda-pular"
                      disabled={ocupado}
                      onClick={pular}
                    >
                      ⏭️ Pular questão
                    </button>
                  )}
                </div>
                
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light"
                  disabled={ocupado}
                  onClick={encerrar}
                >
                  Encerrar e ver resultado
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- RESULTADO FINAL ---------------- */}
      {finalizado && (
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <div className="partida-painel-forte p-3 p-sm-4 p-md-5 text-center">
              <div style={{ fontSize: "3.5rem", lineHeight: 1 }} aria-hidden="true">
                🎉
              </div>

              <h1 className="h2 fw-bold text-white mt-3 mb-1">
                {tentativas?.maximo > 1
                  ? `Tentativa ${tentativas.atual} de ${tentativas.maximo} concluída!`
                  : "Quiz concluído!"}
              </h1>

              <p className="text-light mb-4">
                {sala?.quiz_titulo} ·{" "}
                {rotuloTema(sala?.categoria, sala?.subcategoria)}
              </p>

              {/* O numero acompanha a largura do quadro (container query em
                  quizAberto.css): com fonte fixa, "10/10" e "🔥 12" vazavam
                  para o quadro vizinho no celular e com a barra lateral. */}
              <div className="aberto-resultado-stats mb-4">
                <div className="partida-painel aberto-resultado-stat">
                  <div className="aberto-resultado-numero" style={{ color: "#7C3AED" }}>
                    {jogador?.pontos ?? 0}
                  </div>
                  <p className="text-light small mb-0">pontos</p>
                </div>

                <div className="partida-painel aberto-resultado-stat">
                  <div className="aberto-resultado-numero" style={{ color: "#10B981" }}>
                    {jogador?.acertos ?? 0}/{total}
                  </div>
                  <p className="text-light small mb-0">acertos</p>
                </div>

                <div className="partida-painel aberto-resultado-stat">
                  <div className="aberto-resultado-numero" style={{ color: "#F59E0B" }}>
                    <span className="aberto-resultado-emoji" aria-hidden="true">🔥</span>
                    {jogador?.melhor_streak ?? 0}
                  </div>
                  <p className="text-light small mb-0">melhor sequência</p>
                </div>
              </div>

              {/* Com mais de uma tentativa, o placar acima e o DESTA
                  tentativa; o professor ve a nota oficial, calculada pelo
                  criterio da sala (docs/TENTATIVAS-QUIZ-ABERTO.md). */}
              {tentativas?.historico?.length > 1 && (
                <div className="partida-painel p-4 text-start mb-4">
                  <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-2">
                    <strong className="text-white">
                      Nota que o professor vê: {tentativas.nota_pontos} pts
                    </strong>

                    <span className="aberto-meta">
                      {CRITERIOS_NOTA[tentativas.criterio_nota] ?? tentativas.criterio_nota}
                    </span>
                  </div>

                  <ul className="list-unstyled mb-0">
                    {tentativas.historico.map((item) => (
                      <li key={item.numero} className="text-light small">
                        Tentativa {item.numero}: {item.pontos} pts · {item.acertos}/
                        {total} acertos
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!modoTeste && (
              <div className="partida-painel p-4 text-start">
                <div className="d-flex justify-content-between align-items-end mb-2">
                  <strong className="text-white">Nível {nivel}</strong>

                  {xpGanho !== null && (
                    <span className="text-warning fw-bold">+{xpGanho} XP</span>
                  )}
                </div>

                <div className="partida-xp">
                  <div
                    className="partida-xp-preenchimento"
                    style={{ width: `${larguraXp}%` }}
                  />
                </div>

                <p className="text-light small mb-0 mt-2">
                  {xpTotal % XP_POR_NIVEL} / {XP_POR_NIVEL} XP para o próximo nível
                </p>
              </div>
              )}

              <div className="d-flex flex-wrap gap-3 mt-4">
                {tentativas?.pode_jogar_novamente && (
                  <button
                    type="button"
                    className="partida-botao flex-grow-1"
                    disabled={ocupado}
                    onClick={novaTentativa}
                  >
                    🔁 Jogar de novo ({tentativas.restantes}{" "}
                    {tentativas.restantes === 1 ? "tentativa restante" : "tentativas restantes"})
                  </button>
                )}

                <Link
                  to={`/dashboard/resultados/${sala?.id ?? salaId}`}
                  className="partida-botao flex-grow-1 text-center"
                >
                  📄 Ver minhas respostas
                </Link>

                <Link
                  to="/dashboard/quizzes-abertos"
                  className="partida-botao partida-botao-claro flex-grow-1 text-center"
                >
                  🚪 Outros quizzes abertos
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default JogarAbertoPage;