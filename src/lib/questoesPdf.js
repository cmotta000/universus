// src/lib/questoesPdf.js
//
// Extrai questões de múltipla escolha (A–E) de um PDF que JÁ contém as
// questões prontas — não gera nada, não chama IA, não usa rede. Todo o
// trabalho acontece no navegador com o pdf.js (Mozilla).
//
// O módulo é dividido em duas metades de propósito:
//   - parsearQuestoes(texto): função pura, sem navegador, testável isolada.
//   - extrairTextoDoPdf(arquivo): a parte que depende do pdf.js.
// Por isso o pdf.js é importado dinamicamente lá dentro, e não no topo.

import { conferirAssinaturaPdf } from "./arquivoPdf";

export const TAMANHO_MAXIMO_PDF = 20 * 1024 * 1024; // 20 MB

export const MAX_ALTERNATIVAS = 5; // A, B, C, D, E

const LETRAS = ["A", "B", "C", "D", "E"];

// ---------------------------------------------------------------------
// Padrões de texto
// ---------------------------------------------------------------------

// Com a palavra, a pontuação depois do número é opcional:
// "Questão 4", "QUESTÃO 5 - DISCURSIVA", "Questão 19 – Qual é...", "Questão nº 3:".
export const RE_QUESTAO_PALAVRA =
  /^quest(?:ão|ao)\s*(?:n[º°o.]\s*)?0*(\d{1,3})(?!\d)\s*[).\-–—:]?\s*(.*)$/i;

// Só o número exige pontuação: "1.", "2)", "03 -". E não pode ser número
// com casas ("172.16.1.0", "2.5 horas"), que é conteúdo, não questão.
export const RE_QUESTAO_NUMERO = /^0*(\d{1,3})\s*[).\-–—:](?!\d)\s*(.*)$/;

// Quando a prova usa "Questão N" (pelo menos duas vezes), só esse
// cabeçalho abre questão: as linhas "1.", "2." viram itens do enunciado
// (instruções da capa, afirmativas numeradas, endereços IP).
function provaComPalavraQuestao(linhas) {
  return linhas.filter((linha) => RE_QUESTAO_PALAVRA.test(linha)).length >= 2;
}

// Marca de "esta e a certa" antes da letra: "*c)", "✓ c)", "(X) c)", "[x] c)".
// "( ) c)" / "[ ] c)" (caixinha vazia) e aceito, mas nao marca nada.
const MARCA_INICIO = String.raw`(?:[*✓✔✅☑]+|[(\[]\s*[xX✓✔*]?\s*[)\]])`;

// "a) texto", "(A) texto", "b. texto", "c - texto", com marca opcional antes.
// Exige pontuação depois da letra: sem isso, uma frase como "A prova foi..."
// seria confundida com a alternativa A.
// Grupos: 1 = marca, 2 = letra, 3 = texto.
const RE_ALTERNATIVA = new RegExp(
  String.raw`^(${MARCA_INICIO})?\s*\(?\s*([a-eA-E])\s*[).\-–—:]\s*(.+)$`
);

// Marca de "certa" no fim da alternativa: "Brasília *", "Brasília (X)",
// "Brasília ✓", "Brasília (correta)", "Brasília <- correta".
const RE_MARCA_FIM =
  /\s*(?:\*+|[✓✔✅☑]+|[([]\s*(?:x|✓|✔|correta|certa|resposta\s+correta|gabarito)\s*[)\]]|(?:<-|←|<=|=>)\s*(?:resposta\s+)?(?:correta|certa)?)\s*$/i;

// Linha de resposta com LETRA, logo depois das alternativas:
// "Resposta: C", "Gabarito - B", "Resposta correta: (D)", "R: A",
// "Alternativa correta: C) Brasília", "Resposta correta é a letra C",
// "Letra C", "Opção correta = b", "Answer: c".
// Depois da letra só pode vir fim de linha ou pontuação + texto: assim
// "Alternativa correta: a camada física" NÃO e lida como letra A (vira
// resposta por texto, abaixo).
const RE_RESPOSTA = new RegExp(
  String.raw`^(?:respostas?|resp\.?|r|gabarito|alternativa|letra|op[çc][ãa]o|answer|solu[çc][ãa]o)` +
    String.raw`(?:\s+(?:correta|certa|esperada))?\s*(?:[ée]\s+)?(?:a\s+)?[:\-–—=]?\s*(?:letra\s+)?` +
    String.raw`[(\[]?\s*([a-eA-E])\s*(?:[)\]]\s*(?:[.\-–—:]\s*)?.*|[.\-–—:]\s*.*|)$`,
  "i"
);

// Resposta pelo TEXTO da alternativa: "Resposta: Brasília",
// "Gabarito: Camada Física". Só vale depois das alternativas.
const RE_RESPOSTA_TEXTO =
  /^(?:respostas?|resp\.?|gabarito|alternativa)(?:\s+(?:correta|certa|esperada))?\s*[:\-–—=]\s*(.+)$/i;

// Cabeçalho do bloco de gabarito: "GABARITO", "Gabarito oficial",
// "GABARITO – USO DO INSTRUTOR", "Respostas corretas", "Chave de respostas",
// "Answer key", "Gabarito: 1-B 2-C". Só é aceito se o que vem depois
// realmente tiver pares questão→letra (ver extrairGabarito).
const RE_CABECALHO_GABARITO =
  /^(?:gabarito|chave\s+de\s+respostas?|respostas?|answer\s+key|resolu[çc][ãa]o)\b/i;

// "FOLHA DE RESPOSTAS" / "Cartão-resposta": a grade em branco para o aluno
// preencher. Não é gabarito, mas marca o fim das questões; sem cortar aqui,
// as linhas da grade ("1 ____ 6 ____") viravam continuação da última
// alternativa.
const RE_FOLHA_RESPOSTAS =
  /^(folha\s+de\s+respostas?|cart[ãa]o[\s-]+respostas?)\s*(?:[:\-–—].*)?$/i;

// Par "1-C", "2) A", "03: B", "1 B", "1 – (C)", "1=c", "Q1: C".
const RE_PAR_GABARITO =
  /(\d{1,3})\s*[).\-–—:=]?\s*\(?\s*([a-eA-E])\s*\)?(?![a-zA-ZÀ-ÿ0-9])/g;

// Rótulos que podem aparecer nas linhas/tabelas de gabarito e não são dado.
const RE_ROTULOS_GABARITO =
  /\b(?:quest(?:ão|ao|ões|oes)|q|n[º°o]|resp(?:osta)?s?|letras?|gabarito|alternativas?|corretas?|itens|item)\b\.?|\bq(?=\d)/gi;

// Duas ou mais alternativas na mesma linha: "a) Sim b) Não c) Talvez".
// Acontece quando o PDF usa colunas e o texto é achatado numa linha só.
const RE_ALTERNATIVA_INLINE = /(?:^|\s)\(?([a-eA-E])\)\s+/g;

// Linha que é só número de página, "Página 3", "3 de 12".
const RE_RODAPE = /^(p[áa]g(?:ina)?\.?\s*)?\d{1,3}(\s*(\/|de)\s*\d{1,3})?$/i;

function letraParaIndice(letra) {
  return LETRAS.indexOf(String(letra).toUpperCase());
}

// ---------------------------------------------------------------------
// Normalização
// ---------------------------------------------------------------------

function normalizarLinhas(texto) {
  return String(texto)
    .replace(/\r\n?/g, "\n")
    // PDFs usam espaco fixo e outros espacos Unicode; normalizar aqui
    // evita que os padroes abaixo errem por causa disso.
    .replace(/[\u00A0\u1680\u2000-\u200B\u202F\u205F\u3000]/g, " ")
    .split("\n")
    .map((linha) => linha.replace(/\s+/g, " ").trim())
    .filter((linha) => linha.length > 0 && !RE_RODAPE.test(linha));
}

// Quebra "a) Sim b) Não c) Talvez" em três linhas. Só age quando encontra
// pelo menos duas marcações, senão um texto comum com "a)" no meio seria
// picotado sem necessidade.
function dividirAlternativasNaLinha(linha) {
  const marcas = [...linha.matchAll(RE_ALTERNATIVA_INLINE)];

  if (marcas.length < 2) {
    return [linha];
  }

  // As letras precisam estar em sequência alfabética (a, b, c...). Se não
  // estiverem, provavelmente é texto comum e não uma fileira de alternativas.
  const letras = marcas.map((m) => m[1].toUpperCase());
  const emSequencia = letras.every(
    (letra, i) => i === 0 || letraParaIndice(letra) === letraParaIndice(letras[i - 1]) + 1
  );

  if (!emSequencia) {
    return [linha];
  }

  const partes = [];
  const inicioPrimeira = marcas[0].index + (marcas[0][0].startsWith(" ") ? 1 : 0);

  if (inicioPrimeira > 0) {
    partes.push(linha.slice(0, inicioPrimeira).trim());
  }

  marcas.forEach((marca, i) => {
    const inicio = marca.index + (marca[0].startsWith(" ") ? 1 : 0);
    const fim = i + 1 < marcas.length ? marcas[i + 1].index : linha.length;

    partes.push(linha.slice(inicio, fim).trim());
  });

  return partes.filter((parte) => parte.length > 0);
}

// ---------------------------------------------------------------------
// Bloco de gabarito no fim do documento
// ---------------------------------------------------------------------

// Uma linha "de gabarito" só tem pares/números/letras soltas e rótulos:
// "1 B 6 B 11 B", "1-C, 2-A", "Questão 1 2 3 4 5", "Resposta B C B B A",
// "B C A D". Devolve o que achou, ou null se a linha tem texto de verdade
// (enunciado, observação, alternativa).
function analisarLinhaGabarito(linha) {
  if (RE_ALTERNATIVA.test(linha) || RE_RESPOSTA.test(linha) || RE_FOLHA_RESPOSTAS.test(linha)) {
    return null;
  }

  let resto = linha.replace(RE_ROTULOS_GABARITO, " ").replace(/[|_;,•]/g, " ");
  const pares = [];

  resto = resto.replace(RE_PAR_GABARITO, (_, numero, letra) => {
    pares.push([Number(numero), letraParaIndice(letra)]);
    return " ";
  });

  const numeros = [];
  const letras = [];

  for (const bruto of resto.split(/\s+/)) {
    const token = bruto.replace(/[().:\-–—=[\]]/g, "");

    if (!token) {
      continue;
    }

    if (/^\d{1,3}$/.test(token)) {
      numeros.push(Number(token));
    } else if (/^[a-eA-E]$/.test(token)) {
      letras.push(letraParaIndice(token));
    } else {
      return null;
    }
  }

  return { pares, numeros, letras };
}

function ehCabecalhoGabarito(linha) {
  return (
    RE_CABECALHO_GABARITO.test(linha) &&
    !RE_RESPOSTA.test(linha) &&
    linha.length <= 80 &&
    !linha.includes("?")
  );
}

// Linha que pertence ao bloco de gabarito: outro cabeçalho ("GABARITO" em
// cima de "Respostas corretas") ou uma linha só de rótulos/pares/letras.
function parteDoGabarito(linha) {
  return ehCabecalhoGabarito(linha) || analisarLinhaGabarito(linha) !== null;
}

// Lê um bloco de gabarito em qualquer um destes formatos:
//   - pares numerados, verticais ou em tabela: "1-C", "1 B 6 B 11 B";
//   - tabela horizontal: linha "1 2 3 4 5" seguida de "B C B B A";
//   - só letras, em ordem ("B C B B A"), quando `sequencial` (bloco que
//     veio depois de um cabeçalho "Gabarito").
function lerBlocoGabarito(linhas, { sequencial }) {
  const gabarito = new Map();
  let numerosPendentes = null;
  let proximo = 1;

  for (const linha of linhas) {
    const lido = analisarLinhaGabarito(linha);

    if (!lido) {
      numerosPendentes = null;
      continue;
    }

    for (const [numero, indice] of lido.pares) {
      gabarito.set(numero, indice);
    }

    if (lido.pares.length > 0) {
      numerosPendentes = null;
      continue;
    }

    if (lido.numeros.length > 0 && lido.letras.length === 0) {
      numerosPendentes = lido.numeros;
      continue;
    }

    if (lido.letras.length > 0 && lido.numeros.length === 0) {
      if (numerosPendentes && numerosPendentes.length === lido.letras.length) {
        numerosPendentes.forEach((numero, i) => gabarito.set(numero, lido.letras[i]));
      } else if (sequencial) {
        for (const indice of lido.letras) {
          while (gabarito.has(proximo)) {
            proximo += 1;
          }
          gabarito.set(proximo, indice);
        }
      }
    }

    numerosPendentes = null;
  }

  return gabarito;
}

// Muitas provas trazem as respostas num bloco separado, em geral no fim.
// Separa esse bloco do corpo e devolve um mapa numeroDaQuestao -> índice.
function extrairGabarito(linhas) {
  // A folha de respostas em branco encerra as questões, com ou sem gabarito
  // depois dela.
  const folha = linhas.findIndex((linha) => RE_FOLHA_RESPOSTAS.test(linha));
  const fimDasQuestoes = folha === -1 ? linhas.length : folha;

  // 1. Com cabeçalho ("GABARITO – USO DO INSTRUTOR", "Respostas corretas"...).
  // Testa do último para o primeiro e só aceita se, depois dele, não houver
  // mais alternativas (senão era uma palavra no meio de um enunciado) e o
  // bloco tiver pelo menos uma resposta.
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    const linha = linhas[i];

    if (!ehCabecalhoGabarito(linha)) {
      continue;
    }

    if (linhas.slice(i + 1).some((l) => RE_ALTERNATIVA.test(l))) {
      continue;
    }

    // O "cabeçalho" pode ser a 2ª linha de uma tabela horizontal
    // ("Questão | 1 | 2 | 3" / "Resposta | B | C | A"): inclui no bloco as
    // linhas de gabarito logo acima dele.
    let inicio = i;

    while (inicio > 0 && parteDoGabarito(linhas[inicio - 1])) {
      inicio -= 1;
    }

    // A própria linha do cabeçalho pode trazer as respostas:
    // "Gabarito: 1-B 2-C 3-A".
    const gabarito = lerBlocoGabarito(linhas.slice(inicio), { sequencial: true });

    if (gabarito.size > 0) {
      return { gabarito, corpo: linhas.slice(0, Math.min(inicio, fimDasQuestoes)) };
    }
  }

  // 2. Sem cabeçalho: linhas de gabarito no fim do documento
  // ("1-B 2-C 3-A ..."). Exige pares numerados (ao menos 2) para não
  // confundir com o fim de uma alternativa.
  let inicio = linhas.length;

  while (inicio > 0 && analisarLinhaGabarito(linhas[inicio - 1])) {
    inicio -= 1;
  }

  if (inicio < linhas.length) {
    const gabarito = lerBlocoGabarito(linhas.slice(inicio), { sequencial: false });

    if (gabarito.size >= 2) {
      return { gabarito, corpo: linhas.slice(0, Math.min(inicio, fimDasQuestoes)) };
    }
  }

  return { gabarito: new Map(), corpo: linhas.slice(0, fimDasQuestoes) };
}

// ---------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------

function novaQuestao(numero, textoInicial) {
  return {
    numero,
    pergunta: textoInicial ? textoInicial.trim() : "",
    alternativas: [],
    // Índices marcados como certos antes da letra ("*c)", "(X) c)").
    marcadas: [],
    // "Resposta: Brasília": resolvido contra o texto das alternativas.
    respostaTexto: null,
    correta: null,
  };
}

// Alternativa marcada como certa no fim do texto: "c) Brasília *",
// "c) Brasília (X)", "c) Brasília ✓", "c) Brasília (correta)".
function separarMarcaDeCorreta(texto) {
  let limpo = texto.trim();
  let marcada = false;

  // Pode haver mais de uma marca ("Brasília * (correta)").
  while (RE_MARCA_FIM.test(limpo) && limpo.replace(RE_MARCA_FIM, "").trim()) {
    limpo = limpo.replace(RE_MARCA_FIM, "").trim();
    marcada = true;
  }

  return { texto: limpo, marcada };
}

// Compara textos ignorando acento, caixa e pontuação.
function normalizarTexto(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// "Resposta: Brasília" -> índice da alternativa com esse texto. Primeiro
// igualdade exata; senão, uma única alternativa que contenha (ou esteja
// contida em) o texto. Ambíguo = null.
function indicePorTexto(alternativas, resposta) {
  const alvo = normalizarTexto(resposta);

  if (!alvo) {
    return null;
  }

  const normalizadas = alternativas.map(normalizarTexto);
  const exata = normalizadas.indexOf(alvo);

  if (exata !== -1) {
    return exata;
  }

  const parciais = normalizadas
    .map((alt, i) => (alt && (alt.includes(alvo) || alvo.includes(alt)) ? i : -1))
    .filter((i) => i !== -1);

  return parciais.length === 1 ? parciais[0] : null;
}

/**
 * Converte o texto cru de uma prova em questões estruturadas.
 *
 * Função pura: mesma entrada, mesma saída, sem tocar em rede ou navegador.
 *
 * @param {string} texto
 * @returns {{questoes: Array, avisos: string[]}} questões no formato do
 *   formulário (`correta` é o índice da certa, ou `null` se não foi possível
 *   determinar) e avisos legíveis sobre o que foi descartado.
 */
export function parsearQuestoes(texto) {
  const linhasBrutas = normalizarLinhas(texto);
  const { gabarito, corpo } = extrairGabarito(linhasBrutas);

  const linhas = corpo.flatMap(dividirAlternativasNaLinha);

  const questoes = [];
  const avisos = [];
  const porPalavra = provaComPalavraQuestao(linhas);
  const RE_QUESTAO = porPalavra ? RE_QUESTAO_PALAVRA : RE_QUESTAO_NUMERO;

  let atual = null;
  // Para onde vai uma linha de continuação: o enunciado ou a última alternativa.
  let destino = null;

  function fechar() {
    if (!atual) {
      return;
    }

    // Com o texto das alternativas já completo, tira a marca de "certa" e,
    // se ainda não houver resposta, usa a marca como gabarito. Um "Resposta:"
    // explícito tem prioridade e por isso não é sobrescrito aqui.
    atual.alternativas = atual.alternativas.map((texto, indice) => {
      const { texto: limpo, marcada } = separarMarcaDeCorreta(texto);

      if (marcada && atual.correta === null) {
        atual.correta = indice;
      }

      return limpo;
    });

    if (atual.correta === null && atual.marcadas.length > 0) {
      atual.correta = atual.marcadas[0];
    }

    if (atual.correta === null && atual.respostaTexto) {
      atual.correta = indicePorTexto(atual.alternativas, atual.respostaTexto);
    }

    delete atual.marcadas;
    delete atual.respostaTexto;

    questoes.push(atual);
    atual = null;
    destino = null;
  }

  for (let linha of linhas) {
    const alternativa = RE_ALTERNATIVA.exec(linha);

    // A checagem de alternativa vem antes da de resposta porque "a) Sim"
    // casaria com RE_RESPOSTA pelo atalho "r".
    if (alternativa && atual) {
      const indice = letraParaIndice(alternativa[2]);
      const esperado = atual.alternativas.length;

      // Só aceita a próxima letra da sequência. Isso evita que uma linha
      // solta "e) " no meio do enunciado vire alternativa fora de ordem.
      if (indice === esperado && indice < MAX_ALTERNATIVAS) {
        // A marca de "certa" (asterisco/(X)) só é procurada ao fechar a
        // questão: ela costuma vir no fim da alternativa, que pode ainda
        // estar quebrada em outras linhas.
        atual.alternativas.push(alternativa[3].trim());

        // Marca antes da letra com x/✓/* = alternativa certa. Caixinha
        // vazia "( )" não marca nada.
        if (alternativa[1] && /[xX✓✔✅☑*]/.test(alternativa[1])) {
          atual.marcadas.push(indice);
        }

        destino = "alternativa";
        continue;
      }
    }

    const resposta = RE_RESPOSTA.exec(linha);

    if (resposta && atual) {
      atual.correta = letraParaIndice(resposta[1]);
      destino = null;
      continue;
    }

    // "Resposta: Brasília" (pelo texto). Só depois das alternativas, para
    // não engolir um enunciado que comece com "Resposta: ...".
    const respostaTexto = RE_RESPOSTA_TEXTO.exec(linha);

    if (respostaTexto && atual && atual.alternativas.length >= 2) {
      atual.respostaTexto = respostaTexto[1];
      destino = null;
      continue;
    }

    const questao = RE_QUESTAO.exec(linha);

    // Um número solto só reinicia a questão se a anterior já tiver
    // alternativas, ou se for o seguinte da sequência (questão discursiva,
    // sem alternativas, não engole a próxima). Sem isso, um enunciado que
    // cite "em 1500, o Brasil..." cortaria a questão. "Questão N" sempre abre.
    const numero = questao ? Number(questao[1]) : null;

    if (
      questao &&
      (!atual || porPalavra || atual.alternativas.length > 0 || numero === atual.numero + 1)
    ) {
      fechar();

      atual = novaQuestao(numero, questao[2]);
      destino = "pergunta";
      continue;
    }

    if (!atual) {
      continue; // lixo antes da primeira questão (capa, instruções)
    }

    // "Questão 1" numa linha e "1. A figura..." na seguinte: o número
    // repetido não entra no enunciado.
    if (destino === "pergunta" && !atual.pergunta) {
      const repetido = RE_QUESTAO_NUMERO.exec(linha);

      if (repetido && Number(repetido[1]) === atual.numero) {
        atual.pergunta = repetido[2].trim();
        continue;
      }
    }

    // "Questão 19" numa linha e "– Qual é..." na seguinte: tira o traço.
    if (destino === "pergunta" && !atual.pergunta) {
      linha = linha.replace(/^[-–—:.)]\s*/, "");
    }

    // Continuação: enunciado ou alternativa quebrados em várias linhas.
    if (destino === "pergunta") {
      atual.pergunta = `${atual.pergunta} ${linha}`.trim();
    } else if (destino === "alternativa" && atual.alternativas.length > 0) {
      const ultima = atual.alternativas.length - 1;
      atual.alternativas[ultima] = `${atual.alternativas[ultima]} ${linha}`.trim();
    }
  }

  fechar();

  // Aplica o bloco de gabarito do fim, sem sobrescrever uma resposta que já
  // veio marcada junto da questão.
  for (const questao of questoes) {
    if (questao.correta === null && gabarito.has(questao.numero)) {
      questao.correta = gabarito.get(questao.numero);
    }
  }

  const validas = [];

  for (const questao of questoes) {
    if (!questao.pergunta) {
      avisos.push(`Questão ${questao.numero} ignorada: enunciado vazio.`);
      continue;
    }

    if (questao.alternativas.length < 2) {
      avisos.push(
        `Questão ${questao.numero} ignorada: encontrei ${questao.alternativas.length} alternativa(s), o mínimo é 2.`
      );
      continue;
    }

    // Uma resposta fora do número de alternativas lidas é dado inconsistente:
    // melhor devolver sem resposta e deixar o professor escolher.
    if (questao.correta !== null && questao.correta >= questao.alternativas.length) {
      avisos.push(
        `Questão ${questao.numero}: o gabarito aponta a letra ${LETRAS[questao.correta]}, que não existe entre as alternativas lidas.`
      );
      questao.correta = null;
    }

    if (questao.correta === null) {
      avisos.push(
        `Questão ${questao.numero}: não achei a resposta correta — marque manualmente.`
      );
    }

    validas.push(questao);
  }

  if (validas.length === 0 && avisos.length === 0) {
    avisos.push(
      "Nenhuma questão reconhecida. O PDF precisa ter questões numeradas (1., 2....) com alternativas a), b), c)..."
    );
  }

  return { questoes: validas, avisos };
}

// ---------------------------------------------------------------------
// Leitura do PDF (pdf.js)
// ---------------------------------------------------------------------

export function validarPdf(arquivo) {
  if (!arquivo) {
    return "Selecione um arquivo PDF.";
  }

  if (arquivo.type !== "application/pdf") {
    return "O arquivo precisa ser um PDF.";
  }

  if (arquivo.size > TAMANHO_MAXIMO_PDF) {
    return "O PDF precisa ter no máximo 20 MB.";
  }

  return "";
}

// O pdf.js entrega pedaços soltos de texto com a posição de cada um, não
// linhas. Agrupa por altura (Y) para remontar as linhas originais.
// Exportada para poder ser testada com a saída real do pdf.js.
export function remontarLinhas(itens) {
  const porAltura = new Map();

  for (const item of itens) {
    if (!item.str || !item.str.trim()) {
      continue;
    }

    // Arredondar absorve as micro-variações de Y dentro de uma mesma linha.
    const y = Math.round(item.transform[5]);
    const chave = y;

    if (!porAltura.has(chave)) {
      porAltura.set(chave, []);
    }

    porAltura.get(chave).push({ x: item.transform[4], texto: item.str });
  }

  return [...porAltura.entries()]
    .sort((a, b) => b[0] - a[0]) // Y cresce para cima no PDF
    .map(([, pedacos]) =>
      pedacos
        .sort((a, b) => a.x - b.x)
        .map((pedaco) => pedaco.texto)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
    );
}

/**
 * Lê o texto de todas as páginas do PDF, no navegador.
 *
 * @param {File} arquivo
 * @returns {Promise<string>}
 */
export async function extrairTextoDoPdf(arquivo) {
  // Import dinâmico: o pdf.js só é baixado quando o professor realmente
  // envia um PDF, e mantém este módulo importável fora do navegador.
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default;

  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await arquivo.arrayBuffer();

  // Quem sabe encerrar a leitura é a tarefa de carregamento, não o documento:
  // no pdf.js 6 o `PDFDocumentProxy` não tem mais `destroy()`.
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const documento = await tarefa.promise;

  const paginas = [];

  try {
    for (let numero = 1; numero <= documento.numPages; numero += 1) {
      const pagina = await documento.getPage(numero);
      const conteudo = await pagina.getTextContent();

      paginas.push(remontarLinhas(conteudo.items).join("\n"));

      pagina.cleanup();
    }
  } finally {
    await tarefa.destroy();
  }

  return paginas.join("\n");
}

/**
 * Caminho completo: PDF -> questões prontas para o formulário do quiz.
 *
 * @param {File} arquivo
 * @returns {Promise<{questoes: Array, avisos: string[]}>}
 */
export async function extrairQuestoesDoPdf(arquivo) {
  // A assinatura é conferida aqui, e não em `validarPdf`, porque exige ler o
  // arquivo — `validarPdf` é síncrona de propósito, para o formulário dar
  // resposta imediata sobre tipo e tamanho.
  const problema = validarPdf(arquivo) || (await conferirAssinaturaPdf(arquivo));

  if (problema) {
    throw new Error(problema);
  }

  const texto = await extrairTextoDoPdf(arquivo);

  if (!texto.trim()) {
    throw new Error(
      "Não consegui ler texto neste PDF. Se ele for digitalizado (imagem), será preciso um PDF com texto de verdade."
    );
  }

  return parsearQuestoes(texto);
}
