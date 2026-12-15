# Limitações conhecidas — regras de integridade do verificador narrativo

Estado: fix12, Dia 2 (2026-12-14, horário de Cuiabá). Arquivo do verificador: `supabase/functions/_shared/narrative_verify.ts`.

A regra de integridade é conservadora (decisão do dono): se a frase traz uma afirmação de integridade (posse, pasta Fazenda/Economia, autoria do jantar/encontro de Esteves), a negação só isenta quando a frase inteira é uma negação simples e curta, sem continuação. Qualquer outro caso é bloqueado, salvo rótulo HIPÓTESE: ou atribuição/imprensa. Falsos positivos conservadores são aceitáveis: quem escreve pode reformular ou rotular.

Critério de bloqueante (8ª revisão): só uma frase plausível de roteiro que escape levando afirmação falsa. Frases adversariais/agramaticais e falsos positivos conservadores não são bloqueantes.

## Frases que ainda passam (não bloqueiam)
- «Esteves não organizou apenas o jantar exclusivo [1].» — implicatura (sugere que organizou mais coisas), não afirmação direta. A 8ª revisão classificou como limitação.
- «O jantar foi organizado por Lula com André Esteves [1].» (sonda probe_f8) — não atribui o jantar a Esteves; «por Lula» é o organizador, e o elo [1] é de perfil, não do jantar. A 6ª revisão não o considerou bloqueante.

## Falsos positivos conservadores (negação verdadeira que sai da fala)
- «Esteves [2] não tomou posse.» e «Esteves não tomou posse [2] em 2026.» — âncora fora do fim da frase cancela a isenção.
- «Esteves não tomou posse como ministro da Fazenda [2].» — «ministro» sobra no léxico de integridade.
- «Esteves não organizou o jantar de portas fechadas [1].»
- «Esteves não tomou posse e não é ministro da Economia [2].» — a segunda negação «e não é ministro» não é aceita.
- «Não foi o jantar organizado por Esteves [1].» — «organizado» barra a isenção (fix12 mantém bloqueado).
- «Esteves nunca/jamais tomou posse» já é aceito na forma curta; «nem tomou posse» continua bloqueado.

## Frases adversariais/agramaticais
- As da 7ª revisão («tomou posse não tomou posse», «Já é ministro não tomou posse», «Posse consumada não tomou posse», âncora no meio da frase etc.) já ficam bloqueadas após o fix11. Construções adversariais novas podem escapar ou bloquear demais; não são critério de bloqueio.

## Geral
- As heurísticas são baseadas em regex e podem ter falsos positivos ou negativos fora das frases testadas.
- Sondas: notes/probe_*.mjs (probe_f11 tem as 6 frases da 8ª revisão; só a implicatura acima falha).
