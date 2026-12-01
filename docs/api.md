# API do AuraPsi

A aplicação serve HTML e JSON na mesma origem. As rotas de negócio usam o prefixo `/api`. O ambiente de aula usa contas e conteúdo fictícios.

## Sessão e formato

- `POST /api/auth/login` recebe `{email, senha}`. Retorna `id, nome, email, perfil, situacao, psicologo_id, csrf` e define um cookie HttpOnly, SameSite=Strict. Em produção, o cookie usa `Secure` e o prefixo `__Host-`. Para um proxy HTTPS confiável, configure `TRUST_PROXY` com o IP ou CIDR do proxy e mantenha a porta da aplicação privada.
- `GET /api/auth/me` devolve o usuário da sessão atual e o token CSRF. Envie `X-CSRF-Token` nas mutações autenticadas, inclusive no logout. A interface mantém o token em memória. `POST /api/auth/logout` revoga a sessão e responde 204.
- A sessão expira após oito horas, usa token aleatório e guarda no banco apenas o digest HMAC. O servidor verifica a situação e o perfil a cada requisição. Alterar a situação de uma conta revoga as sessões dela. O login aceita 20 tentativas por IP a cada 15 minutos, por instância.
- IDs BIGINT são strings decimais. IDs INT de perfis são números. As listas retornam `{dados, total, pagina, limite}`, com 25 registros por padrão e máximo de 100 por página (parâmetros `page` e `limit`). `/perfis` retorna um vetor.
- Erros usam `{erro:{codigo,mensagem}}`. O status 400 indica validação, 401 exige sessão, 403 indica perfil ou CSRF insuficiente, 404 representa registro ausente ou fora do escopo, 409 indica conflito, 413 indica corpo acima do limite, 429 limita o login e 503 indica indisponibilidade.
- `GET /healthz` não exige sessão e retorna somente `{status}`, com 200 ou 503.

## Rotas

Os caminhos abaixo começam em `/api`. Nos caminhos, `:id` é o identificador do próprio recurso, salvo quando o texto indica o proprietário ou o vínculo.

### Usuários e perfis

- `GET` e `POST /usuarios`: administração. Filtros `q`, `perfil`, `situacao`. A criação recebe `nome`, `email`, `senha` e `perfil`.
- `PATCH /usuarios/:id`: administração. Edita `nome`, `email` e `perfil` (envie ao menos um). Ninguém altera o próprio perfil. Quem tem cadastro de psicólogo não troca de perfil, e o último administrador ativo não pode deixar de ser administrador. Trocar o perfil encerra as sessões da conta.
- `PATCH /usuarios/:id/situacao`: administração. `situacao` aceita ATIVO, BLOQUEADO ou INATIVO. A autodesativação e a desativação do último administrador ativo são impedidas.
- `GET /perfis`: administração. Retorna os três perfis da aplicação.

### Psicólogos

- `GET` e `POST /psicologos`: a lista aceita `q` e `situacao`. O psicólogo vê o próprio cadastro e o atendente vê ID, nome, área e situação. A administração cria com `nome`, `email` e `senha`, ou com `usuario_id` de uma conta ativa elegível. Os dados profissionais são `numero_crp`, `area_atuacao` e `telefone`.
- `GET` e `PATCH /psicologos/:id`: a leitura segue o escopo da lista. A administração edita dados profissionais, nome e e-mail. O psicólogo altera sua área e telefone.
- `PATCH /psicologos/:id/situacao`: administração. Atualiza a conta vinculada e revoga as sessões dela.

### Clientes e vínculos

- `GET` e `POST /clientes`, `GET` e `PATCH /clientes/:id`: filtros `q` e `situacao`. Administração e atendente criam e editam `nome`, `email`, `telefone` e `data_nascimento`. O psicólogo lê os clientes dos seus vínculos ativos.
- `PATCH /clientes/:id/situacao`: administração. Aceita ATIVO ou INATIVO e preserva os registros existentes.
- `GET` e `POST /vinculos`, `PATCH /vinculos/:id/encerrar`: a administração cria, com `cliente_id`, `psicologo_id` e `iniciado_em`, e encerra. O psicólogo lê os próprios vínculos e o atendente lê para cadastro e agenda. Filtros `q`, `situacao`, `cliente_id` e `psicologo_id`. O início usa a data atual se for omitido. Encerrar mantém o histórico, e um novo vínculo pode ser criado depois.

### Endereços e convênios

- `GET` e `POST /enderecos`, `PATCH /enderecos/:id`: exige exatamente um proprietário, `usuario_id` ou `cliente_id`, no filtro ou na criação. Campos `tipo`, `cep`, `logradouro`, `numero`, `complemento`, `bairro`, `cidade` e `uf`. A administração gerencia todos. O atendente gerencia endereços de clientes e o próprio endereço. O psicólogo gerencia o próprio e lê endereços de clientes vinculados.
- `GET` e `POST /planos-saude`, `PATCH /planos-saude/:id`: catálogo para qualquer usuário autenticado. Filtros `q` e `situacao`. A administração cria e edita `nome`, `codigo_ans`, `telefone_contato` e `situacao` (ativo ou inativo, em minúsculas).
- `GET` e `POST /psicologos/:id/planos`, `PATCH /psicologos/:id/planos/:associacaoId`: a administração e o próprio psicólogo gerenciam as associações. O atendente consulta para a agenda. Filtra por `situacao`. O POST inclui `plano_saude_id`, além de `aceito_desde`, `aceito_ate` e `situacao`.
- `GET` e `POST /clientes/:id/planos`, `PATCH /clientes/:id/planos/:associacaoId`: administração e atendente gerenciam as associações. O psicólogo lê dentro do seu escopo. Filtra por `situacao`. O POST inclui `plano_saude_id`, além de `numero_carteira`, `valido_ate` e `situacao`.

### Agenda e painel

- `GET` e `POST /atendimentos`, `GET` e `PATCH /atendimentos/:id`: o psicólogo opera nos próprios vínculos. Administração e atendente operam a agenda administrativa. Filtros `q`, `situacao`, `vinculo_id`, `de` e `ate`. O POST inclui `vinculo_id`. Os campos editáveis são `inicio_em`, `fim_em`, `modalidade`, `formato_atendimento` e `cliente_plano_id`. Só atendimentos AGENDADO podem ser editados.
- `POST /atendimentos/:id/confirmar`, `/cancelar`, `/realizar` e `/nao-compareceu`: confirmar e cancelar seguem o escopo da agenda. Realizar e marcar falta são ações do psicólogo responsável.
- `GET /dashboard`: administração e psicólogo. A administração vê totais globais e também `usuarios` (`total`, `ativos`, `inativos`, `bloqueados`). O psicólogo vê clientes de vínculos ativos, o próprio perfil e seus atendimentos. A rota conta os atendimentos que iniciam hoje, exclui cancelados, conta os registros atualmente CONFIRMADO e devolve até seis próximos AGENDADO ou CONFIRMADO.

### Prontuários e auditoria

- `GET` e `POST /vinculos/:id/prontuario`: administração e psicólogo responsável acessam os metadados e podem abrir um único prontuário para um vínculo ativo.
- `GET` e `POST /prontuarios/:id/evolucoes`: somente o psicólogo responsável. O POST recebe `conteudo` (até 10 mil caracteres) e `categoria` (`evolucao`, `avaliacao`, `documento` ou `outro`). Exige prontuário aberto e vínculo, cliente e psicólogo ativos. A consulta preserva o histórico próprio mesmo depois do encerramento.
- `POST /prontuarios/:id/encerrar`: somente o responsável. Impede novas evoluções e preserva o histórico.
- `GET /auditoria`: administração. Filtros `acao`, `tipo_registro`, `usuario_id`, `de` e `ate`. Retorna ator, ação, entidade, ID e instante. Nunca retorna a coluna histórica `detalhes`.

## Agenda e consistência

- O início e o fim aceitam ISO local, como `2027-02-15T14:00`, ou ISO com segundos opcionais e deslocamento `Z` ou `±HH:mm`. O servidor converte entradas com deslocamento para `America/Bahia`. Os `DATETIME` de negócio são gravados e devolvidos como `YYYY-MM-DD HH:mm:ss` nesse fuso. A auditoria usa a hora do banco, com a sessão SQL em UTC.
- `modalidade` aceita PARTICULAR ou CONVENIO. `formato_atendimento` aceita PRESENCIAL ou ONLINE. Convênio exige uma associação ativa, válida até o fim do intervalo, ligada ao cliente e aceita pelo psicólogo. Particular exige plano ausente ou nulo.
- AGENDADO passa a CONFIRMADO ou CANCELADO. CONFIRMADO passa a REALIZADO, NAO_COMPARECEU ou CANCELADO. A confirmação grava o ator e a data e revalida o horário e o convênio. Ator, autor e criador vêm da sessão. A regra de sobreposição reserva a agenda do profissional e a do cliente. Intervalos adjacentes são permitidos.
- A API ordena as escritas que cruzam módulos com um lock transacional na linha do perfil administrativo. A agenda também bloqueia as linhas do profissional e do cliente. Alterações feitas diretamente por SQL ficam fora dessa coordenação. Alterar cadastros ou encerrar vínculos preserva a agenda anterior e exige vínculo ativo para novo agendamento, edição ou confirmação. O cancelamento administrativo continua disponível.
- A auditoria acompanha as mutações na mesma transação e registra as leituras de evoluções. Os usuários administrativos não recebem o conteúdo das evoluções. A interface cobre os fluxos principais. A gestão de endereços e convênios está disponível apenas pela API. A interface só lista os planos ativos do paciente ao agendar por convênio.

## Correspondência com as rotas sugeridas no enunciado

O enunciado da AV3 sugere nomes em inglês. As rotas deste projeto usam nomes em português, com o mesmo propósito.

- `/api/users` corresponde a `/api/usuarios`.
- `/api/psychologists` corresponde a `/api/psicologos`.
- `/api/patients` corresponde a `/api/clientes`.
- `/api/audit-logs` corresponde a `/api/auditoria`.
- `/api/auth/login` e `/api/auth/logout` mantêm o nome sugerido.
- A atualização de usuários, psicólogos e clientes usa `PATCH /:id`, como sugerido. A mudança de situação tem rota própria, `PATCH /:id/situacao`.
