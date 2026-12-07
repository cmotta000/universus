# Modelo de ordem (ADR 0005 v2) — operação

Runbook do modelo que prevê a chance de o aluno acertar cada pergunta. O porquê está na [ADR 0005](../docs/decisoes/0005-embaralhamento-dificuldade-questoes.md); aqui fica o como.

- **O banco não treina.** Ele aplica uma regressão logística cujos coeficientes ficam em `public.modelo_ordem`.
- **O treino é offline**, com `treinar_modelo_ordem.py`.
- **Hoje o modelo está em sombra:** registra a previsão em `sala_ordem_sombra`, mas quem ordena as perguntas continua sendo a v1.

## Estado em produção

| Item | Valor |
| --- | --- |
| Produção | Stack self-hosted na VPS ([ADR 0009](../docs/decisoes/0009-producao-self-hosted-vps.md)), https://universusapp.com.br. Os dados do Supabase em nuvem (`otxvqphwtuldkrglfwxh`) foram migrados em 2026-12-06; a nuvem não recebe mais tráfego |
| Migrations | Todas aplicadas na VPS: 50, até `20261208120000_modelo_v3_elo` (2026-12-07, pelo CD) |
| Modelo em sombra | `v3-csv-202612070111` (seção 8), publicado em 2026-12-07 01:35 UTC. Smoke: 75 previsões em 5 alunos reais, todas entre 0,30 e 0,80. O `v2-csv-202612051725` ficou `desligado`; para voltar, inverta os dois `modo` numa transação |
| Respostas reais em 2026-12-06 | 106 válidas (113 com pulos), 6 jogadores, a última em 2026-11-24. Faltam cerca de 394 para o primeiro treino real |

**Na VPS**, as consultas das seções 1 e 4 rodam com `docker compose --env-file .env.docker -f compose.yaml -f compose.vps.yaml exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db psql -U postgres -f -`, em vez do SQL editor da nuvem.

**Por que publicar o sintético:** o treino exige no mínimo 500 respostas, e as respostas reais de hoje só produziriam ruído. O sintético serve para a sombra começar a registrar previsões com alunos reais desde já. O primeiro retreino real acontece quando a contagem abaixo passar de 500.

## Ambiente

```bash
pip install -r ml/requirements.txt
```

- **Banco local:** o script usa `postgresql://postgres:postgres@127.0.0.1:54322/postgres` por padrão.
- **Produção:** exporte `DATABASE_URL` com a connection string do pooler (Painel > Connect > Session pooler). Nunca grave essa string no repositório: os arquivos `.env.*` estão no `.gitignore`.
- **Acesso:** o treino só lê dados. Use um usuário com permissão de leitura sempre que possível.

## 1. Já dá para treinar?

No SQL editor de produção, rode [`consultas/estado_producao.sql`](consultas/estado_producao.sql): uma consulta só de leitura que devolve respostas válidas, alunos ativos, salas com ordem adaptativa, o modelo em sombra, as previsões registradas e quais migrations do ML estão aplicadas.

| Situação | O que fazer |
| --- | --- |
| < 500 respostas | Não treinar. Manter o modelo sintético em sombra. |
| ≥ 500 respostas | Retreinar (passo 2) e publicar em sombra, se ganhar da v1 no corte temporal. |
| Critérios de promoção da ADR atingidos | Abrir a migration de promoção (ADR 0005, passo 7). |

## 2. Retreinar com dados reais

A produção está na VPS (ADR 0009) e o Postgres de lá não publica porta. Por isso o treino real usa um **export em CSV**, e não `--db`:

```bash
# 1. Exporta as respostas da VPS (só leitura, ids pseudonimizados com md5)
VPS=deploy@<ip-da-vps> ml/exportar_eventos_vps.sh
#    -> ml/dados/producao/eventos_universus.csv (fora do git)

# 2. Treina com o mesmo replay e as mesmas features do --db
python -I ml/treinar_modelo_ordem.py --csv ml/dados/producao/eventos_universus.csv --fonte db
```

- [`consultas/exportar_eventos.sql`](consultas/exportar_eventos.sql) é a mesma consulta de `eventos_db()` no treino. Mudou uma, mude a outra.
- O script confere o cabeçalho e só troca o arquivo no fim. Ele imprime quantos eventos válidos vieram, que deve bater com a linha 1 de `estado_producao.sql`.
- Use `SSH_CHAVE=~/.ssh/<chave>` se a chave da VPS não for a padrão.
- Não use `DATABASE_URL` apontando para o supabase.com: aquele projeto foi aposentado e tem dados velhos. O `--db` continua servindo para o banco **local**.

O script imprime AUC, Brier e log loss do modelo e da v1 no corte temporal (as 30% tentativas mais recentes). Ele grava em `ml/saida/` (fora do git):

- `modelo_v3-db-<data>.json`: coeficientes e métricas;
- `modelo_v3-db-<data>.sql`: o `insert` que põe o modelo em sombra.

Critério para publicar: o modelo precisa ganhar da v1 em Brier **e** em log loss na linha `teste`. Se perder, não publique; anote o resultado na ADR.

Na mesma rodada, refaça a comparação com Random Forest, KNN e boosting da ADR (seção "Por que regressão logística"), usando as mesmas features e o mesmo corte.

## 3. Publicar em sombra

`--publicar` só funciona em banco local. Em produção:

1. Abra um PR com o conteúdo do `.sql` gerado e com as métricas no corpo, para revisão.
2. Depois de aprovado, rode o `.sql` no SQL editor de produção. Ele desliga a sombra anterior e insere a nova numa única transação.
3. Confira o resultado:

   ```sql
   select versao, modo, treinado_em, metricas->'modelo_teste' as teste
     from public.modelo_ordem order by treinado_em desc;
   ```

4. Atualize a tabela "Estado em produção" deste arquivo e a ADR.

## 4. Acompanhar (toda semana)

No SQL editor de produção, rode [`consultas/relatorio_sombra.sql`](consultas/relatorio_sombra.sql). É só leitura e chama `private.relatorio_promocao()` (migration `20261206140000`); o SQL editor roda como `postgres`, que enxerga o schema `private`.

O relatório devolve, por modelo em sombra e só com respostas **reais** casadas com o snapshot (pulo fora, tempo esgotado = erro):
- respostas, AUC, Brier e log loss da v1 e da v2, e a diferença v2 − v1;
- os três critérios propostos na ADR 0005: `crit_volume` (≥ 500), `crit_ganho_semana_passada` + `crit_ganho_agora` (Brier v2 < v1 sem log loss pior, com os dados até segunda 00:00 UTC e até agora) e `crit_paridade` (`metricas.conta_features` = conta do banco);
- o `veredito` ("apto a promover" / "ainda nao promover") e a `linha_md`.

Cole a `linha_md` em `docs/decisoes/0005-acompanhamento-sombra.md`, uma por semana. AUC alto no ASSISTments **não** é critério.

### Calibração e paridade

- `ml/calibracao.py`: previsto × observado por decil (ASSISTments no corte 70/30; com `--db`, a sombra real) → `ml/saida/calibracao.md`.
- `ml/tests/paridade.py`: os mesmos eventos no replay do treino e no `gravar_resposta` do banco dão o mesmo `p_v1` e `p_v2` (tolerância 1e-6). Roda no `testar` (checagem `ml/paridade`).

Tudo pelo serviço `ml` do compose (`--profile ml`; `python:3.12-slim`, sem build, `ml/` por volume, nada publicado no Docker Hub):

```bash
docker compose -f docker/supabase/docker-compose.yml --profile ml run --rm ml   sh -c "pip install -q -r ml/requirements.txt && python -I ml/calibracao.py"
```

Para ler o banco real (treino `--db`, calibração `--db`), passe `ML_DATABASE_URL` só na hora, com um usuário de SELECT restrito: `docker compose ... run --rm -e ML_DATABASE_URL ml ...`. Nunca grave essa URL em arquivo.

## 4b. Chance de acerto para o professor (ADR 0007)

- **Snapshot:** `sala_ordem_sombra` guarda, no início de cada tentativa, `p_stat` (v1), `p_ml` (v2), `n_hist`, `cold_start` e `media_turma` de cada pergunta (migration `20261206120000`). Exige um modelo em sombra.
- **Tela:** `public.probabilidade_acerto_sala(sala, pergunta)` lê o snapshot (dono ou professor compartilhado). A fonte vem de `salas.chance_acerto_fonte`: `'v1'` (padrão), `'v2_experimental'` (selo "em validação") ou `'v2'` (só depois da promoção, por UPDATE).
- **Percentual** só com calibração boa na sombra real (≥ 500 respostas, todo decil com n ≥ 30 dentro de 0,10); senão, só a faixa.
- **Aluno nunca vê.** Testes: `tests/snapshot_chance.sql`, `tests/chance_acerto.sql` e `src/components/resultados/ChanceAcerto.test.jsx`.

## 5. Desligar ou voltar atrás

```sql
-- desliga a sombra (o jogo não muda: quem ordena é a v1)
update public.modelo_ordem set modo = 'desligado' where modo = 'sombra';

-- volta a uma versão anterior
begin;
update public.modelo_ordem set modo = 'desligado' where modo = 'sombra';
update public.modelo_ordem set modo = 'sombra' where versao = '<versao_anterior>';
commit;
```

Um modelo com defeito não derruba o jogo: `private.registrar_sombra` transforma qualquer erro em `WARNING` (coberto por `adr005_borda_teste.mjs`).

## 6. Cold start: aluno que nunca participou

Migration `20261121150000_cold_start_prior_da_turma` (ML-FASE-FINAL 0.3):

- **Acerto esperado de quem ainda não jogou** = média da turma da sala, e não mais o 0,6 fixo. `private.media_turma` conta as respostas válidas de todas as salas da turma, suavizadas para 0,5 com `k_turma = 5`. Turma sem respostas vale 0,5; sala sem turma conta só as próprias respostas.
- **Aluno sem nenhuma resposta** recebe a ordem da turma: o ajuste pessoal é exatamente 0.
- **Pergunta sem histórico** continua partindo do rótulo (Fácil 0,2, Médio 0,5, Difícil 0,8).
- O replay em `treinar_modelo_ordem.py` faz a mesma conta. Mudou um, muda o outro.
- **Teste:** [`tests/cold_start.sql`](tests/cold_start.sql), 4 casos, rodando dentro do `python docker/supabase/orquestrar.py testar` (checagem `ml/cold-start`) e no CI.

**Ordem de publicação:** o `v2-sintetico-202610280034` foi treinado com o 0,6 fixo e reprova na paridade depois da `20261121150000`. Publique o retreino `v2-csv-202612051725` ([revisão](revisoes/modelo_v2-csv-202612051725.md)), que já usa a conta atual e pode entrar antes ou depois da migration.

## 7. Dataset público (ASSISTments 2009-2010)

Serve para provar o método com alunos reais enquanto o Universus não tem 500 respostas.

### Como rodar

1. Baixe o skill builder **corrigido** na [página oficial](https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010) e salve em `ml/dados/publico/` (pasta fora do git: os termos proíbem redistribuir).
2. Rode, da raiz do repositório:

```powershell
python -I ml/preparar_dataset_publico.py; python -I ml/comparar_modelos.py; python -I ml/testar_suavizacao.py; python -I ml/comparar_escala_features.py
```

| Script | O que faz | Saída |
| --- | --- | --- |
| `preparar_dataset_publico.py` | converte para o formato do Universus: só `original = 1`, `NA` vira sem tópico, duas skills contam como um tópico, amostra de 2.000 alunos inteiros | `ml/dados/publico/assistments_2009_universus.csv` |
| `comparar_modelos.py` | v1 × logística × Random Forest, corte temporal 70/30, por faixa de histórico | [`saida/comparacao_publico.md`](saida/comparacao_publico.md) |
| `testar_suavizacao.py` | m = 2, 5 e 10 contra a configuração atual | [`saida/suavizacao_publico.md`](saida/suavizacao_publico.md) |
| `comparar_escala_features.py` | escala das 6 features no público × sintético × banco | [`saida/escala_features.md`](saida/escala_features.md) |

`treinar_modelo_ordem.py --csv` aceita o arquivo convertido, com o mesmo replay e as mesmas features do banco.

### Resultados (127.670 respostas, 2.000 alunos, 211 turmas)

| Modelo (teste, 38.300 respostas) | AUC ↑ | Brier ↓ | Log loss ↓ |
| --- | --- | --- | --- |
| v1 (estatística) | 0,6452 | 0,2137 | 0,6170 |
| **Regressão logística** | **0,7228** | **0,1881** | **0,5584** |
| Random Forest | 0,7112 | 0,1913 | 0,5659 |

**Cold start**, AUC por respostas anteriores do aluno:

| Respostas anteriores | Respostas no teste | v1 | Logística | Random Forest |
| --- | --- | --- | --- | --- |
| 0 | 572 | 0,639 | **0,689** | 0,670 |
| 1 a 5 | 2.601 | 0,638 | **0,708** | 0,689 |
| 6 a 20 | 4.853 | 0,621 | **0,725** | 0,716 |
| mais de 20 | 30.274 | 0,651 | **0,725** | 0,713 |

### O que isso decide

- **A regressão logística continua sendo o modelo.** Ela ganha da v1 e do Random Forest em todas as faixas, inclusive no aluno novo.
- **Suavização: manter m = 5** (o atual 5/4/5). Com 0 a 5 respostas anteriores, m = 2 e m = 5 empatam na v1, e m = 10 piora; na logística, m = 5 é o melhor.
- **Os coeficientes do público não vão para a sombra.** As features não têm a mesma escala: `facilidade_rotulo` é constante no público (ele não declara dificuldade) e `log_n_pergunta` tem outra ordem de grandeza. Fica o modelo sintético até haver 500 respostas reais.

### Limitações

- O dataset público tem outro público e outros tópicos: prova o método, não o desempenho no Universus.
- Os dados sintéticos foram gerados com ideias parecidas com as da v1; o ganho neles prova que o pipeline funciona, não que o modelo é bom.
- A ordem influencia a chance de acerto (cansaço, aquecimento, reforço); por isso o modelo fica em sombra antes de ordenar.
- O modelo muda só a ordem das perguntas, não quais perguntas o aluno recebe.
- Sem dificuldade declarada, toda pergunta do público parte de "Médio", o que tira da v1 uma das suas bases.

## 8. Modelo v3: Elo + recência + tópico (migration `20261208120000`)

A v3 mantém as 6 features da v2 e soma três. Todas são calculadas na foto do início da tentativa, como as outras:

| Feature | O que mede | Estado no banco |
| --- | --- | --- |
| `elo` | θ do aluno − β da pergunta (Elo/Rasch online, passo `K = 0,4 / (1 + 0,2·n)`; β começa no rótulo) | `aluno_modelo.elo_theta`, `perguntas.elo_beta` |
| `recencia` | logit da média móvel exponencial dos acertos do aluno (α = 0,3); sem resposta, a média da turma | `aluno_modelo.recencia` |
| `facilidade_topico` | logit do acerto de todos no tópico, suavizado para 0,5 (k = 5) | `topico_estatistica` |

- **Onde atualiza:** `private.gravar_resposta` chama `private.atualizar_estado_v3` em toda resposta válida (pulo não conta). Se ela falhar, vira WARNING e o jogo segue. A migration refaz o estado a partir do histórico, na ordem do replay.
- **Onde lê:** `private.prever_ml` escolhe a conta pelo modelo: coeficientes com `w.elo` usam `prever_acerto_v3`; os outros seguem em `prever_acerto` (v2), sem mudança. A sombra e a prévia da chance passam por ela.
- **Paridade:** `ml/tests/paridade.py` confere v1, v2 e v3 contra o banco (tolerância 1e-6), e o snapshot da sombra com um modelo v3.
- **Parâmetros:** escolhidos em `ml/experimento_features.py`, numa fatia de validação separada do teste. O relatório sai em `ml/saida/modelo_v3_publico.md`.

```bash
python -I ml/experimento_features.py                                    # escolhe ELO_A/ELO_B/alfa e compara v2 x v3
python -I ml/treinar_modelo_ordem.py --csv docs/adr/005-dados-teste/dados  # treina a v3 (padrão); --modelo v2 treina a antiga
python -I ml/treinar_modelo_ordem.py --csv <export>.csv --fonte db        # export do banco
```

### Resultados no ASSISTments (teste = últimas 30% tentativas, 38.300 respostas, 882 alunos)

| Modelo | AUC | Brier | Log loss |
| --- | --- | --- | --- |
| v1 | 0,6452 | 0,2137 | 0,6170 |
| v2 (6 features) | 0,7228 | 0,1881 | 0,5584 |
| **v3 (9 features)** | **0,7347** | **0,1855** | **0,5518** |

IC 95% de v3 − v2 (bootstrap de 500 reamostrando alunos): Brier [−0,0036; −0,0017], log loss [−0,0088; −0,0045]. O intervalo inteiro fica do lado do ganho. Por faixa de histórico, a v3 ganha em AUC em todas e em Brier em quase todas; a exceção é 6 a 20 respostas, onde perde por pouco (0,1932 contra 0,1920).

No sintético (`docs/adr/005-dados-teste`), a v3 também ganha da v2 por pouco: AUC 0,7593 contra 0,7564, Brier 0,1865 contra 0,1871 e log loss 0,5492 contra 0,5523 (modelo `v3-csv-202612070111`, o candidato à sombra).

**O que não muda:** a v3 também entra em sombra. A ordem que o aluno vê continua na v1, e a promoção segue os critérios da ADR 0005.
