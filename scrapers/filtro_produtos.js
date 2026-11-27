const PALAVRAS_IGNORADAS = new Set([
  "de", "da", "do", "das", "dos", "com", "sem", "para", "por", "tipo", "em",
  "un", "und", "unidade", "unidades", "pct", "pacote", "bandeja", "saco", "caixa",
  "a", "e", "o", "os", "as", "um", "uma", "1", "2", "3", "5", "10", "50", "100",
  "anos", "ano", "litro", "litros", "kg", "g", "ml", "l", "1l", "5l", "5kg", "10l", "50l", "100l"
]);

const EQUIVALENCIAS = {
  americano: ["americana", "americano"],
  americana: ["americana", "americano"],
  sache: ["sache", "pouch"],
  saches: ["sache", "pouch"],
  pouch: ["sache", "pouch"],
  flocao: ["flocao", "flocos", "milho"],
  bisteca: ["bisteca", "costeleta"],
  suina: ["suina", "suino", "porco"],
  porco: ["suina", "suino", "porco"],
  mussarela: ["mussarela", "mozarela", "mucarela"],
  mandioquinha: ["mandioquinha", "batata baroa", "mandioca salsa"]
};

const BLOQUEIOS_POR_CATEGORIA = [
  {
    gatilho: /\b(limao|laranja|uva|mamao|banana|mexerica|pessego|goiaba|morango|abacaxi|caju|acerola)\b/,
    proibido: /\b(refrigerante|agua|suco|nectar|cha|iogurte|polpa|sorvete|bala|chiclete|sabonete|detergente|limpador)\b/
  },
  {
    gatilho: /\b(batata|cebola|tomate|pimentao|vagem|abobrinha|beterraba|cenoura|chuchu|mandioquinha|cheiro verde|alface|repolho|alho|mandioca)\b/,
    proibido: /\b(refrigerante|suco|cha|tempero pronto|salgadinho|chips)\b/
  },
  {
    gatilho: /\balgodao\b/,
    proibido: /\b(doce|polimento|automotivo)\b/
  },
  {
    gatilho: /\b(sache|areia)\b.*\bgatos?\b|\bgatos?\b.*\b(sache|areia)\b/,
    proibido: /\b(caes|cachorro|cao|racao seca)\b/
  }
];

function normalizarTexto(txt) {
  if (!txt) return "";
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizar(txt) {
  return normalizarTexto(txt)
    .split(" ")
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !PALAVRAS_IGNORADAS.has(t));
}

function raizSimples(palavra) {
  if (palavra.length > 5 && palavra.endsWith("s")) return palavra.slice(0, -1);
  if (palavra.length > 6 && palavra.endsWith("ao")) return palavra.slice(0, -2);
  return palavra;
}

function tokenCompativel(tokBusca, nomeTokensArray) {
  const variacoes = EQUIVALENCIAS[tokBusca] || [tokBusca];
  return variacoes.some(variacao => {
    const raiz = raizSimples(variacao);
    return nomeTokensArray.some(
      nTok => nTok === variacao || nTok.startsWith(raiz) || raiz.startsWith(nTok)
    );
  });
}

function avaliarCandidato(termoBusca, nomeProduto) {
  const termoNorm = normalizarTexto(termoBusca);
  const nomeNorm = normalizarTexto(nomeProduto);
  if (!termoNorm || !nomeNorm) return { valido: false, score: -999, motivo: "vazio" };

  const pedeSuina = /\b(suin[oa]|porco|lombo|pernil|costelinha|bacon|bisteca)\b/.test(termoNorm);
  const temSuina = /\b(suin[oa]|porco|lombo|pernil|costelinha)\b/.test(nomeNorm);
  if (!pedeSuina && temSuina) {
    return { valido: false, score: -999, motivo: "desvio_suina" };
  }

  for (const regra of BLOQUEIOS_POR_CATEGORIA) {
    if (regra.gatilho.test(termoNorm) && regra.proibido.test(nomeNorm)) {
      return { valido: false, score: -999, motivo: "categoria_incompativel" };
    }
  }

  const tokensBusca = tokenizar(termoNorm);
  const tokensNomeArray = tokenizar(nomeNorm);
  if (tokensBusca.length === 0) return { valido: true, score: 10, motivo: "ok" };

  const primeiroToken = tokensBusca[0];
  if (!tokenCompativel(primeiroToken, tokensNomeArray)) {
    return { valido: false, score: -500, motivo: `sem_principal(${primeiroToken})` };
  }

  let acertos = 15;
  let faltantes = 0;

  for (let i = 1; i < tokensBusca.length; i++) {
    if (tokenCompativel(tokensBusca[i], tokensNomeArray)) {
      acertos += 12;
    } else {
      faltantes++;
    }
  }

  if (tokensBusca.length >= 2 && faltantes === tokensBusca.length - 1) {
    return { valido: false, score: -200, motivo: "sem_termos_secundarios" };
  }

  let score = acertos - faltantes * 4;
  if (nomeNorm.includes(termoNorm)) score += 15;
  if (/\bzero\b/.test(termoNorm) && /\bzero\b/.test(nomeNorm)) score += 15;

  if (
    /\b(congelad[oa]|empanad[oa]|temperad[oa]|organico|light|integral)\b/.test(nomeNorm) &&
    !/\b(congelad[oa]|empanad[oa]|temperad[oa]|organico|light|integral)\b/.test(termoNorm)
  ) {
    score -= 6;
  }

  return { valido: true, score, motivo: "ok" };
}

module.exports = { avaliarCandidato, normalizarTexto };
