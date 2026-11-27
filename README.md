# Telos Store · Caixa

Caixa do evento: vender, controlar estoque e fechar o relatório. Funciona sem internet e pode ser instalado no celular como app.

## Onde ficam os dados

Os dados ficam **no navegador de cada aparelho**, sem servidor. Por isso:

- Cada aparelho tem o próprio estoque. Se dois aparelhos vendem juntos, divida as peças entre eles.
- Para um relatório único, salve a cópia de segurança em cada aparelho e, num deles, use **Relatório → Juntar vendas de outro aparelho**.
- O app guarda sozinho as últimas 10 versões dos dados (**Relatório → Versões anteriores**).
- Mesmo assim, salve uma **cópia de segurança** (.json) ao fim de cada dia.

### Trazer os dados da página antiga (`index.html` da pasta de cima)

1. Na página antiga: **Relatório → Salvar cópia de segurança**.
2. No app novo: **Relatório → Restaurar cópia** e escolha o arquivo.

## Estrutura

```
index.html            tela
css/styles.css        visual
js/catalog.js         produtos, preços e estoque inicial
js/domain.js          regras (venda, brinde, estoque, relatório), sem tela
js/storage.js         salvar no navegador, versões anteriores, nome do aparelho
js/app.js             liga as regras à tela
sw.js                 modo offline (ao mudar arquivos, aumente CACHE)
tests/                testes das regras
```

## Comandos

- `npm test` roda os testes (Node 20 ou mais novo).
- `npm run dev` abre um servidor local. Abrir o `index.html` direto pelo arquivo não funciona: o app precisa ser servido por um endereço `http`.

## Publicar no Vercel

Dentro desta pasta:

```
npx vercel login     # uma vez
npx vercel --prod
```
