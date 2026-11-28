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
  item('adesivo', 'Adesivo Unidade', 500, 47),
  // O combo não tem estoque próprio: cada combo vendido desconta 3 adesivos soltos.
  { ...item('combo', 'Combo 3 Adesivos', 1200), uses: { id: 'adesivo', qty: 3 } },
  item('bottom', 'Bottom', 500, 30),
].map(Object.freeze));

export const PAYMENTS = ['Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito'];
