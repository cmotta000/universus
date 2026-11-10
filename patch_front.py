import re,sys
root=sys.argv[1]
p=root+"/src/lib/salaAberta.js"
s=open(p,encoding="utf-8",newline="").read()
nl="\r\n" if "\r\n" in s else "\n"
add='''
// ADR 005: liga/desliga a ordem adaptativa da sala (do mais fácil ao mais
// difícil para CADA aluno, ajustada pelo desempenho dele no tópico). Vale
// a partir da próxima tentativa; quem está no meio de uma tentativa
// continua na ordem que já tinha. Só o professor que publicou pode chamar.
export function definirOrdemAdaptativa(salaId, ativa) {
  return chamar("definir_ordem_adaptativa", {
    p_sala_id: salaId,
    p_ativa: Boolean(ativa),
  });
}

// Proficiência do próprio aluno por tópico, já suavizada. `desvio` < 0
// significa que ele vai pior no tópico do que na média dele. Nunca expõe
// respostas corretas.
export async function minhaProficiencia() {
  return (await chamar("minha_proficiencia")) ?? [];
}
'''.replace("\n",nl)
marker="// --- Aluno ----"
assert marker in s and "definirOrdemAdaptativa" not in s
s=s.replace(marker,add.lstrip("\r\n")+nl+marker,1)
open(p,"w",encoding="utf-8",newline="").write(s)

p=root+"/src/pages/DetalheSalaProfessorPage.jsx"
s=open(p,encoding="utf-8",newline="").read()
nl="\r\n" if "\r\n" in s else "\n"
def rep(a,b):
    global s
    a=a.replace("\n",nl); b=b.replace("\n",nl)
    assert s.count(a)==1,a[:40]
    s=s.replace(a,b)
rep("  definirCriterioNota,\n","  definirCriterioNota,\n  definirOrdemAdaptativa,\n")
rep('''  async function trocarCriterio(criterio) {''','''  async function trocarOrdemAdaptativa(ativa) {
    try {
      setSalvandoCriterio(true);
      setErro("");

      await definirOrdemAdaptativa(salaId, ativa);

      setVersao((atual) => atual + 1);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvandoCriterio(false);
    }
  }

  async function trocarCriterio(criterio) {''')
rep('''        {tentativas && (
          <label className="d-flex align-items-center gap-2 text-light small mb-0">
            Nota de cada aluno:''','''        {tentativas && (
          <div className="d-flex flex-wrap align-items-center gap-3">
          <label
            className="d-flex align-items-center gap-2 text-light small mb-0"
            title="Cada aluno recebe as perguntas do mais fácil ao mais difícil, considerando o desempenho dele em cada tópico. Vale a partir da próxima tentativa."
          >
            <input
              type="checkbox"
              className="form-check-input mt-0"
              checked={Boolean(tentativas.ordem_adaptativa)}
              disabled={salvandoCriterio}
              onChange={(evento) => trocarOrdemAdaptativa(evento.target.checked)}
            />
            Ordem adaptativa
          </label>
          <label className="d-flex align-items-center gap-2 text-light small mb-0">
            Nota de cada aluno:''')
rep('''            </select>
          </label>
        )}
      </div>

      <div className="card border-0 mb-4" style={PAINEL}>''','''            </select>
          </label>
          </div>
        )}
      </div>

      <div className="card border-0 mb-4" style={PAINEL}>''')
open(p,"w",encoding="utf-8",newline="").write(s)
print("ok")
