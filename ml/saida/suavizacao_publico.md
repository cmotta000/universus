# Suavização: m = 2, 5 e 10 no dataset público

Gerado por `ml/testar_suavizacao.py` em 2026-11-21 15:32 UTC, com o mesmo dataset e o mesmo corte temporal 70/30 de `ml/saida/comparacao_publico.md`.

`m` = respostas virtuais que puxam uma estimativa com pouco dado para o prior. "atual" = o que está no banco: `k_pergunta` 5, `k_aluno` 4, `k_turma` 5. Nos outros, o mesmo m vale para os três.

## Recomendação: **m = 5**

Medido nas 3173 respostas de alunos com 0 a 5 respostas anteriores (a v1 é quem ordena hoje, e é nela que m pesa mais). Na v1, m = 2 e m = 5 empatam (diferença de Brier < 0,001); entre eles, m = 5 tem o menor Brier da logística.

| Configuração | Brier v1 (0 a 5) | Brier logística (0 a 5) |
| --- | --- | --- |
| atual (5 / 4 / 5) | 0.2117 | 0.1973 |
| m = 2 | 0.2117 | 0.1980 |
| m = 5 ← | 0.2117 | 0.1973 |
| m = 10 | 0.2161 | 0.1981 |

## Todas as faixas

Histórico = respostas válidas anteriores do aluno. Menor Brier e log loss é melhor; maior AUC é melhor.

| Configuração | Faixa | Respostas | v1 AUC | v1 Brier | v1 log loss | Log. AUC | Log. Brier | Log. log loss |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| atual (5 / 4 / 5) | todas | 38300 | 0.6452 | 0.2137 | 0.6170 | 0.7228 | 0.1881 | 0.5584 |
|  | 0 | 572 | 0.6392 | 0.2301 | 0.6526 | 0.6885 | 0.2178 | 0.6265 |
|  | 1 a 5 | 2601 | 0.6381 | 0.2077 | 0.6039 | 0.7077 | 0.1927 | 0.5685 |
|  | 6 a 20 | 4853 | 0.6212 | 0.2231 | 0.6376 | 0.7251 | 0.1920 | 0.5677 |
|  | mais de 20 | 30274 | 0.6508 | 0.2125 | 0.6141 | 0.7248 | 0.1865 | 0.5547 |
| m = 2 | todas | 38300 | 0.6481 | 0.2124 | 0.6171 | 0.7189 | 0.1896 | 0.5624 |
|  | 0 | 572 | 0.6361 | 0.2353 | 0.6679 | 0.6835 | 0.2192 | 0.6292 |
|  | 1 a 5 | 2601 | 0.6399 | 0.2065 | 0.6027 | 0.6994 | 0.1934 | 0.5700 |
|  | 6 a 20 | 4853 | 0.6245 | 0.2237 | 0.6422 | 0.7183 | 0.1938 | 0.5719 |
|  | mais de 20 | 30274 | 0.6536 | 0.2106 | 0.6134 | 0.7225 | 0.1880 | 0.5589 |
| m = 5 | todas | 38300 | 0.6454 | 0.2137 | 0.6169 | 0.7236 | 0.1878 | 0.5576 |
|  | 0 | 572 | 0.6392 | 0.2301 | 0.6526 | 0.6880 | 0.2177 | 0.6263 |
|  | 1 a 5 | 2601 | 0.6381 | 0.2077 | 0.6039 | 0.7088 | 0.1928 | 0.5687 |
|  | 6 a 20 | 4853 | 0.6211 | 0.2230 | 0.6375 | 0.7272 | 0.1915 | 0.5665 |
|  | mais de 20 | 30274 | 0.6510 | 0.2124 | 0.6141 | 0.7252 | 0.1862 | 0.5539 |
| m = 10 | todas | 38300 | 0.6419 | 0.2190 | 0.6289 | 0.7245 | 0.1872 | 0.5559 |
|  | 0 | 572 | 0.6372 | 0.2299 | 0.6518 | 0.6903 | 0.2174 | 0.6260 |
|  | 1 a 5 | 2601 | 0.6355 | 0.2130 | 0.6163 | 0.7121 | 0.1939 | 0.5713 |
|  | 6 a 20 | 4853 | 0.6180 | 0.2263 | 0.6444 | 0.7310 | 0.1910 | 0.5656 |
|  | mais de 20 | 30274 | 0.6475 | 0.2181 | 0.6271 | 0.7251 | 0.1854 | 0.5516 |

## Limitações

- O dataset não tem dificuldade declarada: toda pergunta parte de 0,5, então `k_pergunta` aqui puxa para 0,5 e não para o rótulo, como no Universus.
- Outro público e outros tópicos: o valor de m indicado aqui é uma referência para o Universus, não uma medida dele.
