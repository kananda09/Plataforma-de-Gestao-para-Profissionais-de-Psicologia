const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

async function browserFlow(base, { adminEmail, senha }) {
  const browser = await chromium.launch({
    executablePath: process.env.AURAPSI_CHROMIUM || '/usr/bin/chromium', headless: true
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const goto = name => page.goto(`${base}/pages/${name}.html`);
    const click = name => page.getByRole('button', { name, exact: true }).click();
    const input = (id, value) => page.locator('#' + id).fill(value);
    const exists = text => page.getByText(text, { exact: true }).waitFor({ state: 'visible' });
    async function login(email) {
      await goto('login');
      await input('email', email);
      await input('senha', senha);
      await click('Entrar no Aurapsi →');
      await page.waitForURL('**/inicio.html');
      await page.getByRole('heading', { name: 'Visão geral' }).waitFor();
    }
    async function logout() {
      await click('↪ Sair');
      await page.waitForURL('**/login.html');
    }

    await goto('prontuarios');
    await page.waitForURL('**/login.html');
    await login(adminEmail);
    await goto('profissionais');
    await input('nome', 'Profissional Navegador');
    await input('email', 'browser-psy@example.test');
    await input('senha', senha);
    await input('crp', 'CRP UI');
    await click('Cadastrar profissional →');
    await page.getByRole('cell', { name: /Profissional Navegador/ }).waitFor();

    await goto('pacientes');
    await input('nome', 'Paciente Navegador');
    await page.locator('#psicologo option').filter({ hasText: 'Profissional Navegador' }).waitFor({ state: 'attached' });
    await page.locator('#psicologo').selectOption({ label: 'Profissional Navegador' });
    await click('Salvar paciente →');
    await page.getByRole('cell', { name: 'Paciente Navegador' }).waitFor();

    const label = 'Paciente Navegador · Profissional Navegador';
    async function selectLink() {
      await page.locator('#vinculo option').filter({ hasText: label }).waitFor({ state: 'attached' });
      await page.locator('#vinculo').selectOption({ label });
    }
    await goto('prontuarios');
    await selectLink();
    await click('Abrir prontuário');
    await page.getByText(/^Aberto em/).waitFor();
    assert.equal(await page.locator('#clinico').isVisible(), false);

    await logout();
    await login('browser-psy@example.test');
    await goto('pacientes');
    await page.getByRole('cell', { name: 'Paciente Navegador' }).waitFor();
    assert.equal(await page.locator('#formPaciente').isVisible(), false);
    assert.equal(await page.getByRole('cell', { name: 'Paciente Teste B' }).count(), 0);

    await goto('prontuarios');
    await selectLink();
    await input('texto', 'Evolução fictícia no navegador <b>como texto</b>');
    await click('Registrar evolução');
    await exists('Evolução fictícia no navegador <b>como texto</b>');

    await goto('agendamentos');
    await selectLink();
    const year = new Date().getUTCFullYear() + 1;
    await input('inicio', `${year}-07-20T10:00`);
    await input('fim', `${year}-07-20T10:50`);
    await click('Salvar agendamento →');
    await page.getByRole('row', { name: /Paciente Navegador/ }).waitFor();
    await click('Confirmar');
    await page.getByRole('cell', { name: 'Confirmado' }).waitFor();
    await goto('dash');
    await page.getByRole('heading', { name: 'Próximos atendimentos' }).waitFor();

    await logout();
    await login('staff@example.test');
    await goto('prontuarios');
    await page.waitForURL('**/acesso-negado.html');
    assert.deepEqual(errors, []);
    const storage = await page.evaluate(() => [localStorage.length, sessionStorage.length]);
    assert.deepEqual(storage, [0, 0]);
  } finally {
    await browser.close();
  }
}

module.exports = { browserFlow };
