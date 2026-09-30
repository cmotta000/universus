# Relatório de migrations: Supabase × local × GitHub

**Data:** 2026-09-29
**Projeto Supabase:** `UNIVERSUS` (`otxvqphwtuldkrglfwxh`, us-east-2, Postgres 17)
**Repositório:** `CAMPUSCEUB/universus`, branch `feat/quiz-assincrono`

## Resultado final

✅ **Local, GitHub e Supabase estão alinhados: 30 migrations, com as mesmas versões dos três lados.**

Validação de conteúdo: para as 29 migrations que têm SQL registrado em `supabase_migrations.schema_migrations`, o hash do arquivo local (sem espaços e sem comentários) é **idêntico** ao hash do SQL que rodou no banco. O baseline (`20260101000000`) é registrado sem statements, de propósito (veja abaixo).

## O que estava errado e como foi resolvido

| # | Problema encontrado | Correção |
|---|---|---|
| 1 | `20260928120000_cartas_ajuda_remoto` aplicada no Supabase, sem arquivo em lugar nenhum (local ou GitHub) | Arquivo recriado a partir do SQL registrado no banco (coluna `cartas_usadas`, funções `usar_cartas` e `cartas_ja_usadas`, grants) |
| 2 | Congelar tempo (commit `b67f964`): arquivo em `supabase/migrations/supabase/migrations/`, com timestamp `20260915xxxxxx` e só o corpo da função (sem `CREATE`/`ALTER`). A função e as colunas existiam no banco, mas **fora** do histórico | Migration completa escrita a partir do catálogo do banco (colunas `congelamento_*` + `CREATE OR REPLACE FUNCTION congelar_tempo_aberta` + grants), aplicada via MCP como `20260929221022_congelar_tempo_quiz_aberto`. É idempotente: não mudou nenhum dado. O arquivo no caminho errado foi removido |
| 3 | `congelar_tempo_aberta` tinha `EXECUTE` liberado para `PUBLIC` e `anon`, ao contrário de todas as outras RPCs | A nova migration aplica `revoke … from public, anon` + `grant … to authenticated`. Sem efeito funcional: a função já rejeitava usuários não logados |
| 4 | `partida_ao_vivo`: 1 arquivo local (`20260805120000`) × 2 migrations no banco | Substituído por `20260805210420_partida_ao_vivo_tabelas` + `20260805210509_partida_ao_vivo_funcoes`. Mesmo conteúdo, só muda a ordem das funções |
| 5 | `subcategoria_quiz_pergunta` e `ranking_e_relatorios` com timestamps diferentes | Renomeadas para `20260811145401` e `20260811145844`. O conteúdo já era idêntico |
| 6 | `dificuldade_por_pergunta`: 1 arquivo local (`20260816120000`) × 4 migrations no banco | Substituído por `20260816152809`, `…152852`, `…152907` e `…153020`. Conteúdo equivalente |
| 7 | `remover_partida_ao_vivo`: `20260915120000` local × `20260915233245` no banco; os commits locais não tinham sido enviados | Renomeada para a versão do banco. Conteúdo equivalente (só a formatação dos literais e os delimitadores `$fn$`/`$do$` mudam) |
| 8 | Baseline `20260101000000` não estava no histórico do banco | Registrado como aplicado (equivale a `supabase migration repair --status applied`). Ele reconstitui o schema que já existia antes das migrations, então não foi executado |
| 9 | Branch local divergente da remota (2 commits à frente, 1 atrás) | `git pull --rebase` sem conflitos. `npm run build` ok |
| 10 | Pasta `universus/`: gitlink de um clone aninhado do próprio repo, sem `.gitmodules`, com cópias antigas de 3 migrations | Removida do índice e adicionada ao `.gitignore`. A pasta continua no disco (tem 1 alteração não commitada em `docs/`) |

Referências aos nomes antigos em `CHANGELOG.md` e `docs/` foram atualizadas.

## Sequência final (idêntica nos três lados)

| Versão | Nome |
|---|---|
| 20260101000000 | baseline_schema_inicial |
| 20260618191547 | novo_usuario_default_professor |
| 20260715222308 | cleanup_legacy_and_core_extensions |
| 20260715222327 | question_bank_restructure |
| 20260715222357 | gameplay_gamificacao_competicoes |
| 20260729002659 | rls_helpers_seguranca |
| 20260729002716 | rls_policies_perguntas_quiz |
| 20260729002746 | rls_policies_turmas_respostas_gamificacao |
| 20260729002809 | rls_policies_competicoes_e_profiles |
| 20260729002822 | novo_usuario_aceita_nome_e_tipo |
| 20260729002956 | criar_quiz_completo |
| 20260729003211 | mover_helpers_para_schema_private |
| 20260729003239 | policies_usam_helpers_privados |
| 20260729003608 | excluir_quiz |
| 20260805210420 | partida_ao_vivo_tabelas |
| 20260805210509 | partida_ao_vivo_funcoes |
| 20260811145401 | subcategoria_quiz_pergunta |
| 20260811145844 | ranking_e_relatorios |
| 20260816152809 | dificuldade_helper_normalizar |
| 20260816152852 | criar_quiz_completo_dificuldade_por_pergunta |
| 20260816152907 | dificuldade_observada_professor |
| 20260816153020 | grant_normalizar_dificuldade_authenticated |
| 20260906120000 | quiz_aberto_assincrono |
| 20260906190000 | agrupar_salas_por_turma |
| 20260907120000 | turma_como_container |
| 20260907180000 | turma_com_convite |
| 20260907210000 | sala_exige_turma |
| 20260915233245 | remover_partida_ao_vivo |
| 20260928120000 | cartas_ajuda_remoto |
| 20260929221022 | congelar_tempo_quiz_aberto |

> Os nomes 3 a 5 no banco usam o prefixo `001_`/`002_`/`003_` e grafia em inglês. A CLI compara só a versão, então isso não afeta nada.

## Pendências fora do banco

- **Front-end das cartas de ajuda:** `usar_cartas` e `cartas_ja_usadas` existem no banco, mas nenhum código do repositório chama essas funções. A tela deve estar só na máquina de quem aplicou a migration.
- **Lint:** `JogarAbertoPage.jsx` (2×, `set-state-in-effect`) e `BarraTempo.jsx` (1×, função impura no render) têm 3 erros. Eles já vieram no commit `b67f964` e não foram introduzidos pela integração.
- **`main`:** as migrations a partir de `remover_partida_ao_vivo` só chegam à `main` quando `feat/quiz-assincrono` for mesclada.

## Regra daqui para frente

Toda mudança de schema entra **primeiro** como arquivo em `supabase/migrations/` e depois é aplicada (CLI ou MCP `apply_migration`), sempre com a versão que o banco registrar. Nada de SQL Editor para DDL: foi assim que surgiram as divergências 1, 2 e 3.
