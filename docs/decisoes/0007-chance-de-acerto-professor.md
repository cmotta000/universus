# ADR 0007 — Chance de acerto exibida ao professor

## Status

Proposto (2026-12-05). A camada A (registro) e a camada B (exibição com a v1) entram juntas. A v2 só é exibida como experimental até ser promovida pelo critério da [ADR 0005](0005-embaralhamento-dificuldade-questoes.md).

## Data

2026-12-05

## Contexto

O modelo de ordem (ADR 0005) calcula a chance de cada aluno acertar cada pergunta.
- A **v1** (estatística) ordena o quiz por aluno quando `salas.ordem_adaptativa` está ligada.
- A **v2** (regressão logística, 6 features, inferência 100% em SQL) roda em sombra.

No ASSISTments, a v2 superou a v1 (AUC 0,7228 × 0,6452; Brier 0,1881 × 0,2137). Isso prova o método, não o desempenho no Universus: o público é outro, os tópicos são outros e não há dificuldade declarada. Falta provar com alunos reais.

O professor quer ver essa chance para agir antes e depois da pergunta. Dois cuidados:
- O número pode ser lido como nota ou como certeza.
- Exibir a v2 antes de ela ser validada seria afirmar algo que ainda não foi provado.

Fatos da Fase 0 que moldaram a decisão:
- **Não existe mais sala ao vivo (ADR 0004).** No quiz aberto assíncrono, "a pergunta abre" para cada aluno no próprio ritmo.
- **`sala_ordem_sombra` já é um snapshot por (jogador, tentativa, pergunta)**, cobrindo todas as perguntas da tentativa. É gravado quando o aluno abre a 1ª pergunta e nunca depois da primeira resposta. Esse é o mesmo instante da "foto" do treino (`montar_exemplos`).

## Decisão

**Registro primeiro, exibição depois, fonte por flag.**

1. **Camada A — registro** (`20261206120000`):
   - `sala_ordem_sombra` ganha `n_hist`, `cold_start` e `media_turma` (colunas aditivas e anuláveis).
   - `private.registrar_sombra` continua usando `candidatos_ordem`/`prever_acerto` (mesma conta, sem duplicar features).
   - `private.sombra_resultado` junta snapshot × resposta válida. Pulo fica fora; tempo esgotado conta como erro, igual ao treino.
   - Sem modelo em sombra não há registro. Por decisão do time, sempre haverá um modelo em sombra.
2. **Validação** (`20261206140000`):
   - `private.relatorio_promocao()` calcula AUC, Brier e log loss da v1 e da v2 sobre respostas reais.
   - Ele verifica os três critérios da ADR 0005 e dá o veredito "apto a promover" ou "ainda não promover".
   - `ml/calibracao.py` mede previsto × observado por decil. `ml/tests/paridade.py` prova que o replay do treino (Python) e o banco (SQL) dão as mesmas probabilidades (1e-6).
3. **Camada B — exibição** (`20261206130000`):
   - `salas.chance_acerto_fonte` aceita `'v1'` (padrão), `'v2_experimental'` ou `'v2'`.
   - `public.probabilidade_acerto_sala` lê o snapshot (não recalcula) e só responde a quem pode ver a sala: o dono e os professores com quem ela foi compartilhada.
   - `public.definir_fonte_chance` só pode ser chamada pelo dono e recusa `'v2'` antes da promoção.
   - O **percentual só aparece com calibração boa na sombra real**: ≥ 500 respostas e todo decil com n ≥ 30 dentro de 0,10. Sem isso a tela mostra só a faixa (baixa < 0,4 ≤ média < 0,7 ≤ alta).
4. **Front:** painel em cada pergunta de `DetalheSalaProfessorPage`. Ele mostra:
   - os alunos da menor para a maior chance;
   - a faixa com ícone e texto;
   - o badge "sem histórico";
   - o selo "estimativa v1" ou "v2 em validação";
   - previsto × real com destaque para diferença ≥ 0,2;
   - o aviso fixo: *"estimativa estatística a partir do histórico do aluno e da pergunta; não é nota"*.
5. **O aluno nunca vê probabilidades.** As RPCs barram o aluno e o snapshot é fechado (RLS sem policy + revoke). Um teste confere que a tela do aluno não referencia o painel nem a RPC.

### Números de referência (ASSISTments, teste 70/30, `ml/saida/calibracao.md`)

| Modelo | Pior decil \|previsto − observado\| | Leitura |
| --- | --- | --- |
| v1 | 0,124 | pessimista: prevê ~0,10 abaixo do que acontece |
| v2 | 0,064 | calibrada |

Isso não vale para o Universus. A tela decide pela sombra real (`private.chance_exibe_percentual`).

## Alternativas consideradas

- **Tabela nova de snapshot.** Duplicaria o que `sala_ordem_sombra` já guarda, no mesmo instante e com a mesma chave. Ampliar a tabela custa três colunas.
- **Recalcular a chance na hora da consulta.** Mistura o que o modelo sabia antes com o que aconteceu depois (vazamento do futuro) e muda o número entre duas visitas à tela.
- **Exibir a v2 por padrão.** Não há prova com alunos reais. Ela fica atrás do flag, com selo.
- **Só o dono vê.** O time decidiu incluir os professores com quem a sala foi compartilhada, como já acontece com `detalhe_sala_professor`.
- **`modelo_id` anulável para registrar a v1 sem modelo.** Não é uma mudança aditiva. Preferimos garantir que haja sempre um modelo em sombra.

## Consequências

- O relatório semanal passa a ter AUC, diferença v2 − v1 e o status de cada critério (`ml/consultas/relatorio_sombra.sql`).
- O `testar` do orquestrador ganha `ml/snapshot`, `ml/chance`, `ml/relatorio` e `ml/paridade`. O front ganha `npm test` (vitest).
- Serviço `ml` no compose (`profiles: [ml]`, `python:3.12-slim`, sem build): treino, calibração e paridade rodam em Docker. **Nenhuma imagem nova vai para o Docker Hub**, e `ml/dados/publico` fica no disco de quem roda.
- A imagem `universus-supabase-db` publicada pelo CD leva as três migrations novas. Elas só se aplicam em bancos locais; em produção só com `db push` manual.

### Riscos e mitigação

| Risco | Mitigação |
| --- | --- |
| Uso como nota ou avaliação do aluno | Aviso fixo "não é nota"; faixa antes do número; o aluno nunca vê |
| Probabilidade lida como certeza | Percentual só com calibração real boa; senão só a faixa |
| Viés contra aluno novo (cold start) | Badge "sem histórico"; o aluno novo parte da média da turma, nunca de um número fixo baixo |
| Calibração ruim da v1 (pessimista no público) | Mesmo critério de calibração para a v1 e a v2 |
| v2 exibida sem validação | Flag por sala, padrão v1, selo "em validação"; `'v2'` recusada até a promoção |
| Professor compartilhado vê chance de alunos de outro professor | Mesmo escopo que ele já tem em `detalhe_sala_professor` (ADR 0006) |

## Procedimento de promoção (Fase 6 — não implementado)

Promover é um passo explícito, aprovado pelo time e registrado nesta ADR e na 0005:

1. **Retreino com dado real.** Com ≥ 500 respostas válidas (`ml/consultas/estado_producao.sql`), rodar o treino:
   ```
   docker compose -f docker/supabase/docker-compose.yml --profile ml run --rm -e ML_DATABASE_URL ml \
     sh -c "pip install -q -r ml/requirements.txt && python -I ml/treinar_modelo_ordem.py --db"
   ```
   Usar um usuário Postgres só de SELECT, passado por variável de ambiente na hora.
   - O script grava `conta_features`.
   - Revisar `ml/saida/modelo_*.json` (corte temporal) e publicar o `.sql` em sombra. Isso desliga o anterior.
2. **Esperar o critério** em `relatorio_sombra.sql`:
   - `crit_volume`, `crit_ganho_semana_passada`, `crit_ganho_agora` e `crit_paridade` verdadeiros;
   - veredito "apto a promover";
   - anotar as duas semanas em `0005-acompanhamento-sombra.md`.
3. **Promover a ordem.** Migration nova:
   - `modelo_ordem.modo` passa a aceitar `'ativo'`;
   - `garantir_ordem_perguntas` ordena por `p_ml`, com a v1 como fallback se o modelo falhar.
   - Com isso, `definir_fonte_chance` passa a aceitar `'v2'` quando existir um modelo `ativo`.
4. **Trocar a fonte da exibição.** É configuração, sem deploy:
   ```sql
   update public.salas set chance_acerto_fonte = 'v2' where chance_acerto_fonte <> 'v2';
   ```
   Opcionalmente, só nas salas novas.
5. **Reavaliar toda semana depois da troca.** Continuar o relatório com a v1 em sombra, já que o snapshot guarda as duas. Se a v2 perder em Brier por 2 semanas seguidas, voltar:
   ```sql
   update public.salas set chance_acerto_fonte = 'v1';
   ```
   E rodar a migration de rollback da ordem.

## Revisão de 2026-12-05: prévia, % sempre e v2 por padrão

Pedido do professor depois de testar com uma turma real; substitui os pontos acima onde conflitarem.

- **Prévia ("antes").** `public.probabilidade_acerto_previa` calcula a chance na hora para os alunos da turma que ainda não começaram, com a mesma conta de `candidatos_ordem` (`private.candidatos_previa`). Não grava nada e não entra na validação: quem começou continua com a foto do início da tentativa.
- **Sempre em %.** A faixa baixa/média/alta confundia. A tela mostra o percentual em duas colunas: *Antes · chance prevista* e *Depois · resultado*. Em cada pergunta, a chance prevista média aparece ao lado do acerto real. `exibir_percentual` continua vindo do banco, mas a tela não depende mais dele.
- **v2 por padrão.** `salas.chance_acerto_fonte` passa a ter padrão `v2_experimental`, e as salas em `v1` foram migradas. O selo "em validação" continua e o dono pode voltar para a v1. A promoção para `'v2'` segue o critério da ADR 0005.
- Migration `20261206150000`; testes `ml/tests/chance_previa.sql` (checagem `ml/previa`).

## Revisão de 2026-12-06: chance pelo nível do aluno

Com turma real, a chance seguia só o rótulo da pergunta (Fácil 80%, Médio 50%, Difícil 20%). O histórico só entrava como "tópico × geral do próprio aluno", que dá zero para quem joga um tópico só. A v2 sintética reproduzia isso, com 1 ou 2 pontos de diferença.

- **Conta nova exibida (fonte `v1`):** `logit(p) = logit(1 − d_pergunta) + logit(taxa_topico)` (`private.chance_nivel`).
  - Um aluno de 50% fica com a chance da pergunta; quem acerta mais sobe e quem acerta menos desce.
  - `taxa_topico` já é suavizada para o geral do aluno e, sem histórico, para a média da turma.
- **Gravada na foto:** coluna `sala_ordem_sombra.p_nivel`, preenchida por trigger no início da tentativa. Fotos antigas ficam com `p_nivel` nulo e caem no `p_stat`.
- **Não muda:** a ordem das perguntas, o `p_stat`, a v2 (`p_ml`) e o relatório de promoção, que continua comparando `p_stat` × `p_ml`.
- **Padrão volta a `v1`**, agora "pelo nível de cada aluno". A v2 continua disponível para comparação na tela até ser retreinada com dados reais.
- Migration `20261207120000`; teste `ml/tests/chance_nivel.sql` (checagem `ml/nivel`).

## Links relacionados

- [ADR 0005](0005-embaralhamento-dificuldade-questoes.md) e [acompanhamento da sombra](0005-acompanhamento-sombra.md)
- [ADR 0006](0006-compartilhamento-quiz-professores.md) (escopo do professor compartilhado)
- Migrations `20261206120000`, `20261206130000`, `20261206140000`, `20261206150000`, `20261207120000`
- Testes: `ml/tests/snapshot_chance.sql`, `chance_acerto.sql`, `chance_previa.sql`, `chance_nivel.sql`, `relatorio_promocao.sql`, `paridade.py`; `src/components/resultados/ChanceAcerto.test.jsx`
