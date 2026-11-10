# Modelo de ordem (ADR 0005 v2) — operação

Runbook do modelo que prevê a chance de o aluno acertar cada pergunta. O porquê está na [ADR 0005](../docs/decisoes/0005-embaralhamento-dificuldade-questoes.md); aqui fica o como.

- **O banco não treina.** Ele aplica uma regressão logística cujos coeficientes ficam em `public.modelo_ordem`.
- **O treino é offline**, com `treinar_modelo_ordem.py`.
- **Hoje o modelo está em sombra:** registra a previsão em `sala_ordem_sombra`, mas quem ordena as perguntas continua sendo a v1.

## Estado em produção

| Item | Valor |
| --- | --- |
| Projeto Supabase | `UNIVERSUS` (`otxvqphwtuldkrglfwxh`) |
| Migrations | `20261027190000_ordem_adaptativa_dificuldade` (v1), `20261028120000_modelo_ordem_sombra` (v2) e `20261108120000_reforco_topico_e_sugestoes_estudo` (v1.1), aplicadas em 2026-11-08 |
| Modelo em sombra | nenhum ainda; o próximo a publicar é `v2-sintetico-202610280034` (treinado nos dados sintéticos, ver abaixo) |
| Respostas reais na data da publicação | 172 respostas, 9 alunos, 50 perguntas (2026-08-11 a 2026-10-02) |

**Por que publicar o sintético:** o treino exige no mínimo 500 respostas, e 172 só produziriam ruído. O sintético serve para a sombra começar a registrar previsões com alunos reais desde já. O primeiro retreino real acontece quando a contagem abaixo passar de 500.

## Ambiente

```bash
pip install -r ml/requirements.txt
```

- **Banco local:** o script usa `postgresql://postgres:postgres@127.0.0.1:54322/postgres` por padrão.
- **Produção:** exporte `DATABASE_URL` com a connection string do pooler (Painel > Connect > Session pooler). Nunca grave essa string no repositório: os arquivos `.env.*` estão no `.gitignore`.
- **Acesso:** o treino só lê dados. Use um usuário com permissão de leitura sempre que possível.

## 1. Já dá para treinar?

Rode no SQL editor de produção:

```sql
select count(*) filter (where not r.pulou)          as respostas_validas,
       count(distinct sj.player_id)                 as alunos,
       count(distinct r.pergunta_id)                as perguntas,
       round(count(*)::numeric / nullif(count(distinct r.pergunta_id), 0), 1) as resp_por_pergunta
  from (select jogador_id, pergunta_id, pulou from public.sala_respostas
        union all
        select jogador_id, pergunta_id, pulou from public.sala_respostas_tentativas) r
  join public.sala_jogadores sj on sj.id = r.jogador_id;
```

| Situação | O que fazer |
| --- | --- |
| < 500 respostas | Não treinar. Manter o modelo sintético em sombra. |
| ≥ 500 respostas | Retreinar (passo 2) e publicar em sombra, se ganhar da v1 no corte temporal. |
| Critérios de promoção da ADR atingidos | Abrir a migration de promoção (ADR 0005, passo 7). |

## 2. Retreinar com dados reais

```bash
export DATABASE_URL='postgresql://...pooler.supabase.com:5432/postgres'   # produção
python -I ml/treinar_modelo_ordem.py --db
```

O script imprime AUC, Brier e log loss do modelo e da v1 no corte temporal (as 30% tentativas mais recentes). Ele grava em `ml/saida/` (fora do git):

- `modelo_v2-db-<data>.json`: coeficientes e métricas;
- `modelo_v2-db-<data>.sql`: o `insert` que põe o modelo em sombra.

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

Logado como professor no app, ou no SQL editor:

```sql
select * from public.relatorio_modelo_sombra();
```

Anote em `docs/decisoes/0005-acompanhamento-sombra.md` uma linha por semana: data, versão, respostas, Brier e log loss do modelo e da v1. A promoção exige que o modelo ganhe da v1 por 3 semanas seguidas.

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
