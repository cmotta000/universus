# Decisões

Esta pasta concentra os ADRs do repositório. Use esses registros para documentar as decisões relevantes do projeto, com contexto, escolha feita e impacto esperado.

Crie um novo ADR sempre que uma decisão alterar escopo, processo, arquitetura, integração, critério avaliativo ou qualquer outro ponto que precise de histórico consultável.

| ADR | Decisão | Status |
| --- | --- | --- |
| [0001](0001-dificuldade-sem-machine-learning.md) | Dificuldade observada sem machine learning | Aprovado |
| [0002](0002-quiz-aberto-assincrono.md) | Quiz aberto: modo assíncrono sobre as tabelas da partida ao vivo | Aprovado, parcialmente substituído pelo 0004 |
| [0003](0003-turma-como-container.md) | Turma como o lugar onde o aluno entra | Aprovado |
| [0004](0004-remover-modo-ao-vivo.md) | Remover o modo ao vivo: um modo de jogo só | Aprovado |
| [0005](0005-embaralhamento-dificuldade-questoes.md) | Ordem adaptativa das perguntas por dificuldade (por aluno); v2 com ML em sombra | Aprovado (v1); v2 em sombra. Substitui parcialmente o 0001 |
| [0006](0006-compartilhamento-quiz-professores.md) | Compartilhamento de quiz (usar/duplicar) e de sala (leitura) entre professores | Aprovado |
| [0007](0007-chance-de-acerto-professor.md) | Chance de acerto exibida ao professor: registro primeiro, exibição v1 por padrão, v2 atrás de flag | Proposto |
| [0008](0008-deploy-vps.md) | Deploy na VPS: só o front (imagem de produção sem root) + Caddy com HTTPS; ML e Supabase fora da VPS | Substituído pelo 0009 |
| [0009](0009-producao-self-hosted-vps.md) | Produção self-hosted na VPS: a stack Docker inteira (Supabase + front + Caddy), dados migrados da nuvem, backup diário fora da VPS | Proposto |
