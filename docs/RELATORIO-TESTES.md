# UNIVERSUS - Relatório de Testes

Data da execução: 08/12/2026 · Repositório: CAMPUSCEUB/universus · Commit testado: 4e9792a (main)

## 1. Objetivo e escopo

Registrar o resultado dos testes automatizados do Universus e do pipeline de integração contínua (GitHub Actions). O relatório usa duas fontes: a execução local da suíte do front-end feita nesta data e o histórico de execuções no GitHub Actions. Não houve testes manuais nem ensaio com usuários nesta rodada.

## 2. Resumo

| Item | Resultado |
| --- | --- |
| Testes do front-end (Vitest) | 79 de 79 aprovados, em 6 arquivos |
| Lint (ESLint) | Sem erros nem avisos |
| Build de produção (Vite) | Concluído com sucesso |
| Última execução do pipeline na main (08/12/2026) | Os 4 jobs passaram: front (lint, testes e build), stack Supabase e web, imagem de produção e entrega na VPS |
| Pull requests | 50 no total, 49 mesclados e 1 fechado sem mesclar |

## 3. Testes automatizados do front-end

Comando: `npm test` (vitest run). Todos os 25 grupos de teste passaram.

| Arquivo | Área | Testes | Resultado |
| --- | --- | --- | --- |
| src/lib/questoesPdf.test.js | Leitura de questões e gabarito em PDF | 38 | Aprovado |
| src/components/resultados/ChanceAcerto.test.jsx | Chance de acerto (painel do professor) | 21 | Aprovado |
| src/lib/figurasPdf.test.js | Figuras ligadas às questões do PDF | 9 | Aprovado |
| src/lib/audioEngine.test.js | Som e música ambiente | 5 | Aprovado |
| src/components/RotaProtegida.test.jsx | Sessão e login com Google | 3 | Aprovado |
| src/pages/ConfiguracoesPage.test.jsx | Tela de configurações | 3 | Aprovado |
| **Total** |  | **79** | **100% aprovados** |

Pontos que os testes cobrem:

- A leitura de PDF aceita vários formatos de gabarito (bloco no fim, resposta junto da questão, alternativa marcada) e avisa quando não há resposta em lugar nenhum.
- A diferença entre chance prevista e real é suavizada: 1 acerto em 3 com 66% previsto não vira -33.
- A tela do aluno não usa a chance de acerto, o que protege a regra de que esse dado é do professor (ADR 0007).
- O seletor de fonte da chance de acerto alterna entre o modelo v1 e o v2.
- O login com Google abre a página certa na volta, e a sessão renovada não desmonta a tela.

## 4. Testes de banco de dados e de ML

O repositório tem scripts SQL e Python para o banco e o modelo. Eles precisam de um Postgres com as migrações aplicadas e não foram executados nesta rodada.

| Local | Conteúdo |
| --- | --- |
| supabase/tests | compartilhamento_teste.sql e imagens_vf_teste.sql |
| ml/tests | chance_acerto, chance_nivel, chance_previa, cold_start, modelo_ativo, modelo_ordena, relatorio_promocao e snapshot_chance (SQL), mais paridade.py |

O script paridade.py compara as probabilidades calculadas em Python e em SQL com os mesmos eventos. Ele serve de teste de regressão entre o treino do modelo e o banco.

## 5. Integração contínua (GitHub Actions)

As últimas 100 execuções registradas:

| Workflow | Execuções | Sucesso | Falha |
| --- | --- | --- | --- |
| Compose do orquestrador | 59 | 54 | 3 |
| Docker backend | 40 | 39 | 1 |
| Retreino do modelo de ML | 1 | 1 | 0 |

No workflow Compose do orquestrador, 2 execuções terminaram com outro resultado, como cancelada ou ignorada. O workflow roda lint, testes e build do front, sobe a stack Supabase com web em contêineres, publica a imagem de produção e entrega na VPS.

## 6. Lacunas conhecidas

- Não há testes de ponta a ponta (E2E) nem de componente para a maioria das telas de professor e de aluno.
- A cobertura de código não é medida.
- Os requisitos não funcionais RNF001 (2 segundos por questão), RNF006 (acessibilidade WCAG 2.2 AA) e RNF007 (200 participantes simultâneos) não têm teste de carga nem de acessibilidade.
- O teste de fumaça da VPS (scripts/smoke-vps.sh) teve 2 falhas na última execução que pude confirmar, antes da publicação das imagens do build 33. O resultado atual não foi verificado.
- Os testes SQL e de paridade do ML não rodam no pipeline nesta rodada.

## 7. Próximos passos sugeridos

1. Rodar `scripts/deploy-vps.sh` e registrar o resultado do smoke da VPS.
2. Incluir os testes SQL de supabase/tests e ml/tests no pipeline.
3. Adicionar testes de componente para criação de quiz, entrada na turma e jogo do aluno.
4. Medir cobertura com o vitest e definir uma meta mínima.
5. Fazer um teste de carga simples com perfil de 200 alunos para validar o RNF007.
