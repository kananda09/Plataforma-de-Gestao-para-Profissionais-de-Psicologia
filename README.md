# AuraPsi

Sistema web de gestão para profissionais de Psicologia, desenvolvido como projeto acadêmico (AV3, disciplina Desenvolvimento Dinâmico). Centraliza o cadastro de psicólogos e clientes, o vínculo entre eles, a agenda de atendimentos com confirmação, os prontuários e o registro de ações, com acesso separado por perfil: administrador, psicólogo e atendente.

Todos os dados do projeto são fictícios.

A API REST é feita em Node.js com TypeScript e usa MySQL. O mesmo servidor entrega o front-end, que é HTML, CSS e JavaScript puro, sem framework.

## Requisitos

- Node.js 22 ou 24
- MySQL 8

## Instalação

1. Importe o banco. O arquivo `database/schema.sql` cria o banco `AuraPsi`, as tabelas e os dados fictícios de demonstração. Use apenas em um servidor sem esse banco, porque o arquivo não apaga tabelas existentes.

   ```sh
   mysql -u root -p < database/schema.sql
   ```

2. Aplique a migração que cria a tabela de sessões:

   ```sh
   mysql -u root -p AuraPsi < database/migrations/001_sessoes.sql
   ```

3. Crie um usuário do banco para a aplicação, com permissão apenas de `SELECT`, `INSERT`, `UPDATE` e `DELETE` no banco `AuraPsi`.

4. Configure o ambiente e instale as dependências:

   ```sh
   cd backend
   cp .env.example .env
   npm ci
   ```

   Edite o `.env` e preencha `DB_USER`, `DB_PASSWORD` e `SESSION_SECRET`. O segredo precisa ter pelo menos 32 caracteres e pode ser gerado com `openssl rand -hex 32`. O arquivo `.env` não é versionado.

## Execução

```sh
cd backend
npm run build
npm start
```

Acesse `http://127.0.0.1:3000`. As contas de demonstração estão em `docs/contas-demonstracao.docx`. O servidor nunca executa o seed por conta própria.

Para desenvolver com recarga automática, use `npm run dev`.

## Testes

```sh
cd backend
npm run typecheck
npm test
npm run test:integracao
```

`npm test` compila o projeto e roda as validações unitárias, sem banco. `npm run test:integracao` sobe um MySQL descartável em Docker e exercita a API de ponta a ponta. Para incluir o fluxo no navegador, defina `AURAPSI_BROWSER=1` (requer Chromium; use `AURAPSI_CHROMIUM` para indicar o executável). Detalhes em `docs/testes.md`.

## Estrutura

```
backend/     API em TypeScript (src/) e testes (test/)
Frontend/    páginas HTML, scripts e CSS servidos pela própria API
database/    schema.sql (estrutura e seed) e migrations/
docs/        documentação do projeto
```

## Documentação

- `docs/AuraPsi-Documentacao-AV3.docx`: documentação completa da entrega, reunida em um único documento (há uma cópia em PDF ao lado).
- `docs/requisitos.md`: perfis, requisitos, regras de negócio e casos de uso.
- `docs/arquitetura.md`: tecnologias, organização do código e decisões de segurança.
- `docs/api.md`: rotas, permissões e formato das respostas.
- `docs/modelo-banco-er-dicionario-revisado.docx`: diagrama entidade-relacionamento e dicionário de dados.
- `docs/modelo-banco.docx`: resumo do modelo e cuidados com os dados.
- `docs/contas-demonstracao.docx`: contas fictícias para entrar no sistema.
- `docs/testes.md`: testes automatizados e como executá-los.
- `docs/manual-usuario.md`: uso das telas por perfil.
- `docs/plano-inicial.docx`: planejamento original. O front-end previsto em React foi feito em HTML, CSS e JavaScript puro.
