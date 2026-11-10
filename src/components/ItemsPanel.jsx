import AvatarRenderer from "./AvatarRenderer.jsx";
import {
  ITEMS,
  OPTIONAL_SLOTS,
  PRESETS,
  THUMB_FOCUS,
  itemsFor,
} from "../avatar/catalog.js";
import { applyPreset } from "../avatar/avatar.js";

function ItemCard({ selected, onClick, name, price, thumb }) {
  return (
    <button
      type="button"
      className={`avatar-editor__item${selected ? " is-selected" : ""}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      <span className="avatar-editor__item-thumb">{thumb}</span>
      <small>{name}</small>
      {price !== undefined && (
        <em
          className={`avatar-editor__price${price > 0 ? " is-paid" : ""}`}
        >
          {price > 0 ? `${price} moedas` : "Grátis"}
        </em>
      )}
      {selected && (
        <b className="avatar-editor__item-check" aria-hidden="true">
          ✓
        </b>
      )}
    </button>
  );
}

export default function ItemsPanel({ category, avatar, onEquip, onPreset }) {
  if (category.kind === "presets") {
    return (
      <div className="avatar-editor__items-grid">
        {PRESETS.map((preset) => {
          const preview = applyPreset(avatar, preset);
          const selected = Object.keys(preset.equipped).every(
            (slot) => avatar[slot] === preview[slot],
          );
          const price = Object.values(preset.equipped).reduce(
            (total, id) => total + (id ? ITEMS[id].price : 0),
            0,
          );

          return (
            <ItemCard
              key={preset.id}
              name={preset.name}
              price={price}
              selected={selected}
              onClick={() => onPreset(preset)}
              thumb={
                <AvatarRenderer
                  avatar={preview}
                  focus={THUMB_FOCUS.preset}
                  label={preset.name}
                />
              }
            />
          );
        })}
      </div>
    );
  }

  const { slot } = category;
  const optional = OPTIONAL_SLOTS.includes(slot);

  return (
    <div className="avatar-editor__items-grid">
      {optional && (
        <ItemCard
          name="Nenhum"
          selected={avatar[slot] === null}
          onClick={() => onEquip(slot, null)}
          thumb={<span className="avatar-editor__item-none">∅</span>}
        />
      )}
      {itemsFor(slot, avatar.gender).map((item) => (
        <ItemCard
          key={item.id}
          name={item.name}
          price={item.price}
          selected={avatar[slot] === item.id}
          onClick={() => onEquip(slot, item.id)}
          thumb={
            <AvatarRenderer
              avatar={{ ...avatar, [slot]: item.id }}
              focus={THUMB_FOCUS[slot]}
              label={item.name}
            />
          }
        />
      ))}
    </div>
  );
}
