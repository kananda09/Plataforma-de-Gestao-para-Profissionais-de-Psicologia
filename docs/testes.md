# Testes

Os testes ficam em `backend/test` e rodam com o executor nativo do Node (`node --test`). Todos os comandos abaixo são executados dentro de `backend/`.

## Verificação de tipos

```sh
npm run typecheck
```

Roda o compilador TypeScript sem gerar arquivos.

## Testes de validação

```sh
npm test
```

Compila o projeto e executa os arquivos `test/*.test.cjs`. O `validation.test.cjs` não precisa de banco. O `integration.test.cjs` também é carregado, mas se ignora sozinho enquanto `npm run test:integracao` não for usado. O teste confere os validadores compartilhados: datas inexistentes (como 29 de fevereiro em ano comum), conversão de horários com fuso para `America/Bahia`, limite de IDs BIGINT, rejeição de IDs com texto de injeção SQL e o limite de 72 bytes da senha.

## Teste de integração

```sh
npm run test:integracao
```

Compila o projeto e executa `integration.test.cjs`. O teste sobe um contêiner Docker descartável com MySQL 8.4 (armazenamento temporário e porta vinculada a `127.0.0.1`), importa `schema.sql`, aplica a migração duas vezes para provar que ela pode ser repetida, cria um usuário de banco com apenas `SELECT`, `INSERT`, `UPDATE` e `DELETE` e inicia a aplicação contra esse banco. O contêiner é parado ao final.

Requisitos: Docker local em execução. Para usar MariaDB, defina `AURAPSI_DB_ENGINE=mariadb`.

O que o teste cobre:

- Sessão, CSRF, controle por perfil e revogação imediata ao bloquear uma conta.
- Cadastros atômicos, propriedade de registros, validação e criação concorrente de vínculos.
- Gestão de usuários: edição, troca de perfil, situação, filtros e totais do painel.
- Pacientes: filtro por situação e inativação.
- Agenda: convênio, simultaneidade, confirmação e dashboard.
- Prontuário, auditoria, logout e persistência depois de reiniciar a aplicação.
- Limite de tentativas de login, cookie de produção e comportamento com o banco indisponível.

Se a variável `AURAPSI_DEMO_TEST_PASSWORD` estiver definida, o teste também confere o login com o hash original do seed. Ela deve conter a senha da conta do administrador listada em `docs/contas-demonstracao.docx`.

## Teste de navegador

```sh
AURAPSI_BROWSER=1 npm run test:integracao
```

Inclui, dentro do teste de integração, um fluxo real no Chromium controlado pelo Playwright. O fluxo cadastra um psicólogo e um paciente com vínculo, abre o prontuário, entra como o psicólogo, registra uma evolução com HTML no texto para confirmar que ele é exibido como texto, agenda e confirma um atendimento, abre o dashboard e confere que um atendente é levado para a tela de acesso negado. Também verifica que não há erros de JavaScript na página e que nada é gravado em `localStorage` ou `sessionStorage`.

Requisitos: Chromium instalado. Use `AURAPSI_CHROMIUM` para informar o caminho do executável. Sem essa variável, o teste procura em `/usr/bin/chromium`.

## Resultados

- `npm run typecheck` terminou sem erros e `npm test` passou (captura em `docs/testes/02-typecheck-npm-test.png`).
- `npm run test:integracao` executou 8 testes, com 8 aprovados e nenhuma falha (captura em `docs/testes/01-teste-integracao.png`).
- `AURAPSI_BROWSER=1 npm run test:integracao` (com Chromium): 9 testes executados, 9 aprovados, 0 falhas, incluindo o fluxo real no navegador.

As telas usadas como evidência dos fluxos principais estão em `docs/testes/03` a `12`.
