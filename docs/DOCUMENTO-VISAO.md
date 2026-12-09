# UNIVERSUS - Documento de Visão

Projeto Integrador, CEUB · Professor: Sérgio Cozzetti · Equipe: Dania Sadallah, João César, Thiago França, Luís Miguel e Gabriel Teles · Versão de 08/12/2026

## 1. Propósito

O Universus é uma plataforma de quizzes educacionais gamificados, inspirada no Show do Milhão. Professores criam e aplicam atividades avaliativas, e os alunos respondem no próprio ritmo, ganhando pontos, XP e recompensas.

## 2. Problema

Professores têm dificuldade em criar, aplicar e acompanhar atividades avaliativas de forma dinâmica e eficiente. Os alunos, por sua vez, precisam de uma experiência de aprendizagem mais interativa, motivadora e envolvente. Sem recursos de gamificação, a participação e o acompanhamento do desempenho ficam baixos.

## 3. Solução proposta

Uma aplicação web em que o professor monta quizzes, publica para uma turma e acompanha os resultados, e o aluno joga quando quiser. O valor esperado é aumentar o engajamento e a participação, e dar ao professor dados para ver onde a turma está errando.

## 4. Público-alvo e partes interessadas

| Perfil | Uso |
| --- | --- |
| Professor | Cria quizzes e perguntas, organiza turmas, publica salas, acompanha resultados e compartilha material com colegas |
| Aluno | Entra em turmas, joga os quizzes, acumula XP, monta o personagem e disputa o ranking |
| Equipe acadêmica | Valida a entrega do Projeto Integrador |

## 5. Objetivo

Permitir que os alunos se sintam mais engajados nos estudos ao participar ativamente de atividades propostas pelos professores, aprendendo de forma mais dinâmica e divertida.

## 6. Visão geral do produto

**Quiz aberto e assíncrono.** O Universus tem um único modo de jogo. O professor publica o quiz para uma turma e define quando abre e quando fecha, ou deixa sem prazo. Cada aluno joga quando quiser, e o cronômetro é dele. Quem para no meio retoma de onde parou. A partida ao vivo foi removida em 15/09/2026 (ADR 0004).

**Pontuação.** Depende só da dificuldade: fácil vale 100, média 200 e difícil 300. Responder mais rápido não dá ponto extra.

**Turmas.** Toda sala nasce dentro de uma turma, que pode ser privada ou pública. O aluno entra por convite de 8 caracteres ou pela vitrine de turmas públicas. O código do quiz tem 6 caracteres.

**Compartilhamento.** O professor pode compartilhar um quiz ou uma sala com outro professor. O colega publica nas turmas dele, duplica para editar, ou só acompanha os resultados.

**Gamificação.** XP e nível, ranking, conquistas e personagem com itens cosméticos. A visão original do projeto prevê moedas para comprar customização de avatares.

## 7. Recursos de inteligência artificial

| Recurso | O que faz |
| --- | --- |
| Geração de questões | Uma Edge Function usa a API da Anthropic (Claude Haiku 5.5) para sugerir questões |
| Classificação de questões | Outra Edge Function classifica categoria e subcategoria de cada questão |
| Importação de PDF | O professor envia um PDF e o sistema lê as questões, o gabarito e as figuras |
| Chance de acerto | Mostra ao professor, antes e depois do jogo, a probabilidade de cada aluno acertar (ADR 0007). O aluno não vê esse dado |
| Ordem adaptativa | Escolhe a ordem das perguntas pela proficiência do aluno por subcategoria |
| Modelo v2 | Regressão logística treinada offline, em modo sombra, com retreino semanal. Só será promovido se superar o modelo estatístico atual (ADR 0005) |

## 8. Requisitos não funcionais (metas)

| Código | Meta |
| --- | --- |
| RNF001 | Carregar qualquer questão em até 2 segundos para 95% das requisições |
| RNF002 | Senhas armazenadas com hash seguro |
| RNF003 | Disponibilidade mínima de 99% no período letivo |
| RNF004 | Um novo usuário inicia uma partida em até 3 minutos, sem treinamento |
| RNF005 | Funcionar no Chrome, Edge e Firefox, nas duas últimas versões |
| RNF006 | Acessibilidade nível AA das diretrizes WCAG 2.2 |
| RNF007 | Suportar pelo menos 200 participantes simultâneos em competições |

São metas de projeto. O Relatório de Testes indica quais ainda não foram medidas.

## 9. Arquitetura e tecnologia

O front-end usa React 19 e Vite, com Bootstrap, Three.js e pdf.js. O back-end é o Supabase auto-hospedado (Postgres, Auth, REST, Realtime, Storage e Edge Functions), com as regras de acesso no próprio banco por meio de RLS e funções. Tudo roda em contêineres Docker numa VPS, com o Caddy como proxy e HTTPS no domínio universusapp.com.br (ADR 0009). O deploy é automatizado pelo GitHub Actions. O login aceita e-mail e senha e Google.

## 10. Fora do escopo

- Partida ao vivo conduzida pelo professor pergunta a pergunta (removida, ADR 0004).
- Aplicativo móvel nativo. O acesso é pelo navegador.

## 11. Riscos

| Risco | Mitigação |
| --- | --- |
| Chaves de API expostas (Gemini, Resend, Google) | Rotacionar as chaves e manter os segredos só no .env.docker da VPS |
| Perda de dados na VPS | Backup diário com cópia para fora da VPS |
| E-mails de cadastro e senha | Resend como SMTP, com DMARC e confirmação por clique |
| Modelo de ML pior que a estatística simples | Rodar em sombra e promover só com critério de Brier e log loss |
| Pouco dado real para treinar o modelo | Cold start tratado no banco e retreino semanal |

## 12. Referências

README, docs/requisitos.md, ADRs 0001 a 0009 em docs/decisoes, MER, EAP e Backlog entregues junto.
