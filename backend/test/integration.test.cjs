const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { once } = require('node:events');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const { createApp } = require('../dist/app');
const { settings } = require('../dist/db');

const root = resolve(__dirname, '../..');
const image = process.env.AURAPSI_DB_ENGINE === 'mariadb' ? 'mariadb:10.4.32' : 'mysql:8.4.0';
const mysql = image.startsWith('mysql');
const docker = (args, input) => execFileSync('docker', args, {
  input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000
}).trim();
const relative = path => readFileSync(resolve(root, path), 'utf8');
const delay = ms => new Promise(done => setTimeout(done, ms));

test('integração da aplicação com banco descartável', {
  skip: process.env.AURAPSI_DB_TEST !== '1' && 'Execute npm run test:integracao',
  timeout: 180000
}, async t => {
  const contextHost = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  assert.match(process.env.DOCKER_HOST || contextHost, /^unix:\/\//, 'Use Docker local.');
  const container = 'aurapsi-teste-' + randomBytes(6).toString('hex');
  const secret = randomBytes(24).toString('hex');
  const active = { server: null, pool: null };
  let running = false;
  t.after(async () => {
    if (active.server) await stopApp();
    if (running) docker(['stop', '-t', '2', container]);
  });
  docker(['run', '--rm', '-d', '--name', container, '--tmpfs', '/var/lib/mysql',
    '-e', mysql ? 'MYSQL_ALLOW_EMPTY_PASSWORD=yes' : 'MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1',
    '-p', '127.0.0.1::3306', image, '--lower-case-table-names=0']);
  running = true;

  const sql = (statement, database = []) => docker(['exec', '-i', container, mysql ? 'mysql' : 'mariadb',
    '-uroot', '--protocol=socket', '-N', ...database], statement);
  for (let i = 0; ; i++) {
    try {
      // O servidor temporário do entrypoint desabilita TCP durante a inicialização.
      assert.equal(sql('SELECT @@skip_networking;'), '0');
      break;
    } catch (error) {
      if (i >= 119) throw new Error('Container SQL não ficou pronto.', { cause: error });
      await delay(500);
    }
  }
  assert.equal(sql('SELECT @@lower_case_table_names;'), '0');
  sql(relative('database/schema.sql'));
  for (let i = 0; i < 2; i++) sql(relative('database/migrations/001_sessoes.sql'), ['AuraPsi']);
  assert.equal(sql("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='AuraPsi';"), '14');
  assert.equal(sql('SELECT COUNT(*) FROM EVOLUCOES_PRONTUARIO;', ['AuraPsi']), '4');
  sql(`CREATE USER 'api_test'@'%' IDENTIFIED BY '${secret}';
    GRANT SELECT, INSERT, UPDATE, DELETE ON AuraPsi.* TO 'api_test'@'%';`);
  const port = /^127\.0\.0\.1:(\d+)$/.exec(docker(['port', container, '3306/tcp']))?.[1];
  assert.ok(port);
  const config = settings({
    NODE_ENV: 'test', DB_HOST: '127.0.0.1', DB_PORT: port, DB_USER: 'api_test', DB_PASSWORD: secret,
    SESSION_SECRET: randomBytes(32).toString('hex')
  });
  const senha = randomBytes(12).toString('hex');
  const adminEmail = 'adriano@aurapsi.test';
  let base;
  async function startApp(extra = {}) {
    const { app, pool } = createApp({ ...config, ...extra });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    Object.assign(active, { server, pool });
    base = `http://127.0.0.1:${server.address().port}`;
  }
  async function stopApp() {
    await new Promise(done => active.server.close(done));
    await active.pool.end();
    Object.assign(active, { server: null, pool: null });
  }

  async function request(path, status, { as, method = 'GET', data, csrf = true, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method, headers: {
        ...(as ? { cookie: as.cookie } : {}), ...(as && csrf ? { 'x-csrf-token': as.csrf } : {}),
        ...(data === undefined ? {} : { 'content-type': 'application/json' }), ...headers
      }, body: data === undefined ? undefined : JSON.stringify(data)
    });
    const body = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, `${method} ${path} (${body?.erro?.codigo ?? 'resposta'})`);
    if (path.startsWith('/api')) assert.equal(response.headers.get('cache-control'), 'no-store');
    if (status >= 400 && path.startsWith('/api')) assert.ok(body.erro?.codigo);
    return [body, response.headers];
  }
  const get = async (path, as, status = 200) => (await request('/api' + path, status, { as }))[0];
  const change = async (path, as, data, status = 201, method = 'POST', csrf = true) =>
    (await request('/api' + path, status, { as, data, method, csrf }))[0];
  async function login(email, password = senha) {
    const [body, headers] = await request('/api/auth/login', 200, { method: 'POST', data: { email, senha: password } });
    const setCookie = headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(JSON.stringify(body), /senha_hash|token_hash/);
    return { ...body, cookie: setCookie.split(';')[0] };
  }

  await startApp();
  const originalPassword = process.env.AURAPSI_DEMO_TEST_PASSWORD;
  if (originalPassword) {
    await t.test('autentica com o hash original do seed', () => login(adminEmail, originalPassword));
  }
  const legacyHash = (await bcrypt.hash(senha, 4)).replace(/^\$2b\$/, '$2a$');
  sql(`UPDATE USUARIOS SET senha_hash='${legacyHash}' WHERE email='${adminEmail}';`, ['AuraPsi']);

  let admin, psy1, psy2, staff, prof1, prof2, client1, client2, relation1, relation2, healthPlan, association;
  await t.test('sessão, CSRF, RBAC e revogação imediata', async () => {
    await request('/healthz', 200);
    await get('/clientes', null, 401);
    await request('/api/auth/login', 401, { method: 'POST', data: { email: adminEmail, senha: 'incorreta' } });
    await request('/api/auth/login', 403, { method: 'POST', data: { email: adminEmail, senha }, headers: { origin: 'https://outro.invalid' } });
    admin = await login(adminEmail);
    assert.equal((await get('/auth/me', admin)).id, admin.id);
    assert.ok((await get('/perfis', admin)).some(p => p.nome === 'atendente'));
    await change('/clientes', admin, { nome: 'Não deve gravar' }, 403, 'POST', false);
    await request('/api/clientes', 403, { as: admin, method: 'POST', data: { nome: 'Não deve gravar' },
      headers: { 'x-csrf-token': '0'.repeat(64) } });
    const employee = await change('/usuarios', admin, { nome: 'Atendimento Teste', email: 'staff@example.test', senha, perfil: 'atendente' });
    staff = await login(employee.email);
    await get('/usuarios', staff, 403);
    await get('/auditoria', staff, 403);
    await get('/dashboard', staff, 403);
    await change(`/usuarios/${admin.id}/situacao`, admin, { situacao: 'BLOQUEADO' }, 409, 'PATCH');
    await change(`/usuarios/${staff.id}/situacao`, admin, { situacao: 'BLOQUEADO' }, 204, 'PATCH');
    await get('/auth/me', staff, 401);
    await request('/api/auth/login', 401, { method: 'POST', data: { email: employee.email, senha } });
    await change(`/usuarios/${staff.id}/situacao`, admin, { situacao: 'ATIVO' }, 204, 'PATCH');
    await get('/auth/me', staff, 401);
    staff = await login(employee.email);
  });

  await t.test('cadastros atômicos, propriedade, validação e vínculo concorrente', async () => {
    prof1 = await change('/psicologos', admin, { nome: 'Psicologia A', email: 'a@example.test', senha, numero_crp: 'CRP TESTE' });
    await change('/psicologos', admin, { nome: 'Duplicado', email: 'orfa@example.test', senha, numero_crp: 'CRP TESTE' }, 409);
    assert.equal((await get('/usuarios?q=orfa@example.test', admin)).total, 0);
    const account = await change('/usuarios', admin, { nome: 'Psicologia B', email: 'b@example.test', senha, perfil: 'psicologo' });
    prof2 = await change('/psicologos', admin, { usuario_id: account.id });
    await change('/psicologos', admin, { usuario_id: account.id }, 409);
    await change('/psicologos', admin, { usuario_id: staff.id }, 409);
    psy1 = await login(prof1.email);
    psy2 = await login(prof2.email);
    await get(`/psicologos/${prof2.id}`, psy1, 404);
    await change(`/psicologos/${prof1.id}`, psy1, { area_atuacao: 'Teste' }, 200, 'PATCH');
    await change(`/psicologos/${prof1.id}`, psy1, { numero_crp: 'Tentativa' }, 400, 'PATCH');
    const staffProfile = await get(`/psicologos/${prof1.id}`, staff);
    assert.equal(staffProfile.email, undefined);
    await change('/clientes', staff, { nome: 'Data ruim', data_nascimento: '2000-02-30' }, 400);
    await change('/clientes', staff, { nome: 'Escalada', situacao: 'INATIVO' }, 400);
    await change('/clientes', psy1, { nome: 'Sem permissão' }, 403);
    client1 = await change('/clientes', staff, { nome: 'Paciente Teste A' });
    client2 = await change('/clientes', staff, { nome: 'Paciente Teste B', email: null, data_nascimento: '2000-02-29' });
    await get('/clientes/abc', admin, 400);
    assert.equal((await get('/clientes?q=' + encodeURIComponent("' OR '1'='1"), admin)).total, 0);
    await get('/clientes?limit=101', admin, 400);
    sql(`INSERT INTO CLIENTES (id, nome) VALUES
      (9007199254740992, 'ID exato A'), (9007199254740993, 'ID exato B');`, ['AuraPsi']);
    assert.equal((await get('/clientes/9007199254740992', admin)).nome, 'ID exato A');
    assert.equal((await get('/clientes/9007199254740993', admin)).id, '9007199254740993');
    await get('/clientes/9007199254740994', admin, 404);

    async function link(profile, patient) {
      const { id: psicologo_id } = profile, { id: cliente_id } = patient;
      return fetch(base + '/api/vinculos', { method: 'POST', headers: {
        'content-type': 'application/json', cookie: admin.cookie, 'x-csrf-token': admin.csrf
      }, body: JSON.stringify({ psicologo_id, cliente_id }) });
    }
    const simultaneous = await Promise.all([link(prof1, client1), link(prof1, client1)]);
    assert.deepEqual(simultaneous.map(result => result.status).sort(), [201, 409]);
    relation1 = await simultaneous.find(result => result.status === 201).json();
    relation2 = await (await link(prof2, client2)).json();
    assert.ok(relation2.id);
    assert.deepEqual((await get('/clientes', psy1)).dados.map(c => c.id), [client1.id]);
    await get(`/clientes/${client2.id}`, psy1, 404);
    await get(`/clientes/${client1.id}`, psy2, 404);
    const address = { logradouro: 'Rua Fictícia', cidade: 'Salvador', uf: 'BA' };
    await change('/enderecos', admin, { ...address, usuario_id: admin.id, cliente_id: client1.id }, 400);
    const saved = await change('/enderecos', staff, { ...address, cliente_id: client1.id });
    await get(`/enderecos?cliente_id=${client1.id}`, psy2, 404);
    await change(`/enderecos/${saved.id}`, psy1, { numero: '5' }, 403, 'PATCH');
    await change(`/enderecos/${saved.id}`, staff, { numero: '5' }, 200, 'PATCH');

    healthPlan = await change('/planos-saude', admin, { nome: 'Plano Fictício' });
    await change('/planos-saude', staff, { nome: 'Não permitido' }, 403);
    await change(`/psicologos/${prof1.id}/planos`, psy1, {
      plano_saude_id: healthPlan.id, aceito_desde: '2025-01-01', aceito_ate: '2024-12-31'
    }, 400);
    await change(`/psicologos/${prof1.id}/planos`, psy1, { plano_saude_id: healthPlan.id, aceito_desde: '2025-01-01' });
    association = await change(`/clientes/${client1.id}/planos`, staff, {
      plano_saude_id: healthPlan.id, valido_ate: '2020-01-01', numero_carteira: 'fictícia'
    });
    await get(`/clientes/${client1.id}/planos`, psy2, 404);
  });

  await t.test('gestão de usuários: edição, perfil, situação, filtros e totais do painel', async () => {
    // Usuário só deste teste, para não mexer nas contas usadas pelos outros
    const alvo = await change('/usuarios', admin, { nome: 'Usuário Edição', email: 'edicao@example.test', senha, perfil: 'atendente' });
    const sessaoInicial = await login(alvo.email);

    // Edição de nome e e-mail (cada campo pode vir sozinho)
    assert.equal((await change(`/usuarios/${alvo.id}`, admin, { nome: 'Nome Novo' }, 200, 'PATCH')).nome, 'Nome Novo');
    const editado = await change(`/usuarios/${alvo.id}`, admin, { email: 'edicao.novo@example.test' }, 200, 'PATCH');
    assert.equal(editado.email, 'edicao.novo@example.test');
    assert.doesNotMatch(JSON.stringify(editado), /senha_hash|token_hash/);

    // Dados inválidos e conflitos
    await change(`/usuarios/${alvo.id}`, admin, {}, 400, 'PATCH');
    await change(`/usuarios/${alvo.id}`, admin, { perfil: 'inexistente' }, 400, 'PATCH');
    await change(`/usuarios/${alvo.id}`, admin, { situacao: 'ATIVO' }, 400, 'PATCH');
    await change(`/usuarios/${alvo.id}`, admin, { email: adminEmail }, 409, 'PATCH');
    await change('/usuarios/999999999', admin, { nome: 'Ninguém' }, 404, 'PATCH');

    // Só o administrador edita, e a requisição precisa do token CSRF
    await change(`/usuarios/${alvo.id}`, staff, { nome: 'Sem permissão' }, 403, 'PATCH');
    await change(`/usuarios/${alvo.id}`, psy1, { nome: 'Sem permissão' }, 403, 'PATCH');
    await change(`/usuarios/${alvo.id}`, admin, { nome: 'Sem token' }, 403, 'PATCH', false);

    // Regras do perfil: ninguém muda o próprio, e quem já é psicólogo cadastrado não muda
    await change(`/usuarios/${psy1.id}`, admin, { perfil: 'atendente' }, 409, 'PATCH');
    assert.equal((await change(`/usuarios/${admin.id}`, admin, { nome: 'Adriano' }, 200, 'PATCH')).perfil, 'administrador');

    // Trocar o perfil derruba as sessões da pessoa
    await get('/auth/me', sessaoInicial, 200);
    const promovido = await change(`/usuarios/${alvo.id}`, admin, { perfil: 'administrador' }, 200, 'PATCH');
    assert.equal(promovido.perfil, 'administrador');
    await get('/auth/me', sessaoInicial, 401);
    // Agora existem dois administradores, então só a regra do próprio perfil pode barrar isto
    await change(`/usuarios/${admin.id}`, admin, { perfil: 'atendente' }, 409, 'PATCH');
    await get('/auth/me', admin, 200);
    const sessaoAdmin = await login(editado.email);
    await get('/usuarios', sessaoAdmin, 200);
    await change(`/usuarios/${alvo.id}`, admin, { perfil: 'atendente' }, 200, 'PATCH');
    await get('/usuarios', sessaoAdmin, 401);

    // Inativar: a sessão cai, o login é recusado e os totais do painel acompanham
    const sessaoAtiva = await login(editado.email);
    const antes = (await get('/dashboard', admin)).usuarios;
    assert.equal(antes.total, antes.ativos + antes.inativos + antes.bloqueados);
    await change(`/usuarios/${admin.id}/situacao`, admin, { situacao: 'INATIVO' }, 409, 'PATCH');
    await change(`/usuarios/${alvo.id}/situacao`, admin, { situacao: 'INATIVO' }, 204, 'PATCH');
    await get('/auth/me', sessaoAtiva, 401);
    await request('/api/auth/login', 401, { method: 'POST', data: { email: editado.email, senha } });
    const depois = (await get('/dashboard', admin)).usuarios;
    assert.deepEqual(depois, { total: antes.total, ativos: antes.ativos - 1, inativos: antes.inativos + 1, bloqueados: antes.bloqueados });

    // Filtro por situação na lista de usuários
    const inativos = await get('/usuarios?situacao=INATIVO', admin);
    assert.ok(inativos.dados.some(u => u.id === alvo.id));
    assert.ok(inativos.dados.every(u => u.situacao === 'INATIVO'));
    assert.ok(!(await get('/usuarios?situacao=ATIVO', admin)).dados.some(u => u.id === alvo.id));

    // Reativar devolve o acesso
    await change(`/usuarios/${alvo.id}/situacao`, admin, { situacao: 'ATIVO' }, 204, 'PATCH');
    await login(editado.email);

    // O painel de usuários é só do administrador
    assert.equal((await get('/dashboard', psy1)).usuarios, undefined);

    // A edição fica registrada na auditoria
    assert.ok((await get('/auditoria?acao=EDITAR&tipo_registro=USUARIO', admin)).total >= 3);
  });

  await t.test('pacientes: filtro por situação e inativação', async () => {
    const paciente = await change('/clientes', staff, { nome: 'Paciente Filtro Situação' });
    await change(`/clientes/${paciente.id}/situacao`, admin, { situacao: 'INATIVO' }, 204, 'PATCH');

    const inativos = await get('/clientes?situacao=INATIVO', admin);
    assert.ok(inativos.dados.some(c => c.id === paciente.id));
    assert.ok(inativos.dados.every(c => c.situacao === 'INATIVO'));
    assert.ok(!(await get('/clientes?situacao=ATIVO', admin)).dados.some(c => c.id === paciente.id));

    // O filtro funciona junto com a busca por nome
    const achado = await get('/clientes?situacao=INATIVO&q=' + encodeURIComponent('Filtro Situação'), admin);
    assert.equal(achado.total, 1);
    assert.equal((await get('/clientes?situacao=ATIVO&q=' + encodeURIComponent('Filtro Situação'), admin)).total, 0);

    // Reativar tira o paciente da lista de inativos
    await change(`/clientes/${paciente.id}/situacao`, admin, { situacao: 'ATIVO' }, 204, 'PATCH');
    assert.ok(!(await get('/clientes?situacao=INATIVO', admin)).dados.some(c => c.id === paciente.id));
  });

  await t.test('agenda, convênio, simultaneidade, confirmação e dashboard', async () => {
    const year = new Date().getUTCFullYear() + 1;
    const day = `${year}-06-20`;
    const slot = (start, end, rel = relation1.id) => ({ vinculo_id: rel,
      inicio_em: `${day}T${start}`, fim_em: `${day}T${end}`, modalidade: 'PARTICULAR', formato_atendimento: 'ONLINE' });
    const convenio = { ...slot('14:00','14:50'), modalidade: 'CONVENIO', cliente_plano_id: association.id };
    await change('/atendimentos', psy1, convenio, 409);
    await change(`/clientes/${client1.id}/planos/${association.id}`, staff, { valido_ate: null }, 200, 'PATCH');
    await change('/atendimentos', psy2, { ...convenio, vinculo_id: relation2.id }, 409);
    await change('/atendimentos', psy1, convenio);
    await change('/atendimentos', psy1, { ...slot('15:00','15:50'), criado_por_usuario_id: admin.id }, 400);
    await change('/atendimentos', psy1, slot('15:00','14:30'), 400);
    const a = await change('/atendimentos', staff, slot('15:00','15:50'));
    const adjacent = await change('/atendimentos', psy1, slot('15:50','16:40'));
    assert.equal(a.criado_por_usuario_id, staff.id);
    await change('/atendimentos', psy1, slot('15:20','16:20'), 409);
    await change(`/atendimentos/${adjacent.id}`, psy1, { inicio_em: `${day}T15:49` }, 409, 'PATCH');
    const collision = slot('17:00','17:50');
    const responses = await Promise.all([staff, psy1].map(as => fetch(base + '/api/atendimentos', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: as.cookie, 'x-csrf-token': as.csrf },
      body: JSON.stringify(collision)
    })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
    await change('/atendimentos', psy2, slot('15:00','15:50', relation2.id));
    await get(`/atendimentos/${a.id}`, psy2, 404);
    await change(`/atendimentos/${a.id}/realizar`, psy1, {}, 409);
    await change(`/atendimentos/${a.id}/confirmar`, staff, { confirmado_por_usuario_id: admin.id }, 400);
    const confirmed = await change(`/atendimentos/${a.id}/confirmar`, staff, {}, 200);
    assert.equal(confirmed.confirmado_por_usuario_id, staff.id);
    assert.ok(confirmed.confirmado_em);
    await change(`/atendimentos/${a.id}/realizar`, staff, {}, 403);
    assert.equal((await change(`/atendimentos/${a.id}/realizar`, psy1, {}, 200)).situacao, 'REALIZADO');
    await change(`/atendimentos/${a.id}/cancelar`, admin, {}, 409);
    await change(`/atendimentos/${adjacent.id}/confirmar`, psy1, {}, 200);
    await change(`/atendimentos/${adjacent.id}/nao-compareceu`, psy1, {}, 200);
    const free = await change('/atendimentos', staff, slot('18:00','18:50'));
    await change(`/atendimentos/${free.id}/cancelar`, staff, {}, 200);
    await change('/atendimentos', staff, slot('18:00','18:50'));
    const dash = await get('/dashboard', psy1);
    assert.equal(dash.clientes, 1);
    assert.equal(dash.profissionais, 1);
    assert.ok(dash.proximos.length > 0 && dash.proximos.length <= 6);
    assert.ok(dash.proximos.every(row => row.psicologo_id === prof1.id));
    assert.ok((await get('/dashboard', admin)).clientes > 1);
  });

  await t.test('prontuário, auditoria, logout e persistência após reiniciar', async () => {
    const record = await change(`/vinculos/${relation1.id}/prontuario`, admin, {});
    await change(`/vinculos/${relation1.id}/prontuario`, psy1, {}, 409);
    await get(`/vinculos/${relation1.id}/prontuario`, staff, 403);
    await get(`/vinculos/${relation1.id}/prontuario`, psy2, 404);
    assert.equal((await get(`/vinculos/${relation1.id}/prontuario`, admin)).id, record.id);
    const path = `/prontuarios/${record.id}/evolucoes`;
    const conteudo = 'Texto fictício sigiloso ' + randomBytes(8).toString('hex');
    await get(path, admin, 403);
    await get(path, staff, 403);
    await get(path, psy2, 404);
    await change(path, admin, { conteudo }, 403);
    await change(path, psy2, { conteudo }, 404);
    await change(path, psy1, { conteudo, autor_usuario_id: admin.id }, 400);
    const evolution = await change(path, psy1, { categoria: 'avaliacao', conteudo });
    assert.equal(evolution.autor_usuario_id, psy1.id);
    await change(`/prontuarios/${record.id}/encerrar`, psy1, {}, 200);
    await change(path, psy1, { conteudo }, 409);
    await change(`/vinculos/${relation1.id}/encerrar`, admin, {}, 204, 'PATCH');
    await get(`/clientes/${client1.id}`, psy1, 404);
    await stopApp();
    await startApp();
    assert.equal((await get('/auth/me', psy1)).id, psy1.id);
    assert.equal((await get(path, psy1)).dados[0].conteudo, conteudo);
    const audit = await get('/auditoria?limit=100', admin);
    assert.ok(audit.dados.some(row => row.acao === 'LER_EVOLUCOES'));
    assert.ok(audit.dados.every(row => row.detalhes === undefined));
    assert.doesNotMatch(JSON.stringify(audit), new RegExp(conteudo));
    await change('/auth/logout', psy1, undefined, 204);
    await get('/auth/me', psy1, 401);
  });

  if (process.env.AURAPSI_BROWSER === '1') {
    await t.test('fluxo real no Chromium com a interface existente', async () => {
      const { browserFlow } = require('./browser.cjs');
      await browserFlow(base, { adminEmail, senha });
    });
  }

  await t.test('limite de tentativas, cookie de produção e indisponibilidade', async () => {
    await stopApp();
    await startApp({ NODE_ENV: 'production', TRUST_PROXY: '127.0.0.1' });
    const loginInput = { method: 'POST', data: { email: adminEmail, senha } };
    await request('/api/auth/login', 403, loginInput);
    const [, headers] = await request('/api/auth/login', 200, { ...loginInput,
      headers: { 'x-forwarded-proto': 'https' } });
    assert.match(headers.get('set-cookie'), /^__Host-aurapsi=.*; Secure/);
    for (let i = 0; i < 18; i++) {
      await request('/api/auth/login', 400, { method: 'POST', data: {}, headers: { 'x-forwarded-proto': 'https' } });
    }
    await request('/api/auth/login', 429, loginInput);
    docker(['stop', '-t', '2', container]);
    running = false;
    const [failure] = await request('/healthz', 503);
    assert.deepEqual(failure, { status: 'indisponivel' });
    await get('/auth/me', admin, 401);
  });
});
