# ADR 0005 — Acompanhamento do modelo em sombra

Uma linha por semana com o resultado de `select * from public.relatorio_modelo_sombra();` em produção. O passo a passo está em [`ml/README.md`](../../ml/README.md).

O modelo vai para promoção quando ganhar da v1 em Brier **e** em log loss por 3 semanas seguidas, com volume suficiente (critérios na [ADR 0005](0005-embaralhamento-dificuldade-questoes.md)).

| Data | Versão | Respostas na sombra | Brier modelo | Brier v1 | Log loss modelo | Log loss v1 | Ganhou? | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-02 | v2-sintetico-202610280034 | 0 | — | — | — | — | — | Publicação em produção. 172 respostas reais anteriores à sombra (abaixo do mínimo de 500 para treinar). |
