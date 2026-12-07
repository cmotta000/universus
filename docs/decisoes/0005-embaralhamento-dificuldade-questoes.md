# ADR 0005 — Ordem adaptativa das perguntas por dificuldade

## Status

Aprovado. Substitui parcialmente o ADR 0001 (apenas a parte "a ordem das perguntas é a que o professor montou").

- **v1 (estatística):** em produção atrás da chave por sala.
- **v1.1 (reforço do tópico e sugestão de estudo):** em produção desde 2026-11-08 (migration `20261108120000`), atrás da mesma chave por sala.
- **v2 (modelo de ML):** em **sombra** desde 2026-10-28. O modelo calcula e registra a previsão dele, mas a ordem que o aluno vê continua sendo a da v1 (ver "v2 — modelo em sombra").
- **Produção (2026-11-08):** as migrations `20261027190000`, `20261028120000` e `20261108120000` foram aplicadas no Supabase `UNIVERSUS`. O registro anterior de implantação em 2026-11-02 estava errado: em 2026-11-08 nenhuma das duas primeiras existia em produção. Ainda não há modelo publicado em sombra (ver "Implantação em produção").

## Data

2026-10-27 (v1) · 2026-10-28 (v2 em sombra) · 2026-11-08 (produção, v1 + v2 + v1.1)

## Contexto

O ADR 0001 deu a cada pergunta uma dificuldade (declarada pelo professor ou sugerida pelo Gemini no import de PDF) e uma dificuldade **observada** (taxa de erro). Mas a ordem em que as perguntas aparecem continua sendo a mesma para todos os alunos: a que o professor montou. Um aluno fraco em Geometria enfrenta a questão difícil logo de cara; um aluno forte perde tempo com as triviais primeiro.

Como só existe o quiz aberto assíncrono (ADR 0004), cada aluno joga sozinho e no próprio ritmo. Isso permite personalizar a ordem sem quebrar nenhuma sincronização entre jogadores.

## Decisão

1. **Ordem por aluno, do mais fácil ao mais difícil.** Ao começar uma tentativa, o banco calcula a *dificuldade efetiva* de cada pergunta para aquele aluno e grava a ordem (`sala_ordem_perguntas`, uma linha por jogador, tentativa e posição). A ordem é gerada uma vez, antes da primeira resposta da tentativa, e nunca muda no meio dela (a geração trava a linha do jogador, então duas abas abertas não geram ordens diferentes). Se uma pergunta for apagada no meio da tentativa, a posição dela some e a tentativa termina ali: nunca cai na ordem manual, o que poderia repetir pergunta.
2. **Dificuldade efetiva** = dificuldade da pergunta + 0,6 × (acerto geral do aluno − acerto dele no tópico), limitada a [0, 1], mais um pequeno sorteio (0,08) para variar entre tentativas.
   - **Dificuldade da pergunta**: taxa de erro suavizada, `(erros + 5·prior) / (n + 5)`, em que `prior` vem do rótulo declarado (Fácil 0,2 / Médio 0,5 / Difícil 0,8). Com poucas respostas vale o rótulo; com muitas vale o dado.
   - **Esquecimento**: a cada resposta, `n ← 0,97·n + 1` (e os erros no mesmo ritmo). Respostas antigas pesam menos, então uma pergunta que o professor revisou passa a refletir a nova realidade.
   - **Acerto do aluno no tópico**: `aluno_proficiencia (player_id, subcategoria, acertos, tentativas)`, suavizado em direção ao acerto geral do aluno (K = 4; prior 0,6 sem histórico).
3. **Chave liga/desliga por sala** (`salas.ordem_adaptativa`, padrão `false`). Desligada, tudo funciona exatamente como antes (ordem manual). O professor controla pela RPC `definir_ordem_adaptativa` e pelo checkbox em "Detalhe da sala".
4. **Contadores incrementais** em `private.gravar_resposta` (único ponto de gravação de respostas): O(1) por resposta. Pulos não contam; estouro de tempo conta como erro.
5. **Tópico por pergunta** (`perguntas.subcategoria`), preenchido a partir do quiz nas perguntas existentes.
6. **Estatística na v1; ML só em sombra na v2.** Tudo roda em SQL (PL/pgSQL), dentro do Supabase. O modelo da v2 é treinado offline em Python e o banco só aplica os coeficientes. O import de PDF pelo Gemini **não muda**.
7. **Segurança.** Nenhuma função devolve `alternativas.correta` antes da resposta; as tabelas novas têm RLS e `revoke`; `definir_ordem_adaptativa` só aceita o professor que publicou a sala; o aluno lê só a própria proficiência (`minha_proficiencia`).

## Alternativas consideradas

- **ML servindo a ordem já.** Com poucos jogadores reais não há dado para provar que é melhor. Os dados sintéticos provam o encanamento, não que ajude alunos reais. Por isso a v2 entra em sombra e só é promovida pelos critérios abaixo.
- **Serviço de ML externo (API Python chamada pelo jogo).** Mais uma peça para hospedar e um ponto de falha no caminho de cada pergunta. Treinar offline e aplicar os coeficientes no SQL dá o mesmo resultado para uma regressão logística.
- **Embaralhar aleatoriamente.** Não usa o que já sabemos sobre pergunta e aluno.
- **Ordenar só pela dificuldade declarada.** Rótulos erram (7 de 36 nos dados de teste); a observada corrige.
- **Reordenar a cada resposta (adaptativo puro, estilo CAT).** Mais complexo, muda o total de perguntas apresentadas e dificulta comparar notas. Adiado. A v1.1 faz uma versão restrita: só reordena o que falta, sem mudar o conjunto.

## Consequências

- Rótulos errados passam a ser corrigidos pelos dados; o professor já enxerga declarada × observada (ADR 0001).
- A nota continua comparável entre alunos: todos respondem as mesmas perguntas; muda só a ordem.
- Contenção de lock: cada resposta atualiza a linha da pergunta. Aceitável na escala atual; se houver turmas simultâneas muito grandes, mover os contadores para tabela de eventos agregada.
- As respostas do professor (quando joga a própria sala) também alimentam a dificuldade observada, como já ocorre no ADR 0001.
- Migration `20261027190000_ordem_adaptativa_dificuldade.sql` altera schema compartilhado: aplicar primeiro em branch do Supabase ou no Supabase local.

## Resultados com os dados sintéticos (60 alunos, 3 quizzes, 6.480 respostas)

Reproduzidos pelas RPCs reais (`entrar_sala`, `pergunta_aberta`, `responder_aberta`, `jogar_novamente`) com os scripts de `docs/adr/005-dados-teste/scripts/` (o uso está no topo de cada um):

- `adr005_replay_teste.mjs [manual]`: joga as 6.480 respostas como 60 alunos.
- `adr005_metricas_teste.mjs [manual]`: confere a tabela abaixo; sai com código 1 se algum critério falhar.
- `adr005_borda_teste.mjs`: RLS, permissão do host, chave ligada no meio da tentativa, `jogar_novamente`, pergunta apagada no meio da tentativa e, com modelo em sombra, sombra com a chave desligada e modelo corrompido sem derrubar o jogo.

Tudo validado no Supabase local (`supabase start`, PG 17, todas as migrations aplicadas do zero, `supabase db lint` sem erros).

Com a chave desligada (`manual`), nenhuma ordem própria é gravada e as estatísticas continuam sendo coletadas. O oráculo `validar_dificuldade.py` dá Spearman 0,941; o SQL dá 0,925 porque usa o rótulo como prior (0,2/0,5/0,8) e o esquecimento, enquanto o oráculo usa prior fixo 0,5 sobre todo o histórico.

| Verificação | Resultado | Aceite |
| --- | --- | --- |
| Spearman (dificuldade observada × latente) | 0,925 | > 0,85 |
| Rótulos errados recuperados | 6 de 7 | ≥ 5 de 7 |
| Drift M12 (erro vitalício 0,54 → observada 0,39) e P08 (0,42 → 0,36) | reflete a queda | recente pesa mais |
| Pontos fracos empurrados para o fim da tentativa 3 | 9 de 10 | ≥ 8 de 10 |
| Spearman médio (posição × dificuldade latente, tentativa 3) | 0,881 | > 0,70 |

## v1.1 — reforço do tópico dentro do quiz e sugestão de estudo

### Decisão

1. **Reforço na tentativa.** Com a chave da sala ligada, quando o aluno erra (ou estoura o tempo) uma pergunta do subtópico T, a próxima pergunta de T ainda não respondida sobe para a posição seguinte. As restantes já estão do mais fácil ao mais difícil, então sobe a mais fácil de T que sobrou: a dificuldade continua subindo degrau a degrau, e quem erra recebe mais T em seguida.
   - O **conjunto não muda**: todos respondem as mesmas perguntas e a nota continua comparável. Muda só a ordem do que falta.
   - Pulo não dispara reforço; acerto não mexe na ordem.
   - Só posições ainda não respondidas mudam, e os números de posição são reaproveitados: o buraco de uma pergunta apagada continua onde estava (caso E3).
   - `sala_ordem_perguntas.posicao_inicial` guarda a ordem planejada pela v1 antes do primeiro reforço; `reforco` marca a pergunta puxada por um erro. As métricas [3] e [4] medem a ordem planejada.
   - Ponto de entrada: `private.gravar_resposta` chama `private.reforcar_topico`. Com a chave desligada não há ordem própria e nada muda.
2. **Tela do quiz.** `pergunta_aberta` devolve também `topico` e `reforco`. A pergunta mostra o subtema e o selo "🔁 Reforço".
3. **Perfil do aluno.** `meus_temas_estudo()` devolve acerto por **tema** (categoria) e **subtema** (subcategoria), suavizado como na ordem (K = 4, em direção à média do aluno), só com as respostas dele. `recomendado` = pelo menos 2 erros e desvio ≤ −0,05 ou acerto < 50%. O perfil mostra "O que estudar agora" (até 3 subtemas) e a lista agrupada por tema.

### Resultados (Supabase local, replay dos 60 alunos)

- Métricas [1]–[6] continuam passando (pontos fracos no fim da ordem planejada: 9 de 10; Spearman ≈ 0,88 nas duas rodadas; paridade da sombra igual).
- Casos novos em `adr005_borda_teste.mjs`: S6 (sugestão só com respostas do próprio aluno), E6 (erro puxa a próxima do tópico), E7 (conjunto e posições preservados, ordem planejada guardada), E8 (acerto não reordena).
- No replay, cerca de 1.300 perguntas (de 6.480) foram puxadas por reforço (1.322 e 1.305 em duas rodadas; varia com o sorteio).
- Para o aluno sintético A31 (fraco de propósito em Brasil Colônia), o primeiro item sugerido é História › Brasil Colônia (2 de 12).

### Limite

O reforço só antecipa perguntas do tópico que já estão na tentativa; não acrescenta perguntas. Dar **mais** perguntas do tópico fraco (trocar perguntas quando o banco do quiz tem mais do que `total_perguntas`) faria cada aluno responder um conjunto diferente e quebraria a comparação de notas. Fica para uma decisão à parte.

## v2 — modelo em sombra

### O que é

Uma **regressão logística** que prevê a chance de o aluno acertar cada pergunta. Ela usa os mesmos números que a v1 já mantém, sem coletar nada novo:

| Feature | De onde vem |
| --- | --- |
| `facilidade_pergunta` | logit(1 − dificuldade observada suavizada) |
| `habilidade_geral` | logit(acerto geral suavizado do aluno) |
| `desvio_topico` | logit(acerto no tópico) − logit(acerto geral) |
| `log_n_pergunta` | ln(1 + respostas com esquecimento da pergunta) |
| `log_n_topico` | ln(1 + respostas do aluno no tópico) |
| `facilidade_rotulo` | logit(1 − erro esperado pelo rótulo) |

A v1 junta esses números com pesos escolhidos à mão (0,6). O modelo **aprende os pesos** com o histórico e informa a confiança de cada número (`log_n_*`).

### Como funciona

1. **Treino offline:** `ml/treinar_modelo_ordem.py` (dependências em `ml/requirements.txt`). O script refaz os contadores do SQL resposta a resposta, em ordem cronológica, e cada exemplo usa só o que o banco sabia quando a tentativa começou. Treina nas 70% tentativas mais antigas, mede nas 30% mais recentes contra a v1, reajusta em tudo e gera `ml/saida/modelo_<versao>.json` e `.sql`.
2. **Publicação:** o `.sql` grava os coeficientes em `public.modelo_ordem` com `modo = 'sombra'`. Só pode haver um modelo em sombra por vez. O script só publica sozinho em banco local; para produção, o `.sql` passa por revisão do time.
3. **Sombra:** em toda tentativa que começa, com a chave ligada ou não, `private.registrar_sombra` grava em `sala_ordem_sombra` a probabilidade e a posição do modelo (`p_ml`, `posicao_ml`) ao lado das da v1 (`p_stat`, `posicao_stat`). As duas saem de `private.candidatos_ordem`, a mesma função que ordena o aluno. Um erro no modelo vira só um `WARNING`: o jogo segue (testado).
4. **Acompanhamento:** `relatorio_modelo_sombra()` (só para professor, só agregados) compara Brier e log loss do modelo e da v1 nas respostas reais.

Migration: `supabase/migrations/20261028120000_modelo_ordem_sombra.sql`.

```bash
pip install -r ml/requirements.txt
python -I ml/treinar_modelo_ordem.py --db              # treina com as respostas reais (DATABASE_URL)
python -I ml/treinar_modelo_ordem.py --db --publicar   # e põe em sombra (só banco local)
```

### Resultados com os dados sintéticos

Treino em `--csv docs/adr/005-dados-teste/dados`, com 4.536 respostas no treino e 1.944 no teste (as tentativas mais recentes):

| Previsão de acerto (teste) | AUC ↑ | Brier ↓ | Log loss ↓ |
| --- | --- | --- | --- |
| Modelo v2 | **0,757** | **0,187** | **0,552** |
| Estatística v1 | 0,735 | 0,193 | 0,571 |

Coeficientes: intercepto 0,45; `facilidade_pergunta` 0,83; `habilidade_geral` 0,76; `desvio_topico` 0,37; `log_n_pergunta` −0,24; `log_n_topico` 0,05; `facilidade_rotulo` 0,07. O rótulo quase não pesa depois que a pergunta tem respostas, o que bate com os 7 rótulos errados de propósito.

**Paridade SQL × Python:** depois do replay no Supabase local, `relatorio_modelo_sombra()` deu Brier 0,1904 × 0,1969 e log loss 0,5605 × 0,5802, exatamente os números que o script calcula em Python sobre os mesmos dados. Ou seja, o banco aplica as features do mesmo jeito que o treino.

Treinar com `--db` sobre as mesmas respostas, gravadas pelas RPCs, dá coeficientes praticamente iguais (AUC de teste 0,758).

**Limite:** são dados sintéticos gerados por um modelo parecido com este. O ganho real só vai aparecer na sombra, com alunos de verdade.

### Critérios para promover o modelo (sair da sombra)

Promover exige outra migration (a que troca a ordem servida) e só deve acontecer quando, **na sombra e com respostas reais**:

- houver pelo menos ~200 alunos ativos, ~20 mil respostas registradas em `sala_ordem_sombra` e ~30 respostas por pergunta;
- o modelo ganhar da v1 em Brier **e** log loss em pelo menos 3 semanas seguidas de `relatorio_modelo_sombra()`;
- o modelo for retreinado com `--db` e a nova versão confirmar o ganho no corte temporal.

Para desligar a sombra: `update public.modelo_ordem set modo = 'desligado' where modo = 'sombra';`.

#### Proposta de critério atingível (Proposto, 2026-11-21 — decisão do time)

O critério acima não é atingível no semestre: em 2026-10-02 havia 172 respostas reais de 9 alunos, longe de ~200 alunos e ~20 mil respostas. Proposta para substituí-lo:

- **Volume:** pelo menos **500 respostas reais** casadas com a sombra (coluna `respostas` de [`ml/consultas/relatorio_sombra.sql`](../../ml/consultas/relatorio_sombra.sql)), o mesmo mínimo que `ml/treinar_modelo_ordem.py` exige para treinar.
- **Ganho:** **Brier do modelo menor que o da v1** na sombra, sem log loss pior, em **2 relatórios semanais seguidos** (uma semana só pode ser ruído com tão poucas respostas).
- **Modelo:** o que estiver em sombra precisa ter sido treinado com a mesma conta de features do banco em produção (ver a migration `20261121150000`, que mudou `habilidade_geral`).

A evidência a favor do método vem do dataset público (ASSISTments 2009-2010, 2.000 alunos): a regressão logística ganhou da v1 em AUC, Brier e log loss em todas as faixas de histórico, inclusive alunos sem nenhuma resposta anterior ([`ml/saida/comparacao_publico.md`](../../ml/saida/comparacao_publico.md)). Esse resultado prova o método, não o desempenho no Universus, e por isso o critério continua exigindo o ganho na sombra, com alunos reais.

Até a decisão, vale o critério original.

### Por que regressão logística e não KNN ou Random Forest

Mesmas 6 features, mesmo corte temporal (70% / 30%), dados sintéticos:

| Modelo (teste) | AUC ↑ | Brier ↓ | Log loss ↓ |
| --- | --- | --- | --- |
| Estatística v1 | 0,735 | 0,193 | 0,571 |
| **Regressão logística (adotada)** | 0,757 | 0,187 | 0,552 |
| Random Forest (500 árvores, folha ≥ 20) | 0,761 | 0,186 | 0,550 |
| Gradient boosting (profundidade 3) | 0,742 | 0,191 | 0,562 |
| KNN (k = 150, padronizado) | 0,742 | 0,191 | 0,561 |

- **Random Forest** empata com a logística: a diferença (0,004 de AUC) fica dentro do ruído de 1.944 respostas. Para colocá-lo no banco seria preciso serializar 500 árvores em SQL ou voltar ao serviço Python externo, que já foi descartado.
- **KNN** perde e, na hora de prever, precisa de todo o histórico. Não cabe numa função SQL chamada a cada tentativa.
- A logística vira 7 números numa linha de `modelo_ordem` e cada peso tem leitura direta, o que facilita explicar a ordem ao professor.

Reavaliar quando houver dados reais: se, no `--db`, um modelo de árvores ganhar da logística por margem clara (ex.: Brier ≥ 0,005) no corte temporal, vale estudar como servi-lo. Até lá o gargalo é **dado real**, não algoritmo.

### Implantação em produção (2026-11-08)

- **Correção do registro.** Esta seção dizia que as migrations tinham sido aplicadas em 2026-11-02 e que `v2-sintetico-202610280034` estava em sombra. Em 2026-11-08, `supabase migration list --linked` mostrou produção parada em `20261020180000_pontuacao_por_dificuldade`: não existiam `aluno_proficiencia`, `modelo_ordem`, `sala_ordem_sombra` nem `salas.ordem_adaptativa`.
- **Migrations.** Em 2026-11-08 as 3 entraram em ordem com `supabase db push`: `20261027190000_ordem_adaptativa_dificuldade`, `20261028120000_modelo_ordem_sombra` e `20261108120000_reforco_topico_e_sugestoes_estudo`. O conjunto tinha sido validado no Supabase local (replay, métricas e casos de borda). Conferido em produção depois do push: tabelas, colunas e funções criadas; estatística calculada para as 50 perguntas com respostas e 12 linhas de proficiência; nenhuma sala com a chave ligada; `meus_temas_estudo` fechado para `anon`; `supabase db lint --linked` sem erros.
- **Modelo.** Ainda **não** há modelo em `modelo_ordem` (0 linhas). Produção tem poucas respostas reais (172 em 2026-11-02), abaixo do mínimo de 500 do treino, então o plano é publicar em sombra o treinado com os dados sintéticos: `ml/saida/modelo_v2-sintetico-202610280034.sql` (coeficientes de `v2-db-202610280034`: intercepto 0,51; `facilidade_pergunta` 0,83; `habilidade_geral` 0,77; `desvio_topico` 0,37; `log_n_pergunta` −0,26; `log_n_topico` 0,06; `facilidade_rotulo` 0,07). Sem modelo, a sombra não registra nada; a ordem servida não depende dele.
- **Por que publicar o sintético.** A sombra não muda a ordem servida e passa a registrar previsões com alunos reais desde já. Assim, quando houver dado para retreinar, já haverá também semanas de comparação real com a v1.
- **Operação.** Retreino, publicação, acompanhamento e rollback ficam em [`ml/README.md`](../../ml/README.md). O registro semanal fica em [`0005-acompanhamento-sombra.md`](0005-acompanhamento-sombra.md).

### Próximos passos (passo a passo)

1. ~~**Levar para `main`.**~~ PR da branch `embaralhamento-ml` aberto em 2026-11-02.
2. ~~**Aplicar em produção.**~~ Feito em 2026-11-08 (ver acima).
3. **Colocar a sombra em produção.** Rodar `ml/saida/modelo_v2-sintetico-202610280034.sql` em produção depois de revisado.
4. **Publicar o front.** Depois do merge, refazer a imagem de produção do front (`Dockerfile`, com os `--build-arg` de `.env.producao.example`) e subir de novo para o checkbox "Ordem adaptativa", o painel "O que estudar agora" do perfil e o selo de reforço aparecerem.
5. **Ligar a v1 em turmas piloto.** Pedir a 2 ou 3 professores que marquem "Ordem adaptativa" em "Detalhe da sala". A sombra registra com a chave ligada ou desligada; o piloto serve para observar a v1 com alunos reais.
6. **Acompanhar toda semana.** Rodar `relatorio_modelo_sombra()` e anotar Brier e log loss (modelo × v1) e o volume em `0005-acompanhamento-sombra.md`.
7. **Primeiro treino real** quando houver ≥ 500 respostas válidas (consulta em `ml/README.md`, passo 1). Depois disso, **retreinar todo mês** com `python -I ml/treinar_modelo_ordem.py --db`. Se o corte temporal confirmar o ganho, publicar a nova versão em sombra. Na mesma rodada, refazer a comparação com Random Forest acima.
8. **Promover** quando os critérios acima forem atingidos: uma nova migration faz `private.candidatos_ordem` ordenar por `p_ml`, com `modo = 'ativo'` e a v1 como fallback se o modelo falhar. Registrar a promoção nesta ADR.

## v3 — Elo, recência e tópico (2026-12-07, em sombra)

**Decisão:** somar três features à regressão logística da v2:
- `elo`: θ do aluno − β da pergunta, com Elo online;
- `recencia`: média móvel exponencial dos acertos;
- `facilidade_topico`: acerto de todos no tópico.

O modelo continua uma regressão logística com coeficientes em `public.modelo_ordem`. O estado novo é mantido por `private.gravar_resposta` (migration `20261208120000`). Nenhuma assinatura usada pelo front muda. A v2 continua funcionando para coeficientes sem `w.elo`.

**Evidência:** no ASSISTments, com os parâmetros escolhidos numa fatia de validação separada do teste, a v3 passa a v2:
- AUC: 0,7347 contra 0,7228;
- Brier: 0,1855 contra 0,1881;
- log loss: 0,5518 contra 0,5584.

O IC 95% (bootstrap por aluno) não cruza o zero. Detalhes em `ml/README.md`, seção 8.

**Limite:** com 106 respostas reais, ainda não dá para medir no Universus. A v3 entra em sombra no lugar da v2 e segue os mesmos critérios de promoção.

## Links relacionados

- [ADR 0001](0001-dificuldade-sem-machine-learning.md), [ADR 0004](0004-remover-modo-ao-vivo.md)
- Migrations `supabase/migrations/20261027190000_ordem_adaptativa_dificuldade.sql` (v1) e `20261028120000_modelo_ordem_sombra.sql` (v2 em sombra)
- Treino do modelo: `ml/treinar_modelo_ordem.py`
- Dados de teste e guia: `docs/adr/005-dados-teste/` (`dados/`, `pdfs/`, `scripts/`, `GUIA_ADR005.md`)
