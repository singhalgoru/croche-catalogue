import { expect, test } from '@playwright/test';
import { goToAdminSection } from './adminNavigation';
import { installMockSupabase } from './mockSupabase';

test('lists existing product patterns and privately downloads Word and PDF on desktop and mobile', async ({ page }) => {
  await installMockSupabase(page);
  const patterns = [{ product_id: '00000000-0000-4000-8000-000000000001', product_name: 'Lotus flower',
    revision: '00000000-0000-4000-8000-000000000002', filename: 'Lotus.docx', pdf_filename: 'Lotus.pdf',
    size: 1024, pdf_size: 2048, language: 'en', updated_at: '2026-12-23T00:00:00Z' }];
  const downloads: string[] = [];
  await page.route('**/rest/v1/admin_image_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_image_folders*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_document_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_video_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/list_product_patterns', route => route.fulfill({ json: patterns }));
  for (const [rpc, filename, data] of [
    ['read_product_pattern', 'Lotus.docx', 'UEsDBAA='],
    ['read_product_pattern_pdf', 'Lotus.pdf', Buffer.from('%PDF-1.7 fixture').toString('base64')],
  ]) {
    await page.route(`**/rest/v1/rpc/${rpc}`, route => {
      expect(route.request().postDataJSON()).toEqual({
        target_product: patterns[0]!.product_id, expected_revision: patterns[0]!.revision,
      });
      downloads.push(filename!);
      return route.fulfill({ json: { filename, data } });
    });
  }
  await page.goto('./#admin');
  await page.getByLabel('Email').fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await goToAdminSection(page, 'Asset library');
  const library = page.getByRole('region', { name: 'Product patterns' });
  await expect(library.getByText('Lotus flower', { exact: true })).toBeVisible();
  expect(downloads).toEqual([]);
  await library.getByLabel('Search product patterns').fill('LOTUS.PDF');
  for (const format of ['Word', 'PDF']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      library.getByRole('button', { name: `Download ${format} pattern for Lotus flower` }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(format === 'Word' ? 'Lotus.docx' : 'Lotus.pdf');
  }
  expect(downloads).toEqual(['Lotus.docx', 'Lotus.pdf']);
  await library.getByLabel('Search product patterns').fill('missing');
  await expect(library.getByText('No matching product patterns.')).toBeVisible();
  patterns.push({ ...patterns[0]!, product_id: '00000000-0000-4000-8000-000000000003', product_name: 'New flower' });
  await library.getByLabel('Search product patterns').fill('');
  await library.getByRole('button', { name: 'Refresh patterns' }).click();
  await expect(library.getByText('New flower', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('browses nested folders and selects multiple local images on desktop and mobile', async ({ page }, testInfo) => {
  if ((page.viewportSize()?.width ?? 1024) < 640) await page.setViewportSize({ width: 360, height: 780 });
  const nestedFolder = `roses-${'a'.repeat(54)}`;
  const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const id = '00000000-0000-4000-8000-000000000001';
  const imagePath = `r2:products/flowers/${nestedFolder}/${owner}/${id}`;
  let folders: Array<{ image_path: string; folder: string }> = [];
  let libraryLoads = 0;
  await installMockSupabase(page);
  await page.route('**/rest/v1/admin_document_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_video_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_image_assets*', route => {
    libraryLoads += 1;
    return route.fulfill({ json: [{
      id, folder: `flowers/${nestedFolder}`,
      filename: 'red-rose.webp', image_path: imagePath,
      image_url: `https://images.luviacreations.com/products/flowers/${nestedFolder}/${owner}/${id}.webp`,
    }] });
  });
  await page.route('**/rest/v1/admin_image_folders*', route => route.fulfill({ json: folders }));
  await page.route('**/rest/v1/rpc/admin_image_usage', route => route.fulfill({
    json: [{ kind: 'Product', location: 'Red rose' }],
  }));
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
  expect(libraryLoads).toBe(0);
  await goToAdminSection(page, 'Asset library');
  await expect.poll(() => libraryLoads).toBeGreaterThan(0);
  if (testInfo.project.name === 'mobile-chromium') {
    const picker = page.getByLabel('Jump to admin section');
    const arrow = picker.locator('..').locator('svg');
    const pickerBox = await picker.boundingBox();
    const arrowBox = await arrow.boundingBox();
    expect(pickerBox).not.toBeNull();
    expect(arrowBox).not.toBeNull();
    if (!pickerBox || !arrowBox) throw new Error('Mobile section picker or arrow is not visible');
    expect(Math.abs((arrowBox.y + arrowBox.height / 2) - (pickerBox.y + pickerBox.height / 2))).toBeLessThan(1);
    expect(pickerBox.x + pickerBox.width - (arrowBox.x + arrowBox.width)).toBeGreaterThanOrEqual(12);
  }
  await expect(page.getByText('1.5 KiB of image storage')).toBeVisible();
  await page.getByLabel('Search assets').fill('RED-ROSE');
  await expect(page.getByRole('img', { name: 'red-rose.webp' })).toBeVisible();
  await expect(page.getByText(`Folder: flowers/${nestedFolder}`)).toBeVisible();
  await page.getByRole('button', { name: 'Open folder of red-rose.webp' }).click();
  await expect(page.getByLabel('Search assets')).toHaveValue('');
  await page.getByRole('button', { name: 'All folders' }).click();
  await page.getByRole('button', { name: 'Open folder flowers' }).click();
  await page.getByRole('button', { name: `Open folder ${nestedFolder}` }).click();
  const image = page.getByRole('img', { name: 'red-rose.webp' });
  await expect(image).toBeVisible();
  await expect(page.getByText('Full image size: 256 B')).toBeVisible();
  await page.getByRole('button', { name: 'Check usage of red-rose.webp' }).click();
  const usage = page.getByRole('dialog', { name: 'Recorded usage: red-rose.webp' });
  await expect(usage.getByText('Product: Red rose')).toBeVisible();
  await expect(usage.getByText(/External sites and messages cannot be checked/)).toBeVisible();
  await usage.getByRole('button', { name: 'Close Recorded usage: red-rose.webp' }).click();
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
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Browse images', { exact: true }).click(),
  ]);
  await chooser.setFiles([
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

  await goToAdminSection(page, 'Products');
  await page.getByRole('button', { name: /Add product/ }).click();
  const form = page.getByRole('dialog', { name: 'Add product', exact: true });
  await form.getByLabel('Product name', { exact: false }).fill('Library rose');
  await form.getByRole('button', { name: 'Choose from asset library' }).click();
  const picker = page.getByRole('dialog', { name: 'Select library images' });
  await picker.getByRole('button', { name: 'organized' }).click();
  await picker.getByRole('button', { name: 'roses' }).click();
  if (testInfo.project.name === 'mobile-chromium') {
    await picker.getByRole('button', { name: 'Select red-rose.webp' }).click();
    await picker.getByRole('button', { name: 'Use selected images' }).click();
  } else {
    await picker.getByRole('button', { name: 'Select red-rose.webp' }).dblclick();
  }
  await expect(picker).not.toBeVisible();
  await expect(form.getByText('Library: red-rose.webp')).toBeVisible();
  await expect(form.getByLabel('Variant image')).not.toHaveAttribute('required', '');
  await form.getByRole('button', { name: 'Choose angles from asset library' }).click();
  await picker.getByRole('button', { name: 'organized' }).click();
  await picker.getByRole('button', { name: 'roses' }).click();
  if (testInfo.project.name === 'mobile-chromium') {
    await picker.getByRole('button', { name: 'Select red-rose.webp' }).click();
    await picker.getByRole('button', { name: 'Use selected images' }).click();
  } else {
    await picker.getByRole('button', { name: 'Select red-rose.webp' }).dblclick();
  }
  await expect(form.getByRole('button', { name: 'Remove additional photo 1' })).toBeVisible();
  await form.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved for all admins on every device. Open Drafts to continue.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Drafts (1)', exact: true }).click();
  await page.getByRole('button', { name: 'Continue Library rose', exact: true }).click();
  await expect(form.getByText('Library: red-rose.webp')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Remove additional photo 1' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('uploads and filters private documents in nested folders', async ({ page }) => {
  const documents: Array<{ id: string; folder: string; filename: string; media_type: string; size_bytes: number; status: string }> = [];
  await installMockSupabase(page);
  await page.route('**/rest/v1/admin_video_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_image_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_image_folders*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_document_assets*', route => route.fulfill({ json: documents }));
  await page.route('**/functions/v1/admin-documents', async route => {
    const request = route.request();
    if (request.headers()['content-type']?.startsWith('multipart/form-data')) {
      expect(request.postData()).toContain('flowers/roses');
      documents.push({ id: '11111111-1111-4111-8111-111111111111', folder: 'flowers/roses',
        filename: 'guide.pdf', media_type: 'application/pdf', size_bytes: 8, status: 'available' });
      await route.fulfill({ json: { uploaded: true, id: documents[0].id } });
    } else {
      expect(request.postDataJSON()).toEqual({ action: 'download', id: documents[0].id });
      await route.fulfill({ contentType: 'application/octet-stream', body: '%PDF-1.7' });
    }
  });

  await page.goto('./#admin');
  await page.getByLabel('Email').fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await goToAdminSection(page, 'Asset library');
  await page.getByLabel('Document folder').fill('flowers/roses');
  const [documentChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Browse documents', { exact: true }).click(),
  ]);
  await documentChooser.setFiles({
    name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7'),
  });
  await page.getByRole('button', { name: 'Upload 1 document' }).click();
  await expect(page.getByText('1 document uploaded privately.')).toBeVisible();
  await expect(page.getByText(/guide.pdf/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'PDF document' })).toBeVisible();
  await page.getByLabel('Asset type').selectOption('images');
  await expect(page.getByText(/guide.pdf/)).not.toBeVisible();
  await page.getByLabel('Asset type').selectOption('pdf');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download guide.pdf' }).click();
  expect((await download).suggestedFilename()).toBe('guide.pdf');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('filters private videos by folder and opens the processed preview', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111';
  await installMockSupabase(page);
  await page.route('**/rest/v1/admin_image_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_image_folders*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_document_assets*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/admin_video_assets*', route => route.fulfill({ json: [{
    job_id: id, folder: 'roses/making', filename: 'making.mp4',
    product_video_jobs: { id, status: 'review', error: null, updated_at: new Date().toISOString(), original_deleted_at: null },
  }] }));
  await page.route('**/functions/v1/product-videos', route => route.fulfill({ json: {
    videoUrl: 'https://account.r2.cloudflarestorage.com/private/video.mp4?signature=fixture',
    posterUrl: 'https://account.r2.cloudflarestorage.com/private/poster.webp?signature=fixture',
    durationSeconds: 10, videoBytes: 500, width: 720, height: 480, expiresAt: '2026-12-14T00:00:00Z',
  } }));
  await page.route('**/private/poster.webp*', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.goto('./#admin');
  await page.getByLabel('Email').fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await goToAdminSection(page, 'Asset library');
  const [videoChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Browse video', { exact: true }).click(),
  ]);
  await videoChooser.setFiles({ name: 'new.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video') });
  await expect(page.getByText('Selected: new.mp4')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload video' })).toBeEnabled();
  await page.getByRole('button', { name: 'Open folder roses' }).click();
  await page.getByRole('button', { name: 'Open folder making' }).click();
  await page.getByLabel('Asset type').selectOption('images');
  await expect(page.getByText('making.mp4 — review')).not.toBeVisible();
  await page.getByLabel('Asset type').selectOption('videos');
  await expect(page.getByText('making.mp4 — review')).toBeVisible();
  await page.getByText('making.mp4 — review').scrollIntoViewIfNeeded();
  const thumbnail = page.getByRole('img', { name: 'Video thumbnail: making.mp4' });
  await expect(thumbnail).toBeVisible();
  await expect.poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Preview making.mp4' }).click();
  await expect(page.getByRole('dialog', { name: 'Video preview: making.mp4' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
