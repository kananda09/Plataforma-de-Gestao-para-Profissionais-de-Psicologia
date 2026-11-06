

//pode descartar esse codigo, fiz so pra testar as funcionalidades

const CHAVES = {
    usuarios: "aurapsi_usuarios",
    pacientes: "aurapsi_pacientes",
    profissionais: "aurapsi_profissionais",
    agendamentos: "aurapsi_agendamentos",
    log: "aurapsi_auditoria",
    sessao: "aurapsi_usuario_logado"
};

function ler(chave, padrao = []) {
    try {
        return JSON.parse(localStorage.getItem(chave)) ?? padrao;
    } catch {
        return padrao;
    }
}

function gravar(chave, valor) {
    localStorage.setItem(chave, JSON.stringify(valor));
}

function usuarioAtual() {
    try {
        return JSON.parse(localStorage.getItem(CHAVES.sessao));
    } catch {
        return null;
    }
}

function normalizarPerfil(perfil) {
    const p = String(perfil || "").toLowerCase();

    if (p.includes("admin")) return "Administrador";
    if (p.includes("psic")) return "Psicólogo";
    if (p.includes("atend")) return "Atendente";

    return "Paciente";
}

function temAcessoDashboard() {
    return ["Administrador", "Psicólogo"].includes(
        normalizarPerfil(usuarioAtual()?.perfil)
    );
}

function exigirLogin() {
    if (!usuarioAtual()) {
        location.replace("login.html");
        return false;
    }

    return true;
}

function exigirPerfil(perfis) {
    const usuario = usuarioAtual();

    if (!usuario) {
        location.replace("login.html");
        return false;
    }

    if (!perfis.includes(normalizarPerfil(usuario.perfil))) {
        location.replace("acesso-negado.html");
        return false;
    }

    return true;
}

function registrarAcao(acao, detalhe = "") {
    const logs = ler(CHAVES.log);

    logs.unshift({
        id: Date.now(),
        data: new Date().toISOString(),
        usuario: usuarioAtual()?.email || "Sistema",
        acao,
        detalhe
    });

    gravar(CHAVES.log, logs);
}

function iniciarDados() {
    if (!localStorage.getItem(CHAVES.usuarios)) {
        gravar(CHAVES.usuarios, [
            {
                id: 1,
                nome: "Administrador AuraPsi",
                email: "admin@aurapsi.com",
                senha: "123456",
                perfil: "Administrador",
                status: "Ativo"
            },
            {
                id: 2,
                nome: "Psicóloga Demonstração",
                email: "psi@aurapsi.com",
                senha: "123456",
                perfil: "Psicólogo",
                status: "Ativo"
            },
            {
                id: 3,
                nome: "Atendente Demonstração",
                email: "atendente@aurpsi.com",
                senha: "123456",
                perfil: "Atendente",
                status: "Ativo"
            }
        ]);
    }

    [
        CHAVES.pacientes,
        CHAVES.profissionais,
        CHAVES.agendamentos,
        CHAVES.log
    ].forEach(chave => {
        if (!localStorage.getItem(chave)) {
            gravar(chave, []);
        }
    });
}

function listar(tipo) {
    const mapa = {
        usuarios: CHAVES.usuarios,
        pacientes: CHAVES.pacientes,
        profissionais: CHAVES.profissionais,
        agendamentos: CHAVES.agendamentos
    };

    return ler(mapa[tipo] || tipo);
}

function salvarLista(tipo, dados) {
    const mapa = {
        usuarios: CHAVES.usuarios,
        pacientes: CHAVES.pacientes,
        profissionais: CHAVES.profissionais,
        agendamentos: CHAVES.agendamentos
    };

    gravar(mapa[tipo] || tipo, dados);
}

function cadastrar(tipo, dados) {
    const lista = listar(tipo);

    const item = {
        ...dados,
        id: Date.now(),
        status: dados.status || "Ativo",
        criadoEm: new Date().toISOString()
    };

    lista.push(item);
    salvarLista(tipo, lista);

    registrarAcao("Cadastro", tipo);

    return item;
}

function atualizar(tipo, id, alteracoes) {
    const lista = listar(tipo);
    const indice = lista.findIndex(item => item.id === Number(id));

    if (indice === -1) return false;

    lista[indice] = {
        ...lista[indice],
        ...alteracoes
    };

    salvarLista(tipo, lista);
    registrarAcao("Atualização", tipo);

    return true;
}

function excluir(tipo, id) {
    const lista = listar(tipo).filter(
        item => item.id !== Number(id)
    );

    salvarLista(tipo, lista);
    registrarAcao("Exclusão", tipo);
}

function formatarData(valor) {
    if (!valor) return "—";

    const [ano, mes, dia] = valor.split("-");

    return `${dia}/${mes}/${ano}`;
}

function escaparHTML(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[caractere]);
}

function preencherSelect(id, tipo) {
    const elemento = document.getElementById(id);

    if (!elemento) return;

    const itens = listar(tipo).filter(
        item => item.status !== "Inativo" &&
                item.status !== "Bloqueado"
    );

    elemento.innerHTML =
        '<option value="">Selecione...</option>' +
        itens.map(item => `
            <option value="${item.id}">
                ${escaparHTML(item.nome)}
            </option>
        `).join("");
}

function montarMenu(paginaAtiva) {
    const usuario = usuarioAtual();
    const perfil = normalizarPerfil(usuario?.perfil);

    const links = [
        ["inicio", "inicio.html", "⌂", "Início"],

        ...(temAcessoDashboard()
            ? [["dash", "dash.html", "▦", "Dashboard"]]
            : []),

        ["pacientes", "pacientes.html", "♡", "Pacientes"],

        ...(perfil === "Administrador" || perfil === "Atendente"
            ? [["profissionais", "profissionais.html", "✧", "Profissionais"]]
            : []),

        ["agendamentos", "agendamentos.html", "▤", "Agendamentos"],

        ...(perfil === "Administrador"
            ? [
                ["acessos", "acessos.html", "♙", "Usuários e acessos"],
                ["auditoria", "auditoria.html", "◷", "Auditoria"]
            ]
            : [])
    ];

    return `
        <aside class="sidebar">
            <a class="logo" href="inicio.html">aurapsi<span>.</span></a>

            <div class="side-caption">GESTÃO EM PSICOLOGIA</div>

            <nav class="menu">
                ${links.map(([chave, url, icone, nome]) => `
                    <a href="${url}"
                       class="${paginaAtiva === chave ? "active" : ""}">
                        <span>${icone}</span>
                        ${nome}
                    </a>
                `).join("")}
            </nav>

            <div class="sidebar-bottom">
                <div class="user-mini">
                    <span class="avatar">
                        ${escaparHTML((usuario?.nome || "S").charAt(0))}
                    </span>

                    <div>
                        <b>${escaparHTML(usuario?.nome || "Usuário")}</b>
                        <small>${perfil}</small>
                    </div>
                </div>

                <button class="logout" onclick="sair()">
                    ↪ Sair
                </button>
            </div>
        </aside>
    `;
}

function iniciarLayout(pagina, titulo, subtitulo) {
    const layout = document.getElementById("layout");

    if (!layout) return;

    layout.innerHTML = `
        ${montarMenu(pagina)}

        <main class="main">
            <header class="page-header">
                <div>
                    <div class="eyebrow">ESPAÇO DE GESTÃO</div>
                    <h1>${titulo}</h1>
                    <p>${subtitulo}</p>
                </div>

                <div class="header-user">
                    ${escaparHTML(usuarioAtual()?.email || "")}
                </div>
            </header>

            <section id="conteudo"></section>
        </main>
    `;
}

function sair() {
    registrarAcao("Logout");

    localStorage.removeItem(CHAVES.sessao);

    location.href = "login.html";
}

iniciarDados();