import { useEffect, useState } from "react";
import AvatarRenderer from "./AvatarRenderer.jsx";
import { DEFAULT_AVATAR, equipItem } from "../avatar/avatar.js";
import { ITEMS } from "../avatar/catalog.js";

// Ferramenta de conferência de alinhamento (uso interno, não faz parte da
// tela do aluno). Abra:  http://localhost:5173/?alinhar
//
// Mostra o modelo-base (public/avatar/reference/base.png) por baixo e a arte
// nova por cima, com opacidade ajustável, para ver se a peça encaixa.
const REFERENCE = `${import.meta.env.BASE_URL}avatar/reference/base.png`;

export default function AlignmentCheck() {
  const [itemId, setItemId] = useState("helmet-teal");
  const [gender, setGender] = useState("male");
  const [refOpacity, setRefOpacity] = useState(0.5);
  const [showRef, setShowRef] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [onlyItem, setOnlyItem] = useState(false);
  const [upload, setUpload] = useState(null); // { url, width, height, name }

  // Libera a URL temporária do arquivo enviado quando ele é trocado/removido.
  useEffect(() => () => upload && URL.revokeObjectURL(upload.url), [upload]);

  const onFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      setUpload({ url, width: img.naturalWidth, height: img.naturalHeight, name: file.name });
    img.src = url;
  };

  const item = ITEMS[itemId];
  let avatar = equipItem({ ...DEFAULT_AVATAR, gender }, item.slot, item.id);
  if (onlyItem) {
    avatar = { gender, outfit: null, helmet: null, hair: null, accessory: null, [item.slot]: item.id };
  }

  const wrongSize = upload && (upload.width !== 900 || upload.height !== 900);

  return (
    <main className="align-page">
      <h1>Conferência de alinhamento</h1>
      <p className="align-hint">
        Escolha um item do catálogo ou envie um PNG novo para testar antes de
        colocá-lo em <code>public/avatar/</code>.
      </p>

      <div className="align-layout">
        <div className="align-stage">
          {showRef && (
            <img className="align-ref" src={REFERENCE} alt="" style={{ opacity: refOpacity }} />
          )}
          <div className="align-avatar">
            {onlyItem && !upload ? (
              <AvatarRenderer avatar={avatar} />
            ) : upload ? (
              <img className="align-upload" src={upload.url} alt="Arte enviada" />
            ) : (
              <AvatarRenderer avatar={avatar} />
            )}
          </div>
          {showGuides && (
            <div className="align-guides" aria-hidden="true">
              <i style={{ left: "50%", top: 0, bottom: 0, width: 1 }} />
              <i style={{ top: "5%", left: 0, right: 0, height: 1 }} />
              <i style={{ top: "95.5%", left: 0, right: 0, height: 1 }} />
            </div>
          )}
        </div>

        <aside className="align-controls">
          <label>
            Item do catálogo
            <select value={itemId} onChange={(e) => { setItemId(e.target.value); setUpload(null); }}>
              {Object.values(ITEMS).map((i) => (
                <option key={i.id} value={i.id}>{`${i.slot} · ${i.name}`}</option>
              ))}
            </select>
          </label>

          <label>
            Gênero
            <select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="male">Masculino</option>
              <option value="female">Feminino</option>
            </select>
          </label>

          <label>
            Testar um PNG/SVG novo
            <input type="file" accept="image/png,image/svg+xml,image/webp" onChange={onFile} />
          </label>

          {upload && (
            <p className={wrongSize ? "align-warn" : "align-ok"}>
              {upload.name}: {upload.width}×{upload.height}px
              {wrongSize
                ? " — o canvas padrão é 900×900. Redimensione antes de usar."
                : " — tamanho correto."}
              {" "}
              <button type="button" onClick={() => setUpload(null)}>remover</button>
            </p>
          )}

          <label>
            Opacidade do modelo-base: {Math.round(refOpacity * 100)}%
            <input type="range" min="0" max="1" step="0.05" value={refOpacity}
              onChange={(e) => setRefOpacity(Number(e.target.value))} />
          </label>

          <label className="align-check">
            <input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} />
            Mostrar modelo-base
          </label>
          <label className="align-check">
            <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} />
            Mostrar guias (centro, topo 5%, solas 4%)
          </label>
          <label className="align-check">
            <input type="checkbox" checked={onlyItem} onChange={(e) => setOnlyItem(e.target.checked)} />
            Mostrar só o item (sem o resto do personagem)
          </label>

          <p className="align-hint">
            Dica: com “só o item” ligado e o modelo-base a ~50%, a peça deve
            cobrir exatamente a mesma parte do personagem de referência.
          </p>
        </aside>
      </div>
    </main>
  );
}
