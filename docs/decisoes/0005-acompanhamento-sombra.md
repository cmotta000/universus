# ADR 0005 — Acompanhamento do modelo em sombra

Uma linha por semana com o resultado de [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql) (`private.relatorio_promocao()`) em produção. O passo a passo está em [`ml/README.md`](../../ml/README.md).

Critério de promoção usado pelo relatório (proposto na [ADR 0005](0005-embaralhamento-dificuldade-questoes.md)): ≥ 500 respostas reais na sombra, Brier da v2 menor que o da v1 sem log loss pior em 2 relatórios semanais seguidos, e o modelo treinado com a mesma conta de features do banco. O critério antigo (3 semanas, ~20 mil respostas) fica como referência histórica. O procedimento de promoção está na [ADR 0007](0007-chance-de-acerto-professor.md).

## Como registrar a semana

1. Rode [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql) no banco de **produção, na VPS** (ADR 0009), em modo só leitura:

   ```bash
   cat ml/consultas/relatorio_sombra.sql | ssh deploy@<vps> "cd ~/universus && docker compose --env-file .env.docker -f compose.yaml -f compose.vps.yaml exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db psql -U postgres -d postgres -x"
   ```

   O painel do supabase.com é o projeto antigo, aposentado: ele não recebe mais as respostas de produção e daria números errados. Além da linha, a consulta mostra AUC, diferença v2 − v1, o status de cada critério e o veredito.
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
| 2026-12-07 | v3-csv-202612070111 | 123 | 0,2463 | 0,2803 | 0,6935 | 0,7654 | sim | volume não · 2 semanas não · paridade ok → ainda não promover. 1ª semana da v3 (publicada em 07/12 01:35 UTC). AUC 0,46 × 0,52 da v1 em 123 respostas: discriminação ainda indistinguível do acaso; o ganho vem de calibração. Total de respostas válidas: 228 (< 500), sem retreino real. A v2 desligada registrou 87 respostas antes da troca (Brier 0,3128 × 0,3459). |
