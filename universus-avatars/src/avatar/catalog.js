// Catálogo de itens do avatar.
//
// Para adicionar um item novo: coloque o PNG/SVG em public/avatar/... e
// acrescente UMA linha em ITEMS_BY_SLOT. Nenhuma outra lógica precisa mudar.
//
// Todas as imagens de camada devem ter o MESMO tamanho de canvas (900x900,
// fundo transparente) e o personagem na mesma posição, para que as camadas
// se encaixem ao serem empilhadas.

// Caminho de um arquivo dentro de public/avatar/ (respeita o "base" do Vite).
const asset = (path) => `${import.meta.env.BASE_URL}avatar/${path}`;

export const GENDERS = [
  { id: "male", label: "Masculino" },
  { id: "female", label: "Feminino" },
];

// Ordem de empilhamento padrão de cada slot (maior = mais na frente).
// Um item pode sobrescrever com o campo `z` (ex.: mochila atrás da roupa).
export const SLOT_Z = {
  outfit: 20,
  helmet: 30,
  hair: 40,
  accessory: 50,
};

// Slots obrigatórios sempre têm um item; os opcionais aceitam "Nenhum".
export const REQUIRED_SLOTS = ["outfit", "helmet"];
export const OPTIONAL_SLOTS = ["hair", "accessory"];

// Categorias exibidas no menu da esquerda.
// kind "presets" = aba Personagem (kits prontos); kind "slot" = um tipo de item.
export const CATEGORIES = [
  { id: "personagem", label: "Personagem", kind: "presets" },
  { id: "cabelos", label: "Cabelos", kind: "slot", slot: "hair" },
  { id: "roupas", label: "Roupas", kind: "slot", slot: "outfit" },
  { id: "capacetes", label: "Capacetes", kind: "slot", slot: "helmet" },
  { id: "acessorios", label: "Acessórios", kind: "slot", slot: "accessory" },
];

// Enquadramento (zoom) das miniaturas de cada tipo de item.
// x/y = ponto do canvas (em %) que fica no CENTRO da miniatura;
// scale = ampliação (2 = mostra metade da largura/altura do canvas).
export const THUMB_FOCUS = {
  preset: { x: 50, y: 33, scale: 1.7 },
  outfit: { x: 50, y: 52, scale: 1.15 },
  helmet: { x: 50, y: 18, scale: 2.3 },
  hair: { x: 50, y: 14, scale: 2.2 },
  accessory: { x: 50, y: 32, scale: 1.6 },
};

// Cada item: { id, slot, name, price, gender, src, z? }
//  - price: 0 = grátis. Por enquanto TODOS são grátis (compras ficam para depois).
//  - gender: "all" | "male" | "female".
//  - src: string única OU { male, female } quando a arte muda por gênero.
const outfit = (key, name) => ({
  id: `outfit-${key}`,
  slot: "outfit",
  name,
  price: 0,
  gender: "all",
  src: {
    male: asset(`placeholder/outfit-${key}-male.svg`),
    female: asset(`placeholder/outfit-${key}-female.svg`),
  },
});

const simple = (slot, key, name, extra = {}) => ({
  id: `${slot}-${key}`,
  slot,
  name,
  price: 0,
  gender: "all",
  src: asset(`placeholder/${slot}-${key}.svg`),
  ...extra,
});

export const ITEMS_BY_SLOT = {
  outfit: [
    outfit("teal", "Explorador"),
    outfit("white", "Clássico"),
    outfit("black", "Noturno"),
    outfit("pink", "Cósmico"),
    outfit("ice", "Gelo"),
    outfit("gold", "Dourado"),
  ],
  helmet: [
    simple("helmet", "teal", "Explorador"),
    simple("helmet", "white", "Clássico"),
    simple("helmet", "black", "Noturno"),
    simple("helmet", "pink", "Cósmico"),
    simple("helmet", "robot", "Androide"),
    simple("helmet", "gold", "Dourado"),
  ],
  hair: [
    simple("hair", "antenna", "Antenas"),
    simple("hair", "crest", "Crista"),
    simple("hair", "ponytail", "Rabo de cavalo"),
    simple("hair", "bun", "Coque"),
    simple("hair", "cat", "Orelhas de gato"),
  ],
  accessory: [
    simple("accessory", "backpack", "Mochila", { z: 10 }),
    simple("accessory", "jetpack", "Jetpack", { z: 10 }),
    simple("accessory", "badge", "Emblema"),
    simple("accessory", "mic", "Microfone"),
    simple("accessory", "scarf", "Cachecol"),
  ],
};

// Kits prontos da aba Personagem. Cada um preenche todos os slots de uma vez.
export const PRESETS = [
  {
    id: "explorador",
    name: "Explorador",
    equipped: { outfit: "outfit-teal", helmet: "helmet-teal", hair: null, accessory: "accessory-backpack" },
  },
  {
    id: "classico",
    name: "Clássico",
    equipped: { outfit: "outfit-white", helmet: "helmet-white", hair: null, accessory: null },
  },
  {
    id: "noturno",
    name: "Piloto Noturno",
    equipped: { outfit: "outfit-black", helmet: "helmet-black", hair: null, accessory: "accessory-badge" },
  },
  {
    id: "gatinho",
    name: "Gatinho Cósmico",
    equipped: { outfit: "outfit-pink", helmet: "helmet-pink", hair: "hair-cat", accessory: null },
  },
  {
    id: "androide",
    name: "Androide",
    equipped: { outfit: "outfit-ice", helmet: "helmet-robot", hair: "hair-antenna", accessory: null },
  },
  {
    id: "dourado",
    name: "Dourado",
    equipped: { outfit: "outfit-gold", helmet: "helmet-gold", hair: null, accessory: "accessory-scarf" },
  },
];

// Índice id -> item, para busca rápida.
export const ITEMS = Object.fromEntries(
  Object.values(ITEMS_BY_SLOT).flat().map((item) => [item.id, item]),
);

// O item está disponível para este gênero?
export const isAvailableFor = (item, gender) =>
  item.gender === "all" || item.gender === gender;

// Itens de um slot disponíveis para o gênero escolhido.
export const itemsFor = (slot, gender) =>
  ITEMS_BY_SLOT[slot].filter((item) => isAvailableFor(item, gender));

// URL da imagem de um item para o gênero escolhido.
export const srcFor = (item, gender) =>
  typeof item.src === "string" ? item.src : item.src[gender];
