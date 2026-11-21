# Revisão: `modelo_v2-sintetico-202610280034.sql` (ML-FASE-FINAL 0.5)

Revisado em 2026-11-21. **Veredito: pronto para rodar em produção agora, desde que a migration `20261121150000` (cold start pela média da turma) ainda não esteja lá.** Se ela já tiver sido aplicada, publique um modelo retreinado (seção "Ordem de publicação").

## O que o SQL faz

```sql
begin;
update public.modelo_ordem set modo = 'desligado' where modo = 'sombra';
insert into public.modelo_ordem (versao, modo, coeficientes, metricas)
values ('v2-sintetico-202610280034', 'sombra', '{"intercepto": 0.506388, "w": {"facilidade_pergunta": 0.827221, "habilidade_geral": 0.771128, "desvio_topico": 0.369291, "log_n_pergunta": -0.262719, "log_n_topico": 0.063705, "facilidade_rotulo": 0.066259}}'::jsonb, '{"fonte": "sintetico (replay local dos dados de docs/adr/005-dados-teste)", "respostas": 6494, "treino": 4548, "teste": 1946, "modelo_teste": {"auc": 0.7584, "brier": 0.1872, "logloss": 0.5524}, "v1_teste": {"auc": 0.733, "brier": 0.1939, "logloss": 0.5735}, "modelo_tudo": {"auc": 0.747, "brier": 0.1907, "logloss": 0.5613}, "v1_tudo": {"auc": 0.7268, "brier": 0.1975, "logloss": 0.5815}}'::jsonb);
commit;
```

1. Desliga o modelo que estiver em sombra (em produção não há nenhum).
2. Insere o modelo sintético em modo `sombra`.

## O que foi conferido

| Item | Resultado |
| --- | --- |
| Transação | `begin` … `commit`: se o insert falhar, o `update` também é desfeito |
| Coeficientes | intercepto + as 6 features que o `check` de `modelo_ordem` exige (`facilidade_pergunta`, `habilidade_geral`, `desvio_topico`, `log_n_pergunta`, `log_n_topico`, `facilidade_rotulo`) |
| Um modelo em sombra | o `update` vem antes do insert, então o índice único `modelo_ordem_um_em_sombra` não quebra |
| Rodado no banco local | aplicado numa transação desfeita: 1 modelo em sombra; uma tentativa nova gravou 10 previsões com `p_ml` entre 0,48 e 0,88 |
| Relatório | `relatorio_modelo_sombra()` como professor, no local: 930 respostas, Brier modelo 0,1891 × v1 0,1998, log loss 0,5558 × 0,5838 |
| Não promove a v2 | só grava em `sala_ordem_sombra`; a ordem continua vindo da v1 (`garantir_ordem_perguntas`) |
| Não derruba o jogo | `registrar_sombra` captura qualquer erro do modelo e só emite `WARNING` |
| Sinal dos pesos | habilidade, facilidade da pergunta e desvio do tópico positivos, como esperado |

## Pontos de atenção

- **Não é idempotente.** Rodar duas vezes dá erro de `versao` duplicada. O erro desfaz a transação inteira, então não há dano: basta não rodar de novo.
- **Pré-requisito:** a migration `20261028120000` (tabelas da sombra) precisa estar em produção. O item 14 de `ml/consultas/estado_producao.sql` confirma.
- **Volume:** cada tentativa iniciada em qualquer sala grava uma linha por pergunta em `sala_ordem_sombra`. Com o uso atual, é pouco.
- **É um modelo sintético.** Ele prova que o pipeline funciona em produção; o ganho sobre a v1 nos dados sintéticos não prova desempenho com alunos reais.

## Ordem de publicação (por causa do item 0.3)

Os coeficientes dependem de como `habilidade_geral` é calculada. Este modelo foi treinado com o acerto esperado do aluno novo fixo em 0,6. A migration `20261121150000` troca esse valor pela média da turma. Com os mesmos dados sintéticos, só essa troca muda o intercepto de 0,45 para 0,26, e os pesos quase não mudam.

| Situação em produção | O que publicar |
| --- | --- |
| `20261121150000` ainda **não** aplicada | este SQL, como está |
| `20261121150000` já aplicada | um modelo retreinado com o script atual (`python -I ml/treinar_modelo_ordem.py --csv docs/adr/005-dados-teste/dados`) e o `.sql` que ele gerar |

Se publicar este agora e aplicar a `20261121150000` depois, troque o modelo logo depois da migration. Senão, a sombra passa a comparar a v1 com um modelo mal calibrado para alunos com pouco histórico.

## Como rodar e conferir

1. SQL Editor do Supabase: rode `ml/consultas/estado_producao.sql` e confira o item 14 (migrations) e o item 11 (modelo em sombra: deve ser "nenhum").
2. Cole o SQL acima e rode.
3. Rode `estado_producao.sql` de novo: o item 11 deve mostrar `v2-sintetico-202610280034`.
4. Depois das primeiras tentativas de alunos, os itens 12 e 13 passam a crescer, e `select * from public.relatorio_modelo_sombra();` (logado como professor) começa a devolver números.
