# ADR 0005 — Ordem adaptativa das perguntas por dificuldade

## Status

Aprovado. Substitui parcialmente o ADR 0001 (apenas a parte "a ordem das perguntas é a que o professor montou").

- **v1 (estatística):** em produção atrás da chave por sala.
- **v2 (modelo de ML):** em **sombra** desde 2026-10-28. O modelo calcula e registra a previsão dele, mas a ordem que o aluno vê continua sendo a da v1 (ver "v2 — modelo em sombra").

## Data

2026-10-27 (v1) · 2026-10-28 (v2 em sombra)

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
- **Reordenar a cada resposta (adaptativo puro, estilo CAT).** Mais complexo, muda o total de perguntas apresentadas e dificulta comparar notas. Adiado.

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

## Links relacionados

- [ADR 0001](0001-dificuldade-sem-machine-learning.md), [ADR 0004](0004-remover-modo-ao-vivo.md)
- Migrations `supabase/migrations/20261027190000_ordem_adaptativa_dificuldade.sql` (v1) e `20261028120000_modelo_ordem_sombra.sql` (v2 em sombra)
- Treino do modelo: `ml/treinar_modelo_ordem.py`
- Dados de teste e guia: `docs/adr/005-dados-teste/` (`dados/`, `pdfs/`, `scripts/`, `GUIA_ADR005.md`)
