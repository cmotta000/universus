// src/components/ui/CampoImagem.jsx
//
// Botão de anexar imagem (enunciado ou alternativa) com miniatura e
// remoção. O upload acontece na hora da escolha; o formulário guarda só a
// URL devolvida (src/lib/imagens.js).

import { useRef, useState } from "react";
import { enviarImagem, TIPOS_ACEITOS } from "../../lib/imagens";

function CampoImagem({ url, onChange, rotulo = "Imagem", disabled = false, compacto = false }) {
  const entrada = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  async function aoEscolher(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;

    setErro("");
    setEnviando(true);
    try {
      onChange(await enviarImagem(arquivo));
    } catch (err) {
      setErro(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className={compacto ? "d-flex align-items-center gap-2" : "mb-3"}>
      <input
        ref={entrada}
        type="file"
        accept={TIPOS_ACEITOS.join(",")}
        className="d-none"
        aria-label={rotulo}
        onChange={aoEscolher}
      />

      {url ? (
        <div className="d-flex align-items-center gap-2">
          <img
            src={url}
            alt={rotulo}
            style={{
              maxHeight: compacto ? 40 : 120,
              maxWidth: compacto ? 80 : 240,
              borderRadius: 6,
              objectFit: "contain",
              background: "rgba(255,255,255,.08)",
            }}
          />
          {!disabled && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={() => entrada.current?.click()}
                disabled={enviando}
              >
                {enviando ? "Enviando..." : "Trocar"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                onClick={() => onChange("")}
                disabled={enviando}
                aria-label={`Remover ${rotulo.toLowerCase()}`}
              >
                ✕
              </button>
            </>
          )}
        </div>
      ) : (
        !disabled && (
          <button
            type="button"
            className="btn btn-sm btn-outline-light"
            onClick={() => entrada.current?.click()}
            disabled={enviando}
            title={`${rotulo}: PNG, JPG, GIF ou WEBP`}
          >
            {enviando ? "Enviando..." : compacto ? "📷" : `📷 ${rotulo}`}
          </button>
        )
      )}

      {erro && (
        <div className="text-warning small mt-1" role="alert">
          {erro}
        </div>
      )}
    </div>
  );
}

export default CampoImagem;
