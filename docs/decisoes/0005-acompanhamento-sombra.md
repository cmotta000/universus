# ADR 0005 — Acompanhamento do modelo em sombra

Uma linha por semana com o resultado de `select * from public.relatorio_modelo_sombra();` em produção. O passo a passo está em [`ml/README.md`](../../ml/README.md).

O modelo vai para promoção quando ganhar da v1 em Brier **e** em log loss por 3 semanas seguidas, com volume suficiente (critérios na [ADR 0005](0005-embaralhamento-dificuldade-questoes.md)).

## Como registrar a semana

1. No painel do Supabase (projeto `UNIVERSUS`), abra o SQL Editor, cole [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql) e rode. É uma consulta só de leitura, com a mesma conta de `relatorio_modelo_sombra()`.
2. Copie a coluna `linha_md` e cole no fim da tabela abaixo.
3. Troque o `—` da última coluna por uma observação, se houver (modelo trocado, semana sem aulas, migration nova).

Modelo de linha (o que a consulta gera):

```markdown
| AAAA-MM-DD | <versão> | <respostas> | <Brier modelo> | <Brier v1> | <log loss modelo> | <log loss v1> | sim/não | — |
```

"Ganhou?" é `sim` quando o modelo tem Brier **e** log loss menores que a v1. Sem nenhum modelo em sombra, a consulta não devolve linhas: registre a semana com `—` e explique na observação.

| Data | Versão | Respostas na sombra | Brier modelo | Brier v1 | Log loss modelo | Log loss v1 | Ganhou? | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-08 | — | 0 | — | — | — | — | — | Migrations aplicadas em produção. Nenhum modelo em sombra ainda. (O registro de 2026-11-02 dizia que estava publicado, mas as migrations não tinham sido aplicadas.) |
