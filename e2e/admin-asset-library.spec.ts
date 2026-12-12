import { expect, test } from '@playwright/test';
import { goToAdminSection } from './adminNavigation';
import { installMockSupabase } from './mockSupabase';

test('browses nested folders and selects multiple local images on desktop and mobile', async ({ page }, testInfo) => {
  if ((page.viewportSize()?.width ?? 1024) < 640) await page.setViewportSize({ width: 360, height: 780 });
  const nestedFolder = `roses-${'a'.repeat(54)}`;
  const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const id = '00000000-0000-4000-8000-000000000001';
  const imagePath = `r2:products/flowers/${nestedFolder}/${owner}/${id}`;
  let folders: Array<{ image_path: string; folder: string }> = [];
  await installMockSupabase(page);
  await page.route('**/rest/v1/admin_image_assets*', route => route.fulfill({ json: [{
    id, folder: `flowers/${nestedFolder}`,
    filename: 'red-rose.webp', image_path: imagePath,
    image_url: `https://images.luviacreations.com/products/flowers/${nestedFolder}/${owner}/${id}.webp`,
  }] }));
  await page.route('**/rest/v1/admin_image_folders*', route => route.fulfill({ json: folders }));
  await page.route('**/rest/v1/rpc/organize_admin_image_assets', route => {
    const body = route.request().postDataJSON() as { p_image_paths: string[]; p_folder: string };
    folders = body.p_image_paths.map(image_path => ({ image_path, folder: body.p_folder }));
    return route.fulfill({ json: folders.length });
  });
  await page.route('https://images.luviacreations.com/products/**', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.goto('./#admin');
  await page.getByLabel('Email').fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await goToAdminSection(page, 'Asset library');
  await page.getByRole('button', { name: 'Open folder flowers' }).click();
  await page.getByRole('button', { name: `Open folder ${nestedFolder}` }).click();
  const image = page.getByRole('img', { name: 'red-rose.webp' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.currentSrc))
    .toMatch(/-w(?:480|960)\.webp$/);
  if (testInfo.project.name === 'mobile-chromium') {
    await page.getByRole('button', { name: 'Preview red-rose.webp' }).click();
  } else {
    await image.dblclick();
  }
  const dialog = page.getByRole('dialog', { name: 'Image preview: red-rose.webp' });
  await expect(dialog.getByRole('img', { name: 'Preview of red-rose.webp' }))
    .toHaveAttribute('src', `https://images.luviacreations.com/products/flowers/${nestedFolder}/${owner}/${id}.webp`);
  await dialog.getByRole('button', { name: 'Close Image preview: red-rose.webp' }).click();
  const folder = page.getByLabel('R2 folder');
  await expect(folder).toHaveValue(`flowers/${nestedFolder}`);
  expect(await folder.evaluate((element: HTMLInputElement) => element.validity.valid)).toBe(true);
  await page.getByLabel('Images', { exact: true }).setInputFiles([
    { name: 'one.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('one') },
    { name: 'two.png', mimeType: 'image/png', buffer: Buffer.from('two') },
  ]);
  await expect(page.getByRole('button', { name: 'Upload 2 images' })).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Select red-rose.webp for organization' }).check();
  await page.getByLabel('Organize into folder').fill('organized/roses');
  await page.getByRole('button', { name: 'Organize selected images' }).click();
  await expect(page.getByText('1 image organized in organized/roses. Image URLs have not changed.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'red-rose.webp' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'red-rose.webp' })).toHaveAttribute('src',
    `https://images.luviacreations.com/products/flowers/${nestedFolder}/${owner}/${id}-w480.webp`);
  expect(folders).toEqual([{ image_path: imagePath, folder: 'organized/roses' }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.reload();
  await goToAdminSection(page, 'Asset library');
  await page.getByRole('button', { name: 'Open folder organized' }).click();
  await page.getByRole('button', { name: 'Open folder roses' }).click();
  await expect(page.getByRole('img', { name: 'red-rose.webp' })).toBeVisible();
  await expect(page.getByLabel('R2 folder')).toHaveValue('organized/roses');
  await page.getByRole('button', { name: 'Parent folder' }).click();
  await expect(page.getByLabel('R2 folder')).toHaveValue('organized');
  await page.getByRole('button', { name: 'All folders' }).click();
  await expect(page.getByLabel('R2 folder')).toHaveValue('');
});
