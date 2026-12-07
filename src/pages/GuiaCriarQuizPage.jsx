// src/pages/GuiaCriarQuizPage.jsx
//
// Guia do professor: os tres jeitos de montar um quiz e, principalmente,
// a diferenca entre "Importar PDF" e "Gerar com IA" — os dois recebem um
// PDF, mas fazem coisas opostas, e escolher o errado e o erro mais comum.
//
// As regras aqui espelham o codigo (fonte: docs/UPLOAD-PDF.md):
//   importar -> src/lib/questoesPdf.js (20 MB, precisa de texto, 2 a 5 alts)
//   ia       -> supabase/functions/gerar-questoes (10 MB, 3-10 por pedido, 5 alts)
//   limite   -> LIMITE_PERGUNTAS em CriarQuizPage.jsx (30)
//   edicao   -> migration 20261209150000_editar_quiz.sql
// Mudou uma regra la? Mude aqui tambem.

import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import "../styles/guia.css";

const CAMINHOS = [
  {
    id: "manual",
    tom: "ouro",
    icone: "fa-keyboard",
    titulo: "Digitar à mão",
    resumo: "Você escreve enunciado, alternativas e marca a correta.",
    quando: "Poucas perguntas, perguntas autorais ou ajustes finos.",
    selo: "Controle total",
  },
  {
    id: "importar",
    tom: "ciano",
    icone: "fa-file-import",
    titulo: "Importar PDF",
    resumo: "O PDF já tem as questões prontas. O Universus só lê.",
    quando: "Prova, lista de exercícios, simulado com gabarito.",
    selo: "O arquivo não sai do seu computador",
  },
  {
    id: "ia",
    tom: "roxo",
    icone: "fa-wand-magic-sparkles",
    titulo: "Gerar com IA",
    resumo: "O PDF é conteúdo. A IA escreve perguntas novas sobre ele.",
    quando: "Apostila, slides, resumo, capítulo de livro.",
    selo: "Sempre revise antes de salvar",
  },
];

const COMPARACAO = [
  ["O arquivo é", "Prova, lista, simulado", "Apostila, slide, resumo, capítulo"],
  ["Quem escreve as perguntas", "Ninguém: são lidas do PDF", "A IA, a partir do conteúdo"],
  ["O PDF sai do seu computador?", "Não. É lido no seu navegador", "Sim. Vai para o servidor e para a IA"],
  ["Precisa de internet", "Só se marcar “Classificar com IA”", "Sim"],
  ["PDF escaneado (foto/imagem)", "Não funciona", "Funciona, se estiver legível"],
  ["Tamanho máximo", "20 MB", "10 MB"],
  ["Quantas perguntas", "Todas que o PDF tiver (até 30 no quiz)", "3, 5, 8 ou 10 por pedido"],
  ["Alternativas", "De 2 a 5, como estão no arquivo", "Sempre 5"],
  ["Gabarito", "Precisa estar no arquivo (senão, você marca)", "A IA define. Confira!"],
  ["Dificuldade e assunto", "Herdam do quiz. A IA sugere se marcar a opção", "A IA sugere, você confirma"],
  ["Tempo de espera", "Instantâneo", "Até cerca de 1 minuto e meio"],
];

// Arvore do "qual botao eu uso?". Cada no ou e pergunta ou e resposta.
const DECISAO = {
  inicio: {
    pergunta: "Você tem um PDF?",
    opcoes: [
      { rotulo: "Sim", vai: "temQuestoes" },
      { rotulo: "Não", vai: "fimManual" },
    ],
  },
  temQuestoes: {
    pergunta:
      "O PDF já tem perguntas numeradas com alternativas (a, b, c...)?",
    opcoes: [
      { rotulo: "Sim, são questões prontas", vai: "temTexto" },
      { rotulo: "Não, é conteúdo de estudo", vai: "fimIa" },
    ],
  },
  temTexto: {
    pergunta:
      "Abra o PDF e tente selecionar uma palavra com o mouse. Dá para selecionar?",
    opcoes: [
      { rotulo: "Sim, o texto seleciona", vai: "fimImportar" },
      { rotulo: "Não, parece uma foto", vai: "fimEscaneado" },
    ],
  },
  fimImportar: {
    resposta: "importar",
    texto:
      "Use Importar PDF. A leitura é instantânea, acontece no seu navegador e as questões entram exatamente como estão no arquivo.",
  },
  fimIa: {
    resposta: "ia",
    texto:
      "Use Gerar com IA. Escolha quantas perguntas quer (3 a 10 por vez) e revise cada uma antes de salvar.",
  },
  fimEscaneado: {
    resposta: "ia",
    texto:
      "PDF escaneado não tem texto para o Importar ler. O Gerar com IA consegue ler a imagem, mas ele escreve perguntas novas sobre o conteúdo: não copia as suas. Se você precisa das questões exatas, digite-as ou consiga o PDF original.",
  },
  fimManual: {
    resposta: "manual",
    texto:
      "Digite as perguntas direto no formulário. Até 30 por quiz, de 2 a 5 alternativas cada.",
  },
};

const NOME_CAMINHO = {
  manual: "Digitar à mão",
  importar: "Importar PDF",
  ia: "Gerar com IA",
};

const PASSOS = [
  {
    titulo: "Preencha os dados do quiz",
    texto:
      "Título e categoria são obrigatórios. Escolha a categoria antes de usar o PDF: a IA usa a matéria para classificar as perguntas. A subcategoria é o assunto dentro da matéria; é por ela que o ranking e os relatórios separam o desempenho.",
  },
  {
    titulo: "Defina dificuldade, tempo e visibilidade",
    texto:
      "A dificuldade do quiz vale para as perguntas que não tiverem a sua. Tempo de 15 a 60 segundos por pergunta. Privado: só entra quem tem o código. Público: aparece na pesquisa.",
  },
  {
    titulo: "Adicione as perguntas",
    texto:
      "À mão, por Importar PDF ou por Gerar com IA. Pode misturar: o PDF acrescenta ao que você já digitou. O limite é 30 perguntas por quiz.",
  },
  {
    titulo: "Revise",
    texto:
      "Toda pergunta precisa de enunciado, pelo menos 2 alternativas e a correta marcada. Perguntas com o selo “✨ sugerido pela IA — confira” pedem uma olhada na dificuldade e no assunto.",
  },
  {
    titulo: "Salve e publique",
    texto:
      "Ao salvar, o quiz ganha um código de acesso de 6 caracteres. Depois, abra uma sala em Salas para a sua turma jogar.",
  },
];

function NoDecisao({ chave, aoEscolher }) {
  const no = DECISAO[chave];

  return (
    <div className="guia-decisao-pergunta">
      <p>{no.pergunta}</p>

      <div className="guia-decisao-opcoes">
        {no.opcoes.map((opcao) => (
          <button
            key={opcao.rotulo}
            type="button"
            className="guia-decisao-opcao"
            onClick={() => aoEscolher(opcao.vai)}
          >
            {opcao.rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}

function AjudanteDecisao() {
  const [trilha, setTrilha] = useState(["inicio"]);

  const atual = trilha[trilha.length - 1];
  const fim = DECISAO[atual].resposta ? DECISAO[atual] : null;

  return (
    <div className="guia-decisao" aria-live="polite">
      <ol className="guia-decisao-trilha">
        {trilha.slice(0, -1).map((chave, i) => (
          <li key={chave}>
            <button
              type="button"
              onClick={() => setTrilha(trilha.slice(0, i + 1))}
              title="Voltar para esta pergunta"
            >
              {DECISAO[chave].pergunta}
            </button>
          </li>
        ))}
      </ol>

      {fim ? (
        <div className={`guia-decisao-resultado tom-${CAMINHOS.find((c) => c.id === fim.resposta).tom}`}>
          <span className="guia-kicker">Recomendação</span>
          <strong>{NOME_CAMINHO[fim.resposta]}</strong>
          <p>{fim.texto}</p>

          <button
            type="button"
            className="guia-link-botao"
            onClick={() => setTrilha(["inicio"])}
          >
            <i className="fas fa-rotate-left" /> Recomeçar
          </button>
        </div>
      ) : (
        <NoDecisao
          chave={atual}
          aoEscolher={(proximo) => setTrilha([...trilha, proximo])}
        />
      )}
    </div>
  );
}

function GuiaCriarQuizPage() {
  const { hash } = useLocation();

  // Links como /dashboard/criar-quiz/guia#editar: o React Router troca a
  // pagina mas nao rola ate a ancora.
  useEffect(() => {
    if (!hash) return;
    document
      .getElementById(decodeURIComponent(hash.slice(1)))
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [hash]);

  return (
    <div className="guia-page">
      {/* ================= HERÓI ================= */}
      <header className="guia-hero">
        <span className="guia-kicker">Guia do professor</span>

        <h1>
          Três caminhos para um quiz <em>pronto para jogar</em>
        </h1>

        <p className="guia-lede">
          Digite as perguntas, importe uma prova que você já tem ou deixe a IA
          escrever a partir do seu material. Este guia mostra quando usar cada
          um e o que o Universus espera do seu PDF.
        </p>

        <ul className="guia-fatos">
          <li><strong>30</strong> perguntas por quiz</li>
          <li><strong>2–5</strong> alternativas</li>
          <li><strong>1</strong> correta por pergunta</li>
          <li><strong>15–60 s</strong> por pergunta</li>
        </ul>

        <nav className="guia-indice" aria-label="Seções do guia">
          <a href="#caminhos">Caminhos</a>
          <a href="#qual-usar">Qual usar?</a>
          <a href="#comparacao">Importar × IA</a>
          <a href="#importar">Formato do PDF</a>
          <a href="#ia">Dicas da IA</a>
          <a href="#passos">Passo a passo</a>
          <a href="#editar">Editar depois</a>
        </nav>
      </header>

      {/* ================= CAMINHOS ================= */}
      <section id="caminhos" className="guia-secao">
        <div className="guia-caminhos">
          {CAMINHOS.map((c) => (
            <article key={c.id} className={`guia-caminho tom-${c.tom}`}>
              <div className="guia-caminho-icone">
                <i className={`fas ${c.icone}`} />
              </div>
              <h3>{c.titulo}</h3>
              <p>{c.resumo}</p>
              <p className="guia-caminho-quando">
                <span>Ideal para</span> {c.quando}
              </p>
              <span className="guia-caminho-selo">{c.selo}</span>
            </article>
          ))}
        </div>
      </section>

      {/* ================= DECISÃO ================= */}
      <section id="qual-usar" className="guia-secao guia-grade-2">
        <div>
          <span className="guia-numero">01</span>
          <h2>Qual botão eu uso?</h2>
          <p className="guia-texto">
            Os dois modos de PDF recebem o mesmo tipo de arquivo, mas fazem
            coisas opostas. A escolha depende <strong>do que o arquivo é</strong>,
            não do resultado que você quer.
          </p>
          <div className="guia-regra-ouro">
            <i className="fas fa-lightbulb" />
            <p>
              <strong>Regra prática:</strong> o PDF já tem perguntas numeradas?
              Use <b>Importar</b>. É texto corrido? Use <b>IA</b>.
            </p>
          </div>
        </div>

        <AjudanteDecisao />
      </section>

      {/* ================= COMPARAÇÃO ================= */}
      <section id="comparacao" className="guia-secao">
        <span className="guia-numero">02</span>
        <h2>Importar PDF × Gerar com IA</h2>
        <p className="guia-texto">As regras de cada modo, lado a lado.</p>

        <div className="guia-tabela-wrap">
          <table className="guia-tabela">
            <thead>
              <tr>
                <th scope="col"><span className="visually-hidden">Regra</span></th>
                <th scope="col" className="tom-ciano">
                  <i className="fas fa-file-import" /> Importar PDF
                </th>
                <th scope="col" className="tom-roxo">
                  <i className="fas fa-wand-magic-sparkles" /> Gerar com IA
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARACAO.map(([regra, importar, ia]) => (
                <tr key={regra}>
                  <th scope="row">{regra}</th>
                  <td>{importar}</td>
                  <td>{ia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ================= IMPORTAR ================= */}
      <section id="importar" className="guia-secao guia-grade-2">
        <div>
          <span className="guia-numero tom-ciano">03</span>
          <h2>Como o PDF precisa estar para importar</h2>
          <p className="guia-texto">
            O importador não adivinha: ou o padrão bate, ou a linha é ignorada e
            você recebe um aviso. Siga este formato:
          </p>

          <ul className="guia-lista">
            <li>
              <strong>Numeração</strong> com pontuação: <code>1.</code>{" "}
              <code>2)</code> <code>03 -</code> <code>Questão 4.</code>
            </li>
            <li>
              <strong>Alternativas</strong> de <code>a)</code> a <code>e)</code>,
              em ordem e sem pular letra. Mínimo 2, máximo 5.{" "}
              <code>(A)</code>, <code>b.</code> e <code>c -</code> também valem.
            </li>
            <li>
              <strong>Gabarito</strong>, de um destes jeitos:
              <ul>
                <li><code>Resposta: C</code> logo abaixo da questão;</li>
                <li><code>*</code>, <code>(X)</code> ou <code>✓</code> na alternativa certa;</li>
                <li>um bloco <code>GABARITO</code> no fim: <code>1-C 2-B 3-A</code>.</li>
              </ul>
            </li>
            <li>
              Sem gabarito, a questão <strong>entra mesmo assim</strong>, com a
              resposta em branco para você marcar.
            </li>
          </ul>
        </div>

        <figure className="guia-folha" aria-label="Exemplo de PDF no formato aceito">
          <div className="guia-folha-topo">
            <span /><span /><span />
            <small>prova-geografia.pdf</small>
          </div>
          <pre>
            <span className="m-num">1.</span> Qual é a capital do Brasil?{"\n"}
            <span className="m-alt">a)</span> São Paulo{"\n"}
            <span className="m-alt">b)</span> Rio de Janeiro{"\n"}
            <span className="m-alt">c)</span> Brasília{"\n"}
            <span className="m-alt">d)</span> Salvador{"\n"}
            <span className="m-gab">Resposta: C</span>{"\n"}
            {"\n"}
            <span className="m-num">2)</span> O rio São Francisco nasce em qual estado?{"\n"}
            <span className="m-alt">a.</span> Bahia{"\n"}
            <span className="m-alt">b.</span> Minas Gerais <span className="m-gab">*</span>{"\n"}
            <span className="m-alt">c.</span> Pernambuco
          </pre>
          <figcaption>
            <span><i className="m-dot m-num" /> número</span>
            <span><i className="m-dot m-alt" /> alternativa</span>
            <span><i className="m-dot m-gab" /> gabarito</span>
          </figcaption>
        </figure>

        <div className="guia-aviso guia-col-total">
          <i className="fas fa-shield-halved" />
          <p>
            <strong>Privacidade:</strong> o PDF é lido no seu navegador e não é
            enviado a lugar nenhum. Só se você marcar{" "}
            <em>“Classificar dificuldade e assunto com IA”</em>, o{" "}
            <strong>texto das questões</strong> (não o arquivo) vai para a IA
            sugerir dificuldade e subcategoria. Se a IA falhar, as questões
            entram mesmo assim.
          </p>
        </div>
      </section>

      {/* ================= IA ================= */}
      <section id="ia" className="guia-secao">
        <span className="guia-numero tom-roxo">04</span>
        <h2>Gerar com IA: o que dá bom resultado</h2>
        <p className="guia-texto">
          A IA usa <strong>somente</strong> o que está no documento e não
          repete assunto entre perguntas. A qualidade das perguntas é a
          qualidade do material.
        </p>

        <div className="guia-grade-3">
          <div className="guia-cartao bom">
            <h3><i className="fas fa-circle-check" /> Serve bem</h3>
            <ul>
              <li>Apostila e capítulo de livro</li>
              <li>Slides com texto</li>
              <li>Resumo, artigo, transcrição de aula</li>
              <li>PDF escaneado, se legível</li>
            </ul>
          </div>

          <div className="guia-cartao ruim">
            <h3><i className="fas fa-circle-xmark" /> Serve mal</h3>
            <ul>
              <li>Sumário, índice, referências</li>
              <li>Planilha de notas</li>
              <li>Só imagens, sem legenda</li>
              <li>3 parágrafos pedindo 10 perguntas</li>
            </ul>
          </div>

          <div className="guia-cartao dica">
            <h3><i className="fas fa-lightbulb" /> Dicas</h3>
            <ul>
              <li>Recorte só o capítulo da aula: fica mais rápido e mais preciso.</li>
              <li>Cada pedido gera até 10. Peça de novo para somar, até 30.</li>
              <li>Confira o gabarito de cada pergunta antes de salvar.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* ================= PASSOS ================= */}
      <section id="passos" className="guia-secao">
        <span className="guia-numero">05</span>
        <h2>Passo a passo</h2>

        <ol className="guia-passos">
          {PASSOS.map((passo) => (
            <li key={passo.titulo}>
              <h3>{passo.titulo}</h3>
              <p>{passo.texto}</p>
            </li>
          ))}
        </ol>

        <p className="guia-texto guia-nota">
          <i className="fas fa-floppy-disk" /> Enquanto você digita, o
          formulário guarda um rascunho neste navegador. Se a aba fechar, ele
          volta quando você abrir Criar Quiz de novo.
        </p>
      </section>

      {/* ================= EDITAR ================= */}
      <section id="editar" className="guia-secao">
        <span className="guia-numero">06</span>
        <h2>Editar um quiz depois de criado</h2>
        <p className="guia-texto">
          Em <strong>Meus Jogos</strong>, clique em <strong>Editar</strong>. O
          código de acesso não muda. O que dá para alterar depende de alguém
          já ter jogado:
        </p>

        <div className="guia-grade-2 guia-estados">
          <div className="guia-estado livre">
            <span className="guia-estado-selo"><i className="fas fa-lock-open" /> Ninguém jogou ainda</span>
            <p>Tudo pode mudar:</p>
            <ul>
              <li>título, descrição, categoria, subcategoria</li>
              <li>dificuldade, tempo e visibilidade</li>
              <li>perguntas, alternativas e gabarito</li>
              <li>adicionar ou remover perguntas</li>
            </ul>
          </div>

          <div className="guia-estado travado">
            <span className="guia-estado-selo"><i className="fas fa-lock" /> Algum aluno já entrou numa sala</span>
            <p>Só o que não mexe em nota:</p>
            <ul>
              <li>título, descrição e visibilidade</li>
              <li>corrigir o texto das perguntas e alternativas</li>
            </ul>
            <p className="guia-estado-porque">
              Trocar gabarito ou perguntas reescreveria a nota, o ranking e os
              relatórios de quem já respondeu. Para isso, crie um quiz novo.
            </p>
          </div>
        </div>
      </section>

      {/* ================= CTA ================= */}
      <footer className="guia-cta">
        <div>
          <h2>Pronto para montar o seu?</h2>
          <p>Seu rascunho fica salvo enquanto você trabalha.</p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/dashboard/jogos" className="btn-universus btn-universus-glass btn-universus-lg">
            <i className="fas fa-gamepad" /> Meus Jogos
          </Link>
          <Link to="/dashboard/criar-quiz" className="btn-universus btn-universus-gold btn-universus-lg">
            <i className="fas fa-plus" /> Criar Quiz
          </Link>
        </div>
      </footer>
    </div>
  );
}

export default GuiaCriarQuizPage;
