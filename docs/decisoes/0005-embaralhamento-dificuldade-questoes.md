# ADR 0005 — Ordem adaptativa das perguntas por dificuldade

## Status

Aprovado. Substitui parcialmente o ADR 0001 (apenas a parte "a ordem das perguntas é a que o professor montou").

## Data

2026-10-27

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
6. **Estatística, não ML, na v1.** Tudo em SQL (PL/pgSQL), dentro do Supabase. O import de PDF pelo Gemini **não muda**.
7. **Segurança.** Nenhuma função devolve `alternativas.correta` antes da resposta; as tabelas novas têm RLS e `revoke`; `definir_ordem_adaptativa` só aceita o professor que publicou a sala; o aluno lê só a própria proficiência (`minha_proficiencia`).

## Alternativas consideradas

- **Python / modelo de ML agora.** Exigiria serviço externo e treino, e com poucos jogadores reais não há dado para aprender. Os dados sintéticos provam o encanamento, não que ajude alunos reais. Fica para depois (ver critérios abaixo).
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
- `adr005_borda_teste.mjs`: RLS, permissão do host, chave ligada no meio da tentativa, `jogar_novamente`, pergunta apagada no meio da tentativa.

Com a chave desligada (`manual`), nenhuma ordem própria é gravada e as estatísticas continuam sendo coletadas. O oráculo `validar_dificuldade.py` dá Spearman 0,941; o SQL dá 0,925 porque usa o rótulo como prior (0,2/0,5/0,8) e o esquecimento, enquanto o oráculo usa prior fixo 0,5 sobre todo o histórico.

| Verificação | Resultado | Aceite |
| --- | --- | --- |
| Spearman (dificuldade observada × latente) | 0,925 | > 0,85 |
| Rótulos errados recuperados | 6 de 7 | ≥ 5 de 7 |
| Drift M12 (erro vitalício 0,54 → observada 0,39) e P08 (0,42 → 0,36) | reflete a queda | recente pesa mais |
| Pontos fracos empurrados para o fim da tentativa 3 | 9 de 10 | ≥ 8 de 10 |
| Spearman médio (posição × dificuldade latente, tentativa 3) | 0,883 | fácil → difícil |

## Critérios para trocar a estatística por ML (adiado)

Só avaliar ML quando houver, no mínimo: ~200 alunos ativos, ~50 mil respostas e ~30 respostas por pergunta, e quando um experimento A/B (ordem adaptativa × manual) mostrar que a estatística ficou aquém. Treino offline (Python) e a função em SQL passa a só consumir os parâmetros.

## Links relacionados

- [ADR 0001](0001-dificuldade-sem-machine-learning.md), [ADR 0004](0004-remover-modo-ao-vivo.md)
- Migration `supabase/migrations/20261027190000_ordem_adaptativa_dificuldade.sql`
- Dados de teste e guia: `docs/adr/005-dados-teste/` (`dados/`, `pdfs/`, `scripts/`, `GUIA_ADR005.md`)
