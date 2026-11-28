# API do AuraPsi

A aplicação serve HTML e JSON na mesma origem. As rotas de negócio usam `/api`. O ambiente de aula usa contas e conteúdo fictícios.

## Sessão e formato

- `POST /api/auth/login` recebe `{email, senha}`. Retorna `id, nome, email, perfil, situacao, psicologo_id, csrf` e define um cookie HttpOnly, SameSite=Strict. Em produção, o cookie usa `Secure` e prefixo `__Host-`. Para um proxy HTTPS confiável, configure `TRUST_PROXY` com seu IP/CIDR e mantenha a porta da aplicação privada.
- `GET /api/auth/me` devolve o usuário da sessão atual e o token CSRF. Envie `X-CSRF-Token` nas mutações autenticadas, inclusive logout. A interface conserva o token em memória. `POST /api/auth/logout` revoga a sessão e responde 204.
- A sessão expira após oito horas, usa token aleatório e digest HMAC armazenado no banco. O servidor verifica a situação e o perfil a cada requisição. Alterar a situação revoga as sessões da conta. O limite do login é de 20 tentativas por IP em 15 minutos por instância.
- IDs BIGINT são strings decimais. IDs INT de perfis são números. As listas de negócio retornam `{dados, total, pagina, limite}`, com 25 registros por padrão e máximo de 100 por página. `/perfis` retorna um vetor.
- Erros usam `{erro:{codigo,mensagem}}`. 400 indica validação, 401 exige sessão, 403 indica papel ou CSRF insuficiente, 404 representa registro ausente ou fora do escopo, 409 indica conflito, 429 limita login e 503 indica indisponibilidade. `GET /healthz` retorna somente `{status}` e 200 ou 503.

## Rotas

As rotas abaixo começam em `/api`. A sigla ID nos caminhos representa o identificador do próprio recurso, salvo quando o proprietário ou o vínculo é explicitado.

| Método e caminho | Campos, filtros e acesso |
|---|---|
| GET/POST `/usuarios` | Administração. Filtros `q, perfil, situacao`. Criação com `nome, email, senha, perfil`. |
| PATCH `/usuarios/:id` | Administração. Edita `nome`, `email` e `perfil` (envie ao menos um). Ninguém altera o próprio perfil. Quem tem cadastro de psicólogo não troca de perfil, e o último administrador ativo não pode deixar de ser administrador. Trocar o perfil encerra as sessões da conta. |
| PATCH `/usuarios/:id/situacao` | Administração. `situacao` aceita ATIVO, BLOQUEADO ou INATIVO. Autodesativação e desativação do último administrador ativo são impedidas. |
| GET `/perfis` | Administração. Retorna os três perfis da aplicação. |
| GET/POST `/psicologos` | Lista com `q, situacao`. Psicólogo vê o próprio cadastro, atendente vê ID, nome, área e situação. Administração cria com `nome,email,senha` ou com `usuario_id` de conta ativa elegível. Dados profissionais incluem `numero_crp, area_atuacao, telefone`. |
| GET/PATCH `/psicologos/:id` | Leitura segue o escopo da lista. Administração edita dados profissionais, nome e e-mail. Psicólogo altera sua área e telefone. |
| PATCH `/psicologos/:id/situacao` | Administração. Atualiza a conta vinculada, revogando sessões. |
| GET/POST `/clientes`, GET/PATCH `/clientes/:id` | Filtros `q, situacao`. Administração e atendimento criam/editam `nome, email, telefone, data_nascimento`. Psicólogo lê clientes dos vínculos ativos. |
| PATCH `/clientes/:id/situacao` | Administração. Aceita ATIVO ou INATIVO. Preserva os registros existentes. |
| GET/POST `/vinculos`, PATCH `/vinculos/:id/encerrar` | Administração cria com `cliente_id, psicologo_id, iniciado_em` e encerra. Psicólogo lê os próprios vínculos. Atendente lê para cadastro e agenda. Filtros `q, situacao, cliente_id, psicologo_id`. O início usa a data atual se omitido. Encerrar mantém histórico e um novo vínculo pode ser criado posteriormente. |
| GET/POST `/enderecos`, PATCH `/enderecos/:id` | Exige exatamente um proprietário `usuario_id` ou `cliente_id` no filtro ou na criação. Campos `tipo, cep, logradouro, numero, complemento, bairro, cidade, uf`. Administração gerencia todos. Atendente gerencia endereços de clientes e próprio endereço. Psicólogo gerencia o próprio e lê endereços de clientes vinculados. |
| GET/POST `/planos-saude`, PATCH `/planos-saude/:id` | Catálogo autenticado. Filtros `q, situacao`. Administração cria/edita `nome, codigo_ans, telefone_contato, situacao` (ativo/inativo). |
| GET/POST `/psicologos/:id/planos`, PATCH `/psicologos/:id/planos/:associacaoId` | Administração e responsável gerenciam associações. Atendente consulta para agenda. Filtra `situacao`. POST inclui `plano_saude_id`, além de `aceito_desde, aceito_ate, situacao`. |
| GET/POST `/clientes/:id/planos`, PATCH `/clientes/:id/planos/:associacaoId` | Administração e atendente gerenciam associações. Psicólogo lê dentro do seu escopo. Filtra `situacao`. POST inclui `plano_saude_id`, além de `numero_carteira, valido_ate, situacao`. |
| GET/POST `/atendimentos`, GET/PATCH `/atendimentos/:id` | Psicólogo opera nos próprios vínculos. Administração e atendente operam a agenda administrativa. Filtros `q, situacao, vinculo_id, de, ate`. POST inclui `vinculo_id`; os campos editáveis são `inicio_em, fim_em, modalidade, formato_atendimento, cliente_plano_id`. Só atendimentos AGENDADO podem ser editados. |
| POST `/atendimentos/:id/{confirmar,cancelar,realizar,nao-compareceu}` | Confirmar/cancelar seguem o escopo da agenda. Realizar e marcar falta são ações do psicólogo responsável. |
| GET `/dashboard` | Administração vê totais globais e também `usuarios` (`total, ativos, inativos, bloqueados`). Psicólogo vê clientes de vínculos ativos, o próprio perfil e seus atendimentos. Conta os atendimentos iniciados hoje, exclui cancelados, conta registros atualmente CONFIRMADO e devolve até seis próximos AGENDADO ou CONFIRMADO. |
| GET/POST `/vinculos/:id/prontuario` | Administração e psicólogo responsável acessam metadados e podem abrir um único prontuário para um vínculo ativo. |
| GET/POST `/prontuarios/:id/evolucoes` | Somente o psicólogo responsável. POST recebe `conteudo` (até 10 mil caracteres) e `categoria` (evolucao, avaliacao, documento ou outro). Requer prontuário aberto e vínculo, cliente e psicólogo ativos. A consulta preserva o histórico próprio mesmo após o encerramento. |
| POST `/prontuarios/:id/encerrar` | Somente o responsável. Impede novas evoluções e preserva o histórico. |
| GET `/auditoria` | Administração. Filtros `acao, tipo_registro, usuario_id, de, ate`. Projeta ator, ação, entidade, ID e instante. Nunca retorna a coluna histórica `detalhes`. |

## Agenda e consistência

- O início e o fim aceitam ISO local, como `2027-02-15T14:00`, ou ISO com segundos opcionais e deslocamento `Z` ou `±HH:mm`. O servidor converte entradas com deslocamento para `America/Bahia`. `DATETIME` de negócio é persistido e devolvido como `YYYY-MM-DD HH:mm:ss` nesse fuso. A auditoria usa a hora do banco com sessão SQL em UTC.
- `modalidade` aceita PARTICULAR ou CONVENIO. `formato_atendimento` aceita PRESENCIAL ou ONLINE. Convênio exige uma associação ativa válida até o fim do intervalo, vinculada ao cliente e aceita pelo psicólogo. Particular exige plano ausente ou nulo.
- AGENDADO passa a CONFIRMADO ou CANCELADO. CONFIRMADO passa a REALIZADO, NAO_COMPARECEU ou CANCELADO. Confirmação grava ator e data e revalida o horário e o convênio. Ator, autor e criador vêm da sessão. A regra de sobreposição reserva a agenda do profissional e do cliente. Intervalos adjacentes são permitidos.
- A API ordena escritas que cruzam módulos com um lock transacional na linha do perfil administrativo. A agenda também bloqueia as linhas do profissional e do cliente. Alterações externas feitas diretamente por SQL ficam fora dessa coordenação. Alterar cadastros ou encerrar vínculos preserva a agenda anterior e exige vínculo ativo para novo agendamento, edição ou confirmação. O cancelamento administrativo continua disponível.
- Auditoria acompanha as mutações na mesma transação e registra leituras de evoluções. Os usuários administrativos não recebem conteúdo de evoluções. A interface cobre os fluxos acadêmicos principais. A gestão de endereços e convênios está disponível pela API.

## Banco e validação

O script inicial conserva as 13 tabelas acadêmicas e foi corrigido para usar o mesmo nome em maiúsculas nas tabelas, referências e consultas do seed. É uma importação para banco vazio. A migração `001_sessoes.sql` pode ser reaplicada e conserva as contas e os registros existentes.

`npm test` compila e roda as validações sem Docker. `npm run test:integracao` provisiona o banco fictício isolado, importa o SQL e aplica a migração. `AURAPSI_BROWSER=1` inclui o fluxo de interface com Chromium. O padrão é a imagem MySQL 8.4.0 em Docker; `AURAPSI_DB_ENGINE=mariadb` seleciona MariaDB.
