import { useEffect, useState, type ReactNode } from 'react';
import type { Opened, ShareSource } from '../../runtime/export/share';
import { writeShared } from '../../runtime/export/share';
import { writeWhole } from '../../runtime/export/export-file';
import { Button, Intro, Portrait, Row, Stack, Text } from '../ui';
import { ACTS } from './acts';
import { fileNamed } from './download';
import { runExport, type ExportWrite } from './exporting';
import { describeFailure } from './failure';
import { PluginPage } from './PluginPage';
import { count } from './typedNumber';
import { SHARE, THINGS, TOOL } from './words';

// Use the same file a 내보내기 writes on public/operator previews, a charx or a plugin's .js; onDownloaded fires only
// after the whole file is written.
// official, more and after: a plugin's, as its page takes them (PluginPage).
type Props = { source: ShareSource; opened: Opened; first?: ReactNode; received?: number; official?: boolean; more?: ReactNode; after?: ReactNode; onDownloaded?: () => void; failed: (failure: string) => void };

export function SharePreview({ source, opened, first, received, official, more, after, onDownloaded, failed }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [name, write]: [string, ExportWrite<null>] =
    opened.kind === 'plugin'
      ? [fileNamed(opened.tool.manifest.displayName, TOOL, 'js'), (output) => writeWhole(output, opened.tool.bytes)]
      : [fileNamed(opened.preview.name, THINGS.character.noun, 'charx'), (output, progress) => writeShared(source, opened.content, output, progress)];
  const download = () =>
    runExport(
      { error: (message, extra) => failed([message, extra?.detail].filter(Boolean).join(' ')), failed: (failure) => failed(describeFailure(failure)) },
      name,
      write,
      setBusy,
      () => onDownloaded?.(),
      { doing: '받는 중' },
    );
  const acts = (
    <Row kind="actions">
      {first}
      <Button variant="secondary" icon={ACTS.export.icon} busy={busy !== null} onClick={download}>
        {busy ?? SHARE.download}
      </Button>
    </Row>
  );
  return opened.kind === 'plugin' ? <PluginPage source={source} opened={opened} official={official} received={received} acts={acts} more={more} after={after} /> : <CharacterPreview preview={opened.preview} received={received} acts={acts} />;
}

function CharacterPreview({ preview, received, acts }: { preview: Extract<Opened, { kind: 'character' }>['preview']; received?: number; acts: ReactNode }) {
  const [face, setFace] = useState<string | null>(null);
  useEffect(() => {
    if (!preview.avatar) return;
    const url = URL.createObjectURL(preview.avatar);
    setFace(url);
    return () => URL.revokeObjectURL(url);
  }, [preview.avatar]);
  return (
    <Stack gap="group">
      <Portrait image={face} name={preview.name || '?'} />
      <Intro title={preview.name}>{[preview.creator && `제작자 ${preview.creator}`, received !== undefined && `${SHARE.received} ${count(received)}`].filter(Boolean).join(' · ')}</Intro>
      {preview.notes && <Text variant="prose">{preview.notes}</Text>}
      {acts}
    </Stack>
  );
}
