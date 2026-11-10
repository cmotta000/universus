# ADR 005 — Dados de teste e guia para orientar o Claude Code

## 1. O que tem no pacote

| Arquivo | Para quê |
|---|---|
| `pdfs/simulado_matematica.pdf`, `simulado_portugues.pdf`, `simulado_historia_brasil.pdf` | 36 questões (3 matérias × 3 subcategorias × 4 questões), 4 alternativas, gabarito comentado no fim. Use para testar o import via Gemini. Em Português, as questões 9–12 compartilham um texto-base (caso difícil de propósito). |
| `dados/gabarito_questoes.csv` | Verdade-terreno: resposta correta, subcategoria, **dificuldade declarada** (o que um professor/Gemini rotularia) × **dificuldade latente** (a real). 7 questões foram desalinhadas de propósito. |
| `dados/alunos.csv` | 60 alunos fictícios em 5 perfis, com proficiência latente por subcategoria. 10 têm um **ponto fraco injetado** (ex.: forte em exatas, mas fraco em Geometria). |
| `dados/respostas_simuladas.csv` | 6.480 respostas (cada aluno joga cada quiz 3×, ao longo de 6 semanas), com tempo, estouro de tempo (limite 30 s) e data. Em `M12` e `P08` a dificuldade **cai na semana 4** (professor revisou o conteúdo) para testar "tempo real". |
| `scripts/gerar.py` | Regenera tudo (`--seed` muda os alunos). |
| `scripts/validar_dificuldade.py` | Implementação de referência (só stdlib) e **oráculo dos testes**. |

Resultado da referência nos dados gerados:

| Verificação | Resultado | Aceite sugerido |
|---|---|---|
| Spearman (dificuldade observada × latente) | 0,94 | > 0,85 |
| Rótulos errados recuperados pela observada | 6 de 7 | ≥ 5 de 7 |
| Drift `M12` (erro semanas 1–3 → 4–6) | 0,76 → 0,32 | janela recente tem que refletir a queda |
| Drift `P08` | 0,58 → 0,24 | idem |
| Ponto fraco aluno × subcategoria detectado | 9 de 10 | ≥ 8 de 10 |
| Spearman (acerto aluno×subcategoria × latente) | 0,74 | > 0,70 |

## 2. Quatro pontos do ADR para decidir antes de mandar implementar

1. **Onde isso se aplica.** Na sala ao vivo o professor conduz e todos veem a mesma pergunta ao mesmo tempo, então não dá para embaralhar por aluno. A ordenação personalizada só faz sentido em modo individual/estudo. Na sala, a dificuldade observada serve para o professor (declarada × observada). Peça ao Claude Code para confirmar se existe modo individual hoje.
2. **ML agora ou depois.** Com poucos jogadores reais, um modelo de ML não tem dados para aprender. Recomendo a v1 estatística (taxa de erro suavizada por pergunta + acerto por aluno×subcategoria, que é o que o `validar_dificuldade.py` faz) e deixar ML para quando houver volume. Os dados sintéticos validam o encanamento, **não provam** que o resultado ajuda alunos reais.
3. **Campos.** `perguntas.dificuldade` já é gravada pelo RPC `criar_quiz_completo` (hoje replicando a do quiz) e a subcategoria hoje vive no quiz. Decisões sugeridas: subcategoria passa a existir por pergunta (banco de questões reutiliza perguntas entre quizzes); `dificuldade_observada` é agregada na pergunta; a proficiência **por aluno** vai numa tabela própria (`aluno_proficiencia`: aluno, subcategoria, acertos, tentativas), não em `perguntas`.
4. **Segurança e custo.** A função de seleção nunca devolve `alternativas.correta` (mesmo padrão de `pergunta_da_sala`). Atualize contadores de forma incremental ao registrar cada resposta (O(1)), em vez de recalcular tudo a cada resposta.

Obs.: as migrations são schema compartilhado. Alinhe com o time antes de aplicar e rode primeiro em um branch do Supabase ou no Supabase local, nunca direto na produção.

## 3. Como orientar o Claude Code

Copie o pacote para o repositório e rode a referência:

```bash
unzip adr005_dados_teste.zip -d docs/adr/005-dados-teste && python3 docs/adr/005-dados-teste/scripts/validar_dificuldade.py
```

Abra o Claude Code na raiz do repositório, entre em **plan mode** e cole o prompt abaixo. Ele obriga uma fase de exploração só de leitura e para antes de mexer no banco.

````text
Contexto: o UNIVERSUS (React + Vite + Supabase) vai receber a ADR 005 — seleção/ordenação de perguntas por dificuldade, considerando a dificuldade observada da pergunta e a proficiência de cada aluno por subcategoria. As questões continuam entrando por PDF (Edge Function gerar-questoes + Gemini).

Dados de teste em docs/adr/005-dados-teste/: pdfs/ (3 simulados), dados/gabarito_questoes.csv, dados/alunos.csv, dados/respostas_simuladas.csv e scripts/validar_dificuldade.py (implementação de referência e oráculo de aceite). Leia o cabeçalho do validar_dificuldade.py antes de começar.

Regras:
- Trabalhe por fases. Ao fim de cada fase, mostre o resultado e PARE para eu aprovar.
- Fase 0 é SOMENTE LEITURA. Não crie nem altere nada.
- Migrations só em branch do Supabase ou Supabase local; nunca na produção.
- Não altere criar_quiz_completo nem as tabelas perguntas/alternativas/quiz_perguntas sem listar o impacto antes (schema compartilhado com o time).
- Nenhuma função exposta ao aluno pode retornar alternativas.correta (siga o padrão de pergunta_da_sala).
- Não invente nomes de colunas: use o schema real e mostre o que encontrou.

FASE 0 — Exploração: leia supabase/migrations, os RPCs criar_quiz_completo, encerrar_partida e pergunta_da_sala, JogarPage.jsx, o hook useSala, SalaHostPage.jsx e a Edge Function gerar-questoes. Responda: (a) colunas reais de perguntas, respostas_aluno, sala_respostas e sala_jogadores; (b) o que já existe de dificuldade e subcategoria e onde; (c) existe modo de jogo individual, ou só sala ao vivo sincronizada?; (d) onde cada resposta é gravada hoje (ponto de gancho para atualizar contadores); (e) como o Gemini atribui dificuldade/subcategoria no import. Entregue um plano das fases 1–4 e as perguntas em aberto.

FASE 1 — Migration: colunas novas em perguntas (subcategoria se não existir; dificuldade_observada; contadores de acertos e tentativas), tabela aluno_proficiencia (aluno, subcategoria, acertos, tentativas, atualizado_em) com RLS (aluno lê só a própria linha), índices. Retrocompatível com perguntas existentes.

FASE 2 — Funções SQL: (1) atualizar contadores incrementalmente a cada resposta, incluindo estouro de tempo como erro; (2) dificuldade_observada suavizada = (erros + 5*0.5) / (tentativas + 5), como no validar_dificuldade.py; (3) um sinal de janela recente (últimas N respostas ou 21 dias) para refletir mudanças; (4) selecionar_perguntas(quiz_id, quantidade, modo) retornando perguntas sem a resposta correta, ordenadas por dificuldade efetiva = mistura da observada (peso cresce com o nº de respostas) e da declarada (fallback), ajustada pela proficiência do aluno na subcategoria, com fallback para ordem manual quando não há dados.

FASE 3 — Seed e testes: script que carrega os CSVs no branch de teste, mapeando questao_id para os IDs reais (pelo enunciado), e testes automatizados que reproduzem os critérios do validar_dificuldade.py: Spearman observada×latente > 0,85; ao menos 5 de 7 rótulos desalinhados recuperados; M12 e P08 mostram queda na janela recente; ao menos 8 de 10 pontos fracos detectados. Teste também o import: gere questões dos 3 PDFs pelo fluxo atual e compare resposta_correta, subcategoria e dificuldade com gabarito_questoes.csv; reporte a taxa de acerto do Gemini.

FASE 4 — Front: JogarPage usa selecionar_perguntas no modo individual; o painel do professor mostra dificuldade declarada × observada com destaque para divergência grande; estados de carregamento e sem dados.

FASE 5 (não implementar agora): rascunhe em uma seção do ADR os critérios de volume de dados para trocar a estatística por ML.

Commits pequenos, um por fase. Comece pela Fase 0.
````

## 4. Como conduzir

- **Após a Fase 0**, confira a resposta (c): se não existe modo individual, a ADR precisa de uma decisão de produto antes da Fase 4.
- **Após a Fase 3**, rode você mesmo `validar_dificuldade.py` e compare os números com a tabela da seção 1. Se o SQL divergir da referência, um dos dois está errado; peça ao Claude Code para explicar a diferença em vez de ajustar o teste.
- **Backlog:** a ADR se relaciona com PBI 1.1.1 (dificuldade por pergunta), 1.2.1/1.2.2 (selecionar e ordenar por dificuldade) e 1.4 (banco de questões). Vale registrar a dependência no GitHub Projects.

## Apêndice — ADR 005 reescrita (a original repete bullets)

```markdown
# ADR 005 — Seleção de perguntas por dificuldade e proficiência

## Contexto
A dificuldade hoje é declarada (pelo professor ou pelo Gemini no import de PDF) e pode divergir da dificuldade real.

## Decisão
- Cada pergunta passa a ter dificuldade declarada, subcategoria e dificuldade observada (taxa de erro suavizada, atualizada a cada resposta).
- A proficiência do aluno por subcategoria é guardada em tabela própria.
- Uma função de seleção ordena as perguntas do modo individual pela dificuldade efetiva, sem expor a resposta correta.
- Versão 1 é estatística; ML só entra quando houver volume de dados suficiente.
- Import de PDF não muda: o Gemini continua sugerindo dificuldade e subcategoria iniciais.

## Consequências
- Rótulos errados passam a ser corrigidos pelos dados.
- Na sala ao vivo a ordem continua definida pelo professor; a dificuldade observada serve de apoio.
- Novo schema compartilhado: coordenar migrations com o time.
```
