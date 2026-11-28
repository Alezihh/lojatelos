# Telos Store · Caixa

Caixa do evento: vender, controlar estoque e fechar o relatório. Funciona sem internet e pode ser instalado no celular como app.

## Onde ficam os dados

Num banco online (Redis da Upstash, ligado pelo painel do Vercel). Todos os aparelhos veem o mesmo estoque e as mesmas vendas.

- Cada venda ou ajuste vira um registro. Vale na hora no aparelho e sobe para o banco quando há internet.
- Sem internet, o caixa continua vendendo; o topo mostra quantos registros faltam enviar.
- O acesso pede a senha do caixa (variável `APP_PASSWORD` no Vercel), que fica salva em cada aparelho.
- "Restaurar cópia" substitui os dados em todos os aparelhos. O histórico continua guardado no banco.
- Salve uma **cópia de segurança** (.json) ao fim de cada dia.

## Configurar no Vercel (uma vez)

1. Projeto → **Storage** → **Create Database** → **Upstash for Redis** (plano grátis) → ligar ao projeto.
   Isso cria `KV_REST_API_URL` e `KV_REST_API_TOKEN`.
2. Projeto → **Settings → Environment Variables** → `APP_PASSWORD` = a senha do caixa.
3. **Deployments** → publicar de novo (Redeploy).

## Estrutura

```
index.html            tela
css/styles.css        visual
js/catalog.js         produtos, preços e estoque inicial
js/domain.js          regras (venda, brinde, estoque, relatório), sem tela
js/storage.js         dados antigos deste navegador e nome do aparelho
js/sync.js            fila de envio, cópia local e sincronização com o banco
js/app.js             liga as regras à tela
api/events.js         API no Vercel (ler e gravar registros, com senha)
api/_lib/             regras da API e acesso ao Redis
sw.js                 modo offline (ao mudar arquivos, aumente CACHE)
tests/                testes das regras
```

## Comandos

- `npm test` roda os testes (Node 20 ou mais novo).
- `npx vercel dev` roda o site e a API localmente (precisa das variáveis acima num `.env.local`).

## Publicar

Cada envio para o GitHub (`main`) publica o site no Vercel automaticamente.
