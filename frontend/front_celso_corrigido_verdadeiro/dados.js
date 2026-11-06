
// ==========================================
// AURAPSI - GERENCIAMENTO DE DADOS
// Armazenamento temporário com localStorage
// ==========================================

const CHAVES = {
    usuarios: "aurapsi_usuarios",
    pacientes: "aurapsi_pacientes",
    profissionais: "aurapsi_profissionais",
    agendamentos: "aurapsi_agendamentos",
    log: "aurapsi_auditoria",
    sessao: "aurapsi_usuario_logado"
};

// ==========================================
// LEITURA E GRAVAÇÃO
// ==========================================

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

// ==========================================
// AUDITORIA
// ==========================================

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

// ==========================================
// INICIALIZAÇÃO DOS DADOS
// ==========================================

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

// ==========================================
// LISTAGEM
// ==========================================

function listar(tipo) {
    const mapa = {
        usuarios: CHAVES.usuarios,
        pacientes: CHAVES.pacientes,
        profissionais: CHAVES.profissionais,
        agendamentos: CHAVES.agendamentos
    };

    return ler(mapa[tipo] || tipo);
}

// ==========================================
// SALVAMENTO DE LISTAS
// ==========================================

function salvarLista(tipo, dados) {
    const mapa = {
        usuarios: CHAVES.usuarios,
        pacientes: CHAVES.pacientes,
        profissionais: CHAVES.profissionais,
        agendamentos: CHAVES.agendamentos
    };

    gravar(mapa[tipo] || tipo, dados);
}

// ==========================================
// CADASTRO
// ==========================================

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

// ==========================================
// ATUALIZAÇÃO
// ==========================================

function atualizar(tipo, id, alteracoes) {
    const lista = listar(tipo);

    const indice = lista.findIndex(
        item => item.id === Number(id)
    );

    if (indice === -1) return false;

    lista[indice] = {
        ...lista[indice],
        ...alteracoes
    };

    salvarLista(tipo, lista);

    registrarAcao("Atualização", tipo);

    return true;
}

// ==========================================
// EXCLUSÃO
// ==========================================

function excluir(tipo, id) {
    const lista = listar(tipo).filter(
        item => item.id !== Number(id)
    );

    salvarLista(tipo, lista);

    registrarAcao("Exclusão", tipo);
}

// ==========================================
// FORMATAÇÃO DE DATA
// ==========================================

function formatarData(valor) {
    if (!valor) return "—";

    const [ano, mes, dia] = valor.split("-");

    return `${dia}/${mes}/${ano}`;
}

// ==========================================
// PREENCHIMENTO DE SELECT
// ==========================================

function preencherSelect(id, tipo) {
    const elemento = document.getElementById(id);

    if (!elemento) return;

    const itens = listar(tipo).filter(
        item =>
            item.status !== "Inativo" &&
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

// Inicializa os dados simulados
iniciarDados();
