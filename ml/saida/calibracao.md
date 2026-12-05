# Calibração por decil (previsto × observado)

Gerado em 2026-12-05 17:12 UTC por `ml/calibracao.py`. Decis pela previsão (igual a `private.calibracao_sombra`). Percentual só aparece na tela do professor com ≥ 500 respostas e todo decil com n ≥ 30 dentro de 0,1. Limiar provisório: revisar com estes números.

## 1. Dataset público (ASSISTments 2009-2010), teste do corte temporal 70/30

Prova o método, **não** o desempenho no Universus (outro público, outros tópicos, sem dificuldade declarada). Estes coeficientes **não** vão para a sombra.

### v1 (estatística)

38300 respostas. Maior |previsto − observado| em decil com n ≥ 30: 0,124 → **só faixa** (limiar 0,1).

| Decil | n | Previsto | Observado | Diferença |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 3830 | 0,339 | 0,463 | +0,124 |
| 2 | 3830 | 0,447 | 0,570 | +0,123 |
| 3 | 3830 | 0,499 | 0,594 | +0,095 |
| 4 | 3830 | 0,537 | 0,640 | +0,104 |
| 5 | 3830 | 0,578 | 0,661 | +0,084 |
| 6 | 3830 | 0,615 | 0,714 | +0,099 |
| 7 | 3830 | 0,652 | 0,747 | +0,095 |
| 8 | 3830 | 0,691 | 0,761 | +0,070 |
| 9 | 3830 | 0,735 | 0,797 | +0,061 |
| 10 | 3830 | 0,807 | 0,849 | +0,043 |

### v2 (logística)

38300 respostas. Maior |previsto − observado| em decil com n ≥ 30: 0,064 → **calibrado (mostra %)** (limiar 0,1).

| Decil | n | Previsto | Observado | Diferença |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 3830 | 0,308 | 0,291 | -0,017 |
| 2 | 3830 | 0,474 | 0,508 | +0,034 |
| 3 | 3830 | 0,546 | 0,599 | +0,053 |
| 4 | 3830 | 0,598 | 0,644 | +0,045 |
| 5 | 3830 | 0,641 | 0,669 | +0,029 |
| 6 | 3830 | 0,678 | 0,731 | +0,053 |
| 7 | 3830 | 0,715 | 0,767 | +0,051 |
| 8 | 3830 | 0,753 | 0,817 | +0,064 |
| 9 | 3830 | 0,794 | 0,857 | +0,063 |
| 10 | 3830 | 0,855 | 0,914 | +0,059 |

## 2. Sombra real (alunos do Universus)

Não incluída nesta execução (rode com `--db`). A tela usa a mesma conta em SQL (`private.chance_exibe_percentual`).
