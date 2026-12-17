import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { INSTALL_GUIDE } from '../../contracts/guide-links';
import { GUIDES } from '../../contracts/guides';
import { guidePage } from './GuidePage';

it('lists each guide’s questions in its contents, under an id no section of it takes', () => {
  for (const guide of GUIDES) {
    expect(guide.sections.map(({ id }) => id)).not.toContain('faq');
    const html = renderToStaticMarkup(guidePage(guide.path));
    expect(html).toContain('href="#faq"');
    expect(html).toContain('id="faq"');
  }
});

it('draws a command as code and a file to get as a link to it', () => {
  const html = renderToStaticMarkup(guidePage(INSTALL_GUIDE.path));
  expect(html).toMatch(/<pre[^>]*>curl -fsSL https:\/\/github\.com\/jiniill\/hazelle\/releases\/latest\/download\/install\.sh \| sh<\/pre>/);
  expect(html).toMatch(/<a[^>]*href="https:\/\/github\.com\/jiniill\/hazelle\/releases\/latest\/download\/hazelle-windows-x64\.zip"[^>]*>hazelle-windows-x64\.zip 받기/);
});
