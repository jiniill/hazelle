import { ArrowDown, ArrowRightFromLine, ArrowUp, BookUp, CircleArrowUp, CopyPlus, Copy, Crop, Crosshair, Download, Flag, MessageSquarePlus, Pause, Pencil, Play, Plus, RefreshCw, RotateCcw, RotateCw, Save, Settings, SquareCheck, Star, Trash2, Unlink, Upload, Volume2, type LucideIcon } from 'lucide-react';
import { EXPORT, REMOVE_ALL, SHARE, TAKE_UP } from './words';

// Keep action icons synchronized across screens (lint-enforced). Retry, regenerate and restore are distinct acts.
// Import means into the app, export to device; lucide Import visually conflicts with Download.
type Act = { label: string; icon: LucideIcon };

export const ACTS = {
  create: { label: '추가', icon: Plus },
  import: { label: '가져오기', icon: Upload },
  export: { label: EXPORT, icon: Download },
  remove: { label: '삭제', icon: Trash2 },
  removeAll: { label: REMOVE_ALL, icon: Trash2 },
  duplicate: { label: '사본 만들기', icon: CopyPlus },
  // A chat that goes on from this one with its 장기 기억 in the place of its messages.
  carry: { label: '이어가기', icon: ArrowRightFromLine },
  // What 장기 기억 holds as settled, made an entry of a lorebook.
  toLore: { label: '로어북에 추가', icon: BookUp },
  // An open thread the next reply is asked to take up.
  takeUp: { label: TAKE_UP, icon: Crosshair },
  copy: { label: '복사', icon: Copy },
  // Several things of a list picked for one act on them all (useSelection).
  pick: { label: '선택', icon: SquareCheck },
  // The settings of what a panel shows, on a page of their own behind it.
  settings: { label: '설정', icon: Settings },
  rename: { label: '이름 바꾸기', icon: Pencil },
  // A saved preset takes the values in use now.
  overwrite: { label: '현재 설정으로 덮어쓰기', icon: Save },
  retry: { label: '다시 시도', icon: RotateCw },
  regenerate: { label: '다시 생성', icon: RefreshCw },
  restore: { label: '복원', icon: RotateCcw },
  newChat: { label: '새 채팅', icon: MessageSquarePlus },
  report: { label: '신고', icon: Flag },
  // A picture cut down to a part of it (CropDialog).
  crop: { label: '자르기', icon: Crop },
  // One step in a list whose order its owner keeps.
  moveUp: { label: '위로 옮기기', icon: ArrowUp },
  moveDown: { label: '아래로 옮기기', icon: ArrowDown },
  // A chat marked to be found again; a message's mark is 북마크, a record's or a toggle's 고정.
  star: { label: '즐겨찾기', icon: Star },
  // A message read aloud (음성).
  listen: { label: '듣기', icon: Volume2 },
  // A reading's sound held, and let go on from where it was.
  pause: { label: '일시정지', icon: Pause },
  resume: { label: '이어 듣기', icon: Play },
  // A voice's sample heard before it is picked.
  preview: { label: '미리 듣기', icon: Play },
  // A share link let go of, by its sharer.
  unlink: { label: SHARE.cut, icon: Unlink },
  // A plugin taken from a link moved to the version its link holds now.
  update: { label: '업데이트', icon: CircleArrowUp },
} satisfies Record<string, Act>;

// 새 X makes a thing of its own; X 추가 puts an entry into the list that owns it.
export const newOf = (noun: string) => `새 ${noun}`;
export const addOf = (noun: string) => `${noun} ${ACTS.create.label}`;
export const importOf = (noun: string) => `${noun} ${ACTS.import.label}`;
export const exportOf = (noun: string) => `${noun} ${ACTS.export.label}`;
