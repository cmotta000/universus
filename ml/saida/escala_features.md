# Escala das features: dataset público × Universus

Gerado por `ml/comparar_escala_features.py` em 2026-11-21 15:33 UTC. Mesmo replay e mesmas 6 features de `private.prever_acerto`.

Fontes: público (127670 respostas); sintético (6480 respostas); banco local (930 respostas).

O banco local tem dados de teste, não os alunos reais de produção. Para medir com produção, rode com `DATABASE_URL` apontando para ela (usuário só de leitura).

## Compatibilidade com o dataset público

SMD = diferença das médias em desvios-padrão. Compatível = a feature varia nos dois lados e SMD < 0.5.

| Feature | SMD × sintético | SMD × banco local |
| --- | --- | --- |
| `facilidade_pergunta` | 0.43 | 0.63 (fora) |
| `habilidade_geral` | 0.38 | 0.29 |
| `desvio_topico` | 0.07 | 0.14 |
| `log_n_pergunta` | 2.16 (fora) | 1.74 (fora) |
| `log_n_topico` | 0.54 (fora) | 0.47 |
| `facilidade_rotulo` | constante no público | constante no público |

## Veredito

- **Público × sintético: não compatível.** Fora: `log_n_pergunta`, `log_n_topico`, `facilidade_rotulo`. Não publicar coeficientes do público na sombra; fica o sintético.
- **Público × banco local: não compatível.** Fora: `facilidade_pergunta`, `log_n_pergunta`, `facilidade_rotulo`. Não publicar coeficientes do público na sombra; fica o sintético.

## Distribuições

| Feature | Fonte | Média | DP | p10 | p50 | p90 |
| --- | --- | --- | --- | --- | --- | --- |
| `facilidade_pergunta` | público | 0.301 | 0.512 | -0.336 | 0.294 | 0.979 |
|  | sintético | 0.645 | 1.001 | -0.615 | 0.549 | 1.971 |
|  | banco local | 0.745 | 0.859 | -0.308 | 0.840 | 1.728 |
| `habilidade_geral` | público | 0.900 | 0.895 | -0.141 | 0.961 | 1.895 |
|  | sintético | 0.626 | 0.488 | -0.063 | 0.652 | 1.298 |
|  | banco local | 0.681 | 0.557 | -0.069 | 0.733 | 1.492 |
| `desvio_topico` | público | 0.053 | 0.388 | -0.212 | 0.000 | 0.506 |
|  | sintético | 0.024 | 0.435 | -0.528 | 0.000 | 0.600 |
|  | banco local | -0.001 | 0.390 | -0.476 | 0.000 | 0.551 |
| `log_n_pergunta` | público | 1.595 | 0.944 | 0.000 | 1.742 | 2.818 |
|  | sintético | 3.251 | 0.528 | 2.709 | 3.470 | 3.529 |
|  | banco local | 3.004 | 0.643 | 2.196 | 3.263 | 3.455 |
| `log_n_topico` | público | 0.736 | 1.056 | 0.000 | 0.000 | 2.398 |
|  | sintético | 1.269 | 0.929 | 0.000 | 1.609 | 2.197 |
|  | banco local | 1.196 | 0.895 | 0.000 | 1.609 | 2.197 |
| `facilidade_rotulo` | público | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
|  | sintético | 0.154 | 1.073 | -1.386 | 0.000 | 1.386 |
|  | banco local | 0.277 | 1.037 | -1.386 | 0.000 | 1.386 |
