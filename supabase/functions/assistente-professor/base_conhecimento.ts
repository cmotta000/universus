// supabase/functions/assistente-professor/base_conhecimento.ts
//
// Base de conhecimento (RAG) do assistente do professor: COMO o Universus
// funciona e COMO ler os numeros. Os dados da turma NAO ficam aqui: vem das
// funcoes do banco (assistente_*), sempre atualizados e filtrados pelo
// professor logado.
//
// Cada secao e um trecho independente. buscarAjuda() escolhe as mais
// parecidas com a pergunta (sobreposicao de palavras, peso maior no
// titulo e nas palavras-chave). Para editar: mude o texto da secao; para
// um assunto novo, acrescente uma secao com palavras-chave.

export type Secao = { id: string; titulo: string; chaves: string; texto: string };

export const SECOES: Secao[] = [
  {
    id: "visao-geral",
    titulo: "O que é o Universus",
    chaves: "plataforma sistema quiz gamificado professor aluno sala turma",
    texto: `O Universus é uma plataforma de quizzes gamificados. O professor cria quizzes (perguntas de múltipla escolha ou verdadeiro/falso, com imagens opcionais), aplica cada quiz numa SALA (quiz aberto, identificado por um código) e acompanha o resultado. O aluno entra pelo código, joga no próprio ritmo enquanto a sala está aberta e ganha pontos, XP e nível. O modo "ao vivo" foi removido: toda sala é um quiz aberto, com janela de abertura e fechamento.`,
  },
  {
    id: "criar-quiz",
    titulo: "Criar quiz: manual, importar PDF ou gerar com IA",
    chaves: "criar quiz pdf importar gerar ia inteligencia artificial perguntas gabarito material apostila",
    texto: `Há três jeitos de montar um quiz: (1) digitar as perguntas à mão; (2) IMPORTAR um PDF de prova pronta: o sistema lê as questões e, opcionalmente, a IA classifica dificuldade e assunto; (3) GERAR COM IA a partir de um material (apostila, capítulo, resumo, artigo): cada pedido gera até 10 perguntas, e dá para pedir de novo até somar 30. Dicas: recorte só o capítulo da aula (fica mais rápido e preciso); sumário e referências não servem como material. Toda pergunta feita pela IA aparece com o selo "sugerido pela IA — confira": o professor deve conferir o gabarito antes de salvar. Se a pergunta cita um texto ou imagem que não veio junto ("de acordo com o texto", "observe a figura"), a tela mostra o aviso "cita texto/imagem que não veio": copie o trecho para o enunciado, anexe a imagem ou reescreva.`,
  },
  {
    id: "editar-quiz",
    titulo: "Editar um quiz já criado",
    chaves: "editar alterar corrigir quiz pergunta gabarito depois",
    texto: `Antes de algum aluno entrar numa sala do quiz, dá para mudar tudo: título, descrição, categoria, subcategoria, dificuldade, tempo, visibilidade, perguntas, alternativas e gabarito. Depois que um aluno já entrou, só se pode mudar o que não mexe em nota: título, descrição, visibilidade e correção de texto das perguntas e alternativas.`,
  },
  {
    id: "dificuldade",
    titulo: "Dificuldade, subcategoria e conceito de cada pergunta",
    chaves: "dificuldade facil medio dificil subcategoria assunto conceito topico indice p classificacao",
    texto: `Cada pergunta tem categoria (matéria), subcategoria (assunto, ex.: Potenciação) e dificuldade (Fácil, Médio, Difícil); sem valor próprio, herda a do quiz. A IA também marca o CONCEITO exato que a pergunta cobra (mais fino que a subcategoria, ex.: "Máscara de sub-rede") e uma dificuldade de 0 a 100 (chance estimada de um aluno mediano errar). Há três camadas: o rótulo a priori (IA), a correção do professor e a dificuldade OBSERVADA pela turma: índice p = acertos / respondidas. Atenção: p alto = pergunta FÁCIL. Faixas: p ≥ 70% Fácil; 40–69% Médio; < 40% Difícil. A régua da IA é recalibrada com a taxa real de erro de cada conceito.`,
  },
  {
    id: "salas",
    titulo: "Salas (quiz aberto): código, prazo e encerramento",
    chaves: "sala codigo abrir encerrar prazo janela fecha abre aplicar quiz aberto",
    texto: `Aplicar um quiz = abrir uma sala. A sala tem um código que o aluno digita para entrar, uma janela (abre em / fecha em) e pode ser ligada a uma turma. Enquanto está aberta, cada aluno joga no seu ritmo; quando o prazo acaba ou o professor encerra, as tentativas em andamento são finalizadas com o que foi feito e o gabarito fica disponível.`,
  },
  {
    id: "tentativas",
    titulo: "Tentativas e nota oficial (maior nota ou média)",
    chaves: "tentativa refazer repetir nota oficial maior media criterio xp",
    texto: `O aluno pode refazer o quiz até o limite da sala (padrão 3, configurável de 1 a 10), só depois de terminar a tentativa atual e com a sala aberta. O professor vê UMA nota por aluno, a nota oficial, pelo critério da sala: MAIOR nota (padrão) ou MÉDIA das tentativas finalizadas. O critério pode ser trocado a qualquer momento e a nota de todos é recalculada. Por que a média existe: depois da 1ª tentativa o aluno já viu o gabarito, então a 2ª tende a ser quase perfeita; a média pesa também o que ele sabia antes. XP não é pago de novo por repetir: só sobre o quanto a nota oficial supera o que já foi creditado. Os números do assistente usam as respostas da tentativa vigente.`,
  },
  {
    id: "ordem",
    titulo: "Ordem adaptativa das perguntas",
    chaves: "ordem adaptativa sequencia facil dificil embaralhar ordenar perguntas",
    texto: `Com a ordem adaptativa ligada (padrão), cada aluno recebe as perguntas da mais fácil para a mais difícil PARA ELE, segundo o modelo de machine learning: ele considera o histórico do aluno, a facilidade observada da pergunta, do assunto e do conceito, e a dificuldade estimada pela IA. Começar pelo mais fácil reduz a desistência. Um pequeno sorteio desempata perguntas parecidas. O professor pode desligar a ordem adaptativa na sala.`,
  },
  {
    id: "chance",
    titulo: "Chance de acerto (modelo de machine learning)",
    chaves: "chance acerto probabilidade previsao modelo machine learning ml ia preve",
    texto: `A chance de acerto é a probabilidade, estimada pelo modelo de ML, de cada aluno acertar cada pergunta. Aparece no detalhe da sala. "Antes" é a foto tirada no início da tentativa; serve para comparar o esperado com o que aconteceu (setas indicam se o aluno foi melhor ou pior que o previsto). O modelo aprende com as respostas de todos e é retreinado toda semana; um modelo novo só é publicado se prever melhor que o vigente. Não é nota e não deve ser usado para rotular aluno: com poucas respostas, a previsão é incerta.`,
  },
  {
    id: "apelido",
    titulo: "Apelido do aluno e botão Mostrar nomes",
    chaves: "apelido nickname nome anonimo mostrar nomes privacidade auditorio projetar telao",
    texto: `Antes de cada quiz o aluno escolhe um apelido (2 a 20 caracteres, único na sala). O relatório da sala mostra os apelidos por padrão, para o professor poder projetar a tela num auditório sem expor ninguém. O botão "Mostrar nomes" troca para o nome real, porque o professor precisa saber quem é quem. O assistente sempre trabalha com o nome real: cuidado ao projetar a conversa.`,
  },
  {
    id: "turmas",
    titulo: "Turmas",
    chaves: "turma alunos matricular codigo entrar classe membros",
    texto: `O professor cria turmas; cada turma tem um código que o aluno usa para entrar. Ao abrir uma sala, ela pode ser ligada a uma turma; assim, os relatórios e o assistente conseguem filtrar "a minha turma X". Uma sala sem turma ainda aparece nos dados do professor, só não entra no filtro por turma. Alunos matriculados que nunca jogaram não aparecem nos números de desempenho.`,
  },
  {
    id: "gamificacao",
    titulo: "Pontos, ajudas, XP, nível e ranking",
    chaves: "pontos ajuda cartas pular eliminar congelar tempo combo streak xp nivel ranking gamificacao",
    texto: `O aluno ganha pontos por acerto (mais rápido = mais pontos) e bônus por sequência de acertos (combo/streak). Ajudas configuráveis no quiz: cartas, eliminar alternativas, pular pergunta e congelar o tempo; cada uma vale uma vez por tentativa. Pergunta pulada não conta como erro nos números do assistente (aparece em "puladas"). O XP acumulado define o nível do aluno; há ranking por categoria e subcategoria. Professor não ganha XP.`,
  },
  {
    id: "compartilhar",
    titulo: "Compartilhar quiz ou sala com outro professor",
    chaves: "compartilhar outro professor colega coautor acesso",
    texto: `O professor pode compartilhar um quiz ou uma sala com outro professor. Uma sala compartilhada entra nos dados do professor que a recebeu, inclusive no assistente.`,
  },
  {
    id: "numeros",
    titulo: "Como ler os números do assistente",
    chaves: "aproveitamento porcentagem media numeros ler interpretar amostra pouca tendencia melhorou piorou",
    texto: `Aproveitamento = acertos / respondidas (perguntas puladas ficam de fora). Com menos de 5 respostas, o número oscila muito: trate como indício, não conclusão. Tendência: compare "aproveitamento das últimas 10 respostas" com "antes"; diferença menor que 15 pontos com poucas respostas pode ser acaso. Num tópico, veja também quantos alunos e quantas perguntas entraram: um tópico com uma pergunta só mede aquela pergunta, não o assunto. A "alternativa errada mais marcada" mostra o equívoco mais comum: quando muitos marcam a mesma errada, costuma ser um erro de conceito (vale retomar em aula), e não chute.`,
  },
  {
    id: "acoes",
    titulo: "O que fazer com os resultados (sugestões pedagógicas)",
    chaves: "sugestao acao intervencao reforco revisar retomar aula ajudar aluno dificuldade plano",
    texto: `Caminhos comuns: (1) assunto com aproveitamento baixo para a turma toda → retomar o conceito em aula, de preferência a partir da alternativa errada mais marcada; (2) poucos alunos abaixo da turma → conversa individual ou material de reforço; (3) aluno caindo nas últimas respostas → checar se é cansaço, pressa (tempo médio muito baixo) ou conteúdo novo; (4) pergunta que quase ninguém acerta → conferir se o gabarito e o enunciado estão certos antes de concluir que o assunto é difícil; (5) criar um quiz curto só do conceito fraco e aplicar de novo para medir a evolução.`,
  },
  {
    id: "privacidade",
    titulo: "Privacidade dos dados",
    chaves: "privacidade lgpd dados seguranca quem ve acesso",
    texto: `O professor só vê dados das salas que ele abriu ou que foram compartilhadas com ele. O aluno só vê os próprios resultados e o ranking público. O assistente consulta o banco com o login do próprio professor, então segue as mesmas regras; ele não grava nada e não altera notas.`,
  },
];

const SEM_ACENTO: Record<string, string> = {
  á: "a", à: "a", â: "a", ã: "a", é: "e", ê: "e", í: "i", ó: "o", ô: "o", õ: "o", ú: "u", ü: "u", ç: "c",
};

const VAZIAS = new Set(
  "a o as os de da do das dos e em no na nos nas um uma para por com que qual quais como se eu meu minha meus minhas ao the e ou mais menos isso esse essa".split(" "),
);

export function palavras(texto: string): string[] {
  return texto
    .toLowerCase()
    .replace(/[áàâãéêíóôõúüç]/g, (l) => SEM_ACENTO[l] ?? l)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 2 && !VAZIAS.has(p))
    // radical curto: "tentativas" ~ "tentativa", "alunos" ~ "aluno"
    .map((p) => p.slice(0, 6));
}

export function buscarAjuda(consulta: string, k = 3): Secao[] {
  const termos = new Set(palavras(consulta));
  if (!termos.size) return SECOES.slice(0, 1);
  const pontos = SECOES.map((s) => {
    const titulo = new Set(palavras(s.titulo));
    const chaves = new Set(palavras(s.chaves));
    const corpo = new Set(palavras(s.texto));
    let n = 0;
    for (const t of termos) n += (titulo.has(t) ? 3 : 0) + (chaves.has(t) ? 2 : 0) + (corpo.has(t) ? 1 : 0);
    return { s, n };
  });
  return pontos.filter((p) => p.n > 0).sort((a, b) => b.n - a.n).slice(0, k).map((p) => p.s);
}
