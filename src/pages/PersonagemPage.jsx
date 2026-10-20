import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import Avatar from "../components/Avatar";
import "../styles/personagem.css";

const PADRAO = {
  modelo: "masculino",
  cabelo: 1,
  olhos: 1,
  nariz: 1,
  boca: 1,
};

const OPCOES = [
  { campo: "cabelo", titulo: "Cabelo", emoji: "💇" },
  { campo: "olhos", titulo: "Olhos", emoji: "👀" },
  { campo: "nariz", titulo: "Nariz", emoji: "👃" },
  { campo: "boca", titulo: "Boca", emoji: "👄" },
];

function PersonagemPage() {
  const { perfil, setPerfil } = usePerfil();

  const [personagem, setPersonagem] = useState({ ...PADRAO });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [abaAtiva, setAbaAtiva] = useState("cabelo");

  // Carrega a aparência salva no perfil do aluno.
  useEffect(() => {
    if (!perfil) return;

    const salvo = perfil.avatar_config ?? {};

    setPersonagem({
      ...PADRAO,
      modelo:
        salvo.modelo ??
        (salvo.gender === "female" ? "feminino" : "masculino"),
      cabelo: Number(salvo.cabelo) || 1,
      olhos: Number(salvo.olhos) || 1,
      nariz: Number(salvo.nariz) || 1,
      boca: Number(salvo.boca) || 1,
    });
  }, [perfil]);

  // Atualiza uma característica do personagem.
  function atualizar(campo, valor) {
    setErro("");
    setSucesso("");

    setPersonagem((atual) => ({
      ...atual,
      [campo]: valor,
    }));
  }

  // Salva o personagem no perfil do usuário.
  async function salvarPersonagem() {
    if (!perfil) {
      setErro("Não foi possível identificar seu perfil.");
      return;
    }

    try {
      setErro("");
      setSucesso("");
      setSalvando(true);

      const { error } = await supabase
        .from("profiles")
        .update({
          avatar_config: personagem,
        })
        .eq("id", perfil.id);

      if (error) {
        throw error;
      }

      setPerfil((atual) =>
        atual
          ? {
              ...atual,
              avatar_config: personagem,
            }
          : atual
      );

      setSucesso("Personagem salvo com sucesso!");
    } catch (err) {
      console.error("Erro ao salvar personagem:", err);

      setErro(
        err.message || "Não foi possível salvar o personagem."
      );
    } finally {
      setSalvando(false);
    }
  }

  // Restaura a aparência padrão na tela.
  function restaurarPadrao() {
    setPersonagem({ ...PADRAO });
    setErro("");
    setSucesso("");
  }

  const opcaoSelecionada = OPCOES.find(
    (opcao) => opcao.campo === abaAtiva
  );

  return (
    <main className="personagem-page">
      <header className="personagem-header">
        <div>
          <span className="personagem-eyebrow">
            UNIVERSUS · PERSONALIZAÇÃO
          </span>

          <h1>Meu Personagem</h1>

          <p>
            Crie seu avatar e escolha como você vai aparecer
            no universo Universus.
          </p>
        </div>
      </header>

      {erro && (
        <div
          className="personagem-alerta personagem-alerta-erro"
          role="alert"
        >
          {erro}
        </div>
      )}

      {sucesso && (
        <div
          className="personagem-alerta personagem-alerta-sucesso"
          role="status"
        >
          {sucesso}
        </div>
      )}

      <div className="personagem-layout">
        {/* Pré-visualização do personagem */}
        <section className="personagem-preview">
          <div className="personagem-preview-topo">
            <span>PRÉ-VISUALIZAÇÃO</span>

            <span className="personagem-status">
              <span />
              Personalizando
            </span>
          </div>

          <div className="personagem-palco">
            <div className="personagem-orbita personagem-orbita-externa" />
            <div className="personagem-orbita personagem-orbita-interna" />

            <div className="personagem-avatar-grande">
              <Avatar
                configuracao={personagem}
                tamanho={230}
              />
            </div>

            <div className="personagem-estrela estrela-um">
              ✦
            </div>

            <div className="personagem-estrela estrela-dois">
              ✧
            </div>

            <div className="personagem-estrela estrela-tres">
              ✦
            </div>
          </div>

          <div className="personagem-preview-info">
            <span className="personagem-mini-label">
              SEU AVATAR
            </span>

            <h2>
              {personagem.modelo === "feminino"
                ? "Exploradora"
                : "Explorador"}{" "}
              Espacial
            </h2>

            <p>
              {personagem.modelo === "feminino"
                ? "Uma nova aventureira está pronta para explorar."
                : "Um novo aventureiro está pronto para explorar."}
            </p>
          </div>

          <div className="personagem-resumo">
            <div>
              <span>Modelo</span>

              <strong>
                {personagem.modelo === "feminino"
                  ? "Feminino"
                  : "Masculino"}
              </strong>
            </div>

            <div>
              <span>Estilo</span>
              <strong>Personalizado</strong>
            </div>
          </div>
        </section>

        {/* Editor do personagem */}
        <section className="personagem-editor">
          <div className="personagem-editor-titulo">
            <div>
              <span className="personagem-eyebrow">
                SEU ESTILO
              </span>

              <h2>Monte seu avatar</h2>
            </div>

            <span className="personagem-contador">
              4 características
            </span>
          </div>

          {/* Seleção do modelo */}
          <div className="personagem-modelos">
            <button
              type="button"
              className={`personagem-modelo ${
                personagem.modelo === "masculino"
                  ? "selecionado"
                  : ""
              }`}
              onClick={() =>
                atualizar("modelo", "masculino")
              }
              aria-pressed={
                personagem.modelo === "masculino"
              }
            >
              <Avatar
                configuracao={{
                  ...personagem,
                  modelo: "masculino",
                }}
                tamanho={68}
              />

              <span>
                <strong>Masculino</strong>
                <small>Explorador</small>
              </span>

              <span className="personagem-radio" />
            </button>

            <button
              type="button"
              className={`personagem-modelo ${
                personagem.modelo === "feminino"
                  ? "selecionado"
                  : ""
              }`}
              onClick={() =>
                atualizar("modelo", "feminino")
              }
              aria-pressed={
                personagem.modelo === "feminino"
              }
            >
              <Avatar
                configuracao={{
                  ...personagem,
                  modelo: "feminino",
                }}
                tamanho={68}
              />

              <span>
                <strong>Feminino</strong>
                <small>Exploradora</small>
              </span>

              <span className="personagem-radio" />
            </button>
          </div>

          {/* Categorias de personalização */}
          <div className="personagem-opcoes">
            <h3>Características</h3>

            <p>
              Selecione uma categoria e escolha seu estilo favorito.
            </p>

            <div className="personagem-abas">
              {OPCOES.map((opcao) => (
                <button
                  type="button"
                  key={opcao.campo}
                  className={
                    abaAtiva === opcao.campo
                      ? "aba-personagem ativa"
                      : "aba-personagem"
                  }
                  onClick={() =>
                    setAbaAtiva(opcao.campo)
                  }
                  aria-pressed={
                    abaAtiva === opcao.campo
                  }
                >
                  <span>{opcao.emoji}</span>
                  {opcao.titulo}
                </button>
              ))}
            </div>

            {/* Cinco opções para cada característica */}
            {opcaoSelecionada && (
              <div className="personagem-escolhas">
                <div className="personagem-escolhas-titulo">
                  <h4>{opcaoSelecionada.titulo}</h4>

                  <span>
                    Opção {personagem[abaAtiva]} de 5
                  </span>
                </div>

                <div className="personagem-grade">
                  {[1, 2, 3, 4, 5].map((numero) => (
                    <button
                      type="button"
                      key={numero}
                      className={
                        personagem[abaAtiva] === numero
                          ? "personagem-escolha ativa"
                          : "personagem-escolha"
                      }
                      onClick={() =>
                        atualizar(abaAtiva, numero)
                      }
                      aria-label={`${opcaoSelecionada.titulo}, opção ${numero}`}
                      aria-pressed={
                        personagem[abaAtiva] === numero
                      }
                    >
                      <Avatar
                        configuracao={{
                          ...personagem,
                          [abaAtiva]: numero,
                        }}
                        tamanho={62}
                      />

                      <span>{numero}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Ações */}
          <div className="personagem-acoes">
            <button
              type="button"
              className="personagem-resetar"
              onClick={restaurarPadrao}
              disabled={salvando}
            >
              Restaurar padrão
            </button>

            <button
              type="button"
              className="personagem-salvar"
              onClick={salvarPersonagem}
              disabled={salvando || !perfil}
            >
              {salvando
                ? "Salvando..."
                : "✓ Salvar personagem"}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

export default PersonagemPage;