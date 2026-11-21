# Comparação no dataset público: v1 × regressão logística × Random Forest

Gerado por `ml/comparar_modelos.py` em 2026-11-21 15:03 UTC.

## Dados

- Fonte: ASSISTments 2009-2010 skill builder, versão corrigida (<https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010>), convertido por `ml/preparar_dataset_publico.py`: só `original = 1`, amostra de alunos inteiros.
- 127670 respostas, 2000 alunos, 211 turmas, 30653 sessões; acerto 0.6616.
- Corte temporal 70/30 por início de sessão: 89370 respostas no treino, 38300 no teste.
- Features: as 6 de `private.prever_acerto` (mesmo replay de `ml/treinar_modelo_ordem.py`). O dataset não tem dificuldade declarada, então toda pergunta parte do rótulo Médio e `facilidade_rotulo` é constante.
- Random Forest: 300 árvores, `min_samples_leaf=50`, semente 42. Tempo de treino dos dois modelos: 8 s.

## Resultado no teste (30% mais recentes)

Maior AUC é melhor; menor Brier e log loss é melhor. Em negrito, o melhor de cada coluna.

| Modelo | AUC | Brier | Log loss |
| --- | --- | --- | --- |
| v1 (estatística) | 0.6452 | 0.2137 | 0.6170 |
| Regressão logística | **0.7228** | **0.1881** | **0.5584** |
| Random Forest | 0.7112 | 0.1913 | 0.5659 |

## Cold start: por histórico do aluno no momento da resposta

Histórico = respostas válidas que o aluno já tinha dado antes desta, em qualquer sessão.

| Respostas anteriores | Respostas no teste | Acerto | Modelo | AUC | Brier | Log loss |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 572 | 0.5822 | v1 (estatística) | 0.6392 | 0.2301 | 0.6526 |
| | | | Regressão logística | **0.6885** | **0.2178** | **0.6265** |
| | | | Random Forest | 0.6697 | 0.2222 | 0.6357 |
| 1 a 5 | 2601 | 0.6913 | v1 (estatística) | 0.6381 | 0.2077 | 0.6039 |
| | | | Regressão logística | **0.7077** | **0.1927** | **0.5685** |
| | | | Random Forest | 0.6893 | 0.1990 | 0.5824 |
| 6 a 20 | 4853 | 0.6439 | v1 (estatística) | 0.6212 | 0.2231 | 0.6376 |
| | | | Regressão logística | **0.7251** | **0.1920** | **0.5677** |
| | | | Random Forest | 0.7163 | 0.1964 | 0.5787 |
| mais de 20 | 30274 | 0.6862 | v1 (estatística) | 0.6508 | 0.2125 | 0.6141 |
| | | | Regressão logística | **0.7248** | **0.1865** | **0.5547** |
| | | | Random Forest | 0.7130 | 0.1892 | 0.5611 |

## Coeficientes da regressão logística (treino)

| Feature | Peso |
| --- | --- |
| intercepto | 0.2123 |
| `facilidade_pergunta` | 0.7983 |
| `habilidade_geral` | 0.5907 |
| `desvio_topico` | 0.3410 |
| `log_n_pergunta` | -0.2481 |
| `log_n_topico` | 0.0895 |
| `facilidade_rotulo` | 0.0000 |

## Limitações

- Outro público (alunos americanos, matemática do ensino fundamental) e outros tópicos: o resultado prova o método, não o desempenho no Universus.
- Sem dificuldade declarada e sem data: a ordem vem de `order_id`.
- A ordem em que o aluno viu as perguntas influencia o acerto; por isso a v2 fica em sombra antes de ordenar.
- O Random Forest é só referência: o banco aplica apenas a regressão logística.
