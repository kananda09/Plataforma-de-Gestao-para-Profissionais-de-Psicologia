
const CHAVE_SESSAO = "aurapsi_usuario_logado";

// Recupera o usuário conectado
function usuarioAtual() {
    try {
        return JSON.parse(localStorage.getItem(CHAVE_SESSAO));
    } catch {
        return null;
    }
}

// Padroniza os nomes dos perfis
function normalizarPerfil(perfil) {
    const p = String(perfil || "").toLowerCase();

    if (p.includes("admin")) return "Administrador";
    if (p.includes("psic")) return "Psicólogo";
    if (p.includes("atend")) return "Atendente";

    return "Paciente";
}

// Verifica se o usuário pode acessar o Dashboard
function temAcessoDashboard() {
    return ["Administrador", "Psicólogo"].includes(
        normalizarPerfil(usuarioAtual()?.perfil)
    );
}

// Protege páginas que exigem login
function exigirLogin() {
    if (!usuarioAtual()) {
        location.replace("login.html");
        return false;
    }

    return true;
}

// Verifica permissões de acesso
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

// Evita que informações do usuário sejam interpretadas como HTML
function escaparHTML(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[caractere]);
}

// Monta o menu lateral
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

            <a class="logo" href="inicio.html">
                AuraPsi<span>.</span>
            </a>

            <div class="side-caption">
                GESTÃO EM PSICOLOGIA
            </div>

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
                        ${escaparHTML((usuario?.nome || "A").charAt(0))}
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

// Monta a estrutura principal da página
function iniciarLayout(pagina, titulo, subtitulo) {
    const layout = document.getElementById("layout");

    if (!layout) return;

    layout.innerHTML = `
        ${montarMenu(pagina)}

        <main class="main">

            <header class="page-header">

                <div>
                    <div class="eyebrow">
                        ESPAÇO DE GESTÃO
                    </div>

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

// Encerra a sessão
function sair() {
    localStorage.removeItem(CHAVE_SESSAO);
    location.href = "login.html";
}
