// Criterios de aceite da ADR 005, medidos no banco depois do replay.
// Os criterios sao os do validar_dificuldade.py (o oraculo); se o SQL
// divergir dele, explique a diferenca em vez de afrouxar o teste.
//
// Uso (logo depois de adr005_replay_teste.mjs):
//   node docs/adr/005-dados-teste/scripts/adr005_metricas_teste.mjs          # le saida/maps_adapt.json
//   node docs/adr/005-dados-teste/scripts/adr005_metricas_teste.mjs manual   # le saida/maps_manual.json
//
// Sai com codigo 1 se algum criterio falhar.
import { conectar, lerCsv, lerJson, media, spearman } from "./adr005_comum.mjs";

const ADAPT = process.argv[2] !== "manual";
const { uid, pid } = lerJson(ADAPT ? "maps_adapt.json" : "maps_manual.json");
const gab = lerCsv("gabarito_questoes.csv");
const alunos = lerCsv("alunos.csv");

const c = await conectar();
const falhas = [];
const conferir = (ok, msg) => {
  console.log(`${ok ? "OK   " : "FALHA"} ${msg}`);
  if (!ok) falhas.push(msg);
};

// --- 1. dificuldade observada (mesma conta de garantir_ordem_perguntas) --
const PRIOR = { Facil: 0.2, Medio: 0.5, Dificil: 0.8 };
const perguntas = (
  await c.query(`select id, obs_n::float n, obs_acertos::float a, dificuldade from perguntas`)
).rows;
const porId = Object.fromEntries(perguntas.map((r) => [r.id, r]));
const obsDe = (q) => {
  const r = porId[pid[q]];
  return (r.n - r.a + 5 * PRIOR[r.dificuldade]) / (r.n + 5);
};
const obs = gab.map((g) => obsDe(g.questao_id));

const rho = spearman(obs, gab.map((g) => +g.dificuldade_latente_b));
conferir(rho > 0.85, `[1] Spearman(observada, latente) = ${rho.toFixed(3)} (> 0,85)`);

const ordem = gab.map((_, i) => i).sort((a, b) => obs[a] - obs[b]);
const tercil = {};
ordem.forEach((i, k) => (tercil[i] = ["facil", "medio", "dificil"][Math.min(2, Math.floor((k * 3) / gab.length))]));
let recuperados = 0;
let desalinhados = 0;
gab.forEach((g, i) => {
  if (g.dificuldade_declarada === g.dificuldade_latente_classe) return;
  desalinhados++;
  if (tercil[i] === g.dificuldade_latente_classe) recuperados++;
});
conferir(recuperados >= 5, `[1b] rotulos errados recuperados: ${recuperados} de ${desalinhados} (>= 5)`);

// --- 2. drift: o esquecimento tem que puxar a observada para baixo ------
const brutas = (
  await c.query(`
    select pergunta_id, count(*) n, avg(case when correta then 0 else 1 end) e
      from (select pergunta_id, correta, pulou from sala_respostas
            union all
            select pergunta_id, correta, pulou from sala_respostas_tentativas) x
     where not pulou
     group by 1`)
).rows;
const brutaDe = Object.fromEntries(brutas.map((r) => [r.pergunta_id, +r.e]));
for (const q of ["M12", "P08"]) {
  const vitalicio = brutaDe[pid[q]];
  const recente = obsDe(q);
  conferir(
    recente < vitalicio,
    `[2] ${q}: erro vitalicio ${vitalicio.toFixed(2)} -> observada c/ esquecimento ${recente.toFixed(2)} (tem que cair)`
  );
}

// --- 3/4/5. a ordem de cada aluno -------------------------------------
// Mede a ordem PLANEJADA pela v1. O reforco do topico (v1.1) puxa para
// frente perguntas do topico errado durante a tentativa; a posicao
// planejada fica em posicao_inicial.
const pos = (
  await c.query(`
    select sj.player_id u, o.tentativa t, coalesce(o.posicao_inicial, o.posicao) p, o.pergunta_id q
      from sala_ordem_perguntas o
      join sala_jogadores sj on sj.id = o.jogador_id`)
).rows;

if (!ADAPT) {
  conferir(pos.length === 0, `[5] chave desligada: nenhuma ordem propria gravada (${pos.length} linhas)`);
} else {
  const qDe = Object.fromEntries(Object.entries(pid).map(([k, v]) => [v, k]));
  const alunoDe = Object.fromEntries(Object.entries(uid).map(([k, v]) => [v, k]));
  const g = Object.fromEntries(gab.map((x) => [x.questao_id, x]));

  // Ponto fraco: na tentativa 3, as questoes do topico fraco aparecem mais
  // tarde para o aluno do que para a coorte sem esse ponto fraco.
  let empurrados = 0;
  let comPontoFraco = 0;
  for (const a of alunos) {
    const fraco = a.ponto_fraco_injetado;
    if (!fraco) continue;

    const doTopico = pos.filter((r) => r.t === 3 && g[qDe[r.q]].subcategoria === fraco);
    const meu = doTopico.filter((r) => alunoDe[r.u] === a.aluno_id).map((r) => r.p);
    const coorte = doTopico
      .filter((r) => !alunos.find((x) => x.aluno_id === alunoDe[r.u] && x.ponto_fraco_injetado === fraco))
      .map((r) => r.p);

    comPontoFraco++;
    if (media(meu) > media(coorte)) empurrados++;
    console.log(`      ${a.aluno_id} fraco em ${fraco.padEnd(28)} posicao ${media(meu).toFixed(2)} vs coorte ${media(coorte).toFixed(2)}`);
  }
  conferir(empurrados >= 8, `[3] pontos fracos empurrados para o fim: ${empurrados} de ${comPontoFraco} (>= 8)`);

  const rhos = [];
  for (const a of alunos) {
    for (const qz of ["QZ-MAT", "QZ-POR", "QZ-HIS"]) {
      const r = pos.filter((x) => alunoDe[x.u] === a.aluno_id && x.t === 3 && g[qDe[x.q]].quiz_codigo === qz);
      if (r.length > 5) rhos.push(spearman(r.map((x) => x.p), r.map((x) => +g[qDe[x.q]].dificuldade_latente_b)));
    }
  }
  conferir(media(rhos) > 0.7, `[4] Spearman medio (posicao x latente, tentativa 3) = ${media(rhos).toFixed(3)} (> 0,70)`);
}

// --- 6. modelo em sombra (v2): so informativo, nao e criterio ---------
const prof = (await c.query(`select id from auth.users where email = 'prof@t.com'`)).rows[0].id;
await c.query("begin");
await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [prof]);
await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: prof, role: "authenticated" })]);
await c.query("set local role authenticated");
const sombra = (await c.query(`select * from public.relatorio_modelo_sombra()`)).rows;
await c.query("commit");
if (sombra.length === 0) {
  console.log("[6] nenhum modelo em sombra observou o replay");
}
for (const m of sombra) {
  console.log(
    `[6] sombra ${m.versao} (${m.modo}): ${m.respostas} respostas, acerto ${m.taxa_acerto} | ` +
      `Brier modelo ${m.brier_modelo} x v1 ${m.brier_v1} | LogLoss modelo ${m.logloss_modelo} x v1 ${m.logloss_v1}`
  );
}

await c.end();

if (falhas.length > 0) {
  console.error(`\n${falhas.length} criterio(s) falharam.`);
  process.exit(1);
}
console.log("\nTodos os criterios passaram.");
