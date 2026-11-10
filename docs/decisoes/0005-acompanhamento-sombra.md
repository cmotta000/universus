# ADR 0005 — Acompanhamento do modelo em sombra

Uma linha por semana com o resultado de `select * from public.relatorio_modelo_sombra();` em produção. O passo a passo está em [`ml/README.md`](../../ml/README.md).

O modelo vai para promoção quando ganhar da v1 em Brier **e** em log loss por 3 semanas seguidas, com volume suficiente (critérios na [ADR 0005](0005-embaralhamento-dificuldade-questoes.md)).

| Data | Versão | Respostas na sombra | Brier modelo | Brier v1 | Log loss modelo | Log loss v1 | Ganhou? | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-08 | — | 0 | — | — | — | — | — | Migrations aplicadas em produção. Nenhum modelo em sombra ainda. (O registro de 2026-11-02 dizia que estava publicado, mas as migrations não tinham sido aplicadas.) |
