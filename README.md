# AuraPsi

Sistema acadêmico de gestão para profissionais de Psicologia. A API REST roda em Node.js e TypeScript. O mesmo servidor serve o frontend HTML, CSS e JavaScript da pasta `Frontend/`. Use dados fictícios.

## Executar localmente

1. Use Node.js 22 ou 24 LTS e MySQL 8. Para uma instalação local **vazia**, importe `database/AuraPsi.sql` uma vez. O arquivo cria o banco `AuraPsi`, o esquema e os registros acadêmicos fictícios. Se o banco já existe, pule a importação.
2. Aplique `database/migrations/001_sessoes.sql` dentro do banco existente ou recém-criado. A migração adiciona apenas a tabela de sessões. Confira o banco selecionado antes de executar.
3. Crie um usuário do banco para a aplicação com `SELECT, INSERT, UPDATE, DELETE` no esquema AuraPsi. Use uma senha própria.
4. Dentro de `backend/`, execute os comandos abaixo. Complete `.env` com a senha do usuário do banco e um segredo aleatório de pelo menos 32 caracteres. Você pode gerar o segredo com `openssl rand -hex 32`.

```sh
cd backend
cp .env.example .env
npm ci
npm run build
npm start
```

Abra `http://127.0.0.1:3000`. As contas fictícias de demonstração estão em `docs/contas-demonstracao.docx`. O servidor nunca roda o seed automaticamente. Para editar o backend em desenvolvimento, use `npm run dev`.

## Verificar

```sh
cd backend
npm run typecheck
npm test
npm run test:integracao
AURAPSI_BROWSER=1 npm run test:integracao
```

A integração requer Docker local e cria um contêiner descartável com MySQL 8.4 (use `AURAPSI_DB_ENGINE=mariadb` para testar em MariaDB), com armazenamento temporário e TCP vinculado a `127.0.0.1`. A etapa de navegador requer Chromium. Use `AURAPSI_CHROMIUM` para informar o executável. O [contrato da API](docs/api.md) descreve as rotas e as permissões.

## Arquivos

- `backend/` contém a API e os testes.
- `Frontend/` contém a interface integrada.
- `database/AuraPsi.sql` contém a estrutura e o seed acadêmico para banco vazio.
- `database/migrations/` contém as alterações incrementais.
- `docs/` contém o contrato REST e os documentos acadêmicos do projeto.
