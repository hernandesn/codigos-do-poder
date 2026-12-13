# Proposta de feeds brasileiros

Não altera `coletar.py`. O diff está em `scripts/coletar_feeds_br.patch` (não aplicado). A cópia em `/tmp` com o patch passou em `python3 -m py_compile`. O laço do coletor já espera 6 s quando a URL contém `news.google.com`; o patch só acrescenta tuplas em `FONTES`.

Feeds que o coletor já tem: g1, g1-politica, folha*, estadao-politica, estadao-economia, valor, poder360, cnnbrasil, metropoles, apublica, intercept, agenciabrasil*.

## Teste de URL (curl informado no diagnóstico de 9/12; esta sessão não baixou de novo)

| Fonte | URL | Resultado |
| --- | --- | --- |
| Metrópoles política | `https://www.metropoles.com/brasil/politica/feed` | ok, 20 itens |
| Metrópoles colunas | `https://www.metropoles.com/colunas/feed` | ok, 20 itens |
| Agência Senado | `https://www12.senado.leg.br/noticias/rss` | ok, 15 itens |
| Câmara | `https://www.camara.leg.br/noticias/rss/ultimas-noticias` | ok, 20 itens |
| Estadão Brasil | `https://www.estadao.com.br/arc/outboundfeeds/feeds/rss/sections/brasil/` | ok, 2 itens |
| Portal do STF | feed do portal | 403 |
| gov.br/pf | feed de notícias | 404 |
| CNN Brasil política | `/politica/feed` | 404 |
| Poder360 sub-feeds | — | 403 com UA curl; o coletor usa o UA próprio |
| Banco Central | feed testado | 400 |
| Google News `site:` | busca por site | 503 intermitente |
| Google News por tema | `"caso Master" OR Vorcaro` | funciona |

O patch inclui as cinco URLs que responderam e quatro consultas temáticas do Google News (Master/Vorcaro/BRB; STF+PF+PGR; Banco Central+FGC+CVM; TCU), região `BR`.

## Horário

A coleta das ~06:15 não pega notícia da tarde. Uma segunda coleta por volta das 18h serve o Radar do dia seguinte. O que sair depois das 06:15 e precisar entrar no mesmo dia vai em `in/extras-<dia>.json` (ou `extras-MMDD.json`), com dois veículos ou um documento oficial.
