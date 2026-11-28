// One link per shared character or plugin (its module), which is the row's parent. Its key belongs in the fragment and vault, never the server's record.
export type Share = { share: string; key: string };
