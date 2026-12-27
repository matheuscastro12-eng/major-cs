// Marcas que patrocinam clubes no jogo e marcas de campeonato. Os contratos são ficção: nenhuma marca patrocina este projeto
// (ver CREDITS.md). Ficaram de fora casas de aposta e corretoras de cripto.

/** Por força do clube, três prateleiras que não competem entre si: equipamento, consumo, e carro, roupa ou viagem. */
const SHELVES: readonly (readonly [string[], string[], string[]])[] = [
  [
    ['NVIDIA', 'Samsung', 'Intel', 'AMD', 'Alienware', 'HP', 'Lenovo', 'ASUS', 'Logitech G', 'SteelSeries', 'ZOWIE'],
    ['Red Bull', 'PepsiCo', 'Coca-Cola', 'Visa', 'Mastercard', 'Spotify', 'Twitch', 'Tencent'],
    ['Nike', 'Adidas', 'Puma', 'Mercedes-Benz', 'BMW', 'Kia', 'Emirates', 'Qatar Airways', 'DHL'],
  ],
  [
    ['MSI', 'Acer', 'GIGABYTE', 'Razer', 'Corsair', 'HyperX', 'BenQ', 'Sennheiser', 'Secretlab', 'JBL', 'Kingston', 'WD', 'Dell'],
    ['Pringles', 'Mountain Dew', 'Snickers', 'KitKat', 'Cheetos', "Lay's", 'Sprite', 'Fanta', '7UP', 'Revolut', 'PayPal', 'Wise', 'Discord', 'Kick', 'YouTube', 'Gillette', 'Axe', 'Old Spice'],
    ['New Balance', 'Under Armour', 'Fila', 'Reebok', 'Vans', 'Converse', 'Volkswagen', 'Toyota', 'Honda', 'Hyundai', 'Ford', 'Nissan', 'Chevrolet', 'BYD', 'Skoda', 'Turkish Airlines', 'LOT', 'Lufthansa'],
  ],
  [
    ['ZOTAC', 'ASRock', 'Cooler Master', 'NZXT', 'Noctua', 'Crucial', 'Redragon', 'Elgato', 'CHERRY', 'Audio-Technica', 'Aim Lab', 'Herman Miller', 'Belkin', 'Anker', 'Kaspersky', 'DigitalOcean', 'Cloudflare'],
    ['G FUEL', 'Rockstar', 'Haribo', 'Nissin', 'Heinz', 'Lipton', 'Duolingo', 'Udemy', 'Coursera', 'Manscaped', 'Rexona', 'Oral-B', 'Uber Eats', 'DoorDash', 'Glovo', 'Wolt', 'IKEA'],
    ['Hydro Flask', 'Casio', 'YETI', 'Everlast', 'DPD', 'FedEx', 'UPS', 'Booking.com', 'Skyscanner', 'Ryanair', 'easyJet', 'The North Face', "Levi's", 'Champion'],
  ],
];
const KNOWN = new Set(SHELVES.flat(2));
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Pior posição no VRS que ainda atrai as marcas de cada faixa. */
export const PARTNER_RANKS = [20, 70] as const;

/** As três marcas de um clube. Só mudam quando ele troca de faixa: clube que sobe é procurado por marca maior. */
export function partnersOf(clubId: string, rank: number): string[] {
  const shelf = SHELVES[rank <= PARTNER_RANKS[0] ? 0 : rank <= PARTNER_RANKS[1] ? 1 : 2];
  return shelf.map((names, i) => names[[...`${clubId}/${i}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) % names.length]);
}
/** Marca de save antigo é inventada e não tem arte. */
export const partnerLogo = (name: string | undefined) => (name && KNOWN.has(name) ? `/partners/${plain(name)}.webp` : undefined);

/** Do nome mais específico para o mais geral. Campeonato sem marca conhecida fica só com o nome. */
const EVENTS: readonly [start: string, file: string][] = [
  ['BLAST Rivals', 'rivals'], ['BLAST', 'blast'], ['CCT', 'cct'], ['ESL Challenger League', 'challengerleague'], ['ESL Challenger', 'challenger'],
  ['ESL Pro League', 'proleague'], ['Esports World Cup', 'ewc'], ['IEM Cologne', 'cologne'], ['IEM', 'iem'], ['PGL Cluj-Napoca', 'cluj'],
  ['Thunderpick', 'thunderpick'], ['FiReLEAGUE', 'fireleague'],
];
export function eventLogo(name: string | undefined): string | undefined {
  const file = name && EVENTS.find(([start]) => name.startsWith(start))?.[1];
  return file ? `/events/${file}.webp` : undefined;
}
