// supabase/functions/_shared/dificuldade.ts
//
// O criterio de dificuldade e o de subcategoria, num lugar so.
//
// Duas funcoes classificam questao: `gerar-questoes` (escreve e ja
// rotula) e `classificar-questoes` (so rotula o que veio do PDF do
// professor). Se cada uma tivesse a sua rubrica, o mesmo PDF sairia
// "Medio" por um caminho e "Dificil" pelo outro, e o relatorio ficaria
// comparando coisas medidas com regua diferente.

// Sem acento de proposito: e exatamente o CHECK de perguntas.dificuldade
// no banco. Assim nada precisa converter no meio do caminho.
export const NIVEIS = ["Facil", "Medio", "Dificil"] as const;

export type Nivel = (typeof NIVEIS)[number];

// Um modelo sem criterio explicito rotula quase tudo "Medio" - e o
// comportamento classico de classificacao em tres niveis, porque o
// meio e sempre a aposta segura. As definicoes abaixo dao ancora
// concreta a cada nivel, e a ultima linha e a que mais importa: sem
// pedir distribuicao, a rubrica sozinha nao resolve.
export const RUBRICA = [
  "Classifique a dificuldade de cada questao com este criterio:",
  '- "Facil": a resposta esta literalmente no material; um unico passo; vocabulario do proprio texto.',
  '- "Medio": exige relacionar duas informacoes do material, ou aplicar um conceito a um caso novo.',
  '- "Dificil": exige inferencia, comparar trechos distantes entre si, ou calculo de varios passos.',
  "- Distribua os niveis. Um conjunto em que todas as questoes tem a mesma dificuldade quase sempre esta errado.",
].join("\n");

// Fragmentos de JSON Schema. Ficam aqui para as duas funcoes exigirem
// o mesmo formato de resposta do modelo.
export const CAMPO_DIFICULDADE = {
  type: "string",
  description: "Nivel da questao, conforme o criterio informado.",
  enum: [...NIVEIS],
};

export const CAMPO_SUBCATEGORIA = {
  type: "string",
  description:
    "O assunto especifico dentro da materia, em 1 a 3 palavras. Ex.: 'Potenciacao', 'Segunda Guerra Mundial'.",
};

// Instrucao de subcategoria. Recebe o que ja existe no sistema para
// aquela materia: sem isso cada PDF inventa um rotulo proprio
// ("2a Guerra", "Segunda Guerra", "II Guerra Mundial") e o relatorio
// do professor mostra tres linhas para o mesmo assunto.
export function instrucaoSubcategoria(sugeridas: unknown): string {
  const lista = Array.isArray(sugeridas)
    ? sugeridas
        .map((item) => String(item ?? "").trim())
        .filter(Boolean)
        .slice(0, 40)
    : [];

  if (lista.length === 0) {
    return "- Preencha 'subcategoria' com o assunto especifico da questao dentro da materia, em 1 a 3 palavras.";
  }

  return [
    "- Preencha 'subcategoria' com o assunto especifico da questao dentro da materia.",
    `- Estas subcategorias ja existem no sistema: ${lista.join(", ")}.`,
    "- Reutilize uma delas sempre que descrever a questao. So crie um nome novo se nenhuma servir.",
  ].join("\n");
}

// Mesma tabela do translate() em private.normalizar_dificuldade, no
// banco. Escrita como par de strings, e nao como regex de intervalo
// Unicode, porque este arquivo viaja por editor, terminal e deploy -
// e range de combining marks e a primeira coisa que se corrompe no
// caminho.
const COM_ACENTO = "áàâãäéèêëíìîïóòôõöúùûüç";
const SEM_ACENTO = "aaaaaeeeeiiiiooooouuuuc";

function semAcento(texto: string): string {
  let saida = "";

  for (const letra of texto.toLowerCase()) {
    const posicao = COM_ACENTO.indexOf(letra);

    saida += posicao === -1 ? letra : SEM_ACENTO[posicao];
  }

  return saida;
}

// Guarda de saida. O schema ja restringe o enum, mas basta o modelo
// devolver "Médio" com acento (acontece) para o insert estourar no
// CHECK do banco - e ai o professor perde o quiz inteiro por causa de
// um acento. Aqui o valor invalido vira o padrao, calado.
export function normalizarNivel(valor: unknown, padrao: string): string {
  const limpo = semAcento(String(valor ?? "").trim());

  const achado = NIVEIS.find((nivel) => semAcento(nivel) === limpo);

  return achado ?? padrao;
}

// Subcategoria vazia vira null: e assim que o banco sabe que a
// pergunta deve herdar a do quiz (criar_quiz_completo faz o coalesce).
export function normalizarSubcategoria(valor: unknown): string | null {
  const limpo = String(valor ?? "").trim();

  return limpo ? limpo.slice(0, 60) : null;
}

// ---------------------------------------------------------------------
// Conteudo da pergunta (modelo de ordem v4, migration 20261213120000)
// ---------------------------------------------------------------------

// Escala de 0 a 100, com ancora, para a ordem do quiz conseguir separar
// duas perguntas "Medio". A ordem segue esse numero enquanto os dados das
// respostas nao disserem outra coisa.
export const RUBRICA_DIFICULDADE_IA = [
  "Preencha 'dificuldade_ia' (0 a 100) = a chance de um aluno mediano da materia ERRAR a questao:",
  "- 0 a 20: lembrar um termo ou definicao que esta escrito no material;",
  "- 21 a 45: entender/relacionar duas ideias, ou aplicar um conceito direto;",
  "- 46 a 70: aplicar o conceito a um caso novo, ou um calculo de poucos passos;",
  "- 71 a 100: calculo de varios passos, conversoes (binario/hexadecimal etc.), inferencia ou comparar trechos.",
  "- Use a escala inteira e seja coerente com o campo 'dificuldade' (Facil ~0-35, Medio ~30-65, Dificil ~60-100).",
].join("\n");

export const CAMPO_DIFICULDADE_IA = {
  type: "integer",
  description: "Chance (0 a 100) de um aluno mediano errar, conforme a escala informada.",
  minimum: 0,
  maximum: 100,
};

export const CAMPO_CONCEITO = {
  type: "string",
  description:
    "O conceito exato que a questao cobra, mais especifico que a subcategoria, em 1 a 5 palavras. " +
    "Ex.: 'Mascara de sub-rede', 'Conversao hexadecimal-decimal', 'Camada de enlace (OSI)'.",
};

export const INSTRUCAO_CONCEITO = [
  "- Preencha 'conceito' com o conceito exato que a questao cobra (1 a 5 palavras), mais especifico que a subcategoria.",
  "- Questoes que cobram a mesma coisa devem receber exatamente o mesmo texto em 'conceito'.",
].join("\n");

export function normalizarConceito(valor: unknown): string | null {
  const limpo = String(valor ?? "").trim().replace(/\s+/g, " ");
  return limpo.length >= 2 ? limpo.slice(0, 60) : null;
}

export function normalizarDificuldadeIa(valor: unknown): number | null {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
}
