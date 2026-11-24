# AuraPsi

Sistema acadêmico de gestão para profissionais de Psicologia. O banco de demonstração inclui usuários e perfis, psicólogos, clientes, endereços, convênios, vínculos, agenda com confirmação, formato presencial/online, prontuários, evoluções fictícias e registro de ações.

## Banco de dados

Requisito usado na demonstração: MariaDB 10.4.32. O script também segue SQL compatível com MySQL para as estruturas usadas.

1. Abra e conecte-se ao servidor MariaDB pelo MySQL Workbench.
2. Abra `database/AuraPsi.sql`.
3. Execute o arquivo completo uma única vez em uma instalação/banco vazio. O script cria `AuraPsi`, as tabelas e os dados fictícios.
4. Atualize a lista de esquemas e selecione `AuraPsi`.
5. Confira as tabelas, inclusive `ATENDIMENTOS`, `PRONTUARIOS` e `EVOLUCOES_PRONTUARIO`.

As tabelas não usam `IF NOT EXISTS`; não execute o script novamente sobre um banco já populado. Todas as contas, pacientes e evoluções são apenas para demonstração.

## Arquivos

- `database/AuraPsi.sql`: criação do banco, estrutura e dados fictícios.
- `docs/modelo-banco.docx`: relacionamentos e regras do banco.
- `docs/contas-demonstracao.docx`: credenciais fictícias para uso local na aula.
- `docs/plano-inicial.docx`: escopo e etapas previstas.

O projeto ainda precisa da API em TypeScript, da interface web integrada e das instruções completas de instalação e execução da aplicação.
