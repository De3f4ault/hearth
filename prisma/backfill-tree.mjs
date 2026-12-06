import Database from "better-sqlite3";

const dbPath = new URL("../data/hearth.db", import.meta.url).pathname;
const db = new Database(dbPath);

const conversations = db.prepare("SELECT id, activeLeafId FROM Conversation").all();
const listMsgs = db.prepare(
  "SELECT id, parentId FROM Message WHERE conversationId = ? ORDER BY createdAt ASC, id ASC"
);
const updateParent = db.prepare("UPDATE Message SET parentId = ? WHERE id = ?");
const updateLeaf = db.prepare(
  "UPDATE Conversation SET activeLeafId = ? WHERE id = ?"
);

let updatedMessages = 0;
let updatedConversations = 0;

const tx = db.transaction(() => {
  for (const conv of conversations) {
    const msgs = listMsgs.all(conv.id);
    if (msgs.length === 0) continue;

    for (let i = 0; i < msgs.length; i++) {
      const expectedParent = i === 0 ? null : msgs[i - 1].id;
      if (msgs[i].parentId !== expectedParent) {
        updateParent.run(expectedParent, msgs[i].id);
        updatedMessages++;
      }
    }

    const lastId = msgs[msgs.length - 1].id;
    if (!conv.activeLeafId) {
      updateLeaf.run(lastId, conv.id);
      updatedConversations++;
    }
  }
});

tx();
console.log(
  `Backfill complete: ${conversations.length} conversations checked, ${updatedMessages} messages linked, ${updatedConversations} activeLeafIds set.`
);
