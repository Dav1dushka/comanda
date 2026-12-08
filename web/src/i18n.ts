import { useState } from "react";

/** Guest-facing text in the three languages a Neapolitan pizzeria hears most. Staff screens stay in English. */
export type Lang = "it" | "en" | "uk";
export const LANGS: { id: Lang; label: string }[] = [
  { id: "it", label: "IT" }, { id: "en", label: "EN" }, { id: "uk", label: "UA" },
];

const en = {
  table: (n: number) => `Table ${n}`,
  takeawayChip: "Takeaway · pick up at the counter",
  soldOut: "sold out",
  veg: "veg",
  add: (name: string) => `Add ${name}`,
  makeItYours: "Make it yours",
  free: "free",
  close: "Close",
  addWithPrice: (name: string, price: string) => `Add ${name} · ${price}`,
  yourName: "Your name (we call it at the counter)",
  note: "Note for the pizzaiolo (allergies, well done…)",
  sending: "Sending…",
  send: (count: number, total: string) => `Send order · ${count} ${count === 1 ? "item" : "items"} · ${total}`,
  needName: "Please tell us your name, we call it when the order is ready.",
  soldOutRemoved: "Sorry, something in your cart just sold out and was removed.",
  sendFailed: "Could not send the order, please try again.",
  status: { new: "Received", cooking: "In the oven", ready: "Ready", served: "Served", cancelled: "Cancelled" },
  pickedUp: "Picked up",
  readyTable: "Your order is on its way to the table!",
  readyTakeaway: (n: number) => `Number ${n} is ready, come to the counter!`,
  takeawayStatus: (n: number, status: string) => `Order number ${n} · ${status}`,
  loadingMenu: "Loading the menu",
};
export type Dict = typeof en;

const it: Dict = {
  table: (n) => `Tavolo ${n}`,
  takeawayChip: "Asporto · ritiro al banco",
  soldOut: "esaurito",
  veg: "veg",
  add: (name) => `Aggiungi ${name}`,
  makeItYours: "Personalizzala",
  free: "gratis",
  close: "Chiudi",
  addWithPrice: (name, price) => `Aggiungi ${name} · ${price}`,
  yourName: "Il tuo nome (lo chiamiamo al banco)",
  note: "Nota per il pizzaiolo (allergie, ben cotta…)",
  sending: "Invio…",
  send: (count, total) => `Invia ordine · ${count} ${count === 1 ? "articolo" : "articoli"} · ${total}`,
  needName: "Dicci il tuo nome, lo chiamiamo quando l'ordine è pronto.",
  soldOutRemoved: "Ci dispiace, qualcosa nel carrello è appena finito ed è stato rimosso.",
  sendFailed: "Non siamo riusciti a inviare l'ordine, riprova.",
  status: { new: "Ricevuto", cooking: "In forno", ready: "Pronto", served: "Servito", cancelled: "Annullato" },
  pickedUp: "Ritirato",
  readyTable: "Il tuo ordine sta arrivando al tavolo!",
  readyTakeaway: (n) => `Il numero ${n} è pronto, vieni al banco!`,
  takeawayStatus: (n, status) => `Ordine numero ${n} · ${status}`,
  loadingMenu: "Caricamento del menù",
};

const uk: Dict = {
  table: (n) => `Стіл ${n}`,
  takeawayChip: "З собою · забрати на касі",
  soldOut: "закінчилось",
  veg: "вег",
  add: (name) => `Додати ${name}`,
  makeItYours: "Додайте до піци",
  free: "безкоштовно",
  close: "Закрити",
  addWithPrice: (name, price) => `Додати ${name} · ${price}`,
  yourName: "Ваше ім'я (покличемо на касі)",
  note: "Побажання піцайоло (алергії, добре пропечена…)",
  sending: "Надсилаємо…",
  send: (count, total) => `Замовити · ${count} ${plural(count, "позиція", "позиції", "позицій")} · ${total}`,
  needName: "Вкажіть, будь ласка, ім'я: покличемо, коли замовлення буде готове.",
  soldOutRemoved: "Вибачте, дещо з кошика щойно закінчилось і було видалено.",
  sendFailed: "Не вдалося надіслати замовлення, спробуйте ще раз.",
  status: { new: "Прийнято", cooking: "У печі", ready: "Готово", served: "Подано", cancelled: "Скасовано" },
  pickedUp: "Забрано",
  readyTable: "Ваше замовлення вже несуть до столу!",
  readyTakeaway: (n) => `Номер ${n} готовий, підходьте до каси!`,
  takeawayStatus: (n, status) => `Замовлення номер ${n} · ${status}`,
  loadingMenu: "Завантажуємо меню",
};

/** Ukrainian plural forms: 1 позиція, 2 позиції, 5 позицій. */
function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}

export const DICTS: Record<Lang, Dict> = { en, it, uk };

/**
 * Translations of the house menu. Dish names stay Italian (that's the point of a Neapolitan pizzeria);
 * descriptions and toppings are translated. A dish the owner adds later shows its own description.
 */
const MENU_TEXT: Record<Exclude<Lang, "en">, Record<string, string>> = {
  it: {
    "Margherita": "Pomodoro San Marzano, fior di latte, basilico, olio d'oliva",
    "Marinara": "Pomodoro San Marzano, aglio, origano, olio d'oliva",
    "Diavola": "Pomodoro, fior di latte, salame piccante napoletano",
    "Capricciosa": "Pomodoro, fior di latte, prosciutto cotto, funghi, carciofi, olive",
    "Bufalina": "Pomodoro, mozzarella di bufala DOP, basilico",
    "Quattro formaggi": "Fior di latte, gorgonzola, parmigiano, provola",
    "Salsiccia e friarielli": "Provola affumicata, salsiccia, friarielli",
    "Mortadella e pistacchio": "Fior di latte, mortadella, burrata, granella di pistacchio",
    "Frittatina di pasta": "Bucatini fritti con besciamella, piselli e prosciutto",
    "Montanara": "Pizza fritta, pomodoro, parmigiano, basilico",
    "Crocchè": "Crocchette di patate napoletane, due pezzi",
    "Tiramisù": "Fatto in casa, mascarpone e caffè",
    "Babà al rum": "Classico napoletano",
    "Buffalo mozzarella": "Mozzarella di bufala",
    "Burrata": "Burrata",
    "'Nduja": "'Nduja",
    "Mushrooms": "Funghi",
    "Olives": "Olive",
    "Extra basil": "Basilico extra",
    "Gluten-free dough": "Impasto senza glutine",
  },
  uk: {
    "Margherita": "Томати Сан-Марцано, фіор ді латте, базилік, оливкова олія",
    "Marinara": "Томати Сан-Марцано, часник, орегано, оливкова олія",
    "Diavola": "Томати, фіор ді латте, гостра неаполітанська салямі",
    "Capricciosa": "Томати, фіор ді латте, шинка, гриби, артишоки, оливки",
    "Bufalina": "Томати, моцарела з молока буйволиці DOP, базилік",
    "Quattro formaggi": "Фіор ді латте, горгонзола, пармезан, проволоне",
    "Salsiccia e friarielli": "Копчений проволоне, ковбаски, неаполітанська брокколі",
    "Mortadella e pistacchio": "Фіор ді латте, мортадела, бурата, фісташкова крихта",
    "Frittatina di pasta": "Смажена паста букатіні з бешамелем, горошком і шинкою",
    "Montanara": "Смажене тісто для піци, томати, пармезан, базилік",
    "Crocchè": "Неаполітанські картопляні крокети, дві штуки",
    "Tiramisù": "Домашній, маскарпоне і кава",
    "Babà al rum": "Неаполітанська класика",
    "Buffalo mozzarella": "Моцарела буйволиці",
    "Burrata": "Бурата",
    "'Nduja": "'Ндуя",
    "Mushrooms": "Гриби",
    "Olives": "Оливки",
    "Extra basil": "Більше базиліку",
    "Gluten-free dough": "Тісто без глютену",
  },
};

/** Translated description of a house dish, or name of an extra; falls back to what the database says. */
export function menuText(lang: Lang, key: string, fallback: string) {
  return lang === "en" ? fallback : MENU_TEXT[lang][key] ?? fallback;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("dv-lang") as Lang | null;
    if (saved && saved in DICTS) return saved;
  } catch { /* ignore */ }
  const browser = (navigator.language || "it").slice(0, 2);
  return browser === "en" ? "en" : browser === "uk" || browser === "ru" ? "uk" : "it"; // in Naples, Italian first
}

export function useLang() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const choose = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem("dv-lang", l); } catch { /* ignore */ }
    document.documentElement.lang = l;
  };
  return { lang, t: DICTS[lang], choose };
}
