const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const { avaliarCandidato } = require("../filtro_produtos");

// ✅ CORREÇÃO DE CAMINHOS: Sobe dois níveis (sai de hortolandia, sai de scrapers) para chegar na raiz
const PRODUTOS_TXT = path.resolve(__dirname, "..", "..", "products.txt");
const OUTPUT_FILE = path.resolve(__dirname, "..", "..", "docs", "prices", "prices_tenda_hortolandia.json");

function extrairPeso(nome) {
  nome = nome.toLowerCase();
  let match = nome.match(/(\d+[.,]?\d*)\s*g\b/);
  if (match) return parseFloat(match[1].replace(",", ".")) / 1000;
  match = nome.match(/(\d+[.,]?\d*)\s*kg\b/);
  if (match) return parseFloat(match[1].replace(",", "."));
  match = nome.match(/(\d+[.,]?\d*)\s*ml\b/);
  if (match) return parseFloat(match[1].replace(",", ".")) / 1000;
  match = nome.match(/(\d+[.,]?\d*)\s*l\b/);
  if (match) return parseFloat(match[1].replace(",", "."));
  return 1;
}

async function buscarProduto(page, termo) {
  const url = `https://www.tendaatacado.com.br/busca?q=${encodeURIComponent(termo)}`;
  try {
    await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
    await page.waitForSelector("a.showcase-card-content", { timeout: 15000 });
    await page.mouse.wheel({ deltaY: 500 });
    await new Promise(r => setTimeout(r, 1000));
  } catch (e) {
    return [];
  }

  return await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("a.showcase-card-content"));
    return cards.slice(0, 15).map(card => {
      const nome = card.querySelector("h3.TitleCardComponent")?.innerText.trim() || "";
      let precoTxt = card.querySelector("div.SimplePriceComponent")?.innerText ||
                     card.querySelector("[class*='Price']")?.innerText || "0";

      const precoLimpo = precoTxt
        .replace(/\u00a0/g, " ")
        .replace(/\s/g, "")
        .replace("R$", "")
        .replace(/\.(?=\d{3}(?:,|$))/g, "")
        .replace(",", ".")
        .replace(/[^\d.]/g, "");

      return { nome, preco: parseFloat(precoLimpo) || 0 };
    });
  });
}

async function main() {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });
  const page = await browser.newPage();
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");

  try {
    console.log("📍 Configurando CEP para Hortolândia...");
    await page.goto("https://www.tendaatacado.com.br", { waitUntil: "networkidle2", timeout: 60000 });
    await page.waitForSelector("#shipping-cep", { timeout: 10000 });
    await page.type("#shipping-cep", "13187166", { delay: 100 }); // CEP HORTOLÂNDIA
    await page.keyboard.press("Enter");
    await new Promise(r => setTimeout(r, 5000));
  } catch {
    console.log("⚠️ CEP já configurado.");
  }

  if (!fs.existsSync(PRODUTOS_TXT)) {
    console.error(`❌ products.txt não encontrado em: ${PRODUTOS_TXT}`);
    await browser.close();
    return;
  }

  const produtos = fs.readFileSync(PRODUTOS_TXT, "utf-8")
    .split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#"));

  let resultados = [];

  for (const [index, termo] of produtos.entries()) {
    const id = index + 1;
    const termoParaBusca = termo.replace(/\b(kg|g|ml|l)\b/gi, "").replace(/\s+/g, " ").trim();
    console.log(`🔍 [Tenda Horto] Buscando: ${termoParaBusca}`);

    const encontrados = await buscarProduto(page, termoParaBusca);

    const validos = encontrados
      .map(p => {
        const peso = extrairPeso(p.nome);
        const avaliacao = avaliarCandidato(termoParaBusca, p.nome);
        return {
          nome: p.nome,
          preco: p.preco,
          peso,
          preco_por_kg: +(p.preco / peso).toFixed(2),
          valido: avaliacao.valido,
          score: avaliacao.score
        };
      })
      .filter(p => p.preco > 0 && p.valido);

    if (validos.length > 0) {
      const melhorOpcao = validos.sort((a, b) => (b.score - a.score) || (a.preco_por_kg - b.preco_por_kg))[0];

      resultados.push({
        id,
        supermercado: "Tenda",
        produto: melhorOpcao.nome,
        preco: melhorOpcao.preco,
        preco_por_kg: melhorOpcao.preco_por_kg
      });
      console.log(`✅ ${melhorOpcao.nome} - R$ ${melhorOpcao.preco.toFixed(2)} (score: ${melhorOpcao.score})`);
    }
  }

  const dir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(resultados, null, 2), "utf-8");

  await browser.close();
  console.log(`📊 Finalizado Hortolândia: ${resultados.length} produtos.`);
}

main().catch(err => console.error("❌ Erro fatal:", err));
