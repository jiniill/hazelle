-- The plugin shelf (src/server/plugins.ts, src/contracts/plugins.ts): a share its author chose to list. A listing is
-- live exactly while its share is, and goes with it.

-- key: the link's key, plain by the author's choice, which opens the link for anyone the list answers. place: where
-- the plugin shows, one of PLUGIN_PLACES. uses: the header's uses as the publisher's client read them, a JSON array.
-- label: the version as the header writes it. picture: the card's face, JSON {id, key} of one of the newest version's
-- files, NULL for none. The card's name and line are the share's cover; its author is the share's account.
CREATE TABLE plugin_listings (
  share TEXT PRIMARY KEY REFERENCES shares (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  place TEXT NOT NULL,
  uses TEXT NOT NULL,
  label TEXT NOT NULL,
  picture TEXT,
  listed_at INTEGER NOT NULL
);
