import { expect, test } from '@playwright/test';
import { go, setupDiary } from './helpers';

// Store / review screenshots. Run with:  SHOTS=1 npx playwright test zz-screenshots
test.skip(!process.env.SHOTS, 'Only when SHOTS=1');

async function addEntry(page: import('@playwright/test').Page, title: string, body: string, mood: string, date?: string) {
  await go(page, '/entry/new' + (date ? `?date=${date}` : ''));
  await page.getByRole('radio', { name: mood }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Write your entry').fill(body);
  await page.getByText('Saved').first().waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
}

async function addExpense(page: import('@playwright/test').Page, amount: string, category: string, note: string, income = false) {
  await go(page, '/expense/new');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByRole('button', { name: category }).click();
  await page.getByLabel('Note', { exact: true }).fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(200);
}

test('screenshots', async ({ page }, info) => {
  const dir = process.env.SHOTS_DIR ?? info.outputPath();
  const shot = (name: string) => page.screenshot({ path: `${dir}/${info.project.name}-${name}.png`, fullPage: false });
  const today = new Date();
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const daysAgo = (n: number) => ymd(new Date(today.getTime() - n * 86_400_000));

  await page.goto('/');
  await shot('01-welcome');
  await setupDiary(page, { name: 'Taha', currency: 'PKR' });

  await addEntry(page, 'Picnic by the lake', 'We packed sandwiches and chai and sat by the water until sunset. The kids fed the ducks.', 'Great', daysAgo(0));
  await addEntry(page, 'Busy day at work', 'Three meetings back to back. Finished the report though.', 'Okay', daysAgo(1));
  await addEntry(page, 'Long walk', 'Walked 8 km in the evening. Felt fresh afterwards.', 'Good', daysAgo(2));
  await addEntry(page, 'Missed the bus', 'Rain, traffic and a cold. Not my day.', 'Bad', daysAgo(4));
  await addExpense(page, '120000', 'Salary', 'December salary', true);
  await addExpense(page, '1250', 'Food & Dining', 'Biryani with friends');
  await addExpense(page, '8500', 'Groceries', 'Monthly groceries');
  await addExpense(page, '3200', 'Fuel', 'Petrol');
  await addExpense(page, '4500', 'Bills & Utilities', 'Electricity bill');
  await addExpense(page, '2000', 'Mobile & Internet', 'Internet package');

  await go(page, '/note/new');
  await page.getByLabel('Title').fill('Shopping list');
  await page.getByRole('button', { name: 'Checklist' }).click();
  for (const item of ['Milk', 'Eggs', 'Bread', 'Tea']) {
    await page.getByLabel('Add item').fill(item);
    await page.getByLabel('Add item').press('Enter');
  }
  await page.getByRole('button', { name: 'Pin' }).click();
  await page.getByText('Saved').first().waitFor();
  await page.getByRole('button', { name: 'Back' }).click();

  for (const [name, path] of [
    ['02-home', '/'],
    ['03-diary', '/journal'],
    ['04-calendar', '/journal?view=calendar'],
    ['06-money', '/money'],
    ['07-add-expense', '/expense/new'],
    ['08-notes', '/notes'],
    ['09-insights', '/insights'],
    ['10-settings', '/settings'],
    ['11-more', '/more'],
  ] as const) {
    await go(page, path);
    await page.waitForTimeout(400);
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 8000 });
    await shot(name);
  }
  await go(page, '/journal');
  await page.getByText('Picnic by the lake').click();
  await page.waitForTimeout(300);
  await shot('05-entry');

  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  for (const [name, path] of [
    ['12-dark-home', '/'],
    ['13-dark-money', '/money'],
    ['14-dark-insights', '/insights'],
  ] as const) {
    await go(page, path);
    await page.waitForTimeout(400);
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 8000 });
    await shot(name);
  }
});
