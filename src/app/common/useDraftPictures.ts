import { useEffect, useRef, useState } from 'react';
import { postedPicture } from '../../runtime/files/picture';
import { BAD_PICTURE } from './words';

type Draft = { key: string; url: string; bytes: Uint8Array<ArrayBuffer> };

// Pictures picked for a thing still being written (a post, a plugin's screenshots), sent once it stands. most: how many
// it may hold now.
export function useDraftPictures(most: number) {
  const [items, setItems] = useState<Draft[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const held = useRef(items);
  held.current = items;
  useEffect(() => () => held.current.forEach(({ url }) => URL.revokeObjectURL(url)), []);
  const add = async (files: File[]) => {
    const drawn = await Promise.all(files.slice(0, most - items.length).map(postedPicture));
    const fit = drawn.flatMap((picture) => (picture ? [{ key: crypto.randomUUID(), url: URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })), bytes: picture.bytes }] : []));
    setFailure(fit.length < drawn.length ? BAD_PICTURE : null);
    setItems((now) => [...now, ...fit]);
  };
  const remove = (key: string) => {
    URL.revokeObjectURL(items.find((item) => item.key === key)!.url);
    setItems((now) => now.filter((item) => item.key !== key));
  };
  return { items, failure, add, remove };
}
