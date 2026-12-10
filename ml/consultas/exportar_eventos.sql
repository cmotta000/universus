-- Exporta as respostas de producao no formato que
-- `ml/treinar_modelo_ordem.py --csv <arquivo> --fonte db` le
-- (eventos_arquivo): sessao, aluno, turma, questao, topico, rotulo,
-- acertou, pulou, conceito, dificuldade_ia (v4, 20261213120000), na
-- ordem cronologica.
--
-- E a MESMA consulta de eventos_db() no treino (mesma uniao, mesmos joins,
-- mesma ordem). Mudou uma, mude a outra: o replay depende da ordem.
--
-- Diferencas, de proposito:
--   - sessao, aluno e turma saem como md5: o treino so precisa que sejam
--     estaveis dentro do arquivo, nao de quem sao. questao fica como esta
--     (uuid da pergunta, sem dado pessoal), para conferir com o banco.
--   - acertou/pulou saem como 1/0.
--
-- So leitura. Rodar por ml/exportar_eventos_vps.sh.

copy (
  select md5(r.jogador_id::text || ':' || r.tentativa)                      as sessao,
         md5(sj.player_id::text)                                              as aluno,
         md5(coalesce(s.turma_id, s.id)::text)                                as turma,
         r.pergunta_id::text                                                  as questao,
         private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) as topico,
         private.normalizar_dificuldade(pg.dificuldade)                       as rotulo,
         case when r.correta then 1 else 0 end                                as acertou,
         case when r.pulou   then 1 else 0 end                                as pulou,
         private.chave_topico(pg.conceito)                                    as conceito,
         pg.dificuldade_ia                                                    as dificuldade_ia
    from (select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas
          union all
          select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas_tentativas) r
    join public.sala_jogadores sj on sj.id = r.jogador_id
    join public.salas s           on s.id  = sj.sala_id
    join public.quizzes q         on q.id  = s.quiz_id
    join public.perguntas pg      on pg.id = r.pergunta_id
   order by r.respondida_em, r.jogador_id, r.tentativa
) to stdout with (format csv, header true);
