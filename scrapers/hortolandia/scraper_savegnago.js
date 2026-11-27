const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const { avaliarCandidato } = require("../filtro_produtos");

// ✅ CORREÇÃO DE CAMINHOS: Sobe dois níveis (sai de hortolandia, sai de scrapers) para chegar na raiz
const OUTPUT_FILE = path.resolve(__dirname, "..", "..", "docs", "prices", "prices_savegnago.json");
const INPUT_FILE = path.resolve(__dirname, "..", "..", "products.txt");

function extrairPeso(nome) {
  nome = nome.toLowerCase();
  let m = nome.match(/(\d+[.,]?\d*)\s*g\b/);
  if (m) return parseFloat(m[1].replace(",", ".")) / 1000;
  m = nome.match(/(\d+[.,]?\d*)\s*kg\b/);
  if (m) return parseFloat(m[1].replace(",", "."));
  m = nome.match(/(\d+[.,]?\d*)\s*ml\b/);
  if (m) return parseFloat(m[1].replace(",", ".")) / 1000;
  m = nome.match(/(\d+[.,]?\d*)\s*l\b/);
  if (m) return parseFloat(m[1].replace(",", "."));
  return 1;
}

function parsePreco(txt) {
  if (!txt) return 0;
  const limpo = txt
    .replace(/\u00a0/g, " ")
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "")
    .replace(/\.(?=\d{3}(?:,|$))/g, "")
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  const n = parseFloat(limpo);
  return Number.isFinite(n) ? n : 0;
}

async function buscarProdutos(page, termo) {
  const url = `https://www.savegnago.com.br/${encodeURIComponent(termo)}?_q=${encodeURIComponent(termo)}`;

  try {
    await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
    // Seletor específico da VTEX usado pelo Savegnago
    await page.waitForSelector("span.vtex-product-summary-2-x-productBrand", { timeout: 15000 });
    await page.mouse.wheel({ deltaY: 400 });
    await new Promise(r => setTimeout(r, 1500));
  } catch (e) {
    return [];
  }

  return await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("section.vtex-product-summary-2-x-container"));
    return cards.slice(0, 15).map(card => {
      const nome = card.querySelector("span.vtex-product-summary-2-x-productBrand")?.innerText.trim() || "";
      let precoTxt = card.querySelector("p.savegnagoio-store-theme-15-x-priceUnit")?.innerText ||
                     card.querySelector(".vtex-product-price-1-x-sellingPrice")?.innerText || "0";
      return { nome, precoTxt };
    });
  });
}

(async () => {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });
  const page = await browser.newPage();

  // ✅ Adicionado User-Agent para evitar bloqueios do Savegnago
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");

  if (!fs.existsSync(INPUT_FILE)) {
    console.error(`❌ products.txt não encontrado em: ${INPUT_FILE}`);
    await browser.close();
    return;
  }

  const produtos = fs.readFileSync(INPUT_FILE, "utf-8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));

  const results = [];
  let totalEncontrados = 0;

  for (const [index, termo] of produtos.entries()) {
    try {
      const termoParaBusca = termo.replace(/\b(kg|g|ml|l)\b/gi, "").replace(/\s+/g, " ").trim();
      console.log(`🔍 [Savegnago] Buscando: ${termoParaBusca}`);

      const encontradosProd = await buscarProdutos(page, termoParaBusca);

      const filtrados = encontradosProd
        .map(p => {
          const preco = parsePreco(p.precoTxt);
          const peso = extrairPeso(p.nome);
          const avaliacao = avaliarCandidato(termoParaBusca, p.nome);
          return {
            nome: p.nome,
            preco,
            peso,
            preco_por_kg: +(preco / peso).toFixed(2),
            valido: avaliacao.valido,
            score: avaliacao.score
          };
        })
        .filter(p => p.preco > 0 && p.valido);

      if (filtrados.length > 0) {
        const maisBarato = filtrados.sort((a, b) => (b.score - a.score) || (a.preco_por_kg - b.preco_por_kg))[0];

        totalEncontrados++;
        results.push({
          id: index + 1,
          supermercado: "Savegnago",
          produto: maisBarato.nome,
          preco: maisBarato.preco,
          preco_por_kg: maisBarato.preco_por_kg
        });

        console.log(`✅ ${maisBarato.nome} - R$ ${maisBarato.preco.toFixed(2)} (score: ${maisBarato.score})`);
      }
    } catch (err) {
      console.error(`❌ Erro em ${termo}:`, err.message);
    }
  }

  await browser.close();

  const dir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(results, null, 2), "utf-8");

  console.log(`📊 Finalizado Savegnago: ${totalEncontrados}/${produtos.length}`);
})();
