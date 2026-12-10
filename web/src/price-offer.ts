export interface PriceOffer {
  title: string;
  description: string;
  kw: number;
  phases: number;
  pv: boolean;
  equipment: Equipment[];
  extras: Extra[];
  installation: Installation[];
  equipmentTotal: number;
  equipmentUSD: number;
  installationTotal: number;
  total: number;
  totalUSD: number;
  terms: string;
}

export interface Equipment {
  kind: string;
  model: string;
  spec: string;
  quantity: string;
  unitPrice: string;
  amount: string;
}
export interface Extra { name: string; price: string }
export interface Installation extends Extra { description: string }
export interface PriceRecord { id: string; revision: number; offer: PriceOffer }

export const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const som = (value: number) => number.format(value) + " сом";
export const phases = (value: number) => value === 1 ? "1 фаза" : "3 фазы";
export const equipmentLabels = { kind: "Оборудование", model: "Модель", spec: "Характеристики", quantity: "Количество", unitPrice: "Цена, сом", amount: "Сумма, сом" };
export const extraLabels = { name: "Позиция", price: "Цена или условие" };
export const workLabels = { name: "Работы", description: "Описание", price: "Цена, сом" };

// Some quoted values contain notes, parentheses or source rounding.
export function quoted(value: string) {
  const normalized = value.replace(/\s/g, "").replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(normalized) ? number.format(Number(normalized)) : value;
}
