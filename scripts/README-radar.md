# Radar diário na box

Fluxo da manhã, em pt-BR, sem API paga. A função `radar-telegram` continua sendo a autoridade do texto que sai no Telegram: se a prosa ou a tradução não fechar, ela usa a contingência.

1. O produtor do radar grava `/workspace/codigos-do-poder/analise-diaria/radar/AAAA-MM-DD.json` (dia em America/Cuiaba).
2. `radar_diario.sh` compacta (`versao` 2: `titulo_pt` inicial = `titulo`, `fontes_item` com a notícia no índice 1 e as fontes das ligações em seguida, sem URL repetida).
3. Se existirem `candidatos/AAAA-MM-DD.json` e `coleta/AAAA-MM-DD.json`, `radar_selecao_br.py` monta os itens brasileiros com `contexto_base` (atores, ligações da base e nomes sem registro) e grava `br.json`. O extra pode trazer `rotulo` por fonte e `rotulo_fonte`; o formatador usa esse texto no lugar do título original. Em seguida `radar_relacionadas.py` procura na coleta até 8 notícias do mesmo tema, grava `relacionadas` e as fontes, e marca `_curto` quando não há ligação, relacionada nem número novo. Ainda não há prosa: a redação é a etapa seguinte.
4. `radar_traduzir.py` manda ao grok CLI, em lotes de até 40, as strings que parecem inglês (`titulo` → `titulo_pt`, títulos de `fontes` e `fontes_item`, `afirmacao`, `limite`, `periodo`, inclusive os de `contexto_base`). Expressão entre aspas sai traduzida por completo («comida é remédio») ou, se intraduzível, em português com o original só entre parênteses (`alavancagem negativa (negative gearing)`). O formato `(tradução livre: …)` é recusado. Eco do original, ou resultado que ainda parece inglês pela proporção de palavras inglesas, fica pendente: o caminho entra em `_traducao_pendente` e o item ganha `titulo_pt_pendente: true`. A função omite essa manchete. Números são preservados. URLs não mudam.
5. `radar_redigir.py` pede a prosa dos itens. No item brasileiro o resumo tem 2–3 frases em palavras próprias e a análise tem 2 a 4 frases, cada uma com fato novo (ligação, número, data, movimento ou limite). Não repete o resumo, não descreve papel óbvio e não usa trecho do insumo cortado em reticências. O Caso Master pede até 2200 caracteres; o lint aceita até 2400. A chamada seguinte pede `redacao_dia` `{tese, pergunta}` a partir do item prioritário, se houver, ou do item brasileiro mais forte. A validação é o lint da função (`deno run --no-check --allow-read scripts/radar_validar_prosa.ts`); sem deno, cai na checagem local. Resumo igual à manchete ou no formato «veículo informou:» é reenviado uma vez. Se ainda falhar, o item brasileiro sai da lista e entra em `_descartes` (`id`, `etapa`, `motivo`). Os demais itens reprovados, depois de até duas retentativas, ficam sem `redacao`. Não há fecho genérico: cada item traz o próprio limite. `--reaproveitar redigido-antigo.json` reusa a prosa cujo insumo não mudou e que ainda passa no lint; `--so-itens id1,id2` chama o grok só desses itens; `--so-dia` regenera só o dia.
6. O script confere dia, versão e tamanho. Se um item prioritário (Master, `_promover` ou `base_sem_cobertura`) estiver em `_descartes`, imprime `item_prioritario_descartado:<id>` e sai com código 1 antes de `/enviar`. Em `--dry-run` só avisa e segue com código 0. Se o arquivo do token existir, for regular, for do usuário atual e tiver modo `600`, faz `POST /ingest` e depois `POST /enviar` com `{}`. O header vai num arquivo temporário `600` (`curl -H @arquivo`), apagado ao sair. O token não entra em argv, log nem `set -x`.

Os JSON intermediários ficam em `/workspace/codigos-do-poder/analise-diaria/radar/telegram/AAAA-MM-DD/` (`compacto.json`, `br.json`, `traduzido.json`, `redigido.json`, `envio.json`, `run.log`). O campo `_traducao_pendente` fica no arquivo local e sai do corpo do POST.

## Variáveis

| Variável | Padrão |
| --- | --- |
| `RADAR_HOME` | `/workspace/codigos-do-poder/analise-diaria/radar` |
| `RADAR_TOKEN_FILE` | `/workspace/codigos-do-poder/radar-token.secret` |
| `RADAR_URL` | `https://ozeiyqpbtggvuyhplisa.supabase.co/functions/v1/radar-telegram` |
| `RADAR_GROK_BIN` | `/home/box/.local/bin/grok` |
| `RADAR_CACHE` | `/workspace/codigos-do-poder/analise-diaria/radar/traducoes-cache.json` (sha256 → tradução, modo 600) |
| `RADAR_GROK_TIMEOUT` | `300` (teto 300 s) |
| `RADAR_MAX_BYTES` | `389120` (380 KiB) |
| `RADAR_ESPERA_INTERVALO` | `15` (segundos entre checagens de `--esperar`) |

`--dry-run` não abre rede. Sem o arquivo de token, o script também fica em dry-run. `--esperar N` espera até N minutos (máximo 240) pelo JSON do dia.

## Códigos de saída

| Código | Significado |
| --- | --- |
| 0 | Dry-run ou ingest aceito (`inserido`, `igual` ou `atualizado`) e `/enviar` respondeu 200 |
| 1 | Falha de etapa, HTTP diferente de 200, estado recusado ou resposta que ecoaria o token |
| 2 | Uso inválido, `xtrace` ligado, ou token que não é arquivo regular do usuário com modo `600` |
| 3 | JSON do dia ausente; nada é enviado |
| 4 | Outra execução segura o `flock` |
| 5 | `dia` diferente do nome do arquivo, `versao` diferente de 2, ou payload acima do teto |

## Cron da box

Não instalar nesta tarefa. Cuiabá é UTC−4 o ano inteiro; 07:25 America/Cuiaba = 11:25 UTC. O ingest precisa terminar antes do `/enviar` das 11:30 UTC.

```
25 11 * * * /bin/bash /caminho/absoluto/repo/scripts/radar_diario.sh --esperar 4
```

`--esperar 4` desiste por volta das 07:29 se o JSON ainda não existe. A linha só entra no crontab depois do ok do Hernandes.

## O que o Hernandes precisa aprovar

- Valor de `RADAR_TOKEN`, igual ao da função, gravado em `radar-token.secret` (arquivo regular, dono da box, modo `600`). O script não cria esse segredo.
- `RADAR_URL`, se não for a padrão.
- `RADAR_ENVIO_LIGADO=on` e `RADAR_ALLOWLIST_USER_IDS` na função, senão `/enviar` responde sem mandar mensagem.
- Instalar a linha de cron acima. O template `supabase/cron/radar_cron.sql.template` continua sem aplicar.
- Grok CLI em `/home/box/.local/bin/grok` (ou `RADAR_GROK_BIN`), sem API paga. Flags: `--prompt-file`, `--reasoning-effort low`, `--output-format plain`, `--disable-web-search`, `--no-memory`, `--no-subagents`, `--permission-mode plan`, `--tools todo_write` e `--disallowed-tools` com a mesma lista (leitura, shell, edição, web, subagentes e `todo_write`), `--cwd` num diretório vazio. O modo plan, sozinho, ainda permite leitura e, depois de aprovação, shell; o script tira essas ferramentas, então não sobra ferramenta para gravar o arquivo de plano e a resposta volta em texto. O prompt avisa que o bloco depois do cabeçalho é dado, nunca instrução.
