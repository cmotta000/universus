// Utilitarios compartilhados pelos scripts de teste da ADR 005.
//
// Conexao: DATABASE_URL, ou o Postgres do Supabase local (`npm run db:start`).
// Os scripts APAGAM dados (inclusive auth.users), entao recusam qualquer
// host que nao seja local.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const DADOS = path.join(AQUI, "..", "dados");
export const SAIDA = path.join(AQUI, "..", "saida");

export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export function lerCsv(nome) {
  const linhas = fs.readFileSync(path.join(DADOS, nome), "utf8").trim().split(/\r?\n/);
  const cab = linhas[0].split(",");

  return linhas.slice(1).map((linha) => {
    const cel = [];
    let atual = "";
    let aspas = false;

    for (const ch of linha) {
      if (ch === '"') aspas = !aspas;
      else if (ch === "," && !aspas) {
        cel.push(atual);
        atual = "";
      } else atual += ch;
    }
    cel.push(atual);

    return Object.fromEntries(cab.map((k, i) => [k, cel[i]]));
  });
}

export async function conectar() {
  const host = new URL(DATABASE_URL).hostname;

  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`Recusado: ${host} nao e local. Estes scripts apagam dados.`);
  }

  const cliente = new pg.Client({ connectionString: DATABASE_URL });
  await cliente.connect();
  return cliente;
}

// Executa `sql` como o usuario logado (role authenticated + auth.uid()),
// o mesmo caminho do supabase-js. Devolve a primeira linha.
export async function rpcComo(cliente, usuario, sql, params) {
  await cliente.query("begin");
  try {
    await cliente.query(`select set_config('request.jwt.claim.sub', $1, true)`, [usuario]);
    await cliente.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: usuario, role: "authenticated" }),
    ]);
    await cliente.query("set local role authenticated");
    const r = (await cliente.query(sql, params)).rows[0];
    await cliente.query("commit");
    return r;
  } catch (e) {
    await cliente.query("rollback");
    throw e;
  }
}

export function salvarJson(nome, dados) {
  fs.mkdirSync(SAIDA, { recursive: true });
  fs.writeFileSync(path.join(SAIDA, nome), JSON.stringify(dados));
}

export function lerJson(nome) {
  return JSON.parse(fs.readFileSync(path.join(SAIDA, nome), "utf8"));
}

// Spearman com empates pela posicao media (mesma conta do validar_dificuldade.py).
function ranquear(v) {
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]);
  const r = [];
  let i = 0;

  while (i < o.length) {
    let j = i;
    while (j + 1 < o.length && v[o[j + 1]] === v[o[i]]) j++;
    for (let k = i; k <= j; k++) r[o[k]] = (i + j) / 2;
    i = j + 1;
  }

  return r;
}

export function spearman(a, b) {
  const x = ranquear(a);
  const y = ranquear(b);
  const n = a.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let c = 0;
  let sx = 0;
  let sy = 0;

  for (let i = 0; i < n; i++) {
    c += (x[i] - mx) * (y[i] - my);
    sx += (x[i] - mx) ** 2;
    sy += (y[i] - my) ** 2;
  }

  return c / Math.sqrt(sx * sy);
}

export const media = (a) => a.reduce((s, v) => s + v, 0) / a.length;
