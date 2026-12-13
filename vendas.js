/* ==========================================================================
   Resolume Plugins Lab — licenças e vendas
   --------------------------------------------------------------------------
   Toda a configuração da loja vive no bloco LOJA abaixo.
   O resto do arquivo é a lógica de ativação — não precisa mexer.

   Como funciona:
   - O site é estático (GitHub Pages), então quem entrega o arquivo pago é a
     plataforma de venda (Gumroad / Lemon Squeezy). Ela manda um e-mail com a
     chave de licença depois do pagamento aprovado.
   - Esta página só CONFIRMA a chave junto à plataforma e libera os atalhos.
   - Não existe link fixo de download pago: nem burlando o JS daqui alguém
     consegue o arquivo, porque o arquivo não está neste site.
   ========================================================================== */

const LOJA = {
  /* "gumroad" | "lemonsqueezy" | "custom" */
  provedor: "gumroad",

  /* Link de checkout — é o href de todo botão com atributo data-checkout. */
  checkout: "https://leandrosantos35.gumroad.com/l/fntafj",

  /* Preço mostrado na página. É só texto: quem cobra é o Gumroad.
     Se mudar o preço lá, mude aqui também. */
  preco: "R$ 9,90",

  /* Página da biblioteca do comprador (onde ficam os arquivos comprados). */
  biblioteca: "https://gumroad.com/library",

  /* GUMROAD: painel do produto → "Share" → Product ID (não é o link).
     Ex.: abcdEFGH12345678 */
  gumroadProductId: "",

  /* LEMON SQUEEZY: URL do checkout (https://suasloja.lemonsqueezy.com/checkout/buy/UUID)
     e o ID da loja só é necessário para ativar em máquinas. */
  lemonCheckout: "",

  /* Opcional: seu próprio proxy (Cloudflare Worker). Se preenchido, tem
     prioridade sobre tudo — útil se o navegador bloquear por CORS. */
  proxy: "",

  /* Quantas máquinas a licença pode ativar (só vale no Lemon Squeezy) */
  ativacoesMax: 2
};

const CHAVE_STORAGE = "rpl:licenca";

/* ---------------------------------------------------------------- utilidades */

class ErroLicenca extends Error {}

const normalizarChave = (v) =>
  String(v || "").trim().toUpperCase().replace(/[\s\u00AD]+/g, "");

function lerLicenca() {
  try {
    const bruto = localStorage.getItem(CHAVE_STORAGE);
    if (!bruto) return null;
    const dados = JSON.parse(bruto);
    return dados && dados.chave ? dados : null;
  } catch {
    return null;
  }
}

function gravarLicenca(dados) {
  localStorage.setItem(CHAVE_STORAGE, JSON.stringify(dados));
}

function apagarLicenca() {
  localStorage.removeItem(CHAVE_STORAGE);
}

function nomeDaMaquina() {
  const ua = navigator.userAgent;
  const so = /Windows/i.test(ua) ? "Windows"
    : /Mac OS/i.test(ua) ? "macOS"
    : /Android/i.test(ua) ? "Android"
    : /iPhone|iPad/i.test(ua) ? "iOS"
    : /Linux/i.test(ua) ? "Linux" : "Dispositivo";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  return `${so} · ${nav}`;
}

/* Mensagens de erro vindas das plataformas, em português. */
function traduzirErro(msg = "") {
  const m = String(msg).toLowerCase();
  if (/not found|does not exist|invalid/.test(m))
    return "Chave não encontrada. Confira o e-mail da compra e copie a chave inteira.";
  if (/usage limit|activation limit|reached/.test(m))
    return `Essa chave já atingiu o limite de ${LOJA.ativacoesMax} máquinas. Desative em outra máquina ou fale comigo.`;
  if (/refunded|chargeback|disputed/.test(m))
    return "Esta compra foi reembolsada ou contestada. Se acha que é engano, me chama.";
  if (!msg) return "Não foi possível validar a chave agora. Tente de novo em instantes.";
  return msg;
}

/* --------------------------------------------------------------- validação */

async function verificarLicenca(chaveBruta) {
  const chave = normalizarChave(chaveBruta);
  if (chave.length < 6) {
    throw new ErroLicenca("Essa chave parece curta demais. Copie exatamente o que veio no e-mail.");
  }

  if (LOJA.proxy) return viaProxy(chave);
  if (LOJA.provedor === "lemonsqueezy") return viaLemon(chave);
  return viaGumroad(chave);
}

async function viaGumroad(chave) {
  if (!LOJA.gumroadProductId) {
    throw new ErroLicenca("A loja ainda não está configurada: falta o Product ID no arquivo vendas.js.");
  }
  const corpo = new URLSearchParams({
    product_id: LOJA.gumroadProductId,
    license_key: chave
  });
  const resposta = await fetch("https://api.gumroad.com/v2/licenses/verify", {
    method: "POST",
    headers: { Accept: "application/json" },
    body: corpo
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok || !dados.success) {
    throw new ErroLicenca(traduzirErro(dados.message));
  }
  const compra = dados.purchase || {};
  if (compra.refunded || compra.chargebacked || compra.disputed) {
    throw new ErroLicenca(traduzirErro("refunded"));
  }
  return {
    chave,
    email: compra.email || "",
    produto: compra.product_name || "Resolume Plugins Lab — Pro",
    em: Date.now(),
    instancia: ""
  };
}

async function viaLemon(chave) {
  const resposta = await fetch("https://api.lemonsqueezy.com/v1/licenses/activate", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json"
    },
    body: new URLSearchParams({
      license_key: chave,
      instance_name: nomeDaMaquina()
    })
  });
  const dados = await resposta.json().catch(() => ({}));
  const ok = dados.activated === true || dados.valid === true;
  if (!ok) throw new ErroLicenca(traduzirErro(dados.error));
  const meta = dados.meta || {};
  return {
    chave,
    email: meta.customer_email || "",
    produto: meta.product_name || "Resolume Plugins Lab — Pro",
    em: Date.now(),
    instancia: (dados.instance && dados.instance.id) || ""
  };
}

async function viaProxy(chave) {
  const resposta = await fetch(LOJA.proxy, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ chave })
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok || !dados.ok) {
    throw new ErroLicenca(traduzirErro(dados.erro || dados.message));
  }
  return {
    chave,
    email: dados.email || "",
    produto: dados.produto || "Resolume Plugins Lab — Pro",
    em: Date.now(),
    instancia: dados.instancia || ""
  };
}

/* Desativa a máquina no Lemon Squeezy (para liberar vaga no limite). */
async function desativarNoServidor(dados) {
  if (LOJA.provedor !== "lemonsqueezy" || !dados || !dados.instancia) return;
  try {
    await fetch("https://api.lemonsqueezy.com/v1/licenses/deactivate", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: new URLSearchParams({
        license_key: dados.chave,
        instance_id: dados.instancia
      })
    });
  } catch {
    /* silencioso: o importante é sair daqui */
  }
}

/* ------------------------------------------------------------------- estado */

function aplicarEstado() {
  const licenca = lerLicenca();
  const ativo = Boolean(licenca);

  document.body.classList.toggle("tem-licenca", ativo);
  document.querySelectorAll("[data-licenca-email]").forEach((el) => {
    el.textContent = licenca && licenca.email ? licenca.email : "—";
  });
  document.querySelectorAll("[data-licenca-produto]").forEach((el) => {
    el.textContent = licenca && licenca.produto ? licenca.produto : "—";
  });

  /* Botões de checkout */
  const checkout = LOJA.provedor === "lemonsqueezy" && LOJA.lemonCheckout
    ? LOJA.lemonCheckout
    : LOJA.checkout;
  document.querySelectorAll("[data-checkout]").forEach((el) => {
    if (checkout) el.setAttribute("href", checkout);
    el.setAttribute("rel", "noopener");
    el.setAttribute("target", "_blank");
  });

  /* Link da versão Pro: só aponta para o arquivo quando há licença */
  document.querySelectorAll("[data-pro-download]").forEach((el) => {
    const destino = el.getAttribute("data-pro-download") || LOJA.biblioteca;
    if (ativo && destino) {
      el.setAttribute("href", destino);
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener");
      el.classList.add("liberado");
    } else {
      el.setAttribute("href", "acesso.html");
      el.removeAttribute("target");
      el.classList.remove("liberado");
    }
  });

  /* Preço vindo da configuração */
  document.querySelectorAll("[data-preco]").forEach((el) => {
    if (LOJA.preco) el.textContent = LOJA.preco;
  });

  return licenca;
}

async function ativarChave(chave) {
  const dados = await verificarLicenca(chave);
  gravarLicenca(dados);
  aplicarEstado();
  return dados;
}

async function sair() {
  await desativarNoServidor(lerLicenca());
  apagarLicenca();
  aplicarEstado();
}

/* ------------------------------------------------------------------- páginas */

/* Página de ativação (acesso.html) */
function iniciarPaginaAcesso() {
  const form = document.getElementById("formLicenca");
  if (!form) return;

  const campo = document.getElementById("campoLicenca");
  const status = document.getElementById("statusLicenca");
  const botao = document.getElementById("botaoAtivar");
  const boxAtiva = document.getElementById("licencaAtiva");
  const boxInativa = document.getElementById("licencaInativa");

  const mostrarStatus = (texto, tipo) => {
    status.textContent = texto || "";
    status.dataset.tipo = tipo || "";
  };

  const atualizarTelas = () => {
    const licenca = lerLicenca();
    const ativo = Boolean(licenca);
    boxAtiva.hidden = !ativo;
    boxInativa.hidden = ativo;
    if (ativo) mostrarStatus("Licença ativa nesta máquina.", "ok");
    else mostrarStatus("");
  };

  /* Atalho: acesso.html?chave=XXXX (o link do e-mail pode vir assim) */
  const daUrl = new URLSearchParams(window.location.search).get("chave")
    || new URLSearchParams(window.location.search).get("key");
  if (daUrl && !lerLicenca()) campo.value = normalizarChave(daUrl);

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const chave = campo.value;
    botao.disabled = true;
    botao.textContent = "Verificando...";
    mostrarStatus("Falando com a plataforma de pagamento...", "");
    try {
      const dados = await ativarChave(chave);
      mostrarStatus(`Licença confirmada${dados.email ? " para " + dados.email : ""}. Bom show!`, "ok");
      campo.value = "";
      atualizarTelas();
    } catch (erro) {
      mostrarStatus(erro.message || "Não foi possível validar essa chave.", "erro");
    } finally {
      botao.disabled = false;
      botao.textContent = "Ativar licença";
    }
  });

  const botaoSair = document.getElementById("botaoSair");
  if (botaoSair) {
    botaoSair.addEventListener("click", async () => {
      await sair();
      mostrarStatus("Licença removida desta máquina.", "ok");
      atualizarTelas();
      mostrarStatus("Licença removida desta máquina.", "ok");
    });
  }

  atualizarTelas();
}

document.addEventListener("DOMContentLoaded", () => {
  aplicarEstado();
  iniciarPaginaAcesso();
});

/* Exposto para debug no console */
window.RPL = { LOJA, verificarLicenca, ativarChave, sair, lerLicenca, aplicarEstado };
