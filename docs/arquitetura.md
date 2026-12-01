# Arquitetura

## Visão geral

O AuraPsi tem três camadas. O navegador carrega páginas HTML e scripts JavaScript, esses scripts chamam a API REST em `/api`, e a API lê e grava no MySQL. A interface nunca acessa o banco. Um único processo Node.js serve a API e os arquivos estáticos do front-end, então tudo roda na mesma origem e não há CORS.

Tecnologias:

- Back-end: Node.js 22 ou 24, TypeScript, Express 5.
- Validação: zod.
- Banco: MySQL 8, acessado com mysql2 e consultas parametrizadas.
- Senhas: bcryptjs.
- Limite de tentativas de login: express-rate-limit.
- Front-end: HTML, CSS e JavaScript sem framework.
- Testes: `node --test` e Playwright (apenas no teste de navegador).

## Estrutura de diretórios

```
backend/
  src/        código-fonte TypeScript
  test/       testes (validação, integração e navegador)
  dist/       saída da compilação, gerada por npm run build
Frontend/
  pages/      uma página HTML por tela
  js/         dados.js (cliente da API e utilitários) e menu.js (sessão e layout)
  css/        all.css
database/
  schema.sql  estrutura e seed fictício
  migrations/ alterações incrementais
docs/         documentação
```

## Back-end

Cada arquivo de `backend/src` agrupa um conjunto de rotas ou um serviço de apoio:

- `server.ts`: lê a configuração, sobe o servidor e encerra o pool de conexões ao receber SIGINT ou SIGTERM.
- `app.ts`: monta o Express, define os cabeçalhos de segurança, a rota `/healthz`, o roteador `/api` e a entrega do front-end.
- `db.ts`: validação das variáveis de ambiente, pool de conexões e funções de acesso (`rows`, `first`, `insert`, `update`, `transaction`).
- `http.ts`: erros da API, tratador de erros, validadores comuns (ID, datas, e-mail, senha), paginação e busca.
- `auth.ts`: login, logout, sessão, token CSRF, verificação de perfil, auditoria e o lock de escrita.
- `registry.ts`: usuários, psicólogos, clientes e vínculos.
- `coverage.ts`: endereços, planos de saúde e associações de planos com psicólogos e clientes.
- `schedule.ts`: atendimentos, confirmação e dashboard.
- `records.ts`: prontuários, evoluções e consulta da auditoria.

### Fluxo de uma requisição

1. A requisição entra em `/api`. As respostas da API levam `Cache-Control: no-store` e o corpo JSON é limitado a 64 KB.
2. As rotas de `/api/auth` tratam login, `me` e logout. Todas as outras passam por `authenticate`, que lê o cookie, localiza a sessão no banco e, em métodos de escrita, confere o token CSRF enviado em `X-CSRF-Token`.
3. A rota valida a entrada com zod (esquemas estritos, que rejeitam campos desconhecidos) e verifica o perfil com `allow`.
4. Leituras usam o pool diretamente. Escritas passam por `auth.write`, que abre uma transação, obtém o lock global, revalida a sessão, executa a operação, grava a auditoria e confirma.
5. Erros viram `{erro:{codigo,mensagem}}` no tratador central. Erros de banco e erros inesperados são convertidos em mensagens genéricas, sem detalhes internos.

O lock global é uma consulta `SELECT ... FOR UPDATE` na linha do perfil `administrador`. Todas as escritas a obtêm primeiro, o que define uma ordem única entre cadastros, vínculos, agenda e prontuários e evita corridas entre elas. O custo é que as escritas são serializadas, o que é aceitável para o porte do projeto.

### Segurança

- Sessão: token aleatório de 32 bytes no cookie. O banco guarda apenas o HMAC do token, calculado com `SESSION_SECRET`. A sessão dura oito horas.
- Cookie: HttpOnly e SameSite=Strict. Em produção, também Secure e com o prefixo `__Host-`.
- CSRF: o login devolve um token derivado da sessão, que a interface mantém em memória e envia em toda escrita.
- Login: exige JSON, rejeita origem cruzada, aplica limite de 20 tentativas por IP a cada 15 minutos e compara a senha com um hash fictício quando o e-mail não existe, para não revelar contas.
- Senhas: bcrypt com custo 12, mínimo de 10 caracteres e máximo de 72 bytes.
- Autorização: sempre no back-end. O escopo do psicólogo é aplicado nas próprias consultas SQL, e um registro fora do escopo responde 404.
- Cabeçalhos: `X-Content-Type-Options`, `X-Frame-Options: DENY` e `Referrer-Policy: same-origin`.
- Front-end: textos vindos da API passam por `escaparHTML` antes de entrar no HTML.
- Auditoria: gravada na mesma transação da alteração, sem conteúdo clínico.

### Configuração

As variáveis ficam em `backend/.env`, com modelo em `backend/.env.example`:

- `NODE_ENV`: `development`, `test` ou `production`. Padrão `development`.
- `HOST` e `PORT`: endereço de escuta. Padrão `127.0.0.1` e `3000`.
- `DB_HOST`, `DB_PORT` e `DB_NAME`: conexão com o banco. Padrão `127.0.0.1`, `3306` e `AuraPsi`.
- `DB_USER` e `DB_PASSWORD`: obrigatórias.
- `SESSION_SECRET`: obrigatória, com pelo menos 32 caracteres.
- `TRUST_PROXY`: opcional, para uso atrás de um proxy HTTPS. Informe o IP ou CIDR exato do proxy.

Se a configuração for inválida, o servidor encerra com uma mensagem apontando para o `.env.example`.

## Front-end

Cada tela é um arquivo em `Frontend/pages`. O servidor redireciona `/` para `pages/login.html`. As páginas internas começam consultando `/api/auth/me`. Se a sessão for inválida, voltam para o login, e se o perfil não permitir a tela, vão para `acesso-negado.html`. Depois disso, o próprio script da página monta o conteúdo.

- `js/dados.js`: função `api` (fetch com cookie e token CSRF, tratamento de 401), helpers de formulário, formatação de datas e rótulos de situação, e `tabelaAPI`, que monta as listas com busca, filtro e paginação.
- `js/menu.js`: sessão atual, verificação de perfil, escape de HTML, montagem do menu lateral conforme o perfil e o layout comum das telas.
- `css/all.css`: estilos de todas as telas, com ajustes para telas pequenas.

Telas: login, início, dashboard, pacientes, psicólogos, agendamentos, prontuários, usuários e acessos, auditoria e acesso negado.

A restrição de menu e de botões na interface é só conveniência. A permissão real é sempre verificada pela API.

## Banco de dados

O banco `AuraPsi` tem 14 tabelas: 13 criadas por `database/schema.sql` e `SESSOES`, criada pela migração `001_sessoes.sql`. O diagrama entidade-relacionamento e o dicionário de dados estão em `docs/modelo-banco-er-dicionario-revisado.docx`.

O usuário do banco usado pela aplicação precisa apenas de `SELECT`, `INSERT`, `UPDATE` e `DELETE`. O `DELETE` é usado para sessões. A API não remove cadastros.
