const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");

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
  const matchKg = n.match(/(\d+[.,]?\d*)\s*kg\b/);
  if (matchKg) return parseFloat(matchKg[1].replace(",", ".")) || 1;
  const matchG = n.match(/(\d+[.,]?\d*)\s*g\b/);
  if (matchG) return (parseFloat(matchG[1].replace(",", ".")) || 1000) / 1000;
  const matchL = n.match(/(\d+[.,]?\d*)\s*l\b/);
  if (matchL) return parseFloat(matchL[1].replace(",", ".")) || 1;
  const matchMl = n.match(/(\d+[.,]?\d*)\s*ml\b/);
  if (matchMl) return (parseFloat(matchMl[1].replace(",", ".")) || 1000) / 1000;
  return 1;
}

function parsePrecoBR(raw) {
  if (!raw) return 0;
  // Remove sufixos como "/kg", "/un", "de:", "por:"
  const semUnidade = raw.replace(/\/(kg|g|ml|l|un|und)\b/gi, " ");
  const match = semUnidade.match(/(\d{1,4}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/);
  if (!match) return 0;
  const numStr = match[1].replace(/\./g, "").replace(",", ".");
  const val = parseFloat(numStr);
  return Number.isFinite(val) ? val : 0;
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

  if (!fs.existsSync(produtosTxtPath)) {
    console.error(`❌ products.txt não encontrado em: ${produtosTxtPath}`);
    await browser.close();
    return;
  }

  const linhasProdutos = fs
    .readFileSync(produtosTxtPath, "utf-8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));

  console.log(`📋 Total de produtos ativos na lista: ${linhasProdutos.length}`);

  try {
    console.log(`🌐 Acessando página base: ${HOME_URL}`);
    const homeResp = await page.goto(HOME_URL, {
      waitUntil: "domcontentloaded",
      timeout: 45000
    });
    const homeStatus = homeResp ? homeResp.status() : "sem_resposta";
    console.log(`🏠 Home carregada | Status: ${homeStatus} | URL: ${page.url()} | Título: "${await page.title()}"`);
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

      console.log(`\n🔍 [${index + 1}/${linhasProdutos.length}] [GoodBom] Buscando: "${termoParaBusca}"`);

      let statusHttp = "sem_resposta";
      try {
        const resp = await page.goto(searchUrl, {
          waitUntil: "domcontentloaded",
          timeout: 45000
        });
        statusHttp = resp ? resp.status() : "sem_resposta";

        await page.waitForFunction(
          () => /R\$\s*\d/.test(document.body?.innerText || ""),
          { timeout: 15000 }
        ).catch(() => {});

        await page.mouse.wheel({ deltaY: 600 });
        await new Promise(r => setTimeout(r, 1200));
      } catch (e) {
        console.log(`⚠️ [LOG] Erro/timeout em "${termoParaBusca}" (HTTP ${statusHttp}): ${e.message}`);
        continue;
      }

      const diagnostico = await page.evaluate(() => {
        // 1. Tenta estrutura styled-components vista no HTML do produto
        const nomesStyled = Array.from(
          document.querySelectorAll('[class*="sc-e4e983dc-1"], span.product-name, [class*="product-name"], [class*="productName"]')
        );

        const vistos = new Set();
        const extraidos = [];

        for (const elNome of nomesStyled) {
          const nome = (elNome.innerText || elNome.textContent || "").trim();
          if (!nome || nome.length < 3 || vistos.has(nome)) continue;

          const card =
            elNome.closest('[class*="sc-8c2b9d10-4"]') ||
            elNome.closest("li") ||
            elNome.closest('[class*="product-item"]') ||
            elNome.closest('[class*="product-card"]') ||
            elNome.closest('[class*="product"]') ||
            elNome.parentElement?.parentElement?.parentElement ||
            elNome.parentElement?.parentElement ||
            document.body;

          const precoAtualEl =
            card.querySelector('[class*="sc-e6ae8c7a-1"]') ||
            card.querySelector("span.price") ||
            card.querySelector(".sale-price") ||
            card.querySelector('[class*="best-price"]') ||
            card.querySelector('[class*="selling-price"]') ||
            card.querySelector('[class*="price"]');

          let precoTxt = "";
          if (precoAtualEl) {
            const clone = precoAtualEl.cloneNode(true);
            clone.querySelectorAll(".unit").forEach(u => u.remove());
            precoTxt = (clone.innerText || clone.textContent || "").trim();
          }

          if (!precoTxt || !/\d/.test(precoTxt)) {
            const linhas = (card.innerText || "").split("\n").map(s => s.trim()).filter(Boolean);
            const linhaPreco = linhas.find(l => /R\$\s*\d/.test(l) && !/subtotal/i.test(l));
            if (linhaPreco) precoTxt = linhaPreco;
          }

          if (precoTxt) {
            vistos.add(nome);
            extraidos.push({ nome, precoTxt, origem: "seletor_estruturado" });
          }
          if (extraidos.length >= 15) break;
        }

        // 2. Fallback caso o site use outra estrutura de card na busca
        if (extraidos.length === 0) {
          const todos = Array.from(document.querySelectorAll("div, li, article, a, section"));
          const candidatosCards = todos.filter(el => {
            const txt = (el.innerText || "").trim();
            if (!txt || txt.length < 10 || txt.length > 350) return false;
            if (!/R\$\s*\d{1,4}[.,]\d{2}/.test(txt)) return false;
            if (txt.includes("Gerenciar suas preferências de cookies")) return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 80 && rect.height > 80 && rect.width < 600 && rect.height < 650;
          });

          for (const card of candidatosCards) {
            const linhas = (card.innerText || "").split("\n").map(s => s.trim()).filter(Boolean);
            const matchPreco = (card.innerText || "").match(/R\$\s*\d{1,4}[.,]\d{2}/);
            if (!matchPreco) continue;

            const nomeCandidato = linhas
              .filter(l => !l.includes("R$") && !/^\+$/.test(l) && l.length >= 4 && !/cookies/i.test(l))
              .sort((a, b) => b.length - a.length)[0];

            if (!nomeCandidato) continue;
            const chave = `${nomeCandidato}__${matchPreco[0]}`;
            if (vistos.has(chave)) continue;

            vistos.add(chave);
            extraidos.push({ nome: nomeCandidato, precoTxt: matchPreco[0], origem: "fallback_card" });
            if (extraidos.length >= 15) break;
          }
        }

        return {
          urlAtual: window.location.href,
          nomesStyledCount: nomesStyled.length,
          extraidos
        };
      });

      console.log(
        `📊 [LOG] HTTP: ${statusHttp} | NomesEncontrados: ${diagnostico.nomesStyledCount} | Extraídos: ${diagnostico.extraidos.length}`
      );

      const motivosRejeicao = [];
      const filtrados = diagnostico.extraidos
        .map(item => {
          const preco = parsePrecoBR(item.precoTxt);
          const pesoKg = extrairPeso(item.nome);
          return {
            nome: item.nome,
            precoTxt: item.precoTxt,
            origem: item.origem,
            preco,
            peso_kg: pesoKg
          };
        })
        .filter(item => {
          if (item.preco <= 0) {
            motivosRejeicao.push(`preco_zero(nome="${item.nome}", raw="${item.precoTxt}", orig=${item.origem})`);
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
          
