const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");

// ✅ CORREÇÃO DE CAMINHO: Sobe dois níveis para achar a raiz
const produtosTxtPath = path.resolve(__dirname, "..", "..", "products.txt");
const outDir = path.resolve(__dirname, "..", "..", "docs", "prices");
const HOME_URL = "https://www.goodbom.com.br/hortolandia";

function normalizar(txt) {
  if (!txt) return "";
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extrairPeso(nome) {
  const n = nome.toLowerCase();
  const matchG = n.match(/(\d+[.,]?\d*)\s*g\b/);
  if (matchG) return (parseFloat(matchG[1].replace(",", ".")) || 1000) / 1000;
  const matchKg = n.match(/(\d+[.,]?\d*)\s*kg\b/);
  if (matchKg) return parseFloat(matchKg[1].replace(",", ".")) || 1;
  const matchMl = n.match(/(\d+[.,]?\d*)\s*ml\b/);
  if (matchMl) return (parseFloat(matchMl[1].replace(",", ".")) || 1000) / 1000;
  const matchL = n.match(/(\d+[.,]?\d*)\s*l\b/);
  if (matchL) return parseFloat(matchL[1].replace(",", ".")) || 1;
  return 1;
}

function avaliarTermo(termoNorm, nomeNorm) {
  const palavras = termoNorm
    .split(" ")
    .filter(w => w.length >= 3 && !["para", "com", "sem", "tipo", "de", "da", "do"].includes(w));

  if (palavras.length === 0) return { ok: true, motivo: "ok" };

  if (
    termoNorm === "limao" &&
    (nomeNorm.includes("refrigerante") ||
      nomeNorm.includes("agua") ||
      nomeNorm.includes("suco") ||
      nomeNorm.includes("cha"))
  ) {
    return { ok: false, motivo: "desvio_limao_bebida" };
  }

  if (
    termoNorm.includes("amido de milho") &&
    (nomeNorm.includes("creme") ||
      nomeNorm.includes("tratamento") ||
      nomeNorm.includes("cabelo") ||
      nomeNorm.includes("skala"))
  ) {
    return { ok: false, motivo: "desvio_amido_cosmetico" };
  }

  if (!termoNorm.includes("suina") && nomeNorm.includes("suina")) {
    return { ok: false, motivo: "desvio_suina" };
  }

  const faltantes = palavras.filter(pal => {
    const base = pal.length > 5 ? pal.slice(0, -1) : pal;
    return !nomeNorm.includes(base);
  });

  if (faltantes.length > 0) {
    return { ok: false, motivo: `sem_palavra(${faltantes.join(",")})` };
  }

  return { ok: true, motivo: "ok" };
}

async function main() {
  console.log("🚀 Iniciando scraper Goodbom...");
  console.log(`📄 products.txt: ${produtosTxtPath}`);
  console.log(`📁 outDir: ${outDir}`);

  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 768 });
  await page.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
  );

  page.on("console", msg => {
    if (msg.type() === "error") {
      console.log(`🖥️ [Browser Console Error]: ${msg.text()}`);
    }
  });

  if (!fs.existsSync(produtosTxtPath)) {
    console.error(`❌ products.txt não encontrado em: ${produtosTxtPath}`);
    await browser.close();
    return;
  }

  // ✅ CORREÇÃO: Lendo as linhas corretamente
  const linhasProdutos = fs
    .readFileSync(produtosTxtPath, "utf-8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));

  console.log(`📋 Total de produtos ativos na lista: ${linhasProdutos.length}`);

  try {
    console.log(`🌐 Acessando página base: ${HOME_URL}`);
    const homeResp = await page.goto(HOME_URL, {
      waitUntil: "networkidle2",
      timeout: 45000
    });
    const homeStatus = homeResp ? homeResp.status() : "sem_resposta";
    const homeUrlFinal = page.url();
    const homeTitle = await page.title();
    console.log(`🏠 Home carregada | Status: ${homeStatus} | URL: ${homeUrlFinal} | Título: "${homeTitle}"`);
  } catch (errHome) {
    console.log(`⚠️ Falha ao carregar página base ${HOME_URL}: ${errHome.message}`);
  }

  const resultado = [];
  let totalEncontrados = 0;

  try {
    for (const [index, produto] of linhasProdutos.entries()) {
      const id = index + 1;
      const termoParaBusca = produto.replace(/\b(kg|g|ml|l)\b/gi, "").replace(/\s+/g, " ").trim();
      const termoNorm = normalizar(termoParaBusca);
      const searchUrl = `${HOME_URL}/busca?q=${encodeURIComponent(termoParaBusca)}`;

      console.log(`\n🔍 [${index + 1}/${linhasProdutos.length}] [GoodBom] Buscando: "${termoParaBusca}" -> ${searchUrl}`);

      let statusHttp = "sem_resposta";
      try {
        const resp = await page.goto(searchUrl, {
          waitUntil: "domcontentloaded",
          timeout: 45000
        });
        statusHttp = resp ? resp.status() : "sem_resposta";

        await page.waitForSelector('span.product-name, [class*="product-name"], [class*="productName"]', {
          timeout: 15000
        }).catch(() => {
          console.log(`⏳ [LOG] Seletor de nome não apareceu em 15s para "${termoParaBusca}"`);
        });

        await page.mouse.wheel({ deltaY: 500 });
        await new Promise(r => setTimeout(r, 1200));
      } catch (e) {
        console.log(`⚠️ [LOG] Erro/timeout na navegação de "${termoParaBusca}" (HTTP ${statusHttp}): ${e.message}`);
        continue;
      }

      const diagnostico = await page.evaluate(() => {
        const spans = Array.from(
          document.querySelectorAll('span.product-name, [class*="product-name"], [class*="productName"]')
        );
        const bodyLen = document.body ? document.body.innerText.length : 0;
        const temRS = document.body ? document.body.innerText.includes("R$") : false;
        const trechoBody = document.body
          ? document.body.innerText.replace(/\s+/g, " ").trim().slice(0, 180)
          : "";

        const vistos = new Set();
        const extraidos = [];

        for (const span of spans) {
          const nome = (span.innerText || span.textContent || "").trim();
          if (!nome || nome.length < 3 || vistos.has(nome)) continue;

          const card =
            span.closest("li") ||
            span.closest('[class*="product-item"]') ||
            span.closest('[class*="product-card"]') ||
            span.closest('[class*="product"]') ||
            span.parentElement?.parentElement ||
            span.closest("a") ||
            span.parentElement;

          const precoEl =
            card?.querySelector("span.price") ||
            card?.querySelector(".sale-price") ||
            card?.querySelector('[class*="best-price"]') ||
            card?.querySelector('[class*="selling-price"]') ||
            card?.querySelector('[class*="price"]');

          let precoTxt = (precoEl?.innerText || precoEl?.textContent || "").trim();
          let origemPreco = precoEl ? "seletor" : "nenhum";

          if (!precoTxt || !/\d/.test(precoTxt)) {
            const textoCard = card?.innerText || "";
            const matchRS = textoCard.match(/R\$\s*\d{1,4}[.,]\d{2}/);
            if (matchRS) {
              precoTxt = matchRS[0];
              origemPreco = "regex_card";
            } else {
              precoTxt = "0";
            }
          }

          vistos.add(nome);
          extraidos.push({ nome, precoTxt, origemPreco });

          if (extraidos.length >= 15) break;
        }

        return {
          urlAtual: window.location.href,
          titulo: document.title,
          totalCandidatos: spans.length,
          bodyLen,
          temRS,
          trechoBody,
          extraidos
        };
      });

      console.log(
        `📊 [LOG] HTTP: ${statusHttp} | URL: ${diagnostico.urlAtual} | Candidatos: ${diagnostico.totalCandidatos} | Extraídos: ${diagnostico.extraidos.length} | temR$: ${diagnostico.temRS}`
      );

      if (diagnostico.extraidos.length === 0) {
        console.log(`🧾 [LOG] Trecho body (${diagnostico.bodyLen} chars): "${diagnostico.trechoBody}"`);
      }

      const motivosRejeicao = [];
      const filtrados = diagnostico.extraidos
        .map(item => {
          const pTxt = item.precoTxt
            .replace(/R\$/gi, "")
            .replace(/\s+/g, "")
            .replace(/\.(?=\d{3}(?:,|$))/g, "")
            .replace(",", ".")
            .replace(/[^\d.]/g, "");
          return {
            nome: item.nome,
            precoTxt: item.precoTxt,
            origemPreco: item.origemPreco,
            preco: parseFloat(pTxt) || 0,
            peso_kg: extrairPeso(item.nome)
          };
        })
        .filter(item => {
          if (item.preco <= 0) {
            motivosRejeicao.push(`preco_zero(nome="${item.nome}", raw="${item.precoTxt}", orig=${item.origemPreco})`);
            return false;
          }
          const nomeNorm = normalizar(item.nome);
          const check = avaliarTermo(termoNorm, nomeNorm);
          if (!check.ok) {
            motivosRejeicao.push(`${check.motivo}(nome="${item.nome}", preco=${item.preco})`);
            return false;
          }
          return true;
        });

      if (filtrados.length > 0) {
        const maisBarato = filtrados
          .map(item => ({
            ...item,
            preco_por_kg: parseFloat((item.preco / item.peso_kg).toFixed(2))
          }))
          .sort((a, b) => a.preco_por_kg - b.preco_por_kg)[0];

        totalEncontrados++;
        resultado.push({
          id,
          supermercado: "Goodbom",
          produto: maisBarato.nome,
          preco: maisBarato.preco,
          preco_por_kg: maisBarato.preco_por_kg
        });

        console.log(`✅ ${maisBarato.nome} - R$ ${maisBarato.preco.toFixed(2)} (kg/L: R$ ${maisBarato.preco_por_kg.toFixed(2)})`);
      } else {
        const amostraRejeicao = motivosRejeicao.slice(0, 5).join(" | ");
        console.log(
          `⚠️ Nenhum item válido para "${termoParaBusca}" | rejeitados: ${motivosRejeicao.length} | amostra: ${amostraRejeicao || "nenhuma"}`
        );
      }
    }

    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    fs.writeFileSync(
      path.join(outDir, "prices_goodbom.json"),
      JSON.stringify(resultado, null, 2),
      "utf-8"
    );

    console.log(`\n📊 Finalizado GoodBom: ${totalEncontrados}/${linhasProdutos.length}`);
  } catch (err) {
    console.error("❌ Erro fatal GoodBom:", err.message);
  } finally {
    await browser.close();
  }
}

main();
      
