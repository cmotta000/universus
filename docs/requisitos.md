# Requisitos

Este documento funciona como template genérico para registrar os requisitos de qualquer turma, independentemente da stack escolhida.

## Visão do produto

Descrição do projeto: O Universus é uma plataforma gamificada que é inspirada no “Show do Milhão”. O sistema permite que professores elaborem questões de acordo com o nível de dificuldade, enquanto os alunos respondem a essas questões e são recompensados através de moedas, que podem ser utilizadas para comprar customização dos avatares.

Descreva em um parágrafo o que será entregue, qual resultado de negócio ou acadêmico se espera e qual recorte do projeto está coberto neste repositório.

## Público-alvo

Alunos e professores.

Liste quem usa, valida ou se beneficia da solução, incluindo usuários finais, professor, cliente externo ou equipe acadêmica, quando aplicável.

## Problema

Explique qual dor, lacuna de processo ou oportunidade justifica o projeto e como ela se manifesta hoje.

## Objetivos

- Defina objetivos claros e verificáveis.
- Diferencie o objetivo principal das metas de curto prazo por sprint ou `milestone`.

O objetivo fundamental do projeto é permitir que os alunos começem a se sentir mais engajados em relação ao estudos participando ativamente de atividades propostas pelos professores em sala de aula. Além disso, o sistema permite que o aluno aprenda de forma mais dinâmica e divertida.

## Requisitos funcionais

Registre as capacidades esperadas da solução em itens claros, cada um com identificador, descrição e referência para a `issue` correspondente, quando criada.

- Compartilhar quiz com outro professor: o professor dono libera um quiz para outro professor usar nas próprias turmas, com permissão de uso ou de edição e opção de revogar. Issue [#51](https://github.com/CAMPUSCEUB/universus/issues/51).
- Alterar método de atribuição de pontos: a pontuação passa a considerar a dificuldade da pergunta como fator principal, com velocidade e combo como complemento, e o professor escolhe o método por quiz. Issue [#52](https://github.com/CAMPUSCEUB/universus/issues/52).
- Ampliação e embaralhamento de questões: o quiz pode ter um banco de perguntas maior que o da partida, e cada aluno recebe um subconjunto sorteado, com perguntas e alternativas em ordem própria e estável ao retomar. Issue [#53](https://github.com/CAMPUSCEUB/universus/issues/53).

## Requisitos não funcionais

- RNF001 - Desempenho: O sistema deve carregar qualquer questão em até 2 segundos para 95% das requisições.
- RNF002 - Segurança: As senhas devem ser armazenadas utilizando algoritmo de hash seguro.
- RNF003 - Disponibilidade: O sistema deve possuir disponibilidade mínima de 99% durante o período letivo.
- RNF004 - Usabilidade: Um novo usuário deve conseguir iniciar uma partida em até 3 minutos sem treinamento prévio.
- RNF005 - Compatibilidade:O sistema deve funcionar nos navegadores Chrome, Edge e Firefox nas duas últimas versões.
- RNF006 - Acessibilidade: O sistema deve atender ao nível AA das diretrizes WCAG 2.2.
- RNF007 - Escalabilidade:O sistema deve suportar pelo menos 200 participantes simultâneos em competições.

Documente as expectativas de usabilidade, desempenho, segurança, acessibilidade, confiabilidade, conformidade e demais restrições relevantes ao contexto da turma.

## Critérios de aceitação

Cada requisito deve possuir critérios observáveis, testáveis e suficientes para orientar a `review`, a validação e o Definition of Done.

## Dependências

Liste as dependências de negócio, agenda, dados, aprovações, integrações, infraestrutura, pessoas ou serviços externos que possam impactar a entrega.

## Riscos e rastreabilidade para issues

Associe cada requisito relevante a uma ou mais `issues`, mantendo a relação entre objetivo, critério de aceitação, risco conhecido e evidência de entrega no backlog, no `pull request` e no relatório da sprint.
