// supabase/functions/assistente-professor/base_conhecimento.ts
//
// Base de conhecimento (RAG) do assistente do professor: COMO o Universus
// funciona, COMO ler os numeros e O QUE o assistente sabe fazer. Os dados
// da turma NAO ficam aqui: vem das funcoes do banco (assistente_*),
// sempre atualizados e filtrados pelo professor logado.
//
// Cada secao e um trecho independente. buscarAjuda() escolhe as mais
// parecidas com a pergunta (sobreposicao de palavras, peso maior no
// titulo e nas palavras-chave). Para editar: mude o texto da secao; para
// um assunto novo, acrescente uma secao com palavras-chave.

export type Secao = { id: string; titulo: string; chaves: string; texto: string };

export const SECOES: Secao[] = [
  // ---------------------------------------------------------------- plataforma
  {
    id: "visao-geral",
    titulo: "O que é o Universus",
    chaves: "plataforma sistema quiz gamificado professor aluno sala turma o que e",
    texto: `O Universus é uma plataforma de quizzes gamificados. O professor cria quizzes (perguntas de múltipla escolha ou verdadeiro/falso, com imagens opcionais), aplica cada quiz numa SALA (quiz aberto, identificado por um código) e acompanha o resultado. O aluno entra pelo código, joga no próprio ritmo enquanto a sala está aberta e ganha pontos, XP e nível. O modo "ao vivo" foi removido: toda sala é um quiz aberto, com janela de abertura e fechamento.`,
  },
  {
    id: "papeis",
    titulo: "Papéis: professor e aluno",
    chaves: "papel perfil professor aluno conta cadastro permissao pode",
    texto: `Cada conta é professor ou aluno, escolhido no cadastro. O professor cria quizzes, turmas e salas e vê os resultados das salas dele. O aluno joga, vê os próprios resultados e o ranking; nunca cria conteúdo nem vê respostas de outro aluno. Professor não ganha XP.`,
  },
  {
    id: "menu",
    titulo: "Onde fica cada coisa no menu do professor",
    chaves: "menu onde fica tela pagina navegar encontrar meus jogos salas turmas resultados ranking",
    texto: `Menu lateral do professor: Início; Meus jogos (quizzes criados, com editar); Criar quiz e Guia (os três jeitos de montar um quiz); Pesquisa (quizzes públicos); Resultados; Ranking; Salas (publicar quiz para uma turma, ver código e QR Code, encerrar); Turmas; Assistente (esta conversa); Configurações. O relatório detalhado de uma sala abre a partir de Salas ou Resultados.`,
  },
  // ---------------------------------------------------------------- quizzes
  {
    id: "criar-quiz",
    titulo: "Criar quiz: manual, importar PDF ou gerar com IA",
    chaves: "criar quiz pdf importar gerar ia inteligencia artificial perguntas gabarito material apostila montar",
    texto: `Há três jeitos de montar um quiz: (1) digitar as perguntas à mão; (2) IMPORTAR um PDF de prova pronta: o sistema lê as questões e, opcionalmente, a IA classifica dificuldade e assunto; (3) GERAR COM IA a partir de um material (apostila, capítulo, resumo, artigo). O rascunho fica salvo enquanto o professor trabalha.`,
  },
  {
    id: "importar-pdf",
    titulo: "Importar PDF de prova: como o arquivo precisa estar",
    chaves: "importar pdf prova arquivo formato texto escaneado questoes alternativas reconhecer leitura",
    texto: `Para importar, o PDF deve ter as questões numeradas e as alternativas marcadas (a, b, c...). PDF com texto selecionável funciona melhor; escaneado só se estiver legível. Depois de importar, confira cada questão e marque o gabarito quando ele não vier no arquivo. A opção "Classificar dificuldade e assunto com IA" preenche dificuldade, subcategoria e conceito; se a IA falhar, as questões entram mesmo assim, só sem classificação (aviso amarelo).`,
  },
  {
    id: "gerar-ia",
    titulo: "Gerar perguntas com IA: o que dá bom resultado",
    chaves: "gerar ia material limite quantidade 10 30 recortar capitulo qualidade figura imagem",
    texto: `Cada pedido gera até 10 perguntas; peça de novo para somar, até 30 no quiz. Funciona bem com apostila, capítulo de livro, resumo, artigo ou transcrição de aula; não funciona com sumário, índice ou referências, nem com material curto demais (3 parágrafos para 10 perguntas). Recorte só o capítulo da aula: fica mais rápido e preciso. A IA pode usar figuras do PDF (gráficos, esquemas) quando são relevantes; logotipo, propaganda e fotos são ignorados. Toda pergunta traz o selo "sugerido pela IA — confira": confira o gabarito antes de salvar.`,
  },
  {
    id: "apoio-faltando",
    titulo: "Aviso: pergunta cita texto ou imagem que não veio",
    chaves: "aviso cita texto imagem figura nao veio de acordo segundo material observe tabela",
    texto: `O aluno joga só com o enunciado e as alternativas; não vê o PDF. Por isso a IA é instruída a copiar para o enunciado os dados de que a questão precisa e a nunca escrever "de acordo com o texto" ou "segundo o material". Pergunta gerada que ainda cite algo ausente é descartada automaticamente. Em questões importadas, a tela mostra o aviso "cita texto/imagem que não veio": copie o trecho para o enunciado, anexe a imagem na pergunta ou reescreva.`,
  },
  {
    id: "editar-quiz",
    titulo: "Editar um quiz já criado",
    chaves: "editar alterar corrigir quiz pergunta gabarito depois mudar",
    texto: `Antes de algum aluno entrar numa sala do quiz, dá para mudar tudo: título, descrição, categoria, subcategoria, dificuldade, tempo, visibilidade, perguntas, alternativas e gabarito. Depois que um aluno já entrou, só se pode mudar o que não mexe em nota: título, descrição, visibilidade e correção de texto das perguntas e alternativas. Para mudar gabarito ou perguntas de um quiz já jogado, crie uma cópia/um quiz novo.`,
  },
  {
    id: "visibilidade",
    titulo: "Quiz público ou privado",
    chaves: "visibilidade publico privado pesquisa compartilhar outros professores",
    texto: `Quiz privado só aparece para o autor (e para quem ele compartilhar). Quiz público aparece na Pesquisa para outros professores usarem. A visibilidade pode ser mudada a qualquer momento, mesmo depois de alunos jogarem.`,
  },
  {
    id: "imagens",
    titulo: "Imagens e verdadeiro/falso",
    chaves: "imagem foto figura pergunta alternativa verdadeiro falso tipo",
    texto: `Cada pergunta pode ter uma imagem no enunciado e imagens nas alternativas. Além de múltipla escolha, há perguntas de verdadeiro ou falso.`,
  },
  {
    id: "dificuldade",
    titulo: "Dificuldade, subcategoria e conceito de cada pergunta",
    chaves: "dificuldade facil medio dificil subcategoria assunto conceito topico indice p classificacao rotulo",
    texto: `Cada pergunta tem categoria (matéria), subcategoria (assunto, ex.: Potenciação) e dificuldade (Fácil, Médio, Difícil); sem valor próprio, herda a do quiz. A IA também marca o CONCEITO exato que a pergunta cobra (mais fino que a subcategoria, ex.: "Máscara de sub-rede") e uma dificuldade de 0 a 100 (chance estimada de um aluno mediano errar). Há três camadas: o rótulo a priori (IA), a correção do professor e a dificuldade OBSERVADA pela turma: índice p = acertos / respondidas. Atenção: p alto = pergunta FÁCIL. Faixas: p ≥ 70% Fácil; 40–69% Médio; < 40% Difícil.`,
  },
  {
    id: "calibracao-ia",
    titulo: "Como a classificação da IA aprende com a turma",
    chaves: "ia aprende calibracao classificacao dificuldade real erro conceito treino melhora",
    texto: `A dificuldade de 0 a 100 dada pela IA é recalibrada com dados reais: antes de classificar perguntas novas, a IA recebe, para cada conceito com 8 ou mais respostas, a porcentagem real de alunos que erram e a nota que ela tinha dado antes, e corrige a régua. Perguntas antigas sem conceito são classificadas automaticamente no retreino semanal. Só números agregados por conceito vão para a IA; nenhum nome de aluno.`,
  },
  // ---------------------------------------------------------------- salas e notas
  {
    id: "salas",
    titulo: "Salas (quiz aberto): código, QR Code, prazo e encerramento",
    chaves: "sala codigo qr abrir encerrar prazo janela fecha abre aplicar quiz aberto publicar",
    texto: `Aplicar um quiz = publicar uma sala em Salas. A sala tem um código (e QR Code) que o aluno usa para entrar, uma janela (abre em / fecha em) e pode ser ligada a uma turma. Enquanto está aberta, cada aluno joga no seu ritmo e pode retomar de onde parou. Quando o prazo acaba ou o professor encerra, as tentativas em andamento são finalizadas com o que foi feito e o gabarito fica disponível.`,
  },
  {
    id: "tentativas",
    titulo: "Tentativas e nota oficial (maior nota ou média)",
    chaves: "tentativa tentativas refazer refez repetir nota mudou caiu subiu oficial maior media criterio",
    texto: `O aluno pode refazer o quiz até o limite da sala (padrão 3, configurável de 1 a 10), só depois de terminar a tentativa atual e com a sala aberta. O professor vê UMA nota por aluno, a nota oficial, pelo critério da sala: MAIOR nota (padrão) ou MÉDIA das tentativas finalizadas. O critério pode ser trocado a qualquer momento e a nota de todos é recalculada. Por que a média existe: depois da 1ª tentativa o aluno já viu o gabarito, então a 2ª tende a ser quase perfeita; a média pesa também o que ele sabia antes. Os números do assistente usam as respostas da tentativa vigente de cada aluno.`,
  },
  {
    id: "pontos",
    titulo: "Pontos, combo, XP e nível",
    chaves: "pontos pontuacao quanto vale acerto combo streak sequencia xp nivel experiencia",
    texto: `Cada acerto vale pontos pela dificuldade da pergunta: Fácil 100, Médio 200, Difícil 300. Erro vale 0. A sequência de acertos seguidos (combo/streak) é registrada e a melhor sequência aparece no placar. O XP do aluno é 1/10 dos pontos da nota oficial da sala; refazer o quiz só paga a diferença quando a nota oficial sobe (nota que cai não tira XP). O XP acumulado define o nível. Professor não ganha XP.`,
  },
  {
    id: "ajudas",
    titulo: "Ajudas do aluno: cartas, eliminar, pular e congelar o tempo",
    chaves: "ajuda cartas pular eliminar alternativas congelar tempo poder bonus",
    texto: `O professor define no quiz quais ajudas o aluno tem: cartas, eliminar alternativas, pular pergunta e congelar o tempo. Cada uma vale uma vez por tentativa e volta a valer numa nova tentativa. O relógio que conta é o do servidor. Pergunta pulada não conta como erro nos números do assistente (aparece em "puladas").`,
  },
  {
    id: "relatorio-sala",
    titulo: "Relatório da sala (o que o professor vê)",
    chaves: "relatorio sala resultado detalhe placar ranking pergunta alternativas marcacoes tempo",
    texto: `O detalhe da sala mostra o placar (posição, pontos, acertos, aproveitamento de cada aluno), cada pergunta com a % de acerto, tempo médio e quantos marcaram cada alternativa, e o quadro de chance de acerto pelo modelo. Por padrão mostra os apelidos; o botão "Mostrar nomes" revela os nomes reais.`,
  },
  {
    id: "ranking",
    titulo: "Ranking",
    chaves: "ranking classificacao posicao melhores alunos categoria",
    texto: `O ranking mostra os alunos por XP/desempenho, com filtros por categoria e subcategoria. É público para os alunos por natureza; os relatórios individuais não são.`,
  },
  // ---------------------------------------------------------------- ML
  {
    id: "ordem",
    titulo: "Ordem adaptativa das perguntas",
    chaves: "ordem adaptativa sequencia facil dificil embaralhar ordenar perguntas",
    texto: `Com a ordem adaptativa ligada (padrão), cada aluno recebe as perguntas da mais fácil para a mais difícil PARA ELE, segundo o modelo de machine learning: ele considera o histórico do aluno, a facilidade observada da pergunta, do assunto e do conceito, e a dificuldade estimada pela IA. Começar pelo mais fácil reduz a desistência. Um pequeno sorteio desempata perguntas parecidas. O professor pode desligar a ordem adaptativa na sala.`,
  },
  {
    id: "chance",
    titulo: "Chance de acerto (modelo de machine learning)",
    chaves: "chance acerto probabilidade previsao modelo machine learning ml preve setas",
    texto: `A chance de acerto é a probabilidade, estimada pelo modelo de ML, de cada aluno acertar cada pergunta. Aparece no detalhe da sala. "Antes" é a foto tirada no início da tentativa; serve para comparar o esperado com o que aconteceu (setas indicam se o aluno foi melhor ou pior que o previsto). Não é nota e não deve ser usada para rotular aluno: com poucas respostas, a previsão é incerta. O assistente ainda não consulta a chance; veja no relatório da sala.`,
  },
  {
    id: "retreino",
    titulo: "Como o modelo é treinado",
    chaves: "modelo treino retreino semanal atualiza aprende publica melhor dados",
    texto: `O modelo é retreinado automaticamente toda segunda-feira de madrugada com as respostas de produção. Um modelo novo só é publicado se prever melhor que o vigente nas tentativas mais recentes; senão o atual continua. Com menos de 30 respostas novas desde o último treino, nada muda.`,
  },
  // ---------------------------------------------------------------- turmas e alunos
  {
    id: "turmas",
    titulo: "Turmas",
    chaves: "turma alunos matricular codigo entrar classe membros",
    texto: `O professor cria turmas; cada turma tem um código que o aluno usa para entrar. Ao publicar uma sala, ela pode ser ligada a uma turma; assim, os relatórios e o assistente conseguem filtrar "a minha turma X". Uma sala sem turma ainda aparece nos dados do professor, só não entra no filtro por turma. Alunos matriculados que nunca jogaram não aparecem nos números de desempenho, mas aparecem em engajamento como "matriculados sem jogar".`,
  },
  {
    id: "apelido",
    titulo: "Apelido do aluno e botão Mostrar nomes",
    chaves: "apelido nickname nome anonimo mostrar nomes privacidade auditorio projetar telao",
    texto: `Antes de cada quiz o aluno escolhe um apelido (2 a 20 caracteres, único na sala). O relatório da sala mostra os apelidos por padrão, para o professor poder projetar a tela num auditório sem expor ninguém. O botão "Mostrar nomes" troca para o nome real, porque o professor precisa saber quem é quem. O assistente trabalha com o nome real: cuidado ao projetar a conversa.`,
  },
  {
    id: "compartilhar",
    titulo: "Compartilhar quiz ou sala com outro professor",
    chaves: "compartilhar outro professor colega coautor acesso",
    texto: `O professor pode compartilhar um quiz ou uma sala com outro professor. Uma sala compartilhada entra nos dados de quem a recebeu, inclusive no assistente.`,
  },
  {
    id: "problemas-aluno",
    titulo: "Problemas comuns: aluno não consegue entrar ou não aparece",
    chaves: "problema erro aluno nao consegue entrar nao aparece codigo invalido sala fechada sumiu nota",
    texto: `Aluno não entra: confira o código, se a sala está aberta e dentro da janela (abre em / fecha em) e se ele está logado como aluno. Não consegue refazer: terminou o limite de tentativas ou a sala fechou. Não aparece no relatório: entrou mas ainda não respondeu nenhuma pergunta, ou jogou outra sala. Não aparece na turma: entrou na sala mas não na turma (o código da turma é outro). Nota mudou sozinha: o critério da sala (maior/média) foi trocado ou ele terminou outra tentativa.`,
  },
  // ---------------------------------------------------------------- assistente
  {
    id: "numeros",
    titulo: "Como ler os números do assistente",
    chaves: "aproveitamento porcentagem media numeros ler interpretar amostra pouca tendencia melhorou piorou",
    texto: `Aproveitamento = acertos / respondidas (perguntas puladas ficam de fora). Com menos de 5 respostas, o número oscila muito: trate como indício, não conclusão. Tendência: compare "aproveitamento das últimas 10 respostas" com "antes"; diferença menor que 15 pontos com poucas respostas pode ser acaso. Num tópico, veja quantos alunos e quantas perguntas entraram: um tópico com uma pergunta só mede aquela pergunta. A "alternativa errada mais marcada" mostra o equívoco mais comum: quando muitos marcam a mesma errada, costuma ser erro de conceito, e não chute. Tempo médio muito baixo com muitos erros sugere pressa ou chute.`,
  },
  {
    id: "assistente-capacidades",
    titulo: "O que o assistente consegue fazer",
    chaves: "assistente consegue fazer grafico planilha csv excel exportar baixar tabela perguntar exemplos",
    texto: `O assistente responde em português sobre as turmas, quizzes aplicados e alunos do professor, e pode devolver GRÁFICOS (barras ou linha: aproveitamento por aluno, por assunto, evolução por quiz ou semana, distribuição das notas, comparação de turmas) e PLANILHAS para baixar em CSV (abre no Excel e no Google Planilhas): lista de alunos, assuntos, perguntas mais erradas, engajamento e as respostas de cada aluno pergunta a pergunta. Exemplos: "gráfico da evolução da turma A", "planilha com as respostas do último quiz", "quem não jogou nenhum quiz da turma B?". Ele só consulta: não altera notas, quizzes nem salas.`,
  },
  {
    id: "assistente-limites",
    titulo: "Limites do assistente",
    chaves: "limite nao consegue erro errado confiavel privacidade dados",
    texto: `O assistente usa as respostas da tentativa vigente (não soma tentativas antigas), não consulta a chance de acerto, não vê salas de outros professores e não lembra conversas antigas (a conversa fica só nesta aba do navegador). Números importantes devem ser conferidos no relatório da sala. Gráficos e planilhas são montados direto do banco, não digitados pela IA.`,
  },
  {
    id: "acoes",
    titulo: "O que fazer com os resultados (sugestões pedagógicas)",
    chaves: "sugestao acao intervencao reforco revisar retomar aula ajudar aluno dificuldade plano estrategia",
    texto: `Caminhos comuns: (1) assunto com aproveitamento baixo para a turma toda → retomar o conceito em aula, a partir da alternativa errada mais marcada; (2) poucos alunos abaixo da turma → conversa individual ou material de reforço; (3) aluno caindo nas últimas respostas → checar cansaço, pressa (tempo médio baixo) ou conteúdo novo; (4) pergunta que quase ninguém acerta → conferir gabarito e enunciado antes de concluir que o assunto é difícil; (5) criar um quiz curto só do conceito fraco e aplicar de novo para medir a evolução; (6) muitos alunos sem terminar ou sem jogar → rever prazo da sala e lembrar a turma.`,
  },
  {
    id: "engajamento",
    titulo: "Engajamento: entrou, terminou, refez, pulou",
    chaves: "engajamento participacao entrou terminou desistiu abandonou refez pulou faltou nao jogou",
    texto: `Engajamento por quiz: quantos alunos entraram, quantos terminaram (o resto abandonou no meio ou ainda está jogando), quantos refizeram, quantas perguntas foram puladas e o tempo médio por resposta. Com a turma informada, lista também os matriculados que não jogaram nenhum quiz dela.`,
  },
  {
    id: "privacidade",
    titulo: "Privacidade dos dados",
    chaves: "privacidade lgpd dados seguranca quem ve acesso",
    texto: `O professor só vê dados das salas que ele publicou ou que foram compartilhadas com ele. O aluno só vê os próprios resultados e o ranking. O assistente consulta o banco com o login do próprio professor, então segue as mesmas regras; ele não grava nada. Planilhas baixadas contêm nomes reais: guarde-as com o mesmo cuidado de uma pauta.`,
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
