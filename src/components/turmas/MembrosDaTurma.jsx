// src/components/turmas/MembrosDaTurma.jsx
//
// Quem entrou na turma, do lado do professor. E diferente da lista de
// alunos do painel de resultados: la aparece quem JOGOU, aqui quem
// ENTROU. A diferenca entre os dois numeros (30 entraram, 12 jogaram) e
// justamente o que o professor precisa ver para cobrar a turma.

import { useEffect, useState } from "react";
import { membrosDaTurma, removerMembro } from "../../lib/turmas";
import { formatarData } from "../../lib/relatorios";
import { PAINEL, CORES, corAproveitamento } from "../ui/formato";
import AvatarInicial from "../ui/AvatarInicial";
import BarraAproveitamento from "../ui/BarraAproveitamento";

function MembrosDaTurma({ turmaId }) {
  const [membros, setMembros] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        const lista = await membrosDaTurma(turmaId);

        if (!ativo) return;

        setErro("");
        setMembros(lista ?? []);
      } catch (err) {
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [turmaId, recarga]);

  async function remover(membro) {
    // O aviso separa as duas coisas que "remover" poderia querer dizer.
    // Sem isso o professor evita o botão com medo de apagar as notas.
    if (
      !window.confirm(
        `Remover ${membro.nome} da turma?\n\nEle perde o acesso à lista de quizzes. O que ele já jogou continua nos relatórios da turma — as partidas aconteceram.`
      )
    ) {
      return;
    }

    try {
      setErro("");

      await removerMembro(turmaId, membro.aluno_id);

      setRecarga((n) => n + 1);
    } catch (err) {
      setErro(err.message);
    }
  }

  if (carregando) {
    return <p className="text-light">Carregando os membros...</p>;
  }

  return (
    <>
      {erro && <div className="alert alert-danger">{erro}</div>}

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body p-0 table-responsive">
          <table className="table table-dark table-borderless align-middle tabela-relatorio">
            <thead>
              <tr>
                <th>Aluno</th>
                <th className="text-end">Entrou</th>
                <th className="text-end">Quizzes</th>
                <th className="text-end">Pontos</th>
                <th style={{ minWidth: "150px" }}>Aproveitamento</th>
                <th></th>
              </tr>
            </thead>

            <tbody>
              {membros.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-light py-4">
                    Ninguém entrou nesta turma ainda. Passe o convite para a
                    turma.
                  </td>
                </tr>
              ) : (
                membros.map((membro) => (
                  <tr key={membro.aluno_id}>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <AvatarInicial nome={membro.nome} tamanho={32} />

                        <span className="text-white">{membro.nome}</span>
                      </div>
                    </td>

                    <td className="text-end text-light small">
                      {formatarData(membro.entrou_em)}
                    </td>

                    <td className="text-end text-light">{membro.partidas}</td>

                    <td className="text-end fw-bold text-white">
                      {membro.pontos}
                    </td>

                    <td>
                      {membro.respondidas === 0 ? (
                        <span className="small" style={{ color: CORES.apagado }}>
                          ainda não jogou
                        </span>
                      ) : (
                        <div className="d-flex align-items-center gap-2">
                          <div className="flex-grow-1">
                            <BarraAproveitamento
                              valor={membro.aproveitamento}
                              altura={8}
                              legenda={`Aproveitamento de ${membro.nome}`}
                            />
                          </div>

                          <span
                            className="small fw-bold"
                            style={{
                              color: corAproveitamento(membro.aproveitamento),
                              minWidth: "38px",
                              textAlign: "right",
                            }}
                          >
                            {membro.aproveitamento}%
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="text-end">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light py-0 px-2"
                        title="Remover da turma"
                        onClick={() => remover(membro)}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default MembrosDaTurma;
