# ADR 0005 — Acompanhamento do modelo em sombra

Uma linha por semana com o resultado de [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql) (`private.relatorio_promocao()`) em produção. O passo a passo está em [`ml/README.md`](../../ml/README.md).

Critério de promoção usado pelo relatório (proposto na [ADR 0005](0005-embaralhamento-dificuldade-questoes.md)): ≥ 500 respostas reais na sombra, Brier da v2 menor que o da v1 sem log loss pior em 2 relatórios semanais seguidos, e o modelo treinado com a mesma conta de features do banco. O critério antigo (3 semanas, ~20 mil respostas) fica como referência histórica. O procedimento de promoção está na [ADR 0007](0007-chance-de-acerto-professor.md).

## Como registrar a semana

1. No painel do Supabase (projeto `UNIVERSUS`), abra o SQL Editor, cole [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql) e rode. É uma consulta só de leitura; além da linha, ela mostra AUC, diferença v2 − v1, o status de cada critério e o veredito.
2. Copie a coluna `linha_md` e cole no fim da tabela abaixo.
3. Troque o `—` da última coluna por uma observação, se houver (modelo trocado, semana sem aulas, migration nova).

Modelo de linha (o que a consulta gera):

```markdown
| AAAA-MM-DD | <versão> | <respostas> | <Brier modelo> | <Brier v1> | <log loss modelo> | <log loss v1> | sim/não | volume ok/não · 2 semanas ok/não · paridade ok/não → veredito |
```

"Ganhou?" é `sim` quando o modelo tem Brier **e** log loss menores que a v1. Sem nenhum modelo em sombra, a consulta não devolve linhas: registre a semana com `—` e explique na observação.

| Data | Versão | Respostas na sombra | Brier modelo | Brier v1 | Log loss modelo | Log loss v1 | Ganhou? | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-08 | — | 0 | — | — | — | — | — | Migrations aplicadas em produção. Nenhum modelo em sombra ainda. (O registro de 2026-11-02 dizia que estava publicado, mas as migrations não tinham sido aplicadas.) |
