// Catálogo fixo da loja. Preços em centavos.
// `stock` é só o estoque inicial de um aparelho que ainda não tem dados salvos:
// quando há dados salvos, o estoque salvo sempre vale mais.
export const GIFT_ID = 'eco_gift'; // id do brinde nas vendas registradas
export const ECOBAG_ID = 'eco'; // o brinde sai do mesmo estoque das ecobags à venda
export const GIFT_NAME = 'Ecobags Brinde (na compra de três camisas)';
export const SHIRTS_PER_GIFT = 3;

const shirt = (id, name, variant, stock = 0) => ({ id, name, variant, priceCents: 8700, stock, category: 'camisa' });
const item = (id, name, priceCents, stock = 0) => ({ id, name, variant: '', priceCents, stock, category: 'outro' });

export const CATALOG = Object.freeze([
  shirt('cristo_P', 'Camisa Cristo nos Basta', 'P'),
  shirt('cristo_M', 'Camisa Cristo nos Basta', 'M', 1),
  shirt('cristo_G', 'Camisa Cristo nos Basta', 'G', 1),
  shirt('cristo_GG', 'Camisa Cristo nos Basta', 'GG'),
  shirt('luzeiros_P', 'Camisa Luzeiros', 'P'),
  shirt('luzeiros_M', 'Camisa Luzeiros', 'M', 3),
  shirt('luzeiros_G', 'Camisa Luzeiros', 'G', 1),
  shirt('luzeiros_GG', 'Camisa Luzeiros', 'GG', 1),
  shirt('umcomele_P', 'Camisa Um com Ele', 'P'),
  shirt('umcomele_M', 'Camisa Um com Ele', 'M'),
  shirt('umcomele_G', 'Camisa Um com Ele', 'G', 1),
  shirt('umcomele_GG', 'Camisa Um com Ele', 'GG'),
  item('eco', 'Ecobags', 2500, 20),
  item('cartela', 'Cartelas de Adesivo', 1500, 9),
  // R$ 5,00 cada; a cada 3 na mesma venda, os 3 saem por R$ 12,00.
  { ...item('adesivo', 'Adesivo Unidade', 500, 47), bundle: { qty: 3, priceCents: 1200 } },
  item('bottom', 'Bottom', 500, 30),
].map(Object.freeze));

// Produto que existiu antes: o estoque dele vira adesivos soltos (3 por combo).
export const LEGACY_BUNDLES = [{ id: 'combo', into: 'adesivo', qty: 3 }];

// Brindes que você põe no carrinho quando quiser: saem do estoque do produto, com valor R$ 0,00.
// Na tela e no carrinho aparecem como "brinde:<id do produto>".
export const MANUAL_GIFTS = [{ productId: 'bottom', name: 'Bottom de brinde', hint: 'quem compra ecobag ganha 1' }];
export const GIFT_PREFIX = 'brinde:';

export const PAYMENTS = ['Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito'];
