import { getLayers } from "../avatar/avatar.js";

// Desenha o avatar empilhando uma imagem por camada, todas do mesmo tamanho
// e na mesma posição (por isso as artes precisam ter o mesmo canvas).
//
// `focus` (opcional) amplia uma região do canvas, deixando o ponto {x, y}
// (em %) no centro — usado nas miniaturas.
export default function AvatarRenderer({ avatar, focus, label = "Seu explorador" }) {
  const style = focus
    ? {
        transformOrigin: "0 0",
        transform: `translate(${50 - focus.x * focus.scale}%, ${50 - focus.y * focus.scale}%) scale(${focus.scale})`,
      }
    : undefined;

  return (
    <div className="avatar-render" role="img" aria-label={label}>
      <div className="avatar-render-inner" style={style}>
        {getLayers(avatar).map((layer) => (
          <img
            key={layer.slot}
            className="avatar-layer"
            src={layer.src}
            alt=""
            draggable={false}
            style={{ zIndex: layer.z }}
          />
        ))}
      </div>
    </div>
  );
}
