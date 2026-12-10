// supabase/functions/gerar-questoes/index.ts
//
// Recebe um PDF (base64) e devolve questões de múltipla escolha geradas pela
// IA (Claude por padrao; ver _shared/ia.ts). A chave fica como secret no Supabase, nunca no front-end:
//   ANTHROPIC_API_KEY=... (ver _shared/claude.ts)

import {
  CAMPO_CONCEITO,
  CAMPO_DIFICULDADE,
  CAMPO_DIFICULDADE_IA,
  CAMPO_SUBCATEGORIA,
  INSTRUCAO_CONCEITO,
  instrucaoSubcategoria,
  normalizarConceito,
  normalizarDificuldadeIa,
  normalizarNivel,
  normalizarSubcategoria,
  RUBRICA,
  RUBRICA_DIFICULDADE_IA,
} from "../_shared/dificuldade.ts";
import { faltaApoio, REGRAS_AUTOSSUFICIENCIA } from "../_shared/apoio.ts";
import { buscarCalibracao, instrucaoCalibracao } from "../_shared/calibracao.ts";
import { chaveIA, ehRecusa, gerarJson, type Parte } from "../_shared/ia.ts";
import { base64ParaBytes, tipoDaImagem } from "../_shared/imagens.ts";
import { ehTimeout } from "../_shared/tempo.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB de PDF

// Teto para a chamada ao modelo, MENOR que o do cliente de proposito.
//
// O front desiste em 120 s (`TEMPO_LIMITE_MS` em src/lib/gerarQuestoes.js).
// Se a funcao nao tivesse limite proprio, um PDF grande a faria bater no
// teto da plataforma Supabase, que derruba a conexao sem corpo de
// resposta - e o professor via so "a operacao passou do tempo limite",
// sem saber se foi o PDF, a rede ou a chave. Com os 90 s aqui, a funcao
// ainda tem 30 s de folga para responder com uma explicacao de verdade.
// Sem retry automatico (ver _shared/claude.ts): 429 e 5xx chegam na hora
// ao professor, em vez de ele esperar varias tentativas pela mesma
// noticia.
const TEMPO_LIMITE_MS = 90_000;

// Quantas questoes por pedido (o quiz aceita ate 30) e quantas por chamada
// ao modelo. Acima de POR_LOTE, a geracao vira lotes em paralelo.
const MAX_QUESTOES = 30;
const POR_LOTE = 10;

// Questao que cita texto/imagem que nao veio junto e descartada (ver
// _shared/apoio.ts). Cada lote pede esta folga a mais para repor.
const FOLGA = 0.3;

// O formulario mostra 5 campos (A-E), mas aceita de 2 a 5. Quem chama
// decide (src/lib/gerarQuestoes.js manda `alternativas`), entao o schema
// e montado por requisicao.
// Figuras extraidas do PDF pelo navegador (src/lib/figurasPdf.js). O
// modelo ve cada uma com um rotulo (F1, F2...) e diz qual a questao usa.
// O recorte e do navegador, exato; o modelo so escolhe.
const MAX_FIGURAS = 12;
const MAX_BYTES_FIGURA = 600 * 1024;

type Figura = { id: string; pagina: number; mime: string; base64: string };

function lerFiguras(bruto: unknown): Figura[] {
  if (!Array.isArray(bruto)) return [];
  const figuras: Figura[] = [];
  for (const f of bruto.slice(0, MAX_FIGURAS)) {
    if (!f || typeof f.id !== "string" || !/^F\d{1,2}$/.test(f.id)) continue;
    if (typeof f.base64 !== "string" || (f.base64.length * 3) / 4 > MAX_BYTES_FIGURA) continue;
    const bytes = base64ParaBytes(f.base64);
    const tipo = bytes && tipoDaImagem(bytes);
    if (!tipo || figuras.some((x) => x.id === f.id)) continue;
    figuras.push({
      id: f.id,
      pagina: Number.isInteger(f.pagina) ? f.pagina : 0,
      mime: tipo.mime,
      base64: f.base64.replace(/^data:[^;]+;base64,/, ""),
    });
  }
  return figuras;
}

const montarSchema = (porQuestao: number, idsFiguras: string[] = []) => ({
  type: "object",
  properties: {
    questoes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pergunta: {
            type: "string",
            description: "O enunciado da pergunta.",
          },
          alternativas: {
            type: "array",
            description: `Exatamente ${porQuestao} alternativas.`,
            items: { type: "string" },
            minItems: porQuestao,
            maxItems: porQuestao,
          },
          correta: {
            type: "integer",
            description: `Índice (0 a ${porQuestao - 1}) da alternativa correta.`,
            minimum: 0,
            maximum: porQuestao - 1,
          },
          // Sai de graca: e a mesma chamada e o mesmo PDF. Quem acabou de
          // escrever a questao e quem melhor sabe o quanto ela exige.
          dificuldade: CAMPO_DIFICULDADE,
          subcategoria: CAMPO_SUBCATEGORIA,
          conceito: CAMPO_CONCEITO,
          dificuldade_ia: CAMPO_DIFICULDADE_IA,
          ...(idsFiguras.length
            ? {
              figura: {
                type: "string",
                enum: ["", ...idsFiguras],
                description:
                  "Id da figura (F1, F2...) que a questão usa, ou \"\" se a questão não depende de figura.",
              },
            }
            : {}),
        },
        // Os dois campos novos sao obrigatorios: com o schema estrito,
        // campo opcional so produz resposta inconsistente entre questoes.
        required: [
          "pergunta",
          "alternativas",
          "correta",
          "dificuldade",
          "subcategoria",
          "conceito",
          "dificuldade_ia",
          ...(idsFiguras.length ? ["figura"] : []),
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["questoes"],
  additionalProperties: false,
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  if (req.method !== "POST") {
    return json({ erro: "Método não permitido." }, 405);
  }

  const credencial = chaveIA();

  if ("erro" in credencial) {
    return json({ erro: credencial.erro }, 500);
  }

  const apiKey = credencial.chave;

  let corpo;

  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "Corpo da requisição inválido." }, 400);
  }

  const {
    pdfBase64,
    quantidade = 5,
    alternativas = 5,
    dificuldade = "Médio",
    categoria = "",
    subcategoriasSugeridas = [],
  } = corpo ?? {};

  const figuras = lerFiguras(corpo?.figuras);
  const idsFiguras = figuras.map((f) => f.id);

  if (typeof pdfBase64 !== "string" || !pdfBase64) {
    return json({ erro: "Envie o PDF no campo pdfBase64." }, 400);
  }

  // O base64 ocupa ~4/3 do tamanho original do arquivo.
  if ((pdfBase64.length * 3) / 4 > MAX_BYTES) {
    return json({ erro: "PDF maior que 10 MB." }, 413);
  }

  const total = Math.min(Math.max(Number(quantidade) || 5, 1), MAX_QUESTOES);
  const porQuestao = Math.min(Math.max(Number(alternativas) || 5, 2), 5);

  // Sem acento e ja validado: e o valor que vira fallback de qualquer
  // questao cujo rotulo o modelo devolver fora do enum.
  const nivelDoQuiz = normalizarNivel(dificuldade, "Medio");

  // Ate 10 questoes por chamada; acima disso, lotes em paralelo, cada um
  // focado num trecho do PDF. Uma chamada unica de 30 levaria ~2 min e
  // bateria no teto de 150 s do caminho (Caddy/Kong/edge); em paralelo o
  // tempo fica o de um lote.
  const nLotes = Math.ceil(total / POR_LOTE);
  const tamanhos = Array.from(
    { length: nLotes },
    (_, i) => Math.floor(total / nLotes) + (i < total % nLotes ? 1 : 0),
  );

  // Regua da dificuldade_ia ajustada pelos dados reais (uma busca por pedido).
  const calibracao = instrucaoCalibracao(
    await buscarCalibracao(req.headers.get("authorization"), String(categoria ?? "")),
  );

  const instrucoesDoLote = (qtd: number, lote: number) => [
    `Gere exatamente ${qtd} questões de múltipla escolha em português do Brasil`,
    "com base no conteúdo do PDF anexado.",
    "",
    "Regras:",
    `- Cada questão tem exatamente ${porQuestao} alternativas.`,
    `- Apenas uma alternativa é correta; as outras ${porQuestao - 1} devem ser plausíveis, mas erradas.`,
    `- O campo "correta" é o índice (0 a ${porQuestao - 1}) da alternativa correta.`,
    "- Use somente informações presentes no documento. Não invente dados.",
    "- Não numere as alternativas (nada de \"a)\", \"1.\" etc.) — apenas o texto.",
    "- Não repita o mesmo assunto em duas questões.",
    // Antes esta linha pedia que TODAS as questoes tivessem o mesmo
    // nivel, e era o motivo de a coluna dificuldade nunca variar. Agora
    // ela e o centro de gravidade do conjunto, nao um carimbo.
    `- O quiz como um todo é de nível ${dificuldade}: a maior parte das questões deve ficar nesse nível, mas varie.`,
    categoria ? `- Contexto/matéria: ${categoria}.` : "",
    nLotes > 1
      ? `- Este pedido é a parte ${lote + 1} de ${nLotes} de um conjunto maior, gerado em paralelo. ` +
        `Divida o PDF em ${nLotes} trechos iguais, pela ordem das páginas, e tire as questões ` +
        `principalmente do trecho ${lote + 1}, para não repetir o que as outras partes cobrem.`
      : "",
    "",
    REGRAS_AUTOSSUFICIENCIA,
    "",
    RUBRICA,
    "",
    RUBRICA_DIFICULDADE_IA,
    calibracao,
    "",
    instrucaoSubcategoria(subcategoriasSugeridas),
    INSTRUCAO_CONCEITO,
    figuras.length
      ? [
        "",
        `Figuras: depois do PDF vêm ${figuras.length} figura(s) recortada(s) dele, cada uma precedida do seu id (F1, F2...) e da página.`,
        "- O PDF tem figuras: USE-AS. Toda figura com conteúdo (gráfico, mapa, tabela, diagrama, foto, esquema) " +
          (nLotes > 1 ? "das páginas do seu trecho " : "") +
          "deve render pelo menos uma questão que só se responde olhando para ela " +
          "(ler um valor do gráfico, comparar barras, identificar no mapa, interpretar o esquema).",
        "- Nessas questões, ponha o id da figura no campo \"figura\" e escreva o enunciado como \"Observe a figura...\" ou \"De acordo com o gráfico...\".",
        "- Figura que é só logotipo, propaganda, foto de pessoa ou miniatura de outro artigo NÃO vira questão.",
        "- Questão que se responde só com o texto leva \"figura\": \"\".",
        "- Ignore logotipos, ícones, enfeites e fotos sem relação com o conteúdo.",
        "- A mesma figura pode servir a mais de uma questão.",
      ].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  // Descarta qualquer questão fora do formato esperado pelo formulário.
  // O enunciado, as alternativas e o gabarito sao inegociaveis: sem
  // eles nao ha questao.
  // deno-lint-ignore no-explicit-any
  const validar = (questoes: any[]) =>
    questoes
      .filter(
        (q) =>
          q &&
          typeof q.pergunta === "string" &&
          Array.isArray(q.alternativas) &&
          q.alternativas.length === porQuestao &&
          q.alternativas.every((alt: unknown) => typeof alt === "string" && alt.trim()) &&
          Number.isInteger(q.correta) &&
          q.correta >= 0 &&
          q.correta < porQuestao,
      )
      // Ja os dois rotulos sao normalizados, nunca motivo de descarte:
      // jogar fora uma questao boa por causa de um "Médio" com acento
      // seria o pior dos dois mundos. Nivel invalido cai na dificuldade
      // do quiz; subcategoria vazia vira null e o banco herda a do quiz.
      .map((q) => ({
        ...q,
        dificuldade: normalizarNivel(q.dificuldade, nivelDoQuiz),
        subcategoria: normalizarSubcategoria(q.subcategoria),
        conceito: normalizarConceito(q.conceito),
        dificuldade_ia: normalizarDificuldadeIa(q.dificuldade_ia),
        // So ids que foram enviados; qualquer outra coisa vira "sem figura".
        figura: typeof q.figura === "string" && idsFiguras.includes(q.figura) ? q.figura : "",
      }))
      // Cita texto/imagem que o aluno nao vai ver: fora.
      .filter((q) => !faltaApoio(q.pergunta, Boolean(q.figura)));

  const gerarLote = async (qtd: number, lote: number) => {
    const pedidas = Math.min(POR_LOTE + 3, Math.ceil(qtd * (1 + FOLGA)));
    const resultado = (await gerarJson({
      apiKey,
      partes: [
        { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
        ...figuras.flatMap((f): Parte[] => [
          { text: `Figura ${f.id}${f.pagina ? ` (página ${f.pagina})` : ""}:` },
          { inlineData: { mimeType: f.mime, data: f.base64 } },
        ]),
        { text: instrucoesDoLote(pedidas, lote) },
      ],
      schema: montarSchema(porQuestao, idsFiguras),
      timeoutMs: TEMPO_LIMITE_MS,
      raciocinio: "medium",
      maxTokens: 16000,
    })) as { questoes?: unknown[] } | null;

    return validar(resultado?.questoes ?? []).slice(0, qtd);
  };

  try {
    // Um lote que falha nao derruba os outros; so da erro se todos falharem
    // (e ai o erro do primeiro e tratado abaixo, como antes).
    const lotes = await Promise.allSettled(tamanhos.map((qtd, i) => gerarLote(qtd, i)));
    const prontos = lotes.flatMap((l) => (l.status === "fulfilled" ? [l.value] : []));

    if (prontos.length === 0) {
      throw (lotes[0] as PromiseRejectedResult).reason;
    }

    // Lotes paralelos podem coincidir num enunciado: fica o primeiro.
    const vistos = new Set<string>();
    const validas = prontos.flat().filter((q) => {
      const chave = q.pergunta.trim().toLowerCase().replace(/\s+/g, " ");
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });

    if (validas.length === 0) {
      return json(
        { erro: "Não foi possível gerar questões a partir deste PDF." },
        422,
      );
    }

    return json({ questoes: validas.slice(0, total) });
  } catch (err) {
    console.error("Erro ao gerar questões:", err);

    if (ehRecusa(err)) {
      return json(
        { erro: "O conteúdo do PDF não pôde ser processado." },
        422,
      );
    }

    // O timeout precisa de tratamento proprio: sem ele, os 90 s acima
    // nao servem para nada. O professor receberia a mensagem generica de
    // 500 e nao saberia que o problema foi o tamanho do PDF - que e
    // justamente a unica coisa que ele consegue resolver sozinho.
    if (ehTimeout(err)) {
      return json(
        {
          erro:
            "A IA passou de 90 segundos sem responder e a geração foi cancelada. " +
            "Tente um PDF menor, com menos páginas, ou peça menos perguntas.",
        },
        504,
      );
    }

    return json(
      { erro: (err as Error)?.message ?? "Falha ao gerar as questões." },
      500,
    );
  }
});
