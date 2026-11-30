import { useEffect, useRef, useState } from 'react';
import { postedPicture, type Picture } from '../../runtime/files/picture';
import { BAD_PICTURE } from './words';

export type Draft = Picture & { key: string; url: string };
type Held = { key: string };

const draft = (picture: Picture): Draft => ({ ...picture, key: crypto.randomUUID(), url: URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })) });
export const isDraft = (item: Held): item is Draft => 'url' in item;
const letGo = (item: Held | undefined) => item && isDraft(item) && URL.revokeObjectURL(item.url);

// Pictures picked for a thing still being written (a post, a plugin's screenshots), sent once it stands. most: how many
// it may hold. held: the ones it carried when it was last sent, which keep their places among the new.
export function useDraftPictures<Kept extends Held = never>(most: number, held: readonly Kept[] = []) {
  const [items, setItems] = useState<(Draft | Kept)[]>([...held]);
  const [failure, setFailure] = useState<string | null>(null);
  const last = useRef(items);
  last.current = items;
  useEffect(() => () => last.current.forEach(letGo), []);
  // The ones that went in.
  const add = async (files: File[]): Promise<Draft[]> => {
    const drawn = await Promise.all(files.slice(0, most - items.length).map(postedPicture));
    const fit = drawn.flatMap((picture) => (picture ? [draft(picture)] : []));
    setFailure(fit.length < drawn.length ? BAD_PICTURE : null);
    setItems((now) => [...now, ...fit]);
    return fit;
  };
  const remove = (key: string) => {
    letGo(items.find((item) => item.key === key));
    setItems((now) => now.filter((item) => item.key !== key));
  };
  // A picture drawn again (cut) stands where the one it came from stood.
  const replace = (key: string, picture: Picture) => {
    letGo(items.find((item) => item.key === key));
    setItems((now) => now.map((item) => (item.key === key ? draft(picture) : item)));
  };
  return { items, failure, add, remove, replace };
}
