const NOMES_LOJAS = {
  goodbom: "Goodbom",
  tenda: "Tenda",
  arena: "Arena",
  savegnago: "Savegnago",
  atacadao: "Atacadão",
  carrefour: "Carrefour",
  covabra: "Covabra",
  enxuto: "Enxuto",
  giga: "Giga",
  paguemenos: "Pague Menos"
};

function formatarNomeLoja(chave) {
  const k = String(chave || "").toLowerCase();
  if (NOMES_LOJAS[k]) return NOMES_LOJAS[k];
  return k.charAt(0).toUpperCase() + k.slice(1);
}

async function carregarDados() {
  const resultadoDiv = document.getElementById("resultado");
  const selectCidade = document.getElementById("selectCidade");
  const subtitulo = document.getElementById("subtitulo-cidade");

  if (!resultadoDiv) return;

  const cidade = selectCidade?.value === "campinas" ? "campinas" : "hortolandia";
  resultadoDiv.innerHTML = '<div style="text-align:center; padding:50px;">Carregando preços...</div>';

  if (subtitulo) {
    subtitulo.innerText = cidade === "campinas" ? "Campinas - SP" : "Hortolândia - SP";
  }

  const jsonFile = cidade === "campinas" ? "compare_campinas.json" : "compare_hortolandia.json";
  const filePath = `./prices/${jsonFile}`;

  try {
    const response = await fetch(filePath);
    if (!response.ok) throw new Error("Arquivo não encontrado");

    const data = await response.json();
    const produtosBase = Array.isArray(data.produtos) ? data.produtos : [];

    if (produtosBase.length === 0) {
      resultadoDiv.innerHTML = '<div class="card-destaque">⚠️ Nenhum produto encontrado para esta cidade.</div>';
      return;
    }

    const toNumber = v => {
      if (v == null) return 0;
      const n = parseFloat(v.toString().replace(",", ".").replace(/[^0-9.\-]/g, ""));
      return Number.isFinite(n) ? n : 0;
    };

    // Identifica as chaves das lojas e ignora lojas sem dados válidos
    const lojasChaves = Object.keys(produtosBase[0] || {}).filter(k => {
      if (["id", "mais_barato", "produto", "preco", "preco_por_kg"].includes(k)) return false;
      if (k === "giga") return false; // Para ativar Giga, apague essa linha

      const labelBusca = ("encontrados" + k).toLowerCase();
      const chaveRealNoJson = Object.keys(data).find(prop => prop.toLowerCase() === labelBusca);
      const encontradosQtd = chaveRealNoJson ? toNumber(data[chaveRealNoJson]) : 0;
      const temItemValido = produtosBase.some(p => toNumber(p[k]?.preco_por_kg) > 0);

      return encontradosQtd > 0 || temItemValido;
    });

    if (lojasChaves.length < 2) {
      resultadoDiv.innerHTML = '<div class="card-destaque">⚠️ Mercados insuficientes com dados válidos para comparação.</div>';
      return;
    }

    // ✅ FILTRAGEM: Produtos presentes em PELO MENOS 2 lojas ativas com preço por Kg/L > 0
    const produtosComuns = produtosBase.filter(p => {
      const lojasComProduto = lojasChaves.filter(loja => toNumber(p[loja]?.preco_por_kg) > 0);
      return lojasComProduto.length >= 2;
    });

    if (produtosComuns.length === 0) {
      resultadoDiv.innerHTML = '<div class="card-destaque">⚠️ Nenhum produto em comum entre os mercados para comparação.</div>';
      return;
    }

    // --- CÁLCULO DO RANKING POR KG/L ---
    const ranking = lojasChaves.map(chave => {
      const somaCestaComum = produtosComuns.reduce((acc, p) => {
        const valorKg = toNumber(p[chave]?.preco_por_kg);
        return acc + (valorKg > 0 ? valorKg : 0);
      }, 0);

      const itensNaLoja = produtosComuns.filter(p => toNumber(p[chave]?.preco_por_kg) > 0).length;

      const labelBusca = ("encontrados" + chave).toLowerCase();
      const chaveRealNoJson = Object.keys(data).find(k => k.toLowerCase() === labelBusca);
      const totalIndividual = chaveRealNoJson ? toNumber(data[chaveRealNoJson]) : 0;

      return {
        id: chave,
        nomeExibicao: formatarNomeLoja(chave),
        total: somaCestaComum,
        comprados: itensNaLoja,
        encontrados: totalIndividual
      };
    });

    // ✅ ORDENAÇÃO PELO MENOR TOTAL (QUEM TEM O KG MAIS BARATO)
    ranking.sort((a, b) => a.total - b.total);

    const vencedor = ranking[0];
    const maisBaratoKey = vencedor.id;
    const maisBaratoName = vencedor.nomeExibicao;

    // ✅ 1. TABELA DE RANKING (Total por Kg/L)
    const tabelaTotais = `
      <div class="titulo-sessao">
        <h2>Ranking: Itens em Comum (2+ mercados)</h2>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:15%">Pos.</th>
            <th style="width:40%; text-align:left;">Mercado</th>
            <th style="width:30%">Total (Kg/L)</th>
            <th style="width:15%">Itens</th>
          </tr>
        </thead>
        <tbody>
          ${ranking.map((loja, index) => `
            <tr class="${index === 0 ? "mais-barato" : ""}">
              <td>${index + 1}º</td>
              <td style="text-align:left;"><strong>${loja.nomeExibicao}</strong></td>
              <td>R$ ${loja.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
              <td style="font-size: 0.9em; color: #666;">${loja.comprados} / ${loja.encontrados}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;

    const ultimaAtt = data.ultimaAtualizacao || "Data não disponível";
    const cardDestaque = `
      <div class="card-destaque">
        <span class="vencedor-nome">🏆 Líder em Economia: ${maisBaratoName}</span>
        <span class="total-produtos">Cesta comparada: <strong>${produtosComuns.length} produtos em 2+ mercados</strong></span>
      </div>
      <div class="titulo-sessao">
        <h2>Melhores ofertas da cesta: ${maisBaratoName}</h2>
        <span class="data-atualizacao">Atualizado em: ${ultimaAtt}</span>
      </div>
    `;

    const listaProdutos = `
      <ul>
        ${produtosComuns
          .filter(p => toNumber(p[maisBaratoKey]?.preco_por_kg) > 0)
          .map(p => {
            const item = p[maisBaratoKey];
            const nomeProduto = item.nome || item.produto || item.titulo || "Produto sem nome";
            return `
              <li class="item">
                <strong>${nomeProduto}</strong>
                <div class="preco-container">
                  <span class="preco">R$ ${toNumber(item.preco).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                  <span class="valor-emb" style="color: #2e7d32; font-weight: bold;">Kg/L: R$ ${toNumber(item.preco_por_kg).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                </div>
              </li>`;
          }).join("")}
      </ul>
    `;

    resultadoDiv.innerHTML = tabelaTotais + cardDestaque + listaProdutos;
  } catch (err) {
    console.error("Erro ao carregar dados:", err);
    resultadoDiv.innerHTML = `
      <div style="padding:40px; text-align:center;">
        <div style="font-size:50px">🔍</div>
        <p>Erro ao processar dados de <b>${cidade.toUpperCase()}</b>.</p>
      </div>`;
  }
}

document.getElementById("selectCidade")?.addEventListener("change", carregarDados);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(err => console.log("Erro SW:", err));
  });
}

carregarDados();
