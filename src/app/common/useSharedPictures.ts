import { useEffect, useRef, useState } from 'react';
import type { ShareSource } from '../../runtime/export/share';
import { readSharedPicture } from '../../runtime/tools/market';
import type { FileRef } from '../../vault/files';

export type SharedPicture = { source: ShareSource; ref: FileRef };

// A share's pictures as addresses an <img> takes, by file id, each as it arrives. failed: one of them could not be
// read, so what shows is not all there is.
export function useSharedPictures(asked: readonly SharedPicture[]) {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const [failed, setFailed] = useState(false);
  const made = useRef(new Map<string, string>());
  useEffect(() => {
    let live = true;
    setFailed(false);
    for (const { source, ref } of asked) {
      if (made.current.has(ref.id)) continue;
      void readSharedPicture(source, ref).then((answer) => {
        if (!live || made.current.has(ref.id)) return;
        if (!answer.ok || !answer.data) return setFailed(true);
        made.current.set(ref.id, URL.createObjectURL(answer.data));
        setUrls(new Map(made.current));
      });
    }
    return () => {
      live = false;
    };
  }, [asked.map(({ ref }) => ref.id).join(' ')]);
  useEffect(
    () => () => {
      made.current.forEach((url) => URL.revokeObjectURL(url));
      made.current.clear();
    },
    [],
  );
  return { urls, failed };
}
