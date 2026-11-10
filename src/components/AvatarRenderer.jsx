import { getLayers } from "../avatar/avatar.js";
import "../styles/avatar.css";

export default function AvatarRenderer({
  avatar,
  focus,
  label = "Seu explorador",
  className = "",
}) {
  const style = focus
    ? {
        transformOrigin: "0 0",
        transform: `translate(${50 - focus.x * focus.scale}%, ${50 - focus.y * focus.scale}%) scale(${focus.scale})`,
      }
    : undefined;

  return (
    <div
      className={`avatar-render ${className}`.trim()}
      role="img"
      aria-label={label}
    >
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
