# Fase final do ML do Universus: instruções para o Claude Code

> Coloque este arquivo na raiz do repositório (ou em `docs/`) e comece a sessão com:
> "Leia `ML-FASE-FINAL.md` e execute a Etapa 0, item por item, parando para eu revisar ao fim de cada item."

## 1. Contexto

O Universus é um app de quiz (React + Vite + Supabase). O ML dele é a **ordem adaptativa das perguntas**: cada aluno recebe as mesmas perguntas do quiz, numa ordem própria, da mais fácil para a mais difícil para ele. Só a ordem muda; a nota continua comparável entre alunos.

São três camadas (ADR 0005):

| Camada | O que faz | Status |
|---|---|---|
| v1 · estatística | dificuldade efetiva = dificuldade observada da pergunta + 0,6 × (acerto geral − acerto no tópico), com esquecimento 0,97 e sorteio pequeno | Ordena quando a sala liga `salas.ordem_adaptativa` |
| v1.1 · reforço | Errou um tópico → a próxima pergunta dele sobe; perfil mostra "O que estudar agora" | Pronta |
| v2 · ML em sombra | Regressão logística (6 features) treinada offline em `ml/treinar_modelo_ordem.py`; 7 coeficientes em `modelo_ordem`; o Postgres grava `p_ml` ao lado de `p_stat` em `sala_ordem_sombra`; `relatorio_modelo_sombra()` compara | Nenhum modelo publicado ainda |

Antes de qualquer alteração, leia: `ml/README.md`, `ml/treinar_modelo_ordem.py`, `docs/decisoes/0005-*.md` e as migrations que criam as funções da ordem adaptativa e da sombra. **Liste as 6 features e os nomes reais das tabelas e funções antes de propor código.**

## 2. Objetivo desta fase (até o início de dezembro/2026)

1. Ordem adaptativa sem falha de **cold start** (aluno ou pergunta sem histórico).
2. Modelo **treinado e avaliado com dados reais** de alunos, usando um dataset público de *knowledge tracing*, comparando v1, regressão logística e Random Forest.
3. **Sombra registrando** previsões com alunos reais do Universus.
4. Documentação atualizada (README do ML, ADR 0005, relatório).

## 3. Regras para o Claude Code

- **Não promova a v2.** Nada pode fazer `p_ml` decidir a ordem que o aluno vê. A v1 continua ordenando.
- **Não mude o contrato das funções existentes** (assinaturas de RPCs usadas pelo front). Se precisar, crie uma função nova e me avise.
- **Migrations só aditivas e novas.** Nunca edite uma migration já aplicada; crie outra com timestamp novo.
- **Nada em produção sem eu pedir.** Não rode `supabase db push`, não execute SQL no projeto remoto UNIVERSUS e não publique imagens no Docker Hub. Gere o SQL/comando e eu executo.
- **Segredos fora do git.** Não leia nem escreva `config/env/segredos.env`, `.env` ou chaves.
- **Testes antes de dizer que terminou.** Rode os testes existentes (`python docker/supabase/orquestrar.py testar` ou o equivalente do item) e mostre o resultado.
- **Python com `-I`** ao rodar scripts que leem arquivos baixados.
- **Meu terminal é PowerShell no Windows.** Comandos para eu rodar: uma linha, sem `&&` (use `;`).
- **Commits pequenos**, um por item, em branch própria (`ml-fase-final`), mensagem em português dizendo o que mudou.
- **Se algo do plano não bater com o código real, pare e pergunte.** Não invente nomes de coluna, feature ou tabela.

## 4. Plano de trabalho

### Etapa 0: destravar

| # | Tarefa | Pronto quando |
|---|---|---|
| 0.1 | Confirmar se os PRs #62 e #63 (`embaralhamento-ml`) já estão na main. Se não, criar a branch `ml-fase-final` a partir de `embaralhamento-ml` e me avisar | Eu sei de qual base partimos |
| 0.2 | Gerar um SQL só de leitura para eu rodar em produção: respostas válidas, alunos ativos, salas com `ordem_adaptativa`, linhas em `modelo_ordem` e `sala_ordem_sombra` | Arquivo `ml/consultas/estado_producao.sql` |
| 0.3 | **Cold start na v1.** Migration nova com `coalesce` e suavização (ver seção 5) para aluno e pergunta | Teste: aluno sem respostas recebe a ordem da turma, sem `NULL`; pergunta nova começa com dificuldade 0,5 |
| 0.4 | Teste automatizado do cold start, no mesmo padrão dos testes do orquestrador ou em `ml/tests/` | Teste passa no stack local |
| 0.5 | Revisar `ml/saida/modelo_v2-sintetico-202610280034.sql` e me dizer se está pronto para eu rodar em produção | Revisão escrita; eu executo |

### Semana 1: treinar com dados públicos

1. **Dataset.** Propor um entre ASSISTments, EdNet e Junyi Academy, com licença, tamanho e colunas. Requisito: aluno, pergunta, tópico (skill), acerto e data/ordem de cada resposta. **Eu baixo o arquivo e coloco em `ml/dados/publico/`** (fora do git: adicionar ao `.gitignore`).
2. **Conversor.** `ml/preparar_dataset_publico.py`: converte para as mesmas colunas das respostas do Universus. Se for grande, amostrar **alunos inteiros** (ex.: 2.000), nunca respostas soltas.
3. **Treino com entrada externa.** Adaptar `ml/treinar_modelo_ordem.py` para aceitar `--csv <arquivo>`, reaproveitando o mesmo cálculo das 6 features. Sem duplicar a lógica das features.
4. **Comparação.** v1, regressão logística e Random Forest, corte temporal 70/30 por data. Métricas: AUC, Brier e log loss. Saída em `ml/saida/comparacao_publico.md` (tabela).
5. **Cold start medido.** As mesmas métricas separadas pelo histórico do aluno no momento da resposta: 0, 1–5, 6–20, mais de 20.

### Semana 2: ajustar, medir e documentar

1. **Suavização.** Testar m = 2, 5 e 10 no dataset público; recomendar o valor com menor Brier nas faixas de pouco histórico.
2. **Escala das features.** Comparar a distribuição das features no dataset público e no Universus. Só sugerir publicar coeficientes do público na sombra se forem compatíveis; senão, fica o sintético.
3. **Rotina da sombra.** SQL pronto para `select * from relatorio_modelo_sombra();` e um modelo de linha para `docs/decisoes/0005-acompanhamento-sombra.md`.
4. **Critério de promoção.** Propor no ADR 0005 a troca do critério atual (≈200 alunos, ≈20 mil respostas na sombra, 3 semanas ganhando) por algo atingível, por exemplo: ≥ 500 respostas reais e Brier menor que a v1 na sombra. **A decisão é minha;** deixe como "Proposto".
5. **Documentação.** Atualizar `ml/README.md` com: como treinar com o dataset público, resultados, análise de cold start e limitações.

## 5. Especificação da suavização (cold start)

Com m = 5 (ajustável):

```
acerto_geral_suav  = (acertos_aluno  + m * media_turma)       / (respostas_aluno  + m)
acerto_topico_suav = (acertos_topico + m * acerto_geral_suav) / (respostas_topico + m)
dificuldade_perg   = 1 - (acertos_pergunta + m * 0.5)         / (respostas_pergunta + m)
```

- Com 0 respostas, o termo pessoal da v1 vale exatamente 0 → aluno novo recebe a ordem da turma.
- `media_turma` sem dados → 0,5.
- Todos os acertos e contagens com `coalesce(..., 0)`.
- Se o esquecimento 0,97 já pondera as contagens, aplicar a suavização sobre as contagens ponderadas.
- Confirme como a "dificuldade observada" é definida hoje (erro ou acerto) e mantenha o mesmo sentido.

## 6. Critérios de pronto da fase

| Entrega | Pronta quando |
|---|---|
| Cold start | Migration + teste passando no stack local |
| Modelo com dados reais | `ml/saida/comparacao_publico.md` com AUC, Brier e log loss de v1, logística e Random Forest |
| Análise de cold start | Métricas por faixa de histórico |
| Sombra | SQL revisado para eu publicar; rotina do relatório documentada |
| Documentação | `ml/README.md` e ADR 0005 atualizados |

## 7. Limitações que precisam aparecer na documentação

- O dataset público tem outro público e outros tópicos: prova o método, não o desempenho no Universus.
- Os dados sintéticos foram gerados com ideias parecidas com as da v1; o ganho neles prova que o pipeline funciona, não que o modelo é bom.
- A ordem influencia a chance de acerto (cansaço, aquecimento, reforço); por isso o modelo fica em sombra antes de ordenar.
- O modelo muda só a ordem das perguntas, não quais perguntas o aluno recebe.

## 8. Fora do escopo

- Promover a v2 para ordenar em produção.
- Trocar a regressão logística por outro modelo (Elo/Rasch fica como trabalho futuro).
- Qualquer mudança nas Edge Functions ou na geração de questões.
