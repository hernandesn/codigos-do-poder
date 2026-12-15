// Compara 7-gramas do repositório com as transcrições privadas.
// SKIP limpo se a pasta não existir. Não copia o texto privado para o repo.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const privado = process.env.NARRATIVA_GOLDEN_PRIVADO
  || '/workspace/codigos-do-poder/aion-narrativa-20261214/golden-privado'

if (!existsSync(privado)) {
  console.log('SKIP sem_texto_privado: pasta privada ausente')
  process.exit(0)
}

const EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.md', '.json', '.sql', '.txt', '.yml', '.yaml', '.toml', '.html'])

function tokens(texto) {
  return texto
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

function gramas(lista) {
  const saida = new Set()
  for (let i = 0; i + 7 <= lista.length; i++) saida.add(lista.slice(i, i + 7).join(' '))
  return saida
}

function arquivos(dir, acc) {
  for (const nome of readdirSync(dir)) {
    if (nome === '.git' || nome === 'node_modules') continue
    const caminho = join(dir, nome)
    const info = statSync(caminho)
    if (info.isDirectory()) arquivos(caminho, acc)
    else if (EXT.has(extname(nome))) acc.push(caminho)
  }
  return acc
}

const doRepo = new Set()
for (const caminho of arquivos(repo, [])) {
  let texto = ''
  try { texto = readFileSync(caminho, 'utf8') } catch { continue }
  for (const gram of gramas(tokens(texto))) doRepo.add(gram)
}

// Cargos e títulos factuais que já estavam no dado público do site (main) antes do merge.
// Não são trecho de transcrição; ficam permitidos um a um, nunca por padrão.
const PERMITIDOS = new Set([
  'presidente do conselho de administração do bradesco',
])

const hits = []
for (const caminho of arquivos(privado, [])) {
  let texto = ''
  try { texto = readFileSync(caminho, 'utf8') } catch { continue }
  for (const gram of gramas(tokens(texto))) {
    if (doRepo.has(gram) && !PERMITIDOS.has(gram)) hits.push(gram)
  }
}

if (hits.length) {
  const unicos = [...new Set(hits)].slice(0, 30)
  console.error(`FAIL sem_texto_privado: ${new Set(hits).size} sequência(s) de 7 palavras`)
  for (const gram of unicos) console.error(`- ${gram}`)
  process.exit(1)
}

console.log(`PASS sem_texto_privado (${doRepo.size} 7-gramas no repo, sem interseção)`)
