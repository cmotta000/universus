// Seguranca e casos de borda da ADR 005, pelas RPCs reais.
//
// Uso (depois de adr005_replay_teste.mjs, que cria professor, alunos e quizzes):
//   node docs/adr/005-dados-teste/scripts/adr005_borda_teste.mjs
//
// Sai com codigo 1 se algum caso falhar.
import { conectar, rpcComo } from "./adr005_comum.mjs";

const c = await conectar();
const rpc = (usuario, sql, params) => rpcComo(c, usuario, sql, params);
const um = async (sql, params) => (await c.query(sql, params)).rows[0];

const falhas = [];
const conferir = (ok, msg) => {
  console.log(`${ok ? "OK   " : "FALHA"} ${msg}`);
  if (!ok) falhas.push(msg);
};
const falha = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
};

const prof = (await um(`select id from auth.users where email = 'prof@t.com'`)).id;
const outro = (await um(`select id from auth.users where email = 'A01@t.com'`)).id;
const aluno = (
  await um(`insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), $1, '{"name":"Borda","tipo":"aluno"}') returning id`, [
    `borda-${Date.now()}@t.com`,
  ])
).id;
const quiz = (await um(`select id from quizzes where title = 'Simulado Matemática'`)).id;
const turma = (await um(`select id from turmas limit 1`)).id;
const manual = (await c.query(`select pergunta_id from quiz_perguntas where quiz_id = $1 order by ordem`, [quiz])).rows.map(
  (r) => r.pergunta_id
);

const sala = await rpc(prof, `select * from public.criar_sala_aberta($1, null, null, $2)`, [quiz, turma]);

// --- Seguranca ----------------------------------------------------------
conferir(
  (await falha(() => rpc(aluno, `select count(*) from public.sala_ordem_perguntas`))) !== null,
  "S1 aluno nao le sala_ordem_perguntas"
);
conferir(
  (await falha(() => rpc(aluno, `select public.definir_ordem_adaptativa($1, true)`, [sala.id]))) !== null,
  "S2 so o host liga a ordem adaptativa"
);
const alheias = await rpc(outro, `select count(*)::int n from public.aluno_proficiencia where player_id <> auth.uid()`);
const proprias = await rpc(outro, `select count(*)::int n from public.minha_proficiencia()`);
conferir(alheias.n === 0 && proprias.n > 0, `S3 aluno ve so a propria proficiencia (alheias=${alheias.n}, proprias=${proprias.n})`);
conferir(
  (await falha(() => rpc(aluno, `select count(*) from public.modelo_ordem`))) !== null &&
    (await falha(() => rpc(aluno, `select count(*) from public.sala_ordem_sombra`))) !== null,
  "S4 aluno nao le modelo_ordem nem sala_ordem_sombra"
);
const relAluno = await rpc(aluno, `select count(*)::int n from public.relatorio_modelo_sombra()`);
conferir(relAluno.n === 0, `S5 relatorio do modelo nao devolve nada ao aluno (${relAluno.n} linhas)`);

// --- E1: chave ligada no meio da tentativa nao reembaralha ----------------
await rpc(aluno, `select public.entrar_sala($1)`, [sala.codigo]);
await rpc(aluno, `select public.pergunta_aberta($1)`, [sala.id]);

// --- E4: o modelo em sombra observa mesmo com a chave desligada ----------
const temModelo = (await um(`select count(*)::int n from modelo_ordem where modo = 'sombra'`)).n > 0;
if (temModelo) {
  const sombra = await um(
    `select count(*)::int n, count(distinct posicao_ml)::int pos from sala_ordem_sombra o
       join sala_jogadores j on j.id = o.jogador_id where j.player_id = $1 and o.tentativa = 1`,
    [aluno]
  );
  conferir(
    sombra.n === manual.length && sombra.pos === manual.length,
    `E4 sombra registrou ${sombra.n} previsoes com a chave desligada`
  );
} else {
  console.log("PULADO E4/E5: nenhum modelo em sombra (rode ml/treinar_modelo_ordem.py --publicar)");
}
await rpc(aluno, `select public.responder_aberta($1, null, 0)`, [sala.id]);
await rpc(prof, `select public.definir_ordem_adaptativa($1, true)`, [sala.id]);

const p1 = (await rpc(aluno, `select public.pergunta_aberta($1) x`, [sala.id])).x.pergunta;
const gravadas1 = await um(
  `select count(*)::int n from sala_ordem_perguntas o join sala_jogadores j on j.id = o.jogador_id where j.player_id = $1`,
  [aluno]
);
conferir(
  gravadas1.n === 0 && p1.pergunta_id === manual[1],
  `E1 tentativa em andamento segue a ordem manual (ordens gravadas=${gravadas1.n})`
);

// Termina a tentativa 1 (tempo esgotado em todas).
for (let x = (await rpc(aluno, `select public.responder_aberta($1, null, 1) x`, [sala.id])).x; !x.finalizado; ) {
  await rpc(aluno, `select public.pergunta_aberta($1)`, [sala.id]);
  x = (await rpc(aluno, `select public.responder_aberta($1, null, $2) x`, [sala.id, x.proximo_index])).x;
}

// --- E2: jogar_novamente gera uma ordem propria para a nova tentativa ----
await rpc(aluno, `select public.jogar_novamente($1)`, [sala.id]);
await rpc(aluno, `select public.pergunta_aberta($1)`, [sala.id]);
const jogador = await um(`select id, tentativa from sala_jogadores where sala_id = $1 and player_id = $2`, [sala.id, aluno]);
const ordem = (
  await c.query(`select pergunta_id from sala_ordem_perguntas where jogador_id = $1 and tentativa = $2 order by posicao`, [
    jogador.id,
    jogador.tentativa,
  ])
).rows.map((r) => r.pergunta_id);
conferir(
  ordem.length === manual.length && new Set(ordem).size === manual.length,
  `E2 tentativa ${jogador.tentativa} ganhou ordem propria com ${ordem.length} perguntas distintas`
);

// --- E3: buraco na ordem (pergunta apagada) nao repete pergunta ----------
// Apagar a pergunta faz o cascade remover a posicao; simulamos removendo a
// posicao 2 direto, sem mexer nas respostas dos outros alunos.
await c.query(`delete from sala_ordem_perguntas where jogador_id = $1 and tentativa = $2 and posicao = 2`, [
  jogador.id,
  jogador.tentativa,
]);
const vistas = [];
for (const i of [0, 1]) {
  const p = (await rpc(aluno, `select public.pergunta_aberta($1) x`, [sala.id])).x.pergunta;
  vistas.push(p.pergunta_id);
  await rpc(aluno, `select public.responder_aberta($1, null, $2)`, [sala.id, i]);
}
const depois = (await rpc(aluno, `select public.pergunta_aberta($1) x`, [sala.id])).x;
// Cair na ordem manual serviria manual[2], que tambem esta em outra posicao
// desta tentativa (todas as perguntas estao): repetiria agora ou mais
// adiante. O certo e encerrar a tentativa.
conferir(
  !depois.pergunta && depois.status === "finalizado",
  `E3 posicao faltando encerra a tentativa sem repetir (status=${depois.status}, ` +
    `pergunta=${depois.pergunta?.pergunta_id ?? "nenhuma"}, ja vistas=${vistas.length})`
);

// --- S6: sugestao de estudo so com as respostas do proprio aluno ----------
const temas = await rpc(outro, `select coalesce(sum(respostas), 0)::int n, count(*)::int linhas from public.meus_temas_estudo()`);
const minhas = await um(
  `select count(*)::int n from (
     select r.id from sala_respostas r join sala_jogadores j on j.id = r.jogador_id where j.player_id = $1 and not r.pulou
     union all
     select r.id from sala_respostas_tentativas r join sala_jogadores j on j.id = r.jogador_id where j.player_id = $1 and not r.pulou
   ) x`,
  [outro]
);
conferir(
  temas.linhas > 0 && temas.n === minhas.n,
  `S6 meus_temas_estudo soma so as respostas do aluno (${temas.n} de ${minhas.n}, ${temas.linhas} subtemas)`
);

// --- E6: errou -> a proxima do mesmo topico sobe para a posicao seguinte ---
{
  const novo = (
    await um(`insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), $1, '{"name":"E6","tipo":"aluno"}') returning id`, [
      `e6-${Date.now()}@t.com`,
    ])
  ).id;
  const sala6 = await rpc(prof, `select * from public.criar_sala_aberta($1, null, null, $2)`, [quiz, turma]);
  await rpc(prof, `select public.definir_ordem_adaptativa($1, true)`, [sala6.id]);
  await rpc(novo, `select public.entrar_sala($1)`, [sala6.codigo]);
  const p0 = (await rpc(novo, `select public.pergunta_aberta($1) x`, [sala6.id])).x.pergunta;
  const jog6 = (await um(`select id from sala_jogadores where sala_id = $1 and player_id = $2`, [sala6.id, novo])).id;
  const ordemDe = async () =>
    (
      await c.query(
        `select o.posicao, o.pergunta_id, o.posicao_inicial, o.reforco,
                private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) topico
           from sala_ordem_perguntas o
           join perguntas pg on pg.id = o.pergunta_id
           join salas s on s.id = $2
           join quizzes q on q.id = s.quiz_id
          where o.jogador_id = $1 and o.tentativa = 1
          order by o.posicao`,
        [jog6, sala6.id]
      )
    ).rows;
  const antes = await ordemDe();
  const esperado = antes.find((r) => r.posicao > 0 && r.topico === antes[0].topico);

  // Tempo esgotado = erro.
  await rpc(novo, `select public.responder_aberta($1, null, 0)`, [sala6.id]);
  const p1 = (await rpc(novo, `select public.pergunta_aberta($1) x`, [sala6.id])).x.pergunta;
  const depois = await ordemDe();
  const mesmasPosicoes = JSON.stringify(antes.map((r) => r.posicao)) === JSON.stringify(depois.map((r) => r.posicao));
  const mesmoConjunto =
    JSON.stringify(antes.map((r) => r.pergunta_id).sort()) === JSON.stringify(depois.map((r) => r.pergunta_id).sort());
  const planejadaGuardada = depois.every((r) => r.posicao_inicial === antes.find((a) => a.pergunta_id === r.pergunta_id).posicao);

  conferir(
    esperado && p1.pergunta_id === esperado.pergunta_id && p1.reforco === true && Boolean(p1.topico) && p0.reforco === false,
    `E6 erro em "${antes[0].topico}" puxou a proxima do topico (posicao ${esperado?.posicao} -> 1, reforco=${p1.reforco}, topico=${p1.topico})`
  );
  conferir(
    mesmasPosicoes && mesmoConjunto && planejadaGuardada,
    `E7 reforco nao muda o conjunto nem os numeros de posicao e guarda a ordem planejada`
  );

  // Acerto nao mexe na ordem.
  const correta = (await um(`select id from alternativas where pergunta_id = $1 and correta`, [p1.pergunta_id])).id;
  await rpc(novo, `select public.responder_aberta($1, $2, 1)`, [sala6.id, correta]);
  const aposAcerto = await ordemDe();
  conferir(
    JSON.stringify(aposAcerto.map((r) => r.pergunta_id)) === JSON.stringify(depois.map((r) => r.pergunta_id)),
    "E8 acerto nao reordena"
  );
}

// --- E5: modelo quebrado nao derruba o jogo -----------------------------
if (temModelo) {
  const original = (await um(`select coeficientes from modelo_ordem where modo = 'sombra'`)).coeficientes;
  await c.query(
    `update modelo_ordem set coeficientes = jsonb_set(coeficientes, '{w,desvio_topico}', '"x"') where modo = 'sombra'`
  );
  try {
    const novo = (
      await um(`insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), $1, '{"name":"E5","tipo":"aluno"}') returning id`, [
        `e5-${Date.now()}@t.com`,
      ])
    ).id;
    const sala5 = await rpc(prof, `select * from public.criar_sala_aberta($1, null, null, $2)`, [quiz, turma]);
    await rpc(novo, `select public.entrar_sala($1)`, [sala5.codigo]);
    const st = (await rpc(novo, `select public.pergunta_aberta($1) x`, [sala5.id])).x;
    const sombra5 = await um(
      `select count(*)::int n from sala_ordem_sombra o join sala_jogadores j on j.id = o.jogador_id where j.player_id = $1`,
      [novo]
    );
    conferir(
      st.status === "em_andamento" && st.pergunta && sombra5.n === 0,
      `E5 coeficiente invalido: jogo segue (${st.status}) e a sombra so pula (${sombra5.n} linhas)`
    );
  } finally {
    await c.query(`update modelo_ordem set coeficientes = $1 where modo = 'sombra'`, [original]);
  }
}

await c.end();

if (falhas.length > 0) {
  console.error(`\n${falhas.length} caso(s) falharam.`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
