export const IR_LIBRARY = [
  {
    "id": "ir_open_bright",
    "name": "Açık kabin · parlak",
    "kind": "PROFİL",
    "tone": "open",
    "body": 0.28,
    "air": 0.82,
    "decay": 0.045
  },
  {
    "id": "ir_2x12_room",
    "name": "2×12 oda",
    "kind": "PROFİL",
    "tone": "room",
    "body": 0.48,
    "air": 0.62,
    "decay": 0.07
  },
  {
    "id": "ir_4x12_mid",
    "name": "4×12 orta",
    "kind": "PROFİL",
    "tone": "brit",
    "body": 0.62,
    "air": 0.4,
    "decay": 0.055
  },
  {
    "id": "ir_4x12_tight",
    "name": "4×12 sıkı modern",
    "kind": "PROFİL",
    "tone": "tight",
    "body": 0.5,
    "air": 0.48,
    "decay": 0.035
  },
  {
    "id": "ir_dark_cab",
    "name": "Kapalı kabin · koyu",
    "kind": "PROFİL",
    "tone": "dark",
    "body": 0.78,
    "air": 0.22,
    "decay": 0.06
  }
];

export function findIr(id) {
  return IR_LIBRARY.find((ir) => ir.id === id) || null;
}
