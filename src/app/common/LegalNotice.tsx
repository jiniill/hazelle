import { Link, Row, Stack, Text } from '../ui';
import { GUIDE_INDEX, INSTALL_GUIDE } from '../../contracts/guide-links';
import { HOSTED, REPOSITORY } from '../../contracts/installation';
import { selfHost } from '../../runtime/installation';
import { OPERATOR, OUTBOUND, PRIVACY, TERMS } from './legalLinks';
import { BUILT_VERSION } from '../../runtime/installation';
import { PULSE } from './words';

// The notices GPLv3 §5(d) has an interactive program show, with AGPL-3.0 §13's offer of the running version's
// source. It shows before sign-in too: the page's code reaches a browser that never makes an account.
// scripts/source.sh writes both files at build, so the dev server has neither.
// The archive is the offer that holds for any image, one built from a fork included; the repository link is this
// repository's tag, so it does not replace the archive.
type Place = { path: string; title: string };

// here: the page it closes, left out of its links.
export function LegalNotice({ here }: { here?: string }) {
  const source = BUILT_VERSION ? `${REPOSITORY}/tree/${BUILT_VERSION}` : REPOSITORY;
  const place = ({ path, title }: Place) =>
    path !== here && (
      <Link key={path} href={path}>
        {title}
      </Link>
    );
  const places: Place[] = selfHost() ? [OUTBOUND, { path: HOSTED + PRIVACY.path, title: `hazelle.app ${PRIVACY.title}` }, { path: HOSTED + PULSE.path, title: PULSE.title }] : [TERMS, PRIVACY, PULSE];
  return (
    <Stack gap="related">
      <Text variant="note">
        © 2026 {OPERATOR}. AGPL-3.0에 따라 누구나 쓰고, 수정하고, 다시 배포할 수 있는 자유 소프트웨어예요. 보증은 제공하지 않아요.
      </Text>
      <Row kind="tags">
        {place(GUIDE_INDEX)}
        <Link href={source}>GitHub</Link>
        {place({ path: INSTALL_GUIDE.path, title: INSTALL_GUIDE.short })}
        <Link href="/source.tar.gz" download="hazelle-source.tar.gz">
          소스 코드 받기
        </Link>
        <Link href="/license.txt">라이선스 전문</Link>
        {places.map(place)}
      </Row>
    </Stack>
  );
}
