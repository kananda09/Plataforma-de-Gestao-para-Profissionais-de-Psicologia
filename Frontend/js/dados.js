let sessaoAtual = null;

class ErroAPI extends Error {
    constructor(status, mensagem) {
        super(mensagem);
        this.status = status;
    }
}

async function api(caminho, { metodo = "GET", dados, redirecionar = true } = {}) {
    const headers = {};
    if (dados !== undefined) headers["Content-Type"] = "application/json";
    if (metodo !== "GET" && sessaoAtual) headers["X-CSRF-Token"] = sessaoAtual.csrf;
    const resposta = await fetch("/api" + caminho, {
        method: metodo, headers, credentials: "same-origin",
        body: dados === undefined ? undefined : JSON.stringify(dados)
    });
    if (resposta.status === 204) return null;
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
        if (resposta.status === 401 && redirecionar) {
            sessaoAtual = null;
            location.replace("login.html");
        }
        throw new ErroAPI(resposta.status, corpo.erro?.mensagem || "Não foi possível concluir a operação.");
    }
    return corpo;
}

const campo = id => document.getElementById(id);
const valor = id => campo(id).value.trim();
const opcional = id => valor(id) || null;
const rotulo = valor => ({
    ATIVO: "Ativo", INATIVO: "Inativo", BLOQUEADO: "Bloqueado", AGENDADO: "Agendado",
    CONFIRMADO: "Confirmado", CANCELADO: "Cancelado", REALIZADO: "Realizado",
    NAO_COMPARECEU: "Não compareceu", PARTICULAR: "Particular", CONVENIO: "Convênio",
    PRESENCIAL: "Presencial", ONLINE: "Online"
})[valor] || valor;

function formatarData(data) {
    return data ? data.slice(0, 10).split("-").reverse().join("/") : "—";
}

function mensagem(texto = "", erro = true) {
    const elemento = campo("mensagemAPI");
    if (!elemento) return;
    elemento.hidden = !texto;
    elemento.setAttribute("role", erro ? "alert" : "status");
    elemento.textContent = texto;
}

function acao(tarefa) {
    return async evento => {
        evento?.preventDefault();
        const alvo = evento?.submitter || evento?.currentTarget;
        const bloquear = alvo instanceof HTMLButtonElement;
        if (bloquear) alvo.disabled = true;
        mensagem();
        try {
            await tarefa(evento);
        } catch (erro) {
            mensagem(erro instanceof ErroAPI ? erro.message : "Não foi possível comunicar com a API.");
        } finally {
            if (bloquear) alvo.disabled = false;
        }
    };
}

function preencherOpcoes(elemento, registros, label, inicial = "Selecione") {
    elemento.replaceChildren(new Option(inicial, ""), ...registros.map(item => new Option(label(item), item.id)));
}

async function todos(caminho, filtros = {}) {
    const itens = [];
    for (let pagina = 1; ; pagina++) {
        const query = new URLSearchParams({ ...filtros, page: pagina, limit: 100 });
        const lista = await api(caminho + "?" + query);
        itens.push(...lista.dados);
        if (pagina * lista.limite >= lista.total || !lista.dados.length) return itens;
    }
}

function botoes(tabela, executar) {
    tabela.addEventListener("click", acao(evento => {
        const botao = evento.target.closest("button[data-acao]");
        if (!botao || botao.disabled) return;
        botao.disabled = true;
        return Promise.resolve(executar(botao.dataset.acao, botao.dataset.id))
            .finally(() => { botao.disabled = false; });
    }));
}

function botaoTabela(acao, id, titulo) {
    return `<button type="button" class="table-action" data-acao="${acao}" data-id="${escaparHTML(id)}">${titulo}</button>`;
}

// No celular a tabela vira uma lista de cartões. Para isso, cada célula guarda o título da sua coluna.
function rotularCelulas(corpo) {
    const tabela = corpo.closest("table");
    tabela.classList.add("tabela-cartao");
    const titulos = [...tabela.querySelectorAll("thead th")].map(th => th.textContent.trim());
    corpo.querySelectorAll("tr").forEach(linha => {
        [...linha.children].forEach((celula, i) => {
            // A mensagem de "nenhum registro" e a última célula com botões (as ações) ficam sem título
            if (celula.classList.contains("empty")) return;
            if (celula.querySelector("button") && i === linha.children.length - 1) return;
            // Célula vazia (por exemplo, ações que o perfil não tem) também não mostra título
            if (!celula.textContent.trim()) return;
            if (titulos[i]) celula.dataset.label = titulos[i];
        });
    });
}

function tabelaAPI(caminho, colunas, render, { count = "total", situacao, busca = "busca" } = {}) {
    const tabela = campo("tabela");
    const controle = document.createElement("p");
    controle.innerHTML = '<button class="table-action" type="button">Anterior</button> <span></span> <button class="table-action" type="button">Próxima</button>';
    tabela.closest(".table-wrap").after(controle);
    const [anterior, paginaTexto, proxima] = controle.children;
    let pagina = 1;
    let revisao = 0;
    let registros = [];
    async function atualizar() {
        const atual = ++revisao;
        const params = new URLSearchParams({ page: pagina });
        if (campo(busca)?.value.trim()) params.set("q", valor(busca));
        if (situacao && valor(situacao)) params.set("situacao", valor(situacao));
        anterior.disabled = proxima.disabled = true;
        tabela.setAttribute("aria-busy", "true");
        try {
            const lista = await api(caminho + "?" + params);
            if (atual !== revisao) return;
            const paginas = Math.max(1, Math.ceil(lista.total / lista.limite));
            if (pagina > paginas) {
                pagina = paginas;
                return atualizar();
            }
            registros = lista.dados;
            if (campo(count)) campo(count).textContent = lista.total;
            tabela.innerHTML = registros.map(render).join("") ||
                `<tr><td class="empty" colspan="${colunas}">Nenhum registro encontrado.</td></tr>`;
            rotularCelulas(tabela);
            paginaTexto.textContent = `Página ${pagina} de ${paginas}`;
            anterior.disabled = pagina <= 1;
            proxima.disabled = pagina >= paginas;
        } finally {
            if (atual === revisao) tabela.removeAttribute("aria-busy");
        }
    }
    const recarregar = acao(() => { pagina = 1; return atualizar(); });
    let espera;
    campo(busca)?.addEventListener("input", () => {
        clearTimeout(espera);
        espera = setTimeout(recarregar, 250);
    });
    if (situacao) campo(situacao).addEventListener("change", recarregar);
    anterior.onclick = () => acao(() => { pagina--; return atualizar(); })();
    proxima.onclick = () => acao(() => { pagina++; return atualizar(); })();
    return { atualizar, registro: id => registros.find(item => item.id === id) };
}
