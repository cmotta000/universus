// Replay da ADR 005: joga as 6.480 respostas de dados/respostas_simuladas.csv
// pelas RPCs reais do quiz aberto (entrar_sala, pergunta_aberta,
// responder_aberta, jogar_novamente), como 60 alunos de verdade.
//
// Uso (Supabase local rodando, migrations aplicadas com `npm run db:reset`):
//   node docs/adr/005-dados-teste/scripts/adr005_replay_teste.mjs          # ordem adaptativa
//   node docs/adr/005-dados-teste/scripts/adr005_replay_teste.mjs manual   # controle
//
// ATENCAO: apaga quizzes, salas, turmas, perfis e auth.users do banco.
// Por isso so aceita banco local (ver adr005_comum.mjs).
//
// Gera saida/maps_adapt.json (ou maps_manual.json), lido por
// adr005_metricas_teste.mjs. Sai com codigo 1 se alguma pergunta entregue
// ao aluno trouxer o campo `correta`.
import { conectar, lerCsv, rpcComo, salvarJson } from "./adr005_comum.mjs";

const ADAPT = process.argv[2] !== "manual";
const LETRA = { A: 0, B: 1, C: 2, D: 3 };
const DIF = { facil: "Facil", medio: "Medio", dificil: "Dificil" };
const QUIZZES = { "QZ-MAT": "Matemática", "QZ-POR": "Português", "QZ-HIS": "História do Brasil" };

const gab = lerCsv("gabarito_questoes.csv");
const alunos = lerCsv("alunos.csv");
const resp = lerCsv("respostas_simuladas.csv");

const c = await conectar();
const linhas = async (sql, params) => (await c.query(sql, params)).rows;

const rpc = (usuario, sql, params) => rpcComo(c, usuario, sql, params);

await c.query(`
  truncate public.sala_respostas_tentativas, public.sala_respostas,
           public.sala_ordem_perguntas, public.sala_tentativas,
           public.sala_jogadores, public.salas, public.quiz_perguntas,
           public.quizzes, public.alternativas, public.perguntas,
           public.aluno_proficiencia, public.turmas cascade;
  delete from public.profiles;
  delete from auth.users;
`);

const prof = (
  await linhas(
    `insert into auth.users(id, email, raw_user_meta_data)
     values (gen_random_uuid(), 'prof@t.com', '{"name":"Prof","tipo":"professor"}') returning id`
  )
)[0].id;

const uid = {};
for (const a of alunos) {
  uid[a.aluno_id] = (
    await linhas(`insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id`, [
      `${a.aluno_id}@t.com`,
      JSON.stringify({ name: a.aluno_id, tipo: "aluno" }),
    ])
  )[0].id;
}

const quizId = {};
const proxOrdem = {};
for (const [codigo, materia] of Object.entries(QUIZZES)) {
  quizId[codigo] = (
    await linhas(
      `insert into quizzes(creator_id, title, category, difficulty, visibilidade)
       values ($1, $2, $3, 'Medio', 'privado') returning id`,
      [prof, `Simulado ${materia}`, materia]
    )
  )[0].id;
  proxOrdem[codigo] = 0;
}

// Questoes a partir do gabarito: enunciado resumido e 4 alternativas
// genericas bastam; o que importa e qual delas e a correta.
const pid = {};
const altIds = {};
const correta = {};
for (const g of gab) {
  pid[g.questao_id] = (
    await linhas(
      `insert into perguntas(professor_id, enunciado, explicacao, categoria, subcategoria, dificuldade)
       values ($1, $2, '', $3, $4, $5) returning id`,
      [prof, g.enunciado_resumo, g.materia, g.subcategoria, DIF[g.dificuldade_declarada]]
    )
  )[0].id;

  correta[g.questao_id] = LETRA[g.resposta_correta];
  altIds[g.questao_id] = [];

  for (let i = 0; i < 4; i++) {
    altIds[g.questao_id].push(
      (
        await linhas(
          `insert into alternativas(pergunta_id, texto, correta, ordem) values ($1, $2, $3, $4) returning id`,
          [pid[g.questao_id], "ABCD"[i], i === correta[g.questao_id], i]
        )
      )[0].id
    );
  }

  await linhas(`insert into quiz_perguntas(quiz_id, pergunta_id, ordem) values ($1, $2, $3)`, [
    quizId[g.quiz_codigo],
    pid[g.questao_id],
    proxOrdem[g.quiz_codigo]++,
  ]);
}

const turma = (
  await linhas(`insert into turmas(professor_id, nome, codigo) values ($1, 'T', 'TURMA1') returning id`, [prof])
)[0].id;

const sala = {};
const salaCodigo = {};
for (const codigo of Object.keys(QUIZZES)) {
  const r = await rpc(prof, `select * from public.criar_sala_aberta($1, null, null, $2)`, [quizId[codigo], turma]);
  sala[codigo] = r.id;
  salaCodigo[codigo] = r.codigo;

  if (ADAPT) await rpc(prof, `select public.definir_ordem_adaptativa($1, true) as x`, [r.id]);
}

// Sessoes (aluno x quiz x tentativa) em ordem cronologica: o esquecimento
// depende da ordem das respostas.
const sessoes = {};
for (const r of resp) {
  const s = (sessoes[r.sessao_id] ??= { aluno: r.aluno_id, quiz: r.quiz_codigo, t: r.respondido_em, rows: {} });
  s.rows[r.questao_id] = r;
  if (r.respondido_em < s.t) s.t = r.respondido_em;
}
const lista = Object.entries(sessoes).sort((a, b) => new Date(a[1].t) - new Date(b[1].t));
const qDoPid = Object.fromEntries(Object.entries(pid).map(([k, v]) => [v, k]));

const t0 = Date.now();
let nResp = 0;
let vazamento = 0;

for (const [sid, s] of lista) {
  const u = uid[s.aluno];
  const n = parseInt(sid.split("-").pop(), 10);

  if (n === 1) await rpc(u, `select public.entrar_sala($1) as x`, [salaCodigo[s.quiz]]);
  else await rpc(u, `select public.jogar_novamente($1) as x`, [sala[s.quiz]]);

  for (;;) {
    const st = await rpc(u, `select public.pergunta_aberta($1) as x`, [sala[s.quiz]]);
    const p = st.x.pergunta;
    if (!p) break;
    // Olha as CHAVES, nao o texto: enunciados como "Assinale a frase
    // correta" sao legitimos.
    const chaves = [...Object.keys(p), ...p.alternativas.flatMap((a) => Object.keys(a))];
    if (chaves.some((k) => k.startsWith("correta"))) vazamento++;

    const qid = qDoPid[p.pergunta_id];
    const row = s.rows[qid];
    let alt = null;

    // Estouro de tempo = sem alternativa. Erro = a alternativa escolhida
    // (ou outra errada, se o CSV marcou a correta como escolhida no erro).
    if (row.estourou_tempo !== "1") {
      const ci = correta[qid];
      const esc = LETRA[row.alternativa_escolhida];
      alt = altIds[qid][row.acertou === "1" ? ci : esc !== ci ? esc : (ci + 1) % 4];
    }

    const r = await rpc(u, `select public.responder_aberta($1, $2, $3) as x`, [sala[s.quiz], alt, p.index]);
    nResp++;
    if (r.x.finalizado) break;
  }
}

console.log(
  `modo=${ADAPT ? "adaptativa" : "manual"} respostas=${nResp} ` +
    `segundos=${((Date.now() - t0) / 1000).toFixed(0)} vazamento=${vazamento}`
);
salvarJson(ADAPT ? "maps_adapt.json" : "maps_manual.json", { uid, pid, sala });
await c.end();

if (vazamento > 0) {
  console.error("FALHOU: pergunta_aberta devolveu o campo `correta`.");
  process.exit(1);
}
