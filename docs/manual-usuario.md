# Manual do usuário

Este manual descreve as telas do AuraPsi e o que cada perfil pode fazer nelas. As contas fictícias para teste estão em `docs/contas-demonstracao.docx`. O sistema é um ambiente acadêmico e só deve receber dados fictícios.

## Entrar e sair

Abra o endereço do sistema, informe o e-mail e a senha e clique em "Entrar no Aurapsi →". Se os dados estiverem incorretos, aparece a mensagem "Credenciais inválidas." Depois de muitas tentativas seguidas, o sistema pede para tentar novamente mais tarde.

Para sair, use "↪ Sair" no menu lateral. A sessão também expira sozinha depois de oito horas.

O menu lateral muda conforme o perfil:

- Administrador: Início, Dashboard, Pacientes, Psicólogos, Agendamentos, Prontuários, Usuários e acessos e Auditoria.
- Psicólogo: Início, Dashboard, Pacientes, Meu perfil, Agendamentos e Prontuários.
- Atendente: Início, Pacientes, Psicólogos e Agendamentos.

Quem tenta abrir uma página que o perfil não permite é levado para a tela de acesso negado.

## Listas

As telas de listagem têm um campo de busca, um filtro de situação quando faz sentido e os botões "Anterior" e "Próxima" para navegar entre páginas. A busca começa sozinha enquanto você digita.

## Pacientes

Perfis: todos veem a lista. Administrador e atendente também cadastram e editam.

Para cadastrar, preencha nome completo, e-mail, telefone e data de nascimento e clique em "Salvar paciente →". O administrador pode escolher no mesmo formulário o psicólogo responsável em "Vincular psicólogo", o que cria o vínculo logo depois de salvar o paciente. Atendentes não veem esse campo.

Na lista, "Editar" carrega o paciente no formulário, e "Cancelar edição" descarta a alteração. Só o administrador vê "Inativar" e "Ativar" e "Encerrar vínculo". O psicólogo vê apenas os pacientes dos seus vínculos ativos e não vê o formulário.

## Psicólogos

O administrador cadastra psicólogos escolhendo uma conta de psicólogo existente ou "Criar nova conta", caso em que informa nome, e-mail e senha inicial. Em seguida preenche CRP, área de atuação e telefone e clica em "Cadastrar psicólogo →". Na lista, o administrador edita e também inativa ou reativa.

O psicólogo usa a tela "Meu perfil" para atualizar a própria área de atuação e o telefone. O atendente só consulta.

## Agendamentos

Para agendar, escolha o vínculo em "Paciente e psicólogo", informe início e fim, o formato (presencial ou online) e a modalidade. Ao preencher o início, o fim sugerido é 50 minutos depois, e pode ser alterado. Na modalidade "Convênio", escolha o plano do paciente. Clique em "Salvar agendamento →". O sistema recusa horários que se sobreponham a outro atendimento do psicólogo ou do paciente.

Na lista de atendimentos, as ações dependem da situação:

- Agendado: "Editar", "Confirmar" e "Cancelar".
- Confirmado: "Cancelar" e, para o psicólogo responsável, "Realizar" e "Não compareceu".
- Realizado, cancelado e não compareceu: sem ações.

A confirmação registra quem confirmou e quando. O filtro de situação permite listar, por exemplo, só os atendimentos confirmados.

## Prontuários

Disponível para administrador e psicólogo. Escolha o vínculo em "Paciente e psicólogo". Se o prontuário ainda não existir, o botão "Abrir prontuário" cria um. O administrador vê apenas a situação do prontuário.

O psicólogo responsável pelo vínculo vê o histórico de evoluções e, com o prontuário aberto, registra novas evoluções escolhendo a categoria (evolução, avaliação, documento ou outro) e escrevendo o conteúdo. Use apenas texto fictício. "Encerrar prontuário" impede novas evoluções, e o histórico continua disponível para consulta.

## Dashboard

Disponível para administrador e psicólogo. Mostra os cartões "Pacientes cadastrados", "Atendimentos hoje" e "Confirmados" e a lista "Próximos atendimentos". O administrador também vê o cartão "Psicólogos" e os totais de usuários, ativos, inativos e bloqueados, com um atalho para "Gerenciar acessos". O psicólogo vê só os números dos próprios vínculos.

## Usuários e acessos

Disponível para o administrador. Para criar uma conta, informe nome, e-mail, senha inicial (mínimo de 10 caracteres) e perfil, e clique em "Criar usuário →". Na lista "Gerenciar acessos":

- "Editar" altera nome, e-mail e perfil. A senha não muda por aqui.
- "Bloquear" e "Inativar" impedem o login da conta e encerram as sessões dela.
- "Reativar" libera o acesso de novo.

Os botões de situação não aparecem para a sua própria conta, e o campo de perfil fica desabilitado na edição dela. O sistema também impede que o último administrador ativo seja desativado ou mude de perfil.

## Auditoria

Disponível para o administrador. Lista o histórico de ações com data e horário, ID do usuário, ação e registro afetado. O histórico não guarda conteúdo clínico nem senhas e não pode ser apagado pela interface.
