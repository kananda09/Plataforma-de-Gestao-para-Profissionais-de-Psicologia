# Requisitos

## Contexto

Organizações que reúnem psicólogos costumam manter cadastros, agenda e registros em planilhas, agendas pessoais e mensagens. Isso gera retrabalho, dificulta a consulta e deixa sem controle quem acessa dados pessoais. O AuraPsi centraliza esses dados em um sistema web com login, perfis de acesso, agenda com confirmação de atendimento e registro das ações relevantes.

O objetivo geral é oferecer uma plataforma segura e organizada para gerir psicólogos, clientes e atendimentos. Os objetivos específicos são controlar o acesso por perfil, manter os cadastros em um único banco, impedir conflitos de agenda e registrar quem fez o quê.

## Perfis e permissões

Administrador. Cria e edita usuários, altera perfil e situação (ativo, inativo ou bloqueado), cadastra psicólogos e clientes, cria e encerra vínculos, inativa e reativa cadastros e consulta a auditoria e o dashboard geral. Na agenda, agenda, edita, confirma e cancela atendimentos. Abre prontuários e vê a situação deles, mas não lê nem registra evoluções.

Psicólogo. Consulta e atualiza a própria área de atuação e o próprio telefone, vê os clientes dos seus vínculos ativos e opera a agenda dos seus vínculos: agenda, edita, confirma, cancela, marca como realizado ou como falta. Abre e encerra prontuários, lê e registra evoluções somente dos seus vínculos. Vê o próprio dashboard.

Atendente. Cadastra e edita clientes, mas não altera a situação deles. Consulta psicólogos com dados limitados (nome, área e situação) e consulta vínculos. Agenda, edita, confirma e cancela atendimentos. Não acessa prontuários, dashboard, usuários nem auditoria.

## Requisitos funcionais

1. Entrar com e-mail e senha, sair e manter a sessão por até oito horas.
2. Redirecionar para uma tela de acesso negado quando o perfil não permite a página.
3. Cadastrar, editar, listar e filtrar usuários por nome, e-mail, perfil e situação.
4. Bloquear, inativar e reativar usuários.
5. Cadastrar psicólogos a partir de uma conta nova ou de uma conta de psicólogo existente, com CRP, área de atuação e telefone.
6. Cadastrar, editar, buscar por nome e filtrar clientes por situação, e inativar ou reativar clientes.
7. Vincular um cliente a um psicólogo e encerrar o vínculo preservando o histórico.
8. Agendar atendimentos particulares ou por convênio, presenciais ou online, e editar atendimentos ainda agendados.
9. Confirmar, cancelar, marcar como realizado e marcar falta, respeitando as transições permitidas.
10. Abrir um prontuário por vínculo, registrar evoluções por categoria e encerrar o prontuário.
11. Mostrar um dashboard com totais, atendimentos do dia, confirmados e próximos atendimentos. Para o administrador, mostra também os usuários por situação.
12. Consultar o histórico de ações com filtros por ação, tipo de registro, usuário e período.
13. Gerenciar endereços, planos de saúde e as associações de planos com psicólogos e clientes, pela API.

## Requisitos não funcionais

- Persistência em MySQL, com chaves, restrições e integridade referencial.
- Back-end em TypeScript com API REST. O front-end consome a API e não acessa o banco.
- Senhas com hash bcrypt, sessão em cookie HttpOnly, proteção contra CSRF e limite de tentativas de login.
- Autorização verificada no back-end em todas as rotas, independentemente do que a interface exibe.
- Validação de toda entrada antes da gravação e mensagens de erro sem detalhes internos.
- Interface responsiva, com as tabelas reorganizadas em cartões em telas pequenas.
- Configuração por variáveis de ambiente. Segredos fora do repositório.
- Horários de negócio no fuso America/Bahia.
- Dados de demonstração inteiramente fictícios.

## Regras de negócio

1. Somente usuários autenticados acessam a API, exceto o login e a verificação de saúde (`/healthz`). As páginas internas consultam a sessão antes de exibir o conteúdo.
2. Somente o administrador altera a situação e o perfil de usuários. Ninguém altera o próprio perfil nem desativa a própria conta. Sempre deve restar um administrador ativo.
3. Alterar a situação ou o perfil de uma conta encerra as sessões dela. Só contas ativas conseguem entrar.
4. A senha tem pelo menos 10 caracteres e no máximo 72 bytes. É gravada com bcrypt e nunca é devolvida pela API.
5. Cadastros não são apagados pela API. Usuários, clientes e vínculos são inativados ou encerrados para preservar o histórico. Quem tem cadastro de psicólogo não troca de perfil.
6. Só pode existir um vínculo ativo para cada par de psicólogo e cliente. Para criar o vínculo, ambos precisam estar ativos.
7. O psicólogo enxerga apenas os clientes dos seus vínculos ativos e os próprios vínculos, atendimentos e prontuários.
8. A data de nascimento de um cliente não pode ser futura.
9. Um atendimento termina depois de começar, não começa antes do início do vínculo e não pode se sobrepor a outro atendimento não cancelado do mesmo psicólogo ou do mesmo cliente. Horários adjacentes são permitidos.
10. Atendimento por convênio exige um plano ativo do cliente, dentro da validade, aceito pelo psicólogo. Atendimento particular não tem plano.
11. Só atendimentos agendados podem ser editados. As transições são: agendado para confirmado ou cancelado; confirmado para realizado, falta ou cancelado. Somente o psicólogo responsável marca realizado ou falta.
12. Cada vínculo tem no máximo um prontuário. Evoluções só entram em prontuário aberto, com vínculo, cliente e psicólogo ativos, e têm até 10 mil caracteres. Encerrar o prontuário impede novas evoluções e preserva as existentes.
13. Administradores e atendentes não recebem o conteúdo das evoluções. A leitura das evoluções pelo psicólogo é registrada na auditoria.
14. Toda alteração relevante grava um registro de auditoria na mesma transação. O registro guarda autor, ação, tipo, identificador e horário, sem conteúdo clínico nem senhas. A API não oferece remoção de registros de auditoria.
15. Campos desconhecidos ou inválidos são rejeitados antes de chegar ao banco.

## Casos de uso

Entrar e sair. Ator: qualquer usuário. A pessoa informa e-mail e senha, o sistema valida, abre a sessão e leva para a página inicial. Em caso de erro, mostra uma mensagem genérica de credenciais inválidas.

Gerenciar usuários. Ator: administrador. Cria um usuário com nome, e-mail, senha inicial e perfil, edita os dados ou bloqueia, inativa e reativa o acesso.

Cadastrar psicólogo. Ator: administrador. Escolhe uma conta de psicólogo existente ou cria uma nova e informa CRP, área e telefone.

Cadastrar cliente e vincular a um psicólogo. Atores: administrador e atendente cadastram; só o administrador vincula. O cliente é salvo e, se um psicólogo foi escolhido, o vínculo é criado em seguida.

Encerrar vínculo. Ator: administrador. O vínculo passa a inativo e mantém a data de encerramento. Um novo vínculo pode ser criado depois.

Agendar atendimento. Atores: administrador, atendente e psicólogo. Escolhe o vínculo, o horário, o formato e a modalidade. Se for convênio, escolhe um plano ativo do cliente. O sistema recusa horários em conflito.

Confirmar ou cancelar atendimento. Atores: administrador, atendente e psicólogo responsável. A confirmação grava quem confirmou e quando, e revalida horário e convênio.

Registrar realização ou falta. Ator: psicólogo responsável, sobre atendimentos confirmados.

Abrir prontuário e registrar evolução. Atores: administrador e psicólogo abrem o prontuário; somente o psicólogo responsável registra e lê evoluções.

Consultar o dashboard. Atores: administrador e psicólogo. Mostra os totais no escopo de cada um e os próximos atendimentos.

Consultar a auditoria. Ator: administrador. Filtra o histórico por ação, registro, usuário e período.

## Funcionalidade de inovação

A agenda de atendimentos com confirmação. O atendimento nasce agendado, pode ser confirmado por quem tem acesso à agenda e guarda o autor e o horário da confirmação. O sistema impede sobreposição de horários, valida o convênio e revalida essas regras no momento da confirmação. O dashboard destaca os atendimentos de hoje, os confirmados e os próximos.

## Limitações conhecidas

- Não há troca nem recuperação de senha, pela interface ou pela API. Hoje uma nova senha só pode ser definida gravando um novo hash direto no banco.
- A gestão de endereços e de planos de saúde existe apenas na API.
- O limite de tentativas de login vale por instância da aplicação.
- Toda escrita passa por um lock global, o que garante ordem entre cadastros, agenda e prontuários e limita escritas simultâneas.
