function usuarioAtual() {
    return sessaoAtual;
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

async function exigirPerfil(perfis) {
    const layout = campo("layout");
    layout.textContent = "Carregando…";
    try {
        sessaoAtual = await api("/auth/me");
        if (perfis && !perfis.includes(normalizarPerfil(sessaoAtual.perfil))) {
            location.replace("acesso-negado.html");
            return false;
        }
        return true;
    } catch (erro) {
        layout.textContent = erro instanceof ErroAPI ? erro.message : "Não foi possível verificar a sessão.";
        layout.setAttribute("role", "alert");
        return false;
    }
}

const exigirLogin = () => exigirPerfil();

window.addEventListener("pageshow", evento => {
    if (evento.persisted && campo("layout")) location.reload();
});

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

        ["profissionais", "profissionais.html", "✧", perfil === "Psicólogo" ? "Meu perfil" : "Profissionais"],

        ["agendamentos", "agendamentos.html", "▤", "Agendamentos"],

        ...(perfil === "Atendente" ? [] : [["prontuarios", "prontuarios.html", "▧", "Prontuários"]]),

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

            <p id="mensagemAPI" hidden></p>
            <section id="conteudo"></section>

        </main>
    `;
}

const sair = acao(async () => {
    await api("/auth/logout", { metodo: "POST" });
    sessaoAtual = null;
    location.replace("login.html");
});
