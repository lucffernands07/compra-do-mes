const fs = require("fs");
const path = require("path");

// ✅ CORREÇÃO 1: Sobe dois níveis (.. , ..) para achar a pasta docs na raiz
const baseDir = path.resolve(__dirname, "..", "..", "docs", "prices");

const goodbomFile   = path.join(baseDir, "prices_goodbom.json");
const tendaFile     = path.join(baseDir, "prices_tenda_hortolandia.json"); // ✅ Nome atualizado
const arenaFile     = path.join(baseDir, "prices_arena.json");
const savegnagoFile = path.join(baseDir, "prices_savegnago.json");
const outputFile    = path.join(baseDir, "compare_hortolandia.json");

function load(file) {
  if (!fs.existsSync(file)) {
    console.log(`⚠️ Arquivo não encontrado: ${path.basename(file)}`);
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.log(`⚠️ Erro ao ler JSON ${path.basename(file)}: ${err.message}`);
    return [];
  }
}

function toNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

const rawGoodbom   = load(goodbomFile);
const rawTenda     = load(tendaFile);
const rawArena     = load(arenaFile);
const rawSavegnago = load(savegnagoFile);

function groupById(data) {
  const map = {};
  for (const item of data) {
    if (!item || item.id === undefined || item.id === null) continue;
    const key = String(item.id);
    if (!map[key]) map[key] = [];
    map[key].push(item);
  }
  return map;
}

const goodbomById   = groupById(rawGoodbom);
const tendaById     = groupById(rawTenda);
const arenaById     = groupById(rawArena);
const savegnagoById = groupById(rawSavegnago);

// ✅ CORREÇÃO 2: Pega todos os IDs únicos que apareceram em QUALQUER mercado
const allIds = new Set([
  ...Object.keys(goodbomById),
  ...Object.keys(tendaById),
  ...Object.keys(arenaById),
  ...Object.keys(savegnagoById)
]);

let totalGoodbom = 0, totalTenda = 0, totalArena = 0, totalSavegnago = 0;
let escolhidos = [];

for (const id of allIds) {
  const gRaw = goodbomById[id]?.[0];
  const tRaw = tendaById[id]?.[0];
  const aRaw = arenaById[id]?.[0];
  const sRaw = savegnagoById[id]?.[0];

  const g = {
    produto: gRaw?.produto || "N/A",
    preco: toNum(gRaw?.preco),
    preco_por_kg: toNum(gRaw?.preco_por_kg)
  };
  const t = {
    produto: tRaw?.produto || "N/A",
    preco: toNum(tRaw?.preco),
    preco_por_kg: toNum(tRaw?.preco_por_kg)
  };
  const a = {
    produto: aRaw?.produto || "N/A",
    preco: toNum(aRaw?.preco),
    preco_por_kg: toNum(aRaw?.preco_por_kg)
  };
  const s = {
    produto: sRaw?.produto || "N/A",
    preco: toNum(sRaw?.preco),
    preco_por_kg: toNum(sRaw?.preco_por_kg)
  };

  const precosValidos = [
    { loja: "Goodbom", valor: g.preco_por_kg },
    { loja: "Tenda", valor: t.preco_por_kg },
    { loja: "Arena", valor: a.preco_por_kg },
    { loja: "Savegnago", valor: s.preco_por_kg }
  ].filter(p => p.valor > 0);

  if (precosValidos.length === 0) continue;

  totalGoodbom   += g.preco_por_kg;
  totalTenda     += t.preco_por_kg;
  totalArena     += a.preco_por_kg;
  totalSavegnago += s.preco_por_kg;

  const mais_barato = precosValidos.reduce((min, p) => (p.valor < min.valor ? p : min)).loja;

  escolhidos.push({
    id: parseInt(id, 10),
    goodbom: g,
    tenda: t,
    arena: a,
    savegnago: s,
    mais_barato
  });
}

const jsonFinal = {
  ultimaAtualizacao: new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  totalGoodbom:   totalGoodbom.toFixed(2),
  totalTenda:     totalTenda.toFixed(2),
  totalArena:     totalArena.toFixed(2),
  totalSavegnago: totalSavegnago.toFixed(2),
  encontradosGoodbom: rawGoodbom.length,
  encontradosTenda: rawTenda.length,
  encontradosArena: rawArena.length,
  encontradosSavegnago: rawSavegnago.length,
  produtos: escolhidos.sort((a, b) => a.id - b.id)
};

if (!fs.existsSync(baseDir)) fs.mkdirSync(baseDir, { recursive: true });
fs.writeFileSync(outputFile, JSON.stringify(jsonFinal, null, 2), "utf-8");
console.log(`✅ Sucesso! Comparação de Hortolândia gerada com ${escolhidos.length} itens.`);
