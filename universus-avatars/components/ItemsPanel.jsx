import AvatarRenderer from "./AvatarRenderer.jsx";
import {
  ITEMS,
  OPTIONAL_SLOTS,
  PRESETS,
  THUMB_FOCUS,
  itemsFor,
} from "../avatar/catalog.js";
import { applyPreset } from "../avatar/avatar.js";

// Selo de preço: por enquanto todos os itens são gratuitos.
function PriceTag({ price }) {
  return price > 0 ? (
    <em className="price-tag paid">{price} moedas</em>
  ) : (
    <em className="price-tag free">Grátis</em>
  );
}

// Preço de um kit = soma dos itens que ele equipa (0 = grátis).
const presetPrice = (preset) =>
  Object.values(preset.equipped).reduce(
    (total, id) => total + (id ? ITEMS[id].price : 0),
    0,
  );

function ItemCard({ selected, onClick, name, price, thumb }) {
  return (
    <button
      type="button"
      className={`item-option${selected ? " selected" : ""}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      <div className="item-thumb">{thumb}</div>
      <small>{name}</small>
      {price !== undefined && <PriceTag price={price} />}
      {selected && (
        <b className="item-check" aria-hidden="true">
          ✓
        </b>
      )}
    </button>
  );
}

// Painel da direita: kits (aba Personagem) ou itens de um slot.
export default function ItemsPanel({ category, avatar, onEquip, onPreset }) {
  if (category.kind === "presets") {
    return (
      <div className="items-grid">
        {PRESETS.map((preset) => {
          const preview = applyPreset(avatar, preset);
          const selected = Object.keys(preset.equipped).every(
            (slot) => avatar[slot] === preview[slot],
          );
          return (
            <ItemCard
              key={preset.id}
              name={preset.name}
              price={presetPrice(preset)}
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
  const focus = THUMB_FOCUS[slot];
  const optional = OPTIONAL_SLOTS.includes(slot);

  return (
    <div className="items-grid">
      {optional && (
        <ItemCard
          name="Nenhum"
          selected={avatar[slot] === null}
          onClick={() => onEquip(slot, null)}
          thumb={
            <span className="item-none" aria-hidden="true">
              ∅
            </span>
          }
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
              focus={focus}
              label={item.name}
            />
          }
        />
      ))}
    </div>
  );
}
