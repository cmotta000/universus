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
